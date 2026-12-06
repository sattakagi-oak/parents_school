// 個別レッスンの導線（チェック数への自動返信）。
//
// 対象: 全員（LESSON_FLOW_ENABLED=test ならテスト用ユーザーだけ、off なら旧導線）。
//   個数を送った直後: お礼＋動画（reply）
//   約4分後（LESSON_OFFER_DELAY_SEC、既定240秒）: 個数に合わせたメッセージ＋①②（push・1人1回）
//     Webhook の処理が返ったあとも waitUntil で待ってから送る。
//     何かの理由で送れなかった分は、毎日の cron（report-reminders）で送り直す。
//   ①: カード＋見本 / ②: 承知しました（どちらも reply）

import { waitUntil } from '@vercel/functions';
import { getDb } from './db.js';
import { pushMessage } from './line.js';
import { getUser, recordEvent } from './users.js';
import { replyUntracked } from './delivery.js';
import { isTestUser, publicBaseUrl } from './config.js';
import { log, errorSummary } from './log.js';
import { notifyAdmins } from './notify.js';
import { lessonOfferMessage, lessonCardMessages, parseLessonChoice, LESSON_DECLINED } from './lesson-messages.js';

export const LESSON_OFFER_CAMPAIGN = 'lesson:offer';
const SCHEDULED_EVENT = 'lesson_offer_scheduled';
const OFFER_EVENT = 'lesson_offer';
const ANSWER_EVENT = 'lesson_answer';
const ANSWER_DAYS = 14;
const CONSULT_OFFER_EVENT = 'consult_offer';
const CARD_EVENT = 'consult_card_sent';

/**
 * その人に個別レッスンの導線を使うか（2026-12-06 から全員）。LESSON_FLOW_ENABLED:
 *   未設定・true = 全員 / test = テスト用ユーザーだけ / off = だれにも使わない（旧・個別診断の導線）
 */
export async function lessonFlowFor(lineUserId) {
  const v = String(process.env.LESSON_FLOW_ENABLED || '').trim().toLowerCase();
  if (v === 'off') return false;
  if (v === 'test') return isTestUser(lineUserId);
  return true;
}

const LESSON_ANSWER_EVENT = 'lesson_flow_answer';

/**
 * 個別レッスンの導線の人か（カード・案内文・通知の名前に使う）。
 * まだチェック数を送っていない人、または新しい導線でチェック数を送った人だけ。
 * 旧導線（個別診断）でチェック数を送った人は、今までどおり個別診断として扱う。
 */
export async function isLessonUser(lineUserId, user) {
  if (!(await lessonFlowFor(lineUserId))) return false;
  const u = user === undefined ? await getUser(lineUserId) : user;
  if (!u?.parenting_check_answered_at) return true;
  const { rows } = await getDb().query(
    `select 1 from parent_line_events where line_user_id = $1 and event_type = $2 and created_at >= $3 limit 1`,
    [lineUserId, LESSON_ANSWER_EVENT, u.parenting_check_answered_at],
  );
  return rows.length > 0;
}

/** 新しい導線でチェック数を送ったことを記録する（checklist.js から） */
export async function markLessonAnswer(lineUserId) {
  await recordEvent(lineUserId, LESSON_ANSWER_EVENT);
}

function offerDelayMs() {
  const raw = String(process.env.LESSON_OFFER_DELAY_SEC ?? '').trim();
  const sec = raw === '' ? 240 : Number(raw);
  // Vercel の関数は最長300秒。余裕を見て270秒まで
  return Number.isFinite(sec) ? Math.min(Math.max(sec, 0), 270) * 1000 : 240_000;
}

// テストでは待たずに、あとでまとめて実行できるようにする
let scheduler = (task, ms) => {
  waitUntil(new Promise((r) => setTimeout(r, ms)).then(task));
};
export function setLessonSchedulerForTest(fn) {
  scheduler = fn || ((task, ms) => { waitUntil(new Promise((r) => setTimeout(r, ms)).then(task)); });
}

/** 個数の初回回答のあとに呼ぶ。約4分後のメッセージを予約する */
export async function scheduleLessonOffer(lineUserId) {
  await recordEvent(lineUserId, SCHEDULED_EVENT);
  scheduler(async () => {
    try {
      await sendLessonOffer(lineUserId);
    } catch (err) {
      log.error('個別レッスン案内の送信失敗', { error: errorSummary(err) });
    }
  }, offerDelayMs());
}

/**
 * 個数に合わせたメッセージを送る（1人1回）。
 * @returns {Promise<'sent'|'already_sent'|'not_eligible'|'skipped_disabled'|'skipped_not_test_user'|'failed'>}
 */
export async function sendLessonOffer(lineUserId) {
  const user = await getUser(lineUserId);
  if (!user || user.parenting_check_count == null || user.diagnosis_applied_at || user.blocked_at) return 'not_eligible';

  const { rows } = await getDb().query(
    `insert into parent_line_message_logs (line_user_id, campaign_key, message_type, status, attempts)
     values ($1, $2, 'push', 'pending', 1)
     on conflict (line_user_id, campaign_key) do update
       set status = 'pending', attempts = parent_line_message_logs.attempts + 1,
           error_message = null, updated_at = now()
       where parent_line_message_logs.status not in ('pending', 'sent')
          -- 送信中のまま関数が止まったもの（10分以上 pending）は送り直す。retry_key が同じなので、
          -- 実は届いていた場合も LINE 側で二重配信にならない
          or (parent_line_message_logs.status = 'pending' and parent_line_message_logs.updated_at < now() - interval '10 minutes')
     returning id, retry_key`,
    [lineUserId, LESSON_OFFER_CAMPAIGN],
  );
  if (!rows[0]) return 'already_sent';

  let status;
  try {
    const res = await pushMessage(lineUserId, [lessonOfferMessage(user.education_stage, user.parenting_check_count)], rows[0].retry_key);
    status = res.sent ? 'sent' : res.reason;
  } catch (err) {
    log.error('個別レッスン案内のpush失敗', { error: errorSummary(err) });
    status = 'failed';
  }
  await getDb().query(
    `update parent_line_message_logs
        set status = $2, sent_at = case when $2 = 'sent' then now() else sent_at end, updated_at = now()
      where id = $1`,
    [rows[0].id, status],
  );
  if (status === 'sent') {
    await recordEvent(lineUserId, OFFER_EVENT, { count: user.parenting_check_count, stage: user.education_stage });
    // 「お願いします」「受けたい」などの返事でもカードを返せるように（consult.js）
    await recordEvent(lineUserId, CONSULT_OFFER_EVENT);
  } else if (status === 'skipped_not_test_user') {
    await recordEvent(lineUserId, 'send_blocked', { message: LESSON_OFFER_CAMPAIGN, reason: status });
  }
  return status;
}

/**
 * 予約したのに送れていない分を送る（毎日の cron から）。
 * 予約から5分以上たち、3日以内のものだけ。送り直した・送れなかった、は塾長に通知する。
 */
export async function sweepLessonOffers({ now = new Date() } = {}) {
  const { rows } = await getDb().query(
    `select distinct e.line_user_id from parent_line_events e
      where e.event_type = $1
        and e.created_at < $2::timestamptz - interval '5 minutes'
        and e.created_at > $2::timestamptz - interval '3 days'
        and not exists (select 1 from parent_line_message_logs l
                         where l.line_user_id = e.line_user_id and l.campaign_key = $3
                           and (l.status = 'sent' or (l.status = 'pending' and l.updated_at >= now() - interval '10 minutes')))`,
    [SCHEDULED_EVENT, now.toISOString(), LESSON_OFFER_CAMPAIGN],
  );
  const results = {};
  for (const r of rows) {
    const s = await sendLessonOffer(r.line_user_id);
    results[s] = (results[s] || 0) + 1;
    if (s === 'sent') {
      await notifyAdmins(r.line_user_id, 'lesson_offer_late',
        '約4分後に送るはずだった個別レッスンの案内が送れていなかったため、今送り直しました。');
    } else if (s === 'failed') {
      await notifyAdmins(r.line_user_id, 'lesson_offer_failed',
        '個別レッスンの案内（チェック数へのメッセージ）が送れませんでした。お手数ですが、チャットから個別に返信してください。');
    }
  }
  return { candidates: rows.length, results };
}

/** 案内を送ってから期間内で、まだ①②の答えがないか */
async function offerIsOpen(lineUserId) {
  const { rows } = await getDb().query(
    `select 1 from parent_line_events o
      where o.line_user_id = $1 and o.event_type = $2
        and o.created_at > now() - make_interval(days => $4)
        and not exists (select 1 from parent_line_events a
                         where a.line_user_id = o.line_user_id and a.event_type = $3 and a.created_at >= o.created_at)
      limit 1`,
    [lineUserId, OFFER_EVENT, ANSWER_EVENT, ANSWER_DAYS],
  );
  return rows.length > 0;
}

/** カード（＋見本）を返す。① と「個別レッスン」の両方で使う。申込済み・申込URL未設定なら null */
export async function replyLessonCard(lineUserId, replyToken, ctaUrl, label) {
  if (!ctaUrl) return null;
  await replyUntracked(lineUserId, replyToken, lessonCardMessages(ctaUrl, publicBaseUrl()), label);
  await recordEvent(lineUserId, CARD_EVENT, { kind: label });
  return true;
}

/** ①/② の返事。案内に答えていない人だけ。対象外は null */
export async function handleLessonAnswer(lineUserId, replyToken, text, { ctaUrlFor }) {
  const choice = parseLessonChoice(text);
  if (!choice) return null;
  if (!(await offerIsOpen(lineUserId))) return null;
  const user = await getUser(lineUserId);
  await recordEvent(lineUserId, ANSWER_EVENT, { choice });
  if (choice === 'yes') {
    const sent = await replyLessonCard(lineUserId, replyToken, ctaUrlFor(user), 'lesson:yes');
    await notifyAdmins(lineUserId, 'lesson_yes',
      sent ? '個別レッスンの案内に「①受ける」と返事がありました。申込カードを自動で送りました。'
        : '個別レッスンの案内に「①受ける」と返事がありました（申込済み、または申込URL未設定のため、カードは送っていません）。');
    return sent ? 'lesson:yes' : 'lesson:yes_no_card';
  }
  await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: LESSON_DECLINED }], 'lesson:no');
  await notifyAdmins(lineUserId, 'lesson_no', '個別レッスンの案内に「②今回は受けない」と返事がありました。自動で返信済みです。');
  return 'lesson:no';
}
