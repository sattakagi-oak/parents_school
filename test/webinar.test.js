import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  baseEnv, freshDb, stubLine, signedRequest, ev, postback, OWNER, OTHER,
} from './helpers.js';
import { POST as webhook } from '../api/line/webhook.js';
import { GET as cron } from '../api/cron/webinar-reminders.js';
import { setClockForTest, runWebinarReminders, reminderTimes } from '../api/_lib/webinar.js';
import { WEBINAR, WEBINAR_202610, WEBINAR_202612, setWebinarForTest, webinarSession, parseButtonText } from '../api/_lib/messages.js';

const CRON_SECRET = 'c'.repeat(40);
const ZOOM = {
  WEBINAR_ZOOM_URL: 'https://zoom.example.test/j/123?pwd=abc',
  WEBINAR_ZOOM_MEETING_ID: '123 456 789',
  WEBINAR_ZOOM_PASSCODE: '000000',
};
const THIRD = 'U' + '3'.repeat(32);
let db;
let calls;
let now;

const at = (iso) => { now = new Date(iso); };
const send = (...events) => webhook(signedRequest({ destination: 'Uxxx', events }));
const text = (userId, t) => ev('message', userId, { message: { type: 'text', id: '1', text: t } });
// 日時・日程変更ボタンは message アクション（相手から本物のメッセージが送られる）
const pick = (userId, id) => (webinarSession(id)
  ? text(userId, `【無料講座 希望日時】${webinarSession(id).label}`)
  : postback(userId, `action=webinar_session&value=${id}`));
const change = (userId) => text(userId, '日程を変更する');
const replies = () => calls.sends().filter((c) => c.url.endsWith('/reply'));
const pushes = () => calls.sends().filter((c) => c.url.endsWith('/push'));
const lastReply = () => replies().at(-1).body.messages;
const reg = async (userId) =>
  (await db.query('select * from parent_webinar_registrations where line_user_id = $1', [userId])).rows[0];
const testMode = (extra = {}) =>
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OWNER, CRON_SECRET, ...ZOOM, ...extra });
const sessionIds = (msg) => msg.contents.body.contents.filter((c) => c.type === 'box').map((b) => parseButtonText(b.action.text).value);

beforeEach(async () => {
  testMode();
  db = await freshDb();
  calls = stubLine();
  at('2026-10-14T12:00:00+09:00');
  setClockForTest(() => now);
  setWebinarForTest(WEBINAR_202610);
});
afterEach(() => { setClockForTest(null); setWebinarForTest(null); });

async function register(userId, sessionId) {
  await send(text(userId, '無料講座に申し込む'));
  await send(pick(userId, sessionId));
}

// ---------- 申込 ----------

test('申込: 案内（顔出しなし・ミュートOK）＋4つの日時ボタン → 選択で保存・完了＋日程変更ボタン（すべてreply）', async () => {
  await send(text(OWNER, '無料講座に申し込む'));
  const [intro, sessions] = lastReply();
  assert.match(intro.text, /お子さんの「自走力」と「地頭」をきたえる/);
  assert.match(intro.text, /わが子3人東大進学の塾長があかす、家庭での関わり方/);
  assert.match(intro.text, /顔出しなし・ミュートでのご参加もOK/);
  assert.deepEqual(sessionIds(sessions), ['1020_am', '1020_pm', '1021_am', '1021_pm']);
  const actions = sessions.contents.body.contents.filter((c) => c.type === 'box').map((b) => b.action);
  assert.ok(actions.every((a) => a.type === 'message'));
  assert.equal(actions[0].text, '【無料講座 希望日時】10/20（火）10:15〜');
  assert.equal(actions[3].text, '【無料講座 希望日時】10/21（水）21:00〜22:00');

  await send(pick(OWNER, '1020_pm'));
  const r = await reg(OWNER);
  assert.equal(r.session_id, '1020_pm');
  assert.equal(r.webinar_key, WEBINAR.key);
  const [done, changeCard] = lastReply();
  assert.match(done.text, /^お申し込みが完了しました😊/);
  assert.match(done.text, /【日時】10\/20（火）21:00〜22:00/);
  assert.match(done.text, /前日の20時ごろと当日の朝に、このLINEで参加用のZoomリンクをお送りします/);
  assert.ok(!done.text.includes(ZOOM.WEBINAR_ZOOM_URL), '早めの申込ではZoomリンクはまだ送らない');
  assert.deepEqual(changeCard.contents.footer.contents[0].action, { type: 'message', label: '日程を変更する', text: '日程を変更する' });
  assert.equal(pushes().length, 0);
});

test('「申込」「申し込む」でも開始できる', async () => {
  for (const t of ['申込', '申し込む', '申し込み']) {
    await send(text(OWNER, t));
    assert.equal(sessionIds(lastReply()[1]).length, 4, t);
  }
});

test('日程変更: ボタン → 日時ボタン（変更用）→ 選び直しで上書き', async () => {
  await register(OWNER, '1020_am');
  await send(change(OWNER));
  assert.equal(lastReply()[0].altText, '変更後のご希望日時を選んでください👇');
  await send(pick(OWNER, '1021_pm'));
  const r = await reg(OWNER);
  assert.equal(r.session_id, '1021_pm');
  assert.ok(r.session_changed_at);
  assert.match(lastReply()[0].text, /^日程を変更しました😊/);
  assert.match(lastReply()[0].text, /10\/21（水）21:00〜22:00/);
  const { rows } = await db.query('select count(*)::int n from parent_webinar_registrations');
  assert.equal(rows[0].n, 1, '1人1行');
});

test('終了した回は選べない（ボタンから消え、押されても保存せず出し直す）。全回終了後は受付終了', async () => {
  at('2026-10-20T12:00:00+09:00');
  await send(text(OWNER, '無料講座に申し込む'));
  assert.deepEqual(sessionIds(lastReply()[1]), ['1020_pm', '1021_am', '1021_pm']);
  await send(pick(OWNER, '1020_am'));
  assert.equal(await reg(OWNER), undefined);
  assert.deepEqual(sessionIds(lastReply()[0]), ['1020_pm', '1021_am', '1021_pm']);
  await send(pick(OWNER, 'bogus'));
  assert.equal(await reg(OWNER), undefined);

  at('2026-10-21T23:00:00+09:00');
  await send(text(OWNER, '無料講座に申し込む'));
  assert.match(lastReply()[0].text, /受付は終了しました/);
});

test('前日20時以降の申込: 完了メッセージにZoom情報を入れ、前日リマインドは送らない（当日朝は送る）', async () => {
  at('2026-10-19T21:30:00+09:00');
  await register(OWNER, '1020_am');
  const done = lastReply()[0].text;
  assert.ok(done.includes(ZOOM.WEBINAR_ZOOM_URL));
  assert.match(done, /ミーティングID: 123 456 789/);
  assert.match(done, /パスコード: 000000/);
  assert.match(done, /当日の朝にもあらためてお送りします/);
  assert.equal((await reg(OWNER)).day_before_sent_for, '1020_am');

  let r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T21:45:00+09:00') });
  assert.equal(pushes().length, 0);
  r = await runWebinarReminders('morning', { now: new Date('2026-10-20T08:20:00+09:00') });
  assert.equal(r.results.sent, 1);
});

test('当日朝以降の申込: 完了メッセージにZoom、「当日の朝にも」は書かない。朝のリマインドも送らない', async () => {
  at('2026-10-20T09:00:00+09:00');
  await register(OWNER, '1020_am');
  const done = lastReply()[0].text;
  assert.ok(done.includes(ZOOM.WEBINAR_ZOOM_URL));
  assert.ok(!done.includes('当日の朝にも'));
  await runWebinarReminders('morning', { now: new Date('2026-10-20T09:05:00+09:00') });
  assert.equal(pushes().length, 0);
});

// ---------- リマインド ----------

test('前日20時台: 翌日の回の申込者だけにZoom付きでpush。再実行しても二重送信しない', async () => {
  await register(OWNER, '1020_am');
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: `${OWNER},${OTHER}`, CRON_SECRET, ...ZOOM });
  await register(OTHER, '1021_am');

  const r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:15:00+09:00') });
  assert.equal(r.results.sent, 1);
  assert.equal(r.results.not_due, 1);
  const p = pushes();
  assert.equal(p.length, 1);
  assert.equal(p[0].body.to, OWNER);
  assert.ok(p[0].headers['x-line-retry-key']);
  const msg = p[0].body.messages[0].text;
  assert.match(msg, /^明日は無料講座の日です😊/);
  assert.match(msg, /【日時】10\/20（火）10:15〜/);
  assert.match(msg, /【日時】10\/20（火）10:15〜\n※開始時刻を10:00から10:15に変更しました（15分遅れてのスタートです）/);
  assert.ok(msg.includes(ZOOM.WEBINAR_ZOOM_URL));
  assert.match(msg, /ミーティングID: 123 456 789\nパスコード: 000000/);

  await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:45:00+09:00') });
  assert.equal(pushes().length, 1, '同じ日に再実行しても送らない');

  await runWebinarReminders('day_before', { now: new Date('2026-10-20T20:10:00+09:00') });
  assert.equal(pushes().length, 2);
  assert.equal(pushes()[1].body.to, OTHER);
});

test('当日朝・1時間前のリマインド', async () => {
  await register(OWNER, '1020_pm');
  let r = await runWebinarReminders('morning', { now: new Date('2026-10-20T08:10:00+09:00') });
  assert.equal(r.results.sent, 1);
  assert.match(pushes()[0].body.messages[0].text, /^本日、無料講座を開催します😊/);
  assert.match(pushes()[0].body.messages[0].text, /【日時】本日 21:00〜22:00/);

  r = await runWebinarReminders('hour_before', { now: new Date('2026-10-20T19:50:00+09:00') });
  assert.equal(r.results.not_due, 1, '1時間前より前は送らない');
  r = await runWebinarReminders('hour_before', { now: new Date('2026-10-20T20:00:00+09:00') });
  assert.equal(r.results.sent, 1);
  assert.match(pushes()[1].body.messages[0].text, /^まもなく（1時間後）無料講座が始まります/);
  r = await runWebinarReminders('hour_before', { now: new Date('2026-10-20T21:05:00+09:00') });
  assert.equal(pushes().length, 2, '開始後は送らない');
});

test('送り損ねても意味が変わる時間帯には送らない（前日分を当日に送らない等）', async () => {
  await register(OWNER, '1020_pm');
  const r = await runWebinarReminders('day_before', { now: new Date('2026-10-20T20:10:00+09:00') });
  assert.equal(r.results.not_due, 1);
  assert.equal(pushes().length, 0);
  const t = reminderTimes(WEBINAR.sessions[1]);
  assert.equal(t.day_before.toISOString(), new Date('2026-10-19T20:00:00+09:00').toISOString());
  assert.equal(t.morning.toISOString(), new Date('2026-10-20T08:00:00+09:00').toISOString());
  assert.equal(t.hour_before.toISOString(), new Date('2026-10-20T20:00:00+09:00').toISOString());
});

test('前日リマインド後に日程変更 → 変更後の回の前日にあらためて送る', async () => {
  await register(OWNER, '1020_am');
  await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  at('2026-10-19T22:00:00+09:00');
  await send(change(OWNER));
  await send(pick(OWNER, '1021_am'));
  assert.ok(!lastReply()[0].text.includes(ZOOM.WEBINAR_ZOOM_URL), '1021の前日20時前なのでZoomはまだ');
  await runWebinarReminders('morning', { now: new Date('2026-10-20T08:10:00+09:00') });
  assert.equal(pushes().length, 1, '変更前の回の当日朝リマインドは送らない');
  await runWebinarReminders('day_before', { now: new Date('2026-10-20T20:10:00+09:00') });
  assert.equal(pushes().length, 2);
  assert.match(pushes()[1].body.messages[0].text, /10\/21（水）10:00〜11:00/);
});

test('Zoom URL未設定ならリマインドを保留（送らず、送信済みにもしない）', async () => {
  await register(OWNER, '1020_am');
  testMode({ WEBINAR_ZOOM_URL: '' });
  const r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  assert.deepEqual(r.results, { held_missing_zoom: 1 });
  assert.equal(pushes().length, 0);
  assert.equal((await reg(OWNER)).day_before_sent_for, null);
});

test('ブロックした人には送らない', async () => {
  await register(OWNER, '1020_am');
  await send(ev('unfollow', OWNER));
  await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  assert.equal(pushes().length, 0);
});

test('送信失敗は送信済みにせず、次回に再送できる', async () => {
  await register(OWNER, '1020_am');
  calls = stubLine({ status: (c) => (c.url.endsWith('/push') ? 500 : 200) });
  let r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  assert.equal(r.results.failed, 1);
  assert.equal((await reg(OWNER)).day_before_sent_for, null);
  calls = stubLine();
  r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:40:00+09:00') });
  assert.equal(r.results.sent, 1);
});

// ---------- 本番の友だちへの安全装置 ----------

test('WEBINAR_ENABLED未設定: テスト用以外の人の「申込」は無視（返信もDB登録もしない）', async () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER, CRON_SECRET, ...ZOOM });
  await send(text(OTHER, '無料講座に申し込む'));
  await send(pick(OTHER, '1020_am'));
  await send(change(OTHER));
  assert.equal(calls.sends().length, 0);
  assert.equal(await reg(OTHER), undefined);

  // テスト用ユーザーは production モードでも試せる
  await register(OWNER, '1020_am');
  assert.match(lastReply()[0].text, /お申し込みが完了しました/);
});

test('WEBINAR_ENABLED未設定: リマインドもテスト用ユーザーだけ（DBに他の申込があっても送らない）', async () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER, CRON_SECRET, ...ZOOM });
  await register(OWNER, '1020_am');
  await db.query(`insert into parent_line_users (line_user_id) values ($1)`, [THIRD]);
  await db.query(`insert into parent_webinar_registrations (line_user_id, webinar_key, session_id) values ($1, $2, '1020_am')`, [THIRD, WEBINAR.key]);
  const r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  assert.equal(r.results.sent, 1);
  assert.equal(r.results.skipped_not_open, 1);
  assert.deepEqual(pushes().map((p) => p.body.to), [OWNER]);
  assert.equal((await reg(THIRD)).day_before_sent_for, null, '送っていない人は送信済みにしない');
});

test('WEBINAR_ENABLED=true かつ production: 申込者全員に送る', async () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', WEBINAR_ENABLED: 'true', CRON_SECRET, ...ZOOM });
  await register(OTHER, '1020_am');
  assert.match(lastReply()[0].text, /お申し込みが完了しました/);
  const r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  assert.equal(r.results.sent, 1);
});

test('testモード: WEBINAR_ENABLED=true でもテスト用以外には送らない（送信モードが優先）', async () => {
  testMode({ WEBINAR_ENABLED: 'true' });
  await register(OTHER, '1020_am');
  assert.ok((await reg(OTHER)), '申込自体は保存される');
  assert.equal(calls.sends().length, 0);
  const r = await runWebinarReminders('day_before', { now: new Date('2026-10-19T20:10:00+09:00') });
  assert.equal(r.results.skipped_not_test_user, 1);
  assert.equal(pushes().length, 0);
  assert.equal((await reg(OTHER)).day_before_sent_for, null);
});

// ---------- Cron エンドポイント ----------

const cronReq = (qs, auth = `Bearer ${CRON_SECRET}`) =>
  new Request(`https://example.test/api/cron/webinar-reminders${qs}`, { headers: auth ? { authorization: auth } : {} });

test('Cron: 認証なし・誤り・CRON_SECRET未設定は401、kind不正は400、now指定で実行できる', async () => {
  assert.equal((await cron(cronReq('?kind=day_before', null))).status, 401);
  assert.equal((await cron(cronReq('?kind=day_before', 'Bearer wrong'))).status, 401);
  assert.equal((await cron(cronReq('?kind=nope'))).status, 400);
  assert.equal((await cron(cronReq('?kind=day_before&now=garbage'))).status, 400);

  await register(OWNER, '1020_am');
  const res = await cron(cronReq(`?kind=day_before&now=${encodeURIComponent('2026-10-19T20:10:00+09:00')}`));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).results.sent, 1);

  testMode({ CRON_SECRET: '' });
  assert.equal((await cron(cronReq('?kind=day_before', 'Bearer '))).status, 401);
});

test('テストリセットで講座の申込も消える', async () => {
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OWNER, ...ZOOM });
  await register(OWNER, '1020_am');
  await send(text(OWNER, 'テストリセット'));
  assert.equal(await reg(OWNER), undefined);
});

// ---------- 新規友だちへの告知（挨拶に添える） ----------

const follow = (userId, isUnblocked) => ev('follow', userId, { follow: { isUnblocked } });

test('新規友だち: 期間中の新規追加だけ挨拶に告知を添える（ブロック解除・期間外・申込済みは挨拶のみ）', async () => {
  at('2026-10-19T14:05:00+09:00');
  await send(follow(OWNER, false));
  const msgs = lastReply();
  assert.equal(msgs.length, 3);
  assert.match(msgs[2].text, /^【明日開催・まだ間に合います】/);
  assert.match(msgs[2].text, /10\/20（火）10:15〜[\s\S]*10\/21（水）21:00〜22:00/);
  assert.match(msgs[2].text, /「申し込む」と送るだけ/);

  await send(follow(OWNER, true));
  assert.equal(lastReply().length, 2, 'ブロック解除は対象外');

  at('2026-10-19T14:00:00+09:00');
  await send(follow(OWNER, false));
  assert.equal(lastReply().length, 2, '14:01より前は対象外');

  at('2026-10-20T12:00:00+09:00');
  await send(follow(OWNER, false));
  const day = lastReply()[2].text;
  assert.match(day, /^【本日開催・まだ間に合います】/);
  assert.doesNotMatch(day, /10\/20（火）10:15/, '終わった回は出さない');
  assert.match(day, /10\/20（火）21:00〜22:00/);

  await register(OWNER, '1020_pm');
  await send(follow(OWNER, false));
  assert.equal(lastReply().length, 2, '申込済みは対象外');

});

test('新規友だち: 10/21は「本日最終日」、21:00以降は挨拶のみ', async () => {
  at('2026-10-21T12:00:00+09:00');
  await send(follow(OWNER, false));
  const last = lastReply()[2].text;
  assert.match(last, /^【本日最終日・まだ間に合います】/);
  assert.match(last, /10\/21（水）21:00〜22:00/);
  assert.doesNotMatch(last, /10\/21（水）10:00/);

  at('2026-10-21T21:00:00+09:00');
  await send(follow(OWNER, false));
  assert.equal(lastReply().length, 2);
});

test('旧ボタン（postback）の日時選択・日程変更も引き続き使える', async () => {
  await send(text(OWNER, '無料講座に申し込む'));
  await send(postback(OWNER, 'action=webinar_session&value=1021_am'));
  assert.equal((await reg(OWNER)).session_id, '1021_am');
  await send(postback(OWNER, 'action=webinar_change'));
  assert.deepEqual(sessionIds(lastReply()[0]), ['1020_am', '1020_pm', '1021_am', '1021_pm']);
});

// ---------- 次回の無料講座（申込の受付前） ----------

test('受付前: 「無料講座」などに「このあとご案内します」と返し、美穂先生に通知（申込は保存しない）', async () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER, CRON_SECRET, ...ZOOM });
  at('2026-11-29T12:00:00+09:00');
  await db.query('insert into parent_line_notify_targets (line_user_id) values ($1)', [THIRD]);
  for (const t of ['無料講座', '無料講座に申し込みたいです！', 'セミナー参加希望です', '無料講座に申し込む', '申し込む']) {
    calls = stubLine();
    await send(text(OTHER, t));
    assert.match(lastReply()[0].text, /12\/4（金）朝9:30〜の無料講座ですね。/, t);
    assert.match(lastReply()[0].text, /少々お待ちください/);
    assert.equal(lastReply().length, 1);
    assert.match(pushes()[0].body.messages[0].text, /無料講座（12\/4（金）朝9:30〜）の希望が届きました/);
  }
  assert.equal(await reg(OTHER), undefined);
  const { rows } = await db.query(`select count(*)::int n from parent_line_events where line_user_id = $1 and event_type = 'webinar_waitlist'`, [OTHER]);
  assert.equal(rows[0].n, 5);
});

test('受付前: 関係ないメッセージ・本講座・長文・断りには返さない', async () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER, CRON_SECRET, ...ZOOM });
  at('2026-11-29T12:00:00+09:00');
  for (const t of ['こんにちは', '本講座について知りたいです', '無料講座はキャンセルします', '無料講座に参加したいのですが、子どもが小さくて途中で抜けるかもしれません。それでも大丈夫でしょうか？']) {
    await send(text(OTHER, t));
  }
  assert.equal(replies().length, 0);
});

test('受付前の期間外（講座の終了後）は、受付前の返信をしない', async () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER, CRON_SECRET, ...ZOOM });
  at('2026-12-04T11:00:00+09:00');
  await send(text(OTHER, '無料講座'));
  assert.equal(replies().length, 0);
});

// ---------- 12月の講座（1回だけ・キャンセルポリシーに同意して申込） ----------

const dec = () => {
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', WEBINAR_ENABLED: 'true', CRON_SECRET, ...ZOOM });
  setWebinarForTest(WEBINAR_202612); at('2026-11-29T22:30:00+09:00'); };
const agree = (u) => text(u, '【無料講座】同意して申し込む');
const notifyTo = async () => db.query('insert into parent_line_notify_targets (line_user_id) values ($1)', [THIRD]);
const notices = () => pushes().filter((p) => p.body.to === THIRD).map((p) => p.body.messages[0].text);

test('12月: タップ → 確認カード（キャンセルポリシー＋2つのボタン）。まだ保存も通知もしない', async () => {
  dec(); await notifyTo();
  await send(text(OWNER, '無料講座に申し込む'));
  const [card] = lastReply();
  assert.equal(card.type, 'flex');
  const body = JSON.stringify(card.contents);
  assert.match(body, /12\/4（金）9:30〜10:30/);
  assert.match(body, /講座開始までに公式LINEへ「欠席します」と一言ご連絡ください/);
  assert.match(body, /次回以降の無料講座へのお申し込みをお受けできません/);
  assert.match(body, /落ち着いてからご連絡ください/);
  assert.deepEqual(card.contents.footer.contents.map((b) => b.action.text), ['【無料講座】同意して申し込む', '【無料講座】今回はやめておく']);
  assert.equal(await reg(OWNER), undefined);
  assert.equal(notices().length, 0);
});

test('12月: 「同意して申し込む」で申込完了（同意日時を保存）、みほ先生に通知。もう一度押しても二重にならない', async () => {
  dec(); await notifyTo();
  await db.query(`insert into parent_line_users (line_user_id, display_name) values ($1, 'さくら')`, [OWNER]);
  await send(text(OWNER, '無料講座'));
  await send(agree(OWNER));
  const r = await reg(OWNER);
  assert.equal(r.session_id, '1204_am');
  assert.equal(r.webinar_key, 'jisoryoku_jiatama_202612');
  assert.ok(r.consented_at);
  const [done] = lastReply();
  assert.match(done.text, /^お申し込みが完了しました😊/);
  assert.match(done.text, /Zoomのお名前を「名字（LINEの表示名）」にしていただけると助かります。\n例：山田（さくら）/);
  assert.match(done.text, /「欠席します」とだけ送ってください/);
  assert.equal(lastReply().length, 1, '日程変更ボタンは出さない');
  assert.equal(notices().length, 1);
  assert.match(notices()[0], /無料講座に申し込みました：12\/4（金）9:30〜10:30/);

  await send(agree(OWNER));
  assert.match(lastReply()[0].text, /すでにお申し込みいただいています/);
  await send(text(OWNER, '無料講座に申し込む'));
  assert.match(lastReply()[0].text, /すでにお申し込みいただいています/);
  assert.equal(notices().length, 1);
});

test('12月: 「今回はやめておく」は保存も通知もしない', async () => {
  dec(); await notifyTo();
  await send(text(OWNER, '無料講座に申し込む'));
  await send(text(OWNER, '【無料講座】今回はやめておく'));
  assert.match(lastReply()[0].text, /承知しました/);
  assert.equal(await reg(OWNER), undefined);
  assert.equal(notices().length, 0);
});

test('12月: 「欠席します」→ 欠席として記録・通知、リマインドは送らない。申し込み直すと戻る', async () => {
  dec(); await notifyTo();
  await send(agree(OWNER));
  await send(text(OWNER, '欠席します'));
  assert.match(lastReply()[0].text, /欠席として承りました/);
  assert.ok((await reg(OWNER)).cancelled_at);
  assert.match(notices().at(-1), /欠席の連絡がありました/);
  let r = await runWebinarReminders('day_before', { now: new Date('2026-12-03T20:05:00+09:00') });
  assert.equal(r.results.sent, undefined);

  await send(agree(OWNER));
  assert.match(lastReply()[0].text, /^お申し込みが完了しました/);
  assert.equal((await reg(OWNER)).cancelled_at, null);
  assert.match(notices().at(-1), /（欠席の連絡のあと）あらためて申し込みました/);
  r = await runWebinarReminders('day_before', { now: new Date('2026-12-03T20:05:00+09:00') });
  assert.equal(r.results.sent, 1);
});

test('12月: 申込していない人の「欠席します」「キャンセル」は通常のメッセージ（通知のみ）', async () => {
  dec();
  await send(text(OWNER, '欠席します'));
  assert.equal(replies().length, 0);
});

test('12月: リマインドは前日20時台と当日朝8時台。Zoom情報とLINEの名前を入れる', async () => {
  dec();
  await db.query(`insert into parent_line_users (line_user_id, display_name) values ($1, 'さくら')`, [OWNER]);
  await send(agree(OWNER));
  const t = reminderTimes(webinarSession('1204_am'));
  assert.equal(t.day_before.toISOString(), new Date('2026-12-03T20:00:00+09:00').toISOString());
  assert.equal(t.morning.toISOString(), new Date('2026-12-04T08:00:00+09:00').toISOString());
  await runWebinarReminders('day_before', { now: new Date('2026-12-03T20:05:00+09:00') });
  await runWebinarReminders('morning', { now: new Date('2026-12-04T08:05:00+09:00') });
  const [p1, p2] = pushes().map((p) => p.body.messages[0].text);
  assert.match(p1, /明日は無料講座の日です/);
  assert.match(p2, /本日、無料講座を開催します/);
  for (const m of [p1, p2]) {
    assert.ok(m.includes(ZOOM.WEBINAR_ZOOM_URL));
    assert.match(m, /例：山田（さくら）/);
  }
});

test('12月: 前日20時以降の申込は完了メッセージにZoom。開始後は受付終了', async () => {
  dec();
  at('2026-12-03T21:00:00+09:00');
  await send(agree(OWNER));
  assert.ok(lastReply()[0].text.includes(ZOOM.WEBINAR_ZOOM_URL));
  at('2026-12-04T09:31:00+09:00');
  await send(agree(OTHER));
  await send(text(OTHER, '無料講座に申し込む'));
  assert.equal(await reg(OTHER), undefined);
});

test('12月: 11/29 22時〜12/2の新しい友だちには、挨拶に案内（文章＋確認カード）を添える。期間外・ブロック解除は挨拶のみ', async () => {
  dec();
  const follow = (u, isUnblocked = false) => ev('follow', u, { follow: { isUnblocked } });
  const lastCount = () => lastReply().length;
  at('2026-11-29T21:59:00+09:00'); await send(follow(OWNER)); assert.equal(lastCount(), 2);
  await db.query('delete from parent_line_users');
  at('2026-11-30T10:00:00+09:00'); await send(follow(OWNER));
  assert.equal(lastCount(), 4);
  assert.match(lastReply()[2].text, /【参加無料】12\/4（金）9:30〜 オンライン講座のご案内/);
  assert.equal(lastReply()[3].type, 'flex');
  await db.query('delete from parent_line_users');
  at('2026-11-30T10:00:00+09:00'); await send(follow(OWNER, true)); assert.equal(lastCount(), 2);
  await db.query('delete from parent_line_users');
  at('2026-12-03T00:00:00+09:00'); await send(follow(OWNER)); assert.equal(lastCount(), 2);
});
