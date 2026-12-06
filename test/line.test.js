import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, stat } from 'node:fs/promises';
import {
  baseEnv, freshDb, stubLine, signedRequest, ev, postback, user, logs,
  OWNER, OTHER, ADMIN_TOKEN,
} from './helpers.js';
import { POST as webhook } from '../api/line/webhook.js';
import { GET as cta } from '../api/line/cta.js';
import { GET as adminUsers } from '../api/admin/line/users.js';
import { POST as adminApplied } from '../api/admin/line/diagnosis-applied.js';
import { sendMode, sendPermission } from '../api/_lib/config.js';
import { setManualFollowup } from '../api/_lib/users.js';
import { STAGES, SHEETS, SHEET_IMAGE_VERSION, GIFT_VIDEO } from '../api/_lib/messages.js';
const V = `?v=${SHEET_IMAGE_VERSION}`;
import * as line from '../api/_lib/line.js';

let db;
let calls;
beforeEach(async () => {
  baseEnv();
  db = await freshDb();
  calls = stubLine();
});

const send = (...events) => webhook(signedRequest({ destination: 'Uxxx', events }));
const testMode = (extra = {}) => baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OWNER, ...extra });
const THIRD_USER = 'U' + '9'.repeat(32);
const text = (userId, t) => ev('message', userId, { message: { type: 'text', id: '1', text: t } });
const stage = (userId, value, extra = '') => postback(userId, `action=stage&value=${value}${extra}`);
const count = (userId, n) => postback(userId, `action=check_count&value=${n}`);
const lastMessages = () => calls.sends().at(-1).body.messages;
/** 年代ボタンFlexからactionを取り出す */
const stageActions = (msg) => msg.contents.body.contents.filter((c) => c.type === 'box').map((b) => b.action);

async function fullFlow(userId, stageValue = 'elementary_lower', n = 6) {
  await send(ev('follow', userId));
  await send(stage(userId, stageValue));
  await send(count(userId, n));
}

// ---------- 署名検証 ----------

test('Webhook検証（events空・正しい署名）は200', async () => {
  assert.equal((await send()).status, 200);
});

test('不正署名は401で拒否され、DBに何も書かれない', async () => {
  assert.equal((await webhook(signedRequest({ events: [ev('follow', OWNER)] }, { secret: 'wrong' }))).status, 401);
  assert.equal((await webhook(signedRequest({ events: [ev('follow', OWNER)] }, { signature: '' }))).status, 401);
  assert.equal(await user(db, OWNER), undefined);
});

test('巨大なbodyは413', async () => {
  const req = new Request('https://example.test/api/line/webhook', {
    method: 'POST', headers: { 'x-line-signature': 'x' }, body: 'a'.repeat(300 * 1024),
  });
  assert.equal((await webhook(req)).status, 413);
});

// ---------- 友だち追加 → 挨拶 ----------

test('follow: 新しい挨拶＋5つの学年ボタン（reply）。旧「個別診断希望 30分」案内は含まない', async () => {
  testMode();
  await send(ev('follow', OWNER));
  const u = await user(db, OWNER);
  assert.ok(u.followed_at);
  assert.equal(u.display_name, 'テスト保護者');
  assert.equal(u.manual_followup_status, null, '友だち追加だけでは対応待ちにしない');

  const last = calls.sends().at(-1);
  assert.match(last.url, /\/message\/reply$/);
  const [greeting, stages] = last.body.messages;
  assert.match(greeting.text, /^はじめまして、みほ先生です♪/);
  assert.match(greeting.text, /＼わが子をみずから伸びる子にする／\n「親の習慣」チェックリスト/);
  assert.match(greeting.text, /みほ先生が直接確認します😊$/);
  for (const ng of ['個別診断希望', '30分', '1,000円']) assert.ok(!greeting.text.includes(ng), ng);

  const actions = stageActions(stages);
  assert.ok(actions.every((a) => a.type === 'message'), '本物のメッセージとして送られる');
  assert.deepEqual(actions.map((a) => a.text), [
    '【学年】幼稚園・保育園', '【学年】小学校低学年', '【学年】小学校中学年', '【学年】小学校高学年', '【学年】中学生以上',
  ]);
  const flexText = JSON.stringify(stages);
  for (const sub of ['（小1〜2）', '（小3〜4）', '（小5〜6）']) assert.ok(flexText.includes(sub), sub);
});

test('disabledモード: follow・年代・個数はDBに保存されるが一切送信しない', async () => {
  await fullFlow(OWNER);
  const u = await user(db, OWNER);
  assert.equal(u.education_stage, 'elementary_lower');
  assert.equal(u.parenting_check_count, 6);
  assert.equal(u.manual_followup_status, 'pending');
  assert.equal(calls.sends().length, 0);
});

test('unfollow: blocked_atを記録、再followで解除。回答済みの人の再追加では挨拶を送り直さない', async () => {
  testMode();
  await fullFlow(OWNER);
  await send(ev('unfollow', OWNER));
  assert.ok((await user(db, OWNER)).blocked_at);
  const n = calls.sends().length;
  await send(ev('follow', OWNER));
  assert.equal((await user(db, OWNER)).blocked_at, null);
  assert.equal(calls.sends().length, n);
});

// ---------- 年代 → シート出し分け ----------

test('present_1 / present_2 の出し分け（5区分すべて）: 画像＋案内＋0〜10個ボタン', async () => {
  testMode();
  const expected = {
    preschool: 'present_1', elementary_lower: 'present_1',
    elementary_middle: 'present_2', elementary_upper: 'present_2', junior_high_plus: 'present_2',
  };
  for (const [value, sheet] of Object.entries(expected)) {
    await send(stage(OWNER, value));
    const u = await user(db, OWNER);
    assert.equal(u.education_stage, value);
    assert.equal(u.parenting_check_sheet, sheet, value);
    assert.equal(u.parenting_check_sheet_source, 'stage_button');

    const [image, guide] = lastMessages();
    assert.deepEqual(image, {
      type: 'image',
      originalContentUrl: `https://example.test${SHEETS[sheet].path}${V}`,
      previewImageUrl: `https://example.test${SHEETS[sheet].previewPath}${V}`,
    });
    assert.match(guide.text, /^チェックリストに回答したら、\nチェックがついた個数をこのLINEに送ってください😊/);
    assert.match(guide.text, /🎥 特別動画「伸びる子」の親は、ここを見ている/);
    const items = guide.quickReply.items.map((i) => i.action);
    assert.equal(items.length, 11);
    assert.deepEqual(items.map((a) => a.label), ['0個', '1個', '2個', '3個', '4個', '5個', '6個', '7個', '8個', '9個', '10個']);
    assert.ok(items.every((a) => a.type === 'message'), '本物のメッセージとして送られる（チャットにルームができる）');
    assert.deepEqual(items.map((a) => a.text), Array.from({ length: 11 }, (_, n) => `【チェック数】${n}個`));
  }
});

test('シート画像: ファイルが存在し、LINEの上限内（原寸10MB・プレビュー1MB）', async () => {
  const { stat } = await import('node:fs/promises');
  for (const s of Object.values(SHEETS)) {
    await access(new URL(`..${s.path}`, import.meta.url));
    assert.ok((await stat(new URL(`..${s.path}`, import.meta.url))).size < 10 * 1024 * 1024, s.path);
    assert.ok((await stat(new URL(`..${s.previewPath}`, import.meta.url))).size < 1024 * 1024, s.previewPath);
  }
  assert.deepEqual(STAGES.map((s) => s.sheet), ['present_1', 'present_1', 'present_2', 'present_2', 'present_2']);
});

test('不正な年代・個数は保存しない', async () => {
  testMode();
  await send(ev('follow', OWNER));
  await send(stage(OWNER, 'grade_1'));
  await send(stage(OWNER, "preschool'; drop table x"));
  assert.equal((await user(db, OWNER)).education_stage, null);
  await send(stage(OWNER, 'preschool'));
  for (const bad of ['11', '-1', 'abc', '5.5', '']) await send(count(OWNER, bad));
  assert.equal((await user(db, OWNER)).parenting_check_count, null);
});

// ---------- チェック数 → お礼＋プレゼント動画＋個別診断の案内 → 返信でカード ----------

test('個数: 保存・pending・お礼→プレゼント動画→個別診断の案内の順（同じreply内）。「個別診断」の返信でカード', async () => {
  testMode();
  await fullFlow(OWNER, 'elementary_lower', 6);
  const u = await user(db, OWNER);
  assert.equal(u.education_stage, 'elementary_lower');
  assert.equal(u.parenting_check_sheet, 'present_1');
  assert.equal(u.parenting_check_count, 6);
  assert.ok(u.parenting_check_answered_at);
  assert.equal(u.manual_followup_status, 'pending');

  const last = calls.sends().at(-1);
  assert.match(last.url, /\/message\/reply$/);
  assert.equal(last.body.messages.length, 3, '学年回答済みなので年代の追加質問はなし');
  const [thanks, video, offer] = last.body.messages;
  assert.match(thanks.text, /^チェックありがとうございます😊/);
  assert.match(thanks.text, /2日以内に個別にメッセージをお送りします/);
  assert.match(thanks.text, /特別動画「伸びる子」の親は、ここを見ている をプレゼントします🎁/);
  assert.equal(video.type, 'video');
  assert.equal(video.originalContentUrl, `https://example.test${GIFT_VIDEO.path}?v=${GIFT_VIDEO.version}`);
  assert.equal(video.previewImageUrl, `https://example.test${GIFT_VIDEO.previewPath}?v=${GIFT_VIDEO.version}`);
  assert.match(offer.text, /個別診断（30分 1,000円）もあります/);
  assert.match(offer.text, /「個別診断」と送ってください/);

  await send(text(OWNER, '個別診断'));
  const [, card] = lastMessages();
  assert.equal(card.type, 'flex');
  const cardText = JSON.stringify(card.contents);
  for (const s of ['わが子の強み・伸ばし方 個別診断', '30分 1,000円', '今のお子さんについてお話を伺いながら、',
    '今どんな力が伸びているか', 'お子さんの強み・得意', '次に何を伸ばすとよいか', '今やること／まだ急がなくていいこと',
    'お子さんに合った親の関わり方', '今後6〜12か月の方向性', 'を一緒に整理します。']) {
    assert.ok(cardText.includes(s), s);
  }
  const button = card.contents.footer.contents[0].action;
  assert.equal(button.label, '個別診断を申し込む');
  assert.equal(button.uri, `https://example.test/api/line/cta?t=${u.cta_token}`);
  const all = JSON.stringify([...last.body.messages, ...lastMessages()]);
  for (const ng of ['個別分析', 'お悩み相談', OWNER]) assert.ok(!all.includes(ng), `含まない: ${ng}`);
});

test('2回目の回答（きょうだいの分）: 自動返信なし。1回目の学年・個数は残し、記録だけする。対応状況は変えない', async () => {
  testMode();
  await fullFlow(OWNER, 'elementary_upper', 3);
  const before = await user(db, OWNER);
  await setManualFollowup(before.id, 'completed');
  await send(stage(OWNER, 'junior_high_plus'));
  assert.equal(lastMessages()[0].type, 'image', '別の学年のシートは届く');
  const n = calls.sends().length;
  await send(count(OWNER, 8));
  assert.equal(calls.sends().length, n, '自動では何も返さない');
  const after = await user(db, OWNER);
  assert.equal(after.parenting_check_count, 3, '1回目の個数を残す');
  assert.equal(after.education_stage, 'elementary_upper', '1回目の学年を残す');
  const { rows } = await db.query(`select detail from parent_line_events where line_user_id = $1 and event_type = 'check_count_again'`, [OWNER]);
  assert.deepEqual(rows.map((r) => r.detail), [{ count: 8, stage: 'junior_high_plus' }]);
  assert.equal(after.parenting_check_answered_at.getTime(), before.parenting_check_answered_at.getTime());
  assert.equal(after.manual_followup_status, 'completed');
  assert.equal((await logs(db, OWNER)).length, 1);
});

test('シート未取得で個数ボタンが押されたら保存せず年代ボタンを出す', async () => {
  testMode();
  await send(ev('follow', OWNER));
  await send(count(OWNER, 4));
  assert.equal((await user(db, OWNER)).parenting_check_count, null);
  assert.equal(lastMessages()[0].altText, 'お子さんの学年を選んでください');
});

test('申込URL未設定・申込済みの人には個別診断を案内しない（お礼と動画のみ）', async () => {
  testMode({ PARENT_DIAGNOSIS_URL: '' });
  await fullFlow(OWNER);
  assert.deepEqual(lastMessages().map((m) => m.type), ['text', 'video'], '案内もカードも出さない');

  testMode();
  await send(ev('follow', OTHER));
  await db.query('update parent_line_users set diagnosis_applied_at = now() where line_user_id = $1', [OTHER]);
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OTHER });
  await send(stage(OTHER, 'preschool'));
  await send(count(OTHER, 2));
  assert.deepEqual(lastMessages().map((m) => m.type), ['text', 'video'], '案内もカードも出さない');
});

test('個数回答後は自由入力にも自動返信しない（美穂先生の手動コメントを邪魔しない）', async () => {
  testMode();
  await fullFlow(OWNER);
  const n = calls.sends().length;
  await send(text(OWNER, '6個でした。朝の準備が気になっています'));
  await send(text(OWNER, '1'));
  await send(ev('message', OWNER, { message: { type: 'image', id: '2' } }));
  assert.equal(calls.sends().length, n);
});

// ---------- 旧導線（①/②）互換 ----------

test('旧入力 ①/1/１ → present_1、②/2/２ → present_2（シート未取得の人のみ）', async () => {
  const cases = [['①', 'present_1'], ['1', 'present_1'], ['１', 'present_1'], ['②', 'present_2'], ['2', 'present_2'], ['２', 'present_2']];
  for (const [input, sheet] of cases) {
    baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OWNER });
    await db.query('delete from parent_line_users');
    await send(text(OWNER, input));
    const u = await user(db, OWNER);
    assert.equal(u.parenting_check_sheet, sheet, input);
    assert.equal(u.parenting_check_sheet_source, 'legacy_text');
    assert.equal(u.education_stage, null);
    const [image, guide] = lastMessages();
    assert.equal(image.originalContentUrl, `https://example.test${SHEETS[sheet].path}${V}`);
    assert.equal(guide.quickReply.items.length, 11);
  }
});

test('旧入力の人: 個数回答後のカードの後に、任意で学年ボタン（シートは再送しない）', async () => {
  testMode();
  await send(text(OWNER, '②'));
  await send(count(OWNER, 5));
  const msgs = lastMessages();
  assert.equal(msgs.length, 4);
  assert.equal(msgs[1].type, 'video');
  assert.equal(msgs[3].altText, 'よろしければ、お子さんの学年も教えてください（任意）');
  const a = stageActions(msgs[3]);
  assert.equal(a[3].text, '【学年】小学校高学年');

  await send(text(OWNER, a[3].text));
  const u = await user(db, OWNER);
  assert.equal(u.education_stage, 'elementary_upper');
  assert.equal(u.parenting_check_sheet, 'present_2');
  assert.equal(u.parenting_check_sheet_source, 'legacy_text');
  assert.match(lastMessages()[0].text, /学年を登録しました/);
  assert.equal(lastMessages().length, 1);
});

test('旧入力: シート取得済みの人の「1」「2」でシートは変わらない（未回答なら個数、回答済みなら何も返さない）', async () => {
  testMode();
  await send(ev('follow', OWNER));
  await send(stage(OWNER, 'elementary_middle'));
  await send(text(OWNER, '1'));
  assert.equal((await user(db, OWNER)).parenting_check_sheet, 'present_2');
  assert.equal((await user(db, OWNER)).parenting_check_count, 1);
  const n = calls.sends().length;
  await send(text(OWNER, '2'));
  assert.equal(calls.sends().length, n);
  assert.equal((await user(db, OWNER)).parenting_check_sheet, 'present_2');
  assert.equal((await user(db, OWNER)).parenting_check_count, 1);
});

// ---------- 開発用トリガー ----------

test('「テスト開始」: テスト用ユーザーには挨拶＋学年ボタン。他人には無反応。productionでもテスト用ユーザーだけ使える', async () => {
  testMode();
  await send(text(OWNER, 'テスト開始'));
  assert.match(lastMessages()[0].text, /^はじめまして、みほ先生です♪/);
  const n = calls.sends().length;
  await send(text(OTHER, 'テスト開始'));
  assert.equal(calls.sends().length, n);

  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true', LINE_TEST_USER_IDS: OWNER });
  await send(text(OTHER, 'テスト開始'));
  await send(text(OTHER, 'テストリセット'));
  await send(text(OTHER, 'テスト登録 x'));
  await send(text(OTHER, 'テスト解除'));
  assert.equal(calls.sends().filter((c) => c.url.endsWith('/reply')).length, n, 'productionでは他人には無反応');
  await send(text(OWNER, 'テストリセット'));
  assert.match(lastMessages()[0].text, /リセットしました/);
  await send(text(OWNER, 'テスト開始'));
  assert.match(lastMessages()[0].text, /^はじめまして、みほ先生です♪/);
});

test('「テストリセット」: テスト用ユーザーを友だち追加直後の状態に戻せる', async () => {
  testMode();
  await fullFlow(OWNER);
  await send(text(OWNER, 'テストリセット'));
  assert.match(lastMessages()[0].text, /リセットしました/);
  const u = await user(db, OWNER);
  for (const k of ['education_stage', 'parenting_check_sheet', 'parenting_check_count', 'parenting_check_answered_at', 'manual_followup_status', 'diagnosis_cta_clicked_at', 'diagnosis_applied_at']) {
    assert.equal(u[k], null, k);
  }
  assert.equal((await logs(db, OWNER)).length, 0);
  await send(text(OWNER, 'テスト開始'));
  await send(stage(OWNER, 'preschool'));
  await send(count(OWNER, 1));
  assert.match(lastMessages()[2].text, /個別診断/, 'リセット後は案内をもう一度確認できる');
});

const CODE = 'test-register-code-1234567890';
const registered = async (userId) =>
  (await db.query('select 1 from parent_line_test_users where line_user_id = $1', [userId])).rows.length > 0;

test('テスト登録: 正しい合言葉で登録。合言葉違い・未設定・短すぎは無反応', async () => {
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_REGISTER_CODE: CODE });
  await send(text(OWNER, `テスト登録 ${CODE}`));
  assert.ok(await registered(OWNER));
  assert.match(lastMessages()[0].text, /テスト用アカウントとして登録しました/);
  const n = calls.sends().length;
  await send(text(OTHER, 'テスト登録 wrong-code'));
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_REGISTER_CODE: 'short' });
  await send(text(OTHER, 'テスト登録 short'));
  assert.equal(await registered(OTHER), false);
  assert.equal(calls.sends().length, n);
});

test('テスト解除: 解除の返信後、以降は送らない', async () => {
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_REGISTER_CODE: CODE });
  await send(text(OWNER, `テスト登録 ${CODE}`));
  await send(text(OWNER, 'テスト解除'));
  assert.match(lastMessages()[0].text, /解除しました/);
  assert.equal(await registered(OWNER), false);
  const n = calls.sends().length;
  await send(text(OWNER, 'テスト開始'));
  assert.equal(calls.sends().length, n);
});

// ---------- 送信の安全制御 ----------

test('送信モード判定', async () => {
  baseEnv({ LINE_SEND_MODE: '' });
  assert.equal(sendMode(), 'disabled');
  baseEnv({ LINE_SEND_MODE: 'typo' });
  assert.equal(sendMode(), 'disabled');
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'false' });
  assert.equal(sendMode(), 'disabled', 'productionはLINE_SEND_ENABLED=trueも必要');
  baseEnv({ LINE_SEND_MODE: 'production', LINE_SEND_ENABLED: 'true' });
  assert.equal(sendMode(), 'production');
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: `${OWNER}, invalid` });
  assert.deepEqual(await sendPermission(OWNER), { ok: true });
  assert.deepEqual(await sendPermission(OTHER), { ok: false, reason: 'skipped_not_test_user' });
});

test('testモード: テスト対象外には follow返信・シート・個数お礼・カード・旧入力を含め一切送らず、止めた記録を残す', async () => {
  testMode();
  await fullFlow(OTHER);
  await send(text('U' + '3'.repeat(32), '①'));
  assert.equal(calls.sends().length, 0);
  assert.equal((await user(db, OTHER)).manual_followup_status, 'pending', 'DB保存はされる');
  const { rows } = await db.query(
    `select detail->>'message' m from parent_line_events where event_type = 'send_blocked' order by id`);
  assert.deepEqual(rows.map((r) => r.m), ['greeting', 'sheet:present_1', 'check:complete', 'sheet:present_1']);
  const sent = await db.query(`select count(*)::int n from parent_line_events where event_type = 'message_sent'`);
  assert.equal(sent.rows[0].n, 0);
});

test('チェックリスト導線の送信はreplyのみ（broadcast/multicastの関数は存在しない。pushは無料講座リマインド専用）', async () => {
  assert.deepEqual(Object.keys(line).sort(), ['getDisplayName', 'pushMessage', 'replyMessage', 'verifySignature']);
  testMode();
  await fullFlow(OWNER);
  await send(text(OWNER, 'テスト開始'));
  for (const c of calls.sends()) assert.match(c.url, /\/message\/reply$/);
  const { rows } = await db.query(
    `select detail->>'message' m from parent_line_events where event_type = 'message_sent' order by id`);
  assert.deepEqual(rows.map((r) => r.m), ['greeting', 'sheet:present_1', 'check:complete', 'greeting']);
});

// ---------- CTAクリック ----------

test('CTAクリック: 初回日時を記録して申込URLへ302。URLにuserIdなし。クリックで自動送信しない', async () => {
  await fullFlow(OWNER);
  const u = await user(db, OWNER);
  let res = await cta(new Request(`https://example.test/api/line/cta?t=${u.cta_token}`));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://forms.example.test/diagnosis');
  const clicked = (await user(db, OWNER)).diagnosis_cta_clicked_at;
  assert.ok(clicked);
  await cta(new Request(`https://example.test/api/line/cta?t=${u.cta_token}`));
  assert.equal((await user(db, OWNER)).diagnosis_cta_clicked_at.getTime(), clicked.getTime(), '初回クリック日時を保持');
  res = await cta(new Request('https://example.test/api/line/cta?t=not-a-token'));
  assert.equal(res.status, 302);
  assert.equal(calls.sends().length, 0);
});

// ---------- 美穂先生の対応待ち ----------

test('対応待ち一覧ビュー: 個数回答済み・pendingのみ、新しい順。対応済みにすると外れる', async () => {
  await fullFlow(OWNER, 'preschool', 2);
  await fullFlow(OTHER, 'junior_high_plus', 9);
  await send(ev('follow', 'U' + '2'.repeat(32)));
  await send(stage('U' + '2'.repeat(32), 'elementary_lower')); // シートだけ → 一覧に出ない
  let { rows } = await db.query('select * from parent_line_pending_followups');
  assert.equal(rows.length, 2);
  assert.ok(rows[0].parenting_check_answered_at >= rows[1].parenting_check_answered_at);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'diagnosis_applied_at', 'diagnosis_cta_clicked_at', 'display_name', 'education_stage', 'id',
    'manual_followup_status', 'parenting_check_answered_at', 'parenting_check_count',
    'parenting_check_sheet', 'parenting_check_sheet_source',
  ]);
  const owner = await user(db, OWNER);
  await setManualFollowup(owner.id, 'completed');
  assert.ok((await user(db, OWNER)).manual_followup_completed_at);
  ({ rows } = await db.query('select * from parent_line_pending_followups'));
  assert.equal(rows.length, 1);
  await assert.rejects(setManualFollowup(owner.id, 'done'));
});

// ---------- 管理API ----------

const adminReq = (path, init = {}, token = ADMIN_TOKEN) =>
  new Request(`https://example.test${path}`, { ...init, headers: { ...(init.headers || {}), ...(token ? { authorization: `Bearer ${token}` } : {}) } });

test('管理API: 認証なしは401', async () => {
  assert.equal((await adminUsers(adminReq('/api/admin/line/users', {}, null))).status, 401);
  assert.equal((await adminApplied(adminReq('/api/admin/line/diagnosis-applied', { method: 'POST', body: '{}' }, 'x'))).status, 401);
});

test('管理API: 年代・シート・個数・対応状況で抽出、申込済み登録で除外', async () => {
  await fullFlow(OWNER, 'elementary_lower', 7);
  await fullFlow(OTHER, 'elementary_upper', 2);

  const q = '/api/admin/line/users?education_stage=preschool,elementary_lower&count_min=5&diagnosis_applied=false';
  let body = await (await adminUsers(adminReq(q))).json();
  assert.equal(body.count, 1);
  assert.equal(body.users[0].line_user_id, undefined, 'userIdは返さない');
  assert.equal(body.users[0].parenting_check_count, 7);

  body = await (await adminUsers(adminReq('/api/admin/line/users?parenting_check_sheet=present_2&manual_followup_status=pending'))).json();
  assert.equal(body.count, 1);
  body = await (await adminUsers(adminReq('/api/admin/line/users?count_max=3'))).json();
  assert.equal(body.count, 1);

  body = await (await adminUsers(adminReq(q))).json();
  const res = await adminApplied(adminReq('/api/admin/line/diagnosis-applied', {
    method: 'POST', body: JSON.stringify({ id: body.users[0].id }),
  }));
  assert.equal(res.status, 200);
  assert.equal((await (await adminUsers(adminReq(q))).json()).count, 0);

  for (const bad of ['education_stage=grade_1', 'count_min=11', 'parenting_check_sheet=present_3', 'manual_followup_status=bad']) {
    assert.equal((await adminUsers(adminReq(`/api/admin/line/users?${bad}`))).status, 400, bad);
  }
});

test('Previewでは画像・CTAリンクにブランチ自身のURLを使う（PUBLIC_BASE_URLが本番URLでも）', async () => {
  testMode({
    PUBLIC_BASE_URL: 'https://parents-school.vercel.app',
    VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'parents-school-git-feature-x.vercel.app',
  });
  await send(ev('follow', OWNER));
  await send(stage(OWNER, 'preschool'));
  assert.equal(lastMessages()[0].originalContentUrl,
    `https://parents-school-git-feature-x.vercel.app/images/parent-check/present-1.png${V}`);
  await send(count(OWNER, 3));
  const u = await user(db, OWNER);
  assert.match(lastMessages()[1].originalContentUrl, /^https:\/\/parents-school-git-feature-x\.vercel\.app\/videos\//);
  await send(text(OWNER, '個別診断'));
  assert.equal(lastMessages()[1].contents.footer.contents[0].action.uri,
    `https://parents-school-git-feature-x.vercel.app/api/line/cta?t=${u.cta_token}`);

  // production では Vercel の本番ドメインを使う（PUBLIC_BASE_URL が未設定・誤っていても）
  for (const pub of ['', 'https://wrong.example.com']) {
    testMode({ PUBLIC_BASE_URL: pub, VERCEL_ENV: 'production', VERCEL_BRANCH_URL: 'x.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'parents-school.vercel.app' });
    await send(stage(OWNER, 'junior_high_plus'));
    assert.equal(lastMessages()[0].originalContentUrl, `https://parents-school.vercel.app/images/parent-check/present-2.png${V}`);
  }
  // Vercel 以外では PUBLIC_BASE_URL（スキーム省略・末尾スラッシュも補正）
  testMode({ PUBLIC_BASE_URL: 'parents-school.vercel.app/' });
  await send(stage(OWNER, 'preschool'));
  assert.equal(lastMessages()[0].originalContentUrl, `https://parents-school.vercel.app/images/parent-check/present-1.png${V}`);
});

// ---------- 個別分析の「申し込みました」報告 ----------

test('個別診断カード: ボタンの下に「お支払い完了後に申し込みましたと送って」の案内', async () => {
  testMode();
  await fullFlow(OWNER);
  await send(text(OWNER, '個別診断'));
  const footer = lastMessages()[1].contents.footer.contents;
  assert.equal(footer[0].action.label, '個別診断を申し込む');
  assert.equal(footer[1].text, 'お支払いが完了したら、このLINEで「申し込みました」とお送りください😊');
  assert.equal(footer[2].text, '確認後、候補日程を送らせていただきます。');
});

test('「申し込みました」報告: 申込済みとして記録し、自動返信はしない（表記ゆれも可）', async () => {
  testMode();
  await fullFlow(OWNER);
  const n = calls.sends().length;
  await send(text(OWNER, '申し込みました！よろしくお願いします'));
  const u = await user(db, OWNER);
  assert.ok(u.diagnosis_applied_at);
  assert.equal(calls.sends().length, n, '返信は美穂先生が個別に行う');
  const first = u.diagnosis_applied_at.getTime();
  await send(text(OWNER, '申込みました。'));
  assert.equal((await user(db, OWNER)).diagnosis_applied_at.getTime(), first, '最初の報告日時を保持');

  for (const t of ['申込完了です', 'お支払いしました', '申し込み しました']) {
    await db.query('update parent_line_users set diagnosis_applied_at = null where line_user_id = $1', [OWNER]);
    await send(text(OWNER, t));
    assert.ok((await user(db, OWNER)).diagnosis_applied_at, t);
  }
  // 関係ない文や無料講座の「申込」は対象外
  await db.query('update parent_line_users set diagnosis_applied_at = null where line_user_id = $1', [OWNER]);
  for (const t of ['申し込みたいです', '申込', 'もう申し込んだかな？']) await send(text(OWNER, t));
  assert.equal((await user(db, OWNER)).diagnosis_applied_at, null);
});

test('「申し込みました」報告: DBにいない既存の友だちでも記録される', async () => {
  await send(text(THIRD_USER, '申し込みました'));
  assert.ok((await user(db, THIRD_USER)).diagnosis_applied_at);
  assert.equal(calls.sends().length, 0);
});

test('チェック数のメッセージ: ボタンの「【チェック数】n個」で記録・完了、手入力「n個」はシート受取済みの人だけ', async () => {
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: OWNER });
  const db = await freshDb();
  const calls = stubLine();
  const send = (...events) => webhook(signedRequest({ destination: 'Uxxx', events }));
  const say = (userId, t) => ev('message', userId, { message: { type: 'text', id: '1', text: t } });
  const lastReply = () => calls.sends().filter((c) => c.url.endsWith('/reply')).at(-1).body.messages;

  await send(say(OWNER, '３個'));
  assert.equal((await user(db, OWNER))?.parenting_check_count ?? null, null, 'シート未受取の手入力は無視');

  await send(postback(OWNER, 'action=stage&value=elementary_lower'));
  await send(say(OWNER, '【チェック数】7個'));
  assert.equal((await user(db, OWNER)).parenting_check_count, 7);
  assert.ok(lastReply().length >= 2, 'お礼＋動画');

  await send(say(OWNER, '８個でした'));
  await send(postback(OWNER, 'action=check_count&value=5'));
  assert.equal((await user(db, OWNER)).parenting_check_count, 7, '2回目以降は上書きしない');
  const { rows } = await db.query(`select detail->>'count' as c from parent_line_events where line_user_id = $1 and event_type = 'check_count_again' order by id`, [OWNER]);
  assert.deepEqual(rows.map((r) => r.c), ['8', '5'], '手入力「８個でした」も旧ボタン（postback）も2回目の回答として記録');
});

test('相手が押すボタンはすべて message アクション（postback を使わない＝必ずチャットにルームができる）', async () => {
  const src = await readFile(new URL('../api/_lib/messages.js', import.meta.url), 'utf8');
  assert.ok(!/type:\s*'postback'/.test(src), 'messages.js に postback ボタンを作らない');
});

test('学年ボタンのメッセージ: 「【学年】…」でシート送信、旧入力の人は学年だけ登録', async () => {
  baseEnv({ LINE_SEND_MODE: 'test', LINE_TEST_USER_IDS: `${OWNER},${OTHER}` });
  const db = await freshDb();
  const calls = stubLine();
  const send = (...events) => webhook(signedRequest({ destination: 'Uxxx', events }));
  const say = (userId, t) => ev('message', userId, { message: { type: 'text', id: '1', text: t } });
  const lastReply = () => calls.sends().filter((c) => c.url.endsWith('/reply')).at(-1).body.messages;

  await send(say(OWNER, '【学年】小学校中学年'));
  const u = await user(db, OWNER);
  assert.equal(u.education_stage, 'elementary_middle');
  assert.equal(u.parenting_check_sheet, 'present_2');
  assert.equal(lastReply()[0].type, 'image');

  await send(say(OTHER, '①'));
  await send(say(OTHER, '【学年】幼稚園・保育園'));
  assert.equal((await user(db, OTHER)).education_stage, 'preschool');
  assert.equal(lastReply()[0].text, 'ありがとうございます😊 学年を登録しました。');
});

test('プレゼント動画: ファイルがあり、LINEの上限（動画200MB・プレビュー1MB）に収まっている', async () => {
  const size = async (p) => (await stat(new URL(`..${p}`, import.meta.url))).size;
  assert.ok(await size(GIFT_VIDEO.path) < 200 * 1024 * 1024);
  assert.ok(await size(GIFT_VIDEO.previewPath) < 1024 * 1024);
  assert.ok(await size(GIFT_VIDEO.path) < 100 * 1024 * 1024, 'GitHubの上限（100MB）にも収める');
});

test('数字だけの入力: シート受取済み・未回答なら個数として動画まで届く。回答済みの人の番号の返事では上書きしない', async () => {
  testMode();
  await send(text(OWNER, '5'));
  assert.equal((await user(db, OWNER))?.parenting_check_count ?? null, null, 'シート未受取なら個数にしない');

  await send(stage(OWNER, 'preschool'));
  await send(text(OWNER, '５'));
  assert.equal((await user(db, OWNER)).parenting_check_count, 5);
  assert.equal(lastMessages()[1].type, 'video');

  await send(text(OWNER, '3'));
  assert.equal((await user(db, OWNER)).parenting_check_count, 5, '回答済みの人の「3」は気になる番号などの返事かもしれない');
  await send(text(OWNER, '3個'));
  assert.equal((await user(db, OWNER)).parenting_check_count, 5, '「3個」は2回目の回答として記録だけ（上書きしない）');
  const { rows } = await db.query(`select count(*)::int as n from parent_line_events where line_user_id = $1 and event_type = 'check_count_again'`, [OWNER]);
  assert.equal(rows[0].n, 1);
});
