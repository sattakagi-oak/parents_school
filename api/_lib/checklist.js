// 「親の習慣」チェックリスト導線。すべて reply（ユーザーの操作への返信）で、push は使わない。
//
//   follow / テスト開始 → 挨拶＋年代ボタン
//   年代タップ（postback action=stage）→ 年代・シートを保存 → シート画像＋案内＋0〜10個ボタン
//   旧入力「①/②/1/2」（シート未取得の人のみ）→ シートだけ保存 → 同じくシート画像＋案内＋0〜10個ボタン
//   個数タップ（postback action=check_count）→ 個数・回答日時・pending を保存
//       初回: お礼＋プレゼント動画＋個別診断の案内（旧入力の人には任意で年代ボタンも）
//       2回目以降（きょうだいの分・数え直し）: 自動では返信せず、1回目の回答は残したまま美穂先生に通知
//   以降の自動送信なし（美穂先生が手動コメント）
//
// DB保存は postback data（正規化された値）を正とし、displayText は表示用のみでパースしない。

import {
  STAGES, CHECK_COUNT_MAX, STAGE_SUPPLEMENT_THANKS,
  stageByValue, stageLabel, greetingMessages, sheetMessages, checkCompleteMessages, stageMessage,
} from './messages.js';
import { notifyAdmins } from './notify.js';
import { getUser, setStageAndSheet, setStageOnly, setLegacySheet, setCheckCount, recordEvent } from './users.js';
import { replyOnce, replyUntracked } from './delivery.js';
import { getDb } from './db.js';
import { diagnosisUrl, publicBaseUrl, isNewFlowUser } from './config.js';
import { lessonFlowFor, isLessonUser, markLessonAnswer, scheduleLessonOffer } from './lesson.js';
import { GREETING_LESSON, SHEET_GUIDE_LESSON, CHECK_THANKS_LESSON } from './lesson-messages.js';
import { giftVideoMessage } from './messages.js';

export const COMPLETION_CAMPAIGN = 'check:complete';

export function parsePostback(data) {
  if (typeof data !== 'string' || data.length > 300) return null;
  const p = new URLSearchParams(data);
  return { action: p.get('action'), value: p.get('value'), supplement: p.get('supplement') === '1' };
}

/** CTAリンク（クリック計測用リダイレクト）。申込URL・公開URLが未設定、または申込済みなら null。 */
export function ctaUrlFor(user) {
  const base = publicBaseUrl();
  if (!base || !/^https:\/\//.test(diagnosisUrl()) || user.diagnosis_applied_at) return null;
  return `${base}/api/line/cta?t=${user.cta_token}`;
}

export async function sendGreeting(lineUserId, replyToken, extra = []) {
  const opts = (await lessonFlowFor(lineUserId)) ? { text: GREETING_LESSON } : {};
  return replyUntracked(lineUserId, replyToken, greetingMessages(extra, opts), extra.length ? 'greeting:webinar' : 'greeting');
}

async function replySheet(lineUserId, replyToken, sheet) {
  const opts = { baseUrl: publicBaseUrl(), ...((await isLessonUser(lineUserId)) ? { guide: SHEET_GUIDE_LESSON } : {}) };
  return replyUntracked(lineUserId, replyToken, sheetMessages(sheet, opts), `sheet:${sheet}`);
}

/** 年代ボタン */
export async function handleStage(lineUserId, replyToken, value, { supplement = false } = {}) {
  const stage = stageByValue(value);
  if (!stage) return 'invalid_stage';

  if (supplement) {
    const user = await setStageOnly(lineUserId, stage.value);
    if (!user) return 'invalid_stage';
    await recordEvent(lineUserId, 'stage_supplement', { stage: stage.value });
    await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: STAGE_SUPPLEMENT_THANKS }], 'stage:supplement');
    return 'stage_supplement';
  }

  // 回答済みの人の選び直し（きょうだいの分など）は、1回目の回答を残すため保存せず、シートだけ送る
  const answered = (await getUser(lineUserId))?.parenting_check_answered_at;
  if (!answered) await setStageAndSheet(lineUserId, stage.value, stage.sheet);
  await recordEvent(lineUserId, 'sheet_sent', { stage: stage.value, sheet: stage.sheet, source: 'stage_button', ...(answered ? { after_answer: true } : {}) });
  await replySheet(lineUserId, replyToken, stage.sheet);
  return `sheet:${stage.sheet}`;
}

/** 旧入力「①/②/1/2」。シート未取得の人だけ処理（取得済みなら null を返し、何もしない） */
export async function handleLegacySheet(lineUserId, replyToken, sheet) {
  const user = await setLegacySheet(lineUserId, sheet);
  if (!user) return null;
  await recordEvent(lineUserId, 'sheet_sent', { sheet, source: 'legacy_text' });
  await replySheet(lineUserId, replyToken, sheet);
  return `legacy_sheet:${sheet}`;
}

/** 個数ボタン */
export async function handleCheckCount(lineUserId, replyToken, value) {
  if (!/^\d{1,2}$/.test(value || '') || Number(value) > CHECK_COUNT_MAX) return 'invalid_count';
  const count = Number(value);

  const before = await getUser(lineUserId);
  if (before?.parenting_check_answered_at) return handleCountAgain(before, count);

  const user = await setCheckCount(lineUserId, count);
  if (!user) {
    // シート未取得（古いボタン等）→ 年代ボタンから
    await replyUntracked(lineUserId, replyToken, [stageMessage()], 'stage:reask');
    return 'no_sheet:asked_stage';
  }
  await recordEvent(lineUserId, 'check_count', { count });
  if (await lessonFlowFor(lineUserId)) return completeLessonFlow(user, replyToken, count);

  const offerConsult = Boolean(ctaUrlFor(user));
  const status = await replyOnce(
    lineUserId, replyToken,
    checkCompleteMessages({ offerConsult, askStage: !user.education_stage, baseUrl: publicBaseUrl(), showSample: isNewFlowUser(user) }),
    COMPLETION_CAMPAIGN);
  if (offerConsult && status === 'sent') await recordEvent(lineUserId, 'consult_offer');
  const stage = user.education_stage ? stageLabel(user.education_stage) : '年代未回答';
  await notifyAdmins(lineUserId, 'check_count', `チェック数を回答しました：${count}個（${stage}）`);
  return `completed:${status}`;
}

/**
 * 個別レッスンの導線: すぐにお礼＋動画、約4分後に個数に合わせたメッセージ（lesson.js）。
 * 申込済み・申込URL未設定の人には、あとのメッセージは送らない。
 */
async function completeLessonFlow(user, replyToken, count) {
  const lineUserId = user.line_user_id;
  await markLessonAnswer(lineUserId);
  const baseUrl = publicBaseUrl();
  const messages = [{ type: 'text', text: baseUrl ? CHECK_THANKS_LESSON : CHECK_THANKS_LESSON.split('\n\nお礼に')[0] }];
  if (baseUrl) messages.push(giftVideoMessage(baseUrl));
  if (!user.education_stage) messages.push(stageMessage({ supplement: true }));
  const status = await replyOnce(lineUserId, replyToken, messages, COMPLETION_CAMPAIGN);
  const offer = status === 'sent' && Boolean(ctaUrlFor(user));
  if (offer) await scheduleLessonOffer(lineUserId);
  const stage = user.education_stage ? stageLabel(user.education_stage) : '年代未回答';
  await notifyAdmins(lineUserId, 'check_count',
    `チェック数を回答しました：${count}個（${stage}）${offer ? '\n約4分後に、個数に合わせた個別レッスンの案内を自動で送ります。返信は不要です。' : ''}`);
  return `completed:${status}${offer ? ':lesson_scheduled' : ''}`;
}

/**
 * 回答済みの人がもう一度個数を送ったとき。1回目の回答（個数・学年）は上書きせず、自動の返信もしない。
 * 今回の学年は、回答後に選び直した学年（なければ1回目と同じ）として美穂先生に通知する。
 */
async function handleCountAgain(user, count) {
  const { rows } = await getDb().query(
    `select detail->>'stage' as stage from parent_line_events
      where line_user_id = $1 and event_type = 'sheet_sent' and created_at > $2
      order by created_at desc limit 1`,
    [user.line_user_id, user.parenting_check_answered_at],
  );
  const stageNow = rows[0]?.stage || user.education_stage;
  await recordEvent(user.line_user_id, 'check_count_again', { count, stage: stageNow });
  const label = (s) => (s ? stageLabel(s) : '学年未回答');
  await notifyAdmins(user.line_user_id, 'check_count_again',
    `2回目の回答がありました：${label(stageNow)} ${count}個（前回：${label(user.education_stage)} ${user.parenting_check_count}個）\nきょうだいの分かもしれません。自動では返信していません。`);
  return 'count_again';
}

export { STAGES };
