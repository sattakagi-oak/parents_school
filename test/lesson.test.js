import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { baseEnv, freshDb, stubLine, signedRequest, ev, postback, OWNER, OTHER } from './helpers.js';
import { POST as webhook } from '../api/line/webhook.js';
import { setLessonSchedulerForTest, sendLessonOffer, sweepLessonOffers, LESSON_OFFER_CAMPAIGN } from '../api/_lib/lesson.js';
import { LESSON, LESSON_DECLINED, lessonOfferText } from '../api/_lib/lesson-messages.js';
import { REPORT_SAMPLE } from '../api/_lib/messages.js';

const ADMIN = 'U' + 'a'.repeat(32);
let db, calls, pending;
const send = (...events) => webhook(signedRequest({ destination: 'Uxxx', events }));
const text = (u, t) => ev('message', u, { message: { type: 'text', id: '1', text: t } });
const replies = () => calls.sends().filter((c) => c.url.endsWith('/reply'));
const last = () => replies().at(-1).body.messages;
const pushesTo = (u) => calls.sends().filter((c) => c.url.endsWith('/push') && c.body.to === u);
const flush = async () => { const tasks = pending.splice(0); for (const t of tasks) await t(); };
async function answer(u, stage = 'preschool', count = 5) {
  await send(postback(u, `action=stage&value=${stage}`));
  await send(text(u, `【チェック数】${count}個`));
}

// テスト用ユーザー = OWNER（LESSON_FLOW_ENABLED=test → テスト用ユーザーだけ新しい導線）
function env(overrides = {}) {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER, ...overrides });
  process.env.LESSON_FLOW_ENABLED = 'test';
  for (const [k, v] of Object.entries(overrides)) process.env[k] = v;
}

beforeEach(async () => {
  db = await freshDb();
  calls = stubLine();
  pending = [];
  setLessonSchedulerForTest((task) => pending.push(task));
  await db.query('insert into parent_line_notify_targets (line_user_id) values ($1)', [ADMIN]);
});
afterEach(() => setLessonSchedulerForTest(null));

test('テスト用ユーザー: 挨拶・案内から「2日以内」「直接確認」が消え、個数のあとはお礼＋動画だけ', async () => {
  env();
  await send(ev('follow', OWNER));
  const greeting = last()[0].text;
  assert.doesNotMatch(greeting, /直接確認/);
  await send(postback(OWNER, 'action=stage&value=preschool'));
  const guide = last().at(-1).text;
  assert.doesNotMatch(guide, /2日以内|直接確認/);
  assert.match(guide, /個数に合わせたメッセージ/);

  await send(text(OWNER, '【チェック数】5個'));
  const msgs = last();
  assert.deepEqual(msgs.map((m) => m.type), ['text', 'video']);
  assert.doesNotMatch(msgs[0].text, /2日以内|個別診断/);
  assert.match(msgs[0].text, /このあと個別にお送りします。\n少々お待ちくださいね。\n\nお礼に、特別動画/);
  assert.equal(pending.length, 1);
  assert.equal(pushesTo(OWNER).length, 0, 'まだ送らない');
  const notice = pushesTo(ADMIN).at(-1).body.messages[0].text;
  assert.match(notice, /5個（幼稚園・保育園）/);
  assert.match(notice, /約4分後/);
  assert.match(notice, /返信は不要/);
});

test('約4分後: 個数・学年に合わせたメッセージ＋①②ボタンを1回だけ push', async () => {
  env();
  await answer(OWNER, 'preschool', 5);
  await flush();
  const p = pushesTo(OWNER);
  assert.equal(p.length, 1);
  const m = p[0].body.messages[0];
  assert.equal(m.text, lessonOfferText('preschool', 5));
  assert.match(m.text, /チェックは【5個】でしたね/);
  assert.match(m.text, /朝の「早くしなさい」/);
  assert.deepEqual(m.quickReply.items.map((i) => i.action.text), ['① 個別レッスンを受ける', '② 今回は受けない']);
  assert.ok(p[0].headers['x-line-retry-key']);

  // 二重に送らない
  assert.equal(await sendLessonOffer(OWNER), 'already_sent');
  assert.equal((await sweepLessonOffers({ now: new Date(Date.now() + 3600e3) })).candidates, 0);
  assert.equal(pushesTo(OWNER).length, 1);
});

test('学年×個数で本文が変わる（学年なしの人も）', () => {
  assert.match(lessonOfferText('elementary_upper', 9), /高学年で管理が続くと/);
  assert.match(lessonOfferText('junior_high_plus', 0), /相談されたときの関わり方/);
  assert.match(lessonOfferText('elementary_middle', 4), /忘れ物を毎回チェック/);
  assert.match(lessonOfferText('elementary_lower', 3), /宿題や翌日の準備/);
  assert.match(lessonOfferText(null, 8), /^ありがとうございます！\nチェックは【8個】でしたね。\n\nたくさんチェックがついたのは/);
  assert.match(lessonOfferText(null, 8), /少しずつ変わっていきます。\n\n＼「自分でやる！」が増える 個別レッスン／/);
  for (const t of [lessonOfferText('preschool', 7), lessonOfferText(null, 0)]) assert.match(t, /＼「自分でやる！」が増える 個別レッスン／\n[\s\S]*一緒に見つける30分です☺️\n\n「うちの子の場合は？」[\s\S]*①か②の番号でお知らせください😊$/);
});

test('① → ご案内＋個別レッスンのカード＋見本。2回目の①は反応しない', async () => {
  env();
  await answer(OWNER);
  await flush();
  await send(text(OWNER, '①'));
  const msgs = last();
  assert.deepEqual(msgs.map((m) => m.type), ['text', 'flex', 'text', 'image']);
  assert.match(msgs[0].text, /個別レッスンのご案内です/);
  const card = JSON.stringify(msgs[1]);
  assert.ok(card.includes(LESSON.name));
  assert.ok(card.includes('30分・1,000円'));
  assert.ok(card.includes('個別レッスンを申し込む'));
  assert.ok(card.includes('https://example.test/api/line/cta?t='));
  assert.doesNotMatch(card, /個別診断/);
  assert.equal(msgs[2].text, '個別レッスンを受けた後、こんなレポートが届きます（見本）👇');
  assert.ok(msgs[3].originalContentUrl.endsWith(`${REPORT_SAMPLE.path}?v=${REPORT_SAMPLE.version}`));
  assert.match(pushesTo(ADMIN).at(-1).body.messages[0].text, /①受ける/);

  const n = replies().length;
  await send(text(OWNER, '1'));
  assert.equal(replies().length, n, '答えたあとの「1」には自動で返さない');
});

test('ボタンの「① 個別レッスンを受ける」「② 今回は受けない」も読める。② → 承知しました', async () => {
  env();
  await answer(OWNER);
  await flush();
  await send(text(OWNER, '② 今回は受けない'));
  assert.deepEqual(last(), [{ type: 'text', text: LESSON_DECLINED }]);
  assert.match(pushesTo(ADMIN).at(-1).body.messages[0].text, /②今回は受けない/);

  // そのあとでも「個別レッスン」と送ればカード
  await send(text(OWNER, '個別レッスン'));
  assert.ok(JSON.stringify(last()).includes(LESSON.name));

  // 全角の「１」・ボタン文言
  db = await freshDb();
  await db.query('insert into parent_line_notify_targets (line_user_id) values ($1)', [ADMIN]);
  await answer(OWNER);
  await flush();
  await send(text(OWNER, '① 個別レッスンを受ける'));
  assert.ok(JSON.stringify(last()).includes(LESSON.name));
});

test('案内を送る前の「①」は、今までどおり（シート未取得なら旧導線のシート）', async () => {
  env();
  await send(text(OWNER, '①'));
  assert.equal(last()[0].type, 'image', '旧導線のシート画像');
});

test('「個別診断」「個別レッスン」と送られたら、テスト用ユーザーには個別レッスンのカード', async () => {
  env();
  await send(text(OWNER, '個別診断'));
  assert.ok(JSON.stringify(last()).includes(LESSON.name));
  await send(text(OWNER, '個別レッスンお願いします'));
  assert.ok(JSON.stringify(last()).includes(LESSON.name));
});

test('テスト用ユーザー以外は、今までどおり（お礼＋動画＋個別診断の案内、予約なし）', async () => {
  env();
  await answer(OTHER);
  assert.deepEqual(last().map((m) => m.type), ['text', 'video', 'text']);
  assert.match(last()[2].text, /個別診断/);
  assert.equal(pending.length, 0);
  await send(text(OTHER, '個別診断'));
  assert.ok(!JSON.stringify(last()).includes(LESSON.name));
});

test('LESSON_FLOW_ENABLED 未設定（本番）なら全員が新しい導線', async () => {
  env();
  delete process.env.LESSON_FLOW_ENABLED;
  await answer(OTHER, 'elementary_upper', 9);
  assert.deepEqual(last().map((m) => m.type), ['text', 'video']);
  await flush();
  assert.match(pushesTo(OTHER)[0].body.messages[0].text, /高学年で管理が続くと/);
});

test('送れなかった分は cron で送り直す。申込済みの人には送らない', async () => {
  env();
  setLessonSchedulerForTest(() => {}); // 待っている間に関数が止まった想定
  await answer(OWNER);
  await answer(OTHER);
  assert.equal(pushesTo(OWNER).length, 0);

  // 5分たっていなければ送らない
  assert.equal((await sweepLessonOffers({ now: new Date() })).candidates, 0);
  const r = await sweepLessonOffers({ now: new Date(Date.now() + 20 * 60e3) });
  assert.deepEqual(r, { candidates: 1, results: { sent: 1 } }, 'OTHER はテスト用ユーザーではないので予約されていない');
  assert.equal(pushesTo(OWNER).length, 1);
  assert.match(pushesTo(ADMIN).at(-1).body.messages[0].text, /今送り直しました/);

  // 申込済みなら送らない
  db = await freshDb();
  await answer(OWNER);
  await send(text(OWNER, '申し込みました'));
  assert.equal(await sendLessonOffer(OWNER), 'not_eligible');
  const { rows } = await db.query('select * from parent_line_message_logs where campaign_key = $1', [LESSON_OFFER_CAMPAIGN]);
  assert.equal(rows.length, 0);
});

test('test モード: テスト用ユーザー以外には何も送らない', async () => {
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OWNER });
  process.env.LESSON_FLOW_ENABLED = 'test';
  await answer(OTHER);
  assert.equal(calls.sends().filter((c) => c.body?.to === OTHER || c.url.endsWith('/reply')).length, 0);
  assert.equal(pending.length, 0);
});

test('送信中のまま止まったもの（10分以上 pending）は送り直す。送れなかったら塾長に通知', async () => {
  env();
  setLessonSchedulerForTest(() => {});
  await answer(OWNER);
  await db.query(`insert into parent_line_message_logs (line_user_id, campaign_key, message_type, status, attempts, updated_at)
                  values ($1, $2, 'push', 'pending', 1, now() - interval '30 minutes')`, [OWNER, LESSON_OFFER_CAMPAIGN]);
  calls = stubLine({ status: (c) => (c.body?.to === OWNER ? 500 : 200) });
  const r = await sweepLessonOffers({ now: new Date(Date.now() + 20 * 60e3) });
  assert.deepEqual(r, { candidates: 1, results: { failed: 1 } });
  assert.match(pushesTo(ADMIN).at(-1).body.messages[0].text, /送れませんでした/);

  // 次の日の cron で送れる
  calls = stubLine();
  const r2 = await sweepLessonOffers({ now: new Date(Date.now() + 20 * 60e3) });
  assert.deepEqual(r2, { candidates: 1, results: { sent: 1 } });
  assert.equal(pushesTo(OWNER).length, 1);
});

test('切り替え前に旧導線でチェック数を送った人は、今までどおり（個別診断のカード・予約なし）', async () => {
  env({ LESSON_FLOW_ENABLED: 'off' });
  await answer(OTHER);
  assert.match(last()[2].text, /個別診断/);
  // 切り替え後（本番の設定 = 未設定）
  delete process.env.LESSON_FLOW_ENABLED;
  await send(text(OTHER, '個別診断'));
  assert.ok(!JSON.stringify(last()).includes(LESSON.name), '旧導線の人には個別診断のカード');
  await send(text(OTHER, '【チェック数】4個'));
  assert.equal(pending.length, 0, '2回目の回答では予約しない');
  await send(text(OTHER, '申し込みました'));
  assert.match(pushesTo(ADMIN).at(-1).body.messages[0].text, /個別診断を「申し込みました」/);

  // 切り替え後に初めて送った人は新しい導線
  await answer(OWNER);
  assert.deepEqual(last().map((m) => m.type), ['text', 'video']);
  await send(text(OWNER, '個別診断'));
  assert.ok(JSON.stringify(last()).includes(LESSON.name));
  await send(text(OWNER, '申し込みました'));
  assert.match(pushesTo(ADMIN).at(-1).body.messages[0].text, /個別レッスンを「申し込みました」/);
});
