// 無料講座（Zoom）の申込とリマインド。
//
//   相手「無料講座に申し込む」（告知のボタン）→ ご案内＋日時ボタン（reply）
//   日時タップ → 申込を保存 → 申込完了＋日程変更ボタン（reply）
//   「日程を変更する」→ 日時ボタン（reply）→ 選び直しで上書き
//   リマインド（push・申込者だけ・1回の種類ごとに1回）:
//     day_before  前日20時台（Vercel Cron 1日1回）
//     morning     当日朝8時台（Vercel Cron 1日1回）
//     hour_before 開始1時間前（10分おきのCron。Vercel Pro のときのみ設定）
//   前日リマインドの時刻を過ぎてから申し込んだ人には、申込完了メッセージに Zoom 情報を入れる。
//
// WEBINAR_ENABLED=true にするまでは、申込受付・リマインドともテスト用ユーザーだけ（本番の友だちには何もしない）。

import { randomUUID } from 'node:crypto';
import { getDb } from './db.js';
import { webinarOpen, zoomConfig, isTestUser } from './config.js';
import { pushMessage } from './line.js';
import { upsertUser, recordEvent } from './users.js';
import { replyUntracked } from './delivery.js';
import {
  WEBINAR, WEBINAR_CLOSED, webinarSession, webinarStartMessages, webinarSessionMessage,
  webinarCompleteMessages, webinarReminderMessages, webinarNewFriendMessages, webinarNewFriendWindow,
  WEBINAR_NEXT, WEBINAR_PENDING_REPLY, webinarConsentMessage, webinarAlreadyRegisteredText,
  WEBINAR_DECLINED, WEBINAR_ABSENCE_DONE,
} from './messages.js';
import { log, errorSummary } from './log.js';
import { notifyAdmins, quote } from './notify.js';

const HOUR = 3_600_000;

// 現在時刻（テストで差し替えられるように）
let clock = () => new Date();
export function setClockForTest(fn) {
  clock = fn || (() => new Date());
}
export const REMINDER_KINDS = ['day_before', 'morning', 'hour_before'];
const SENT_COLUMN = { day_before: 'day_before_sent_for', morning: 'morning_sent_for', hour_before: 'hour_before_sent_for' };

/** 日本時間で「開催日の n 日前の h 時」 */
function jstAt(startIso, daysBefore, hour) {
  const date = startIso.slice(0, 10); // 'YYYY-MM-DD'（start は +09:00 表記）
  const base = new Date(`${date}T00:00:00+09:00`).getTime();
  return new Date(base - daysBefore * 24 * HOUR + hour * HOUR);
}

/** 各リマインドの送信開始時刻 */
export function reminderTimes(session) {
  return {
    day_before: jstAt(session.start, 1, 20),
    morning: jstAt(session.start, 0, 8),
    hour_before: new Date(new Date(session.start).getTime() - HOUR),
  };
}

/** その種類のリマインドを今送ってよいか（送り損ねても、意味が変わる時間帯には送らない） */
export function isReminderDue(kind, session, now) {
  const t = reminderTimes(session);
  const start = new Date(session.start);
  if (now >= start) return false;
  if (kind === 'day_before') return now >= t.day_before && now < t.morning;
  if (kind === 'morning') return now >= t.morning && now < t.hour_before;
  return now >= t.hour_before;
}

export function availableSessions(now = clock()) {
  return WEBINAR.sessions.filter((s) => new Date(s.start) > now);
}

async function canUse(lineUserId) {
  return webinarOpen() || isTestUser(lineUserId);
}

/** 申込済みで、欠席の連絡をしていない */
function isActive(reg) {
  return Boolean(reg?.session_id && !reg.cancelled_at);
}

async function getRegistration(lineUserId) {
  const { rows } = await getDb().query(
    'select * from parent_webinar_registrations where line_user_id = $1 and webinar_key = $2',
    [lineUserId, WEBINAR.key]);
  return rows[0] || null;
}

/** 「無料講座に申し込む」/「日程を変更する」。対象外なら null（通常メッセージとして扱う） */
export async function handleWebinarStart(lineUserId, replyToken, { changing = false, now = clock() } = {}) {
  if (!(await canUse(lineUserId))) return null;
  await upsertUser(lineUserId);
  const sessions = availableSessions(now);
  if (!sessions.length) {
    await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: WEBINAR_CLOSED }], 'webinar:closed');
    return 'webinar_closed';
  }
  if (WEBINAR.consent) {
    const reg = await getRegistration(lineUserId);
    if (isActive(reg) && webinarSession(reg.session_id)) {
      await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: webinarAlreadyRegisteredText(webinarSession(reg.session_id)) }], 'webinar:already');
      return 'webinar_already_registered';
    }
    await recordEvent(lineUserId, 'webinar_start');
    await replyUntracked(lineUserId, replyToken, [webinarConsentMessage(sessions[0])], 'webinar:consent');
    return 'webinar_consent';
  }
  await recordEvent(lineUserId, changing ? 'webinar_change_start' : 'webinar_start');
  const messages = changing ? [webinarSessionMessage(sessions, { changing: true })] : webinarStartMessages(sessions);
  await replyUntracked(lineUserId, replyToken, messages, changing ? 'webinar:change' : 'webinar:start');
  return changing ? 'webinar_change' : 'webinar_start';
}

/**
 * 友だち追加時に挨拶へ添える無料講座の告知。期間中の新規追加（isUnblocked === false）で、
 * 受付中・未申込のときだけ。対象外は空配列。
 */
export async function newFriendWebinarMessages(lineUserId, { isUnblocked, now = clock() } = {}) {
  if (isUnblocked !== false) return [];
  const w = webinarNewFriendWindow();
  if (!w || now < new Date(w.from) || now >= new Date(w.until)) return [];
  if (!(await canUse(lineUserId))) return [];
  const sessions = availableSessions(now);
  if (!sessions.length) return [];
  if ((await getRegistration(lineUserId))?.session_id) return [];
  return webinarNewFriendMessages(sessions, now);
}

/** 日時ボタン */
export async function handleWebinarSession(lineUserId, replyToken, sessionId, { now = clock() } = {}) {
  if (!(await canUse(lineUserId))) return 'webinar_not_open';
  const session = webinarSession(sessionId);
  if (!session || new Date(session.start) <= now) {
    // 終了した回・不正な値 → 受付中の回を出し直す
    const sessions = availableSessions(now);
    const messages = sessions.length ? [webinarSessionMessage(sessions)] : [{ type: 'text', text: WEBINAR_CLOSED }];
    await replyUntracked(lineUserId, replyToken, messages, 'webinar:reask');
    return 'webinar_invalid_session';
  }

  const user = await upsertUser(lineUserId);
  const before = await getRegistration(lineUserId);
  const changed = Boolean(isActive(before) && before.session_id !== session.id);
  const rejoined = Boolean(before?.cancelled_at);

  // 前日リマインドの時刻を過ぎてからの申込 → 完了メッセージに Zoom 情報を入れ、過ぎた分のリマインドは送信済み扱い
  const t = reminderTimes(session);
  const zoom = zoomConfig();
  const late = now >= t.day_before && zoom;
  const sentFor = (time) => (late && now >= time ? session.id : null);

  await getDb().query(
    `insert into parent_webinar_registrations
       (line_user_id, webinar_key, session_id, day_before_sent_for, morning_sent_for, hour_before_sent_for, consented_at)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (line_user_id, webinar_key) do update
       set session_id = excluded.session_id,
           consented_at = coalesce(excluded.consented_at, parent_webinar_registrations.consented_at),
           cancelled_at = null,
           session_changed_at = case when parent_webinar_registrations.session_id <> excluded.session_id
                                     then now() else parent_webinar_registrations.session_changed_at end,
           day_before_sent_for = coalesce(excluded.day_before_sent_for, parent_webinar_registrations.day_before_sent_for),
           morning_sent_for = coalesce(excluded.morning_sent_for, parent_webinar_registrations.morning_sent_for),
           hour_before_sent_for = coalesce(excluded.hour_before_sent_for, parent_webinar_registrations.hour_before_sent_for),
           updated_at = now()`,
    [lineUserId, WEBINAR.key, session.id, sentFor(t.day_before), sentFor(t.morning), sentFor(t.hour_before), WEBINAR.consent ? now : null],
  );
  await recordEvent(lineUserId, changed ? 'webinar_changed' : 'webinar_registered', { session: session.id, late: Boolean(late), rejoined });

  await notifyAdmins(lineUserId, 'webinar', changed
    ? `無料講座の日程を変更しました：${session.label}`
    : `無料講座に${rejoined ? '（欠席の連絡のあと）あらためて' : ''}申し込みました：${session.label}`);

  const messages = webinarCompleteMessages(session, {
    changed,
    zoom: late ? zoom : null,
    morningStillComing: now < t.morning,
    displayName: user?.display_name,
  });
  await replyUntracked(lineUserId, replyToken, messages, changed ? 'webinar:changed' : 'webinar:registered');
  return changed ? `webinar_changed:${session.id}` : `webinar_registered:${session.id}`;
}

/**
 * リマインド送信（Cron から呼ぶ）。申込者だけに、種類ごと・回ごとに1回だけ push。
 * WEBINAR_ENABLED が true でなければテスト用ユーザーだけ。
 */
export async function runWebinarReminders(kind, { now = clock() } = {}) {
  if (!REMINDER_KINDS.includes(kind)) throw new Error('invalid reminder kind');
  const counts = {};
  const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
  const zoom = zoomConfig();
  if (!zoom) return { kind, open: webinarOpen(), results: { held_missing_zoom: 1 } };

  const column = SENT_COLUMN[kind];
  const { rows } = await getDb().query(
    `select r.*, u.display_name from parent_webinar_registrations r
       join parent_line_users u on u.line_user_id = r.line_user_id
      where r.webinar_key = $1 and u.blocked_at is null and r.cancelled_at is null
        and r.${column} is distinct from r.session_id`,
    [WEBINAR.key]);

  for (const reg of rows) {
    const session = webinarSession(reg.session_id);
    if (!session || !isReminderDue(kind, session, now)) { bump('not_due'); continue; }
    if (!webinarOpen() && !(await isTestUser(reg.line_user_id))) { bump('skipped_not_open'); continue; }

    // 送信権を1回だけ取得（同時実行・再実行でも二重送信しない）
    const claim = await getDb().query(
      `update parent_webinar_registrations set ${column} = session_id, updated_at = now()
        where id = $1 and session_id = $2 and cancelled_at is null and ${column} is distinct from session_id
        returning id`,
      [reg.id, session.id]);
    if (!claim.rows[0]) { bump('already_sent'); continue; }

    try {
      const res = await pushMessage(reg.line_user_id, webinarReminderMessages(kind, session, zoom, { displayName: reg.display_name }), randomUUID());
      if (!res.sent) {
        await getDb().query(`update parent_webinar_registrations set ${column} = $2 where id = $1`, [reg.id, reg[column]]);
        bump(res.reason);
        continue;
      }
      await recordEvent(reg.line_user_id, 'message_sent', { message: `webinar:${kind}`, session: session.id });
      bump('sent');
    } catch (err) {
      await getDb().query(`update parent_webinar_registrations set ${column} = $2 where id = $1`, [reg.id, reg[column]]);
      log.error('リマインド送信失敗', { campaignKey: `webinar:${kind}`, error: errorSummary(err) });
      bump('failed');
    }
  }
  return { kind, open: webinarOpen(), candidates: rows.length, results: counts };
}

export function isWebinarStartText(text) {
  return WEBINAR.startKeywords.includes(text);
}

// ---------- 次回の無料講座（申込の受付前） ----------

const INTEREST = /無料講座|むりょうこうざ|無料セミナー|セミナー|ウェビナー|講座(に|へ|を|の)?(申|参加|希望|受け|興味|案内|詳細|くわし|詳し)/;
const NOT_INTEREST = /本講座|いりません|いらない|不要|結構|やめ|キャンセル|遠慮|欠席|行けな|いけな|参加できな/;
const MAX_INTEREST_LENGTH = 40;

/** 「無料講座」「セミナー申し込みたい」など、無料講座を希望する短いメッセージか */
export function isWebinarInterestText(text) {
  const t = String(text || '').normalize('NFKC').replace(/\s/g, '');
  if (!t || t.length > MAX_INTEREST_LENGTH || NOT_INTEREST.test(t)) return false;
  return INTEREST.test(t);
}

/** 次回の講座の告知期間中で、まだ申込を受け付けていないか */
export function webinarPending(now = clock()) {
  if (!WEBINAR_NEXT || now < new Date(WEBINAR_NEXT.from) || now >= new Date(WEBINAR_NEXT.until)) return false;
  return availableSessions(now).length === 0;
}

/**
 * 申込の受付前に届いた無料講座の希望 → 「このあとご案内します」と返し、美穂先生に通知。
 * 受付前の希望者は event 'webinar_waitlist' で記録する（受付開始後に案内を送る相手を探せるように）。
 * 対象外（受付中・期間外）は null。
 */
export async function handleWebinarPending(lineUserId, replyToken, text, { now = clock() } = {}) {
  if (!webinarPending(now)) return null;
  await upsertUser(lineUserId);
  await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: WEBINAR_PENDING_REPLY }], 'webinar:pending');
  await recordEvent(lineUserId, 'webinar_waitlist', { next: WEBINAR_NEXT.label });
  await notifyAdmins(lineUserId, 'webinar', `無料講座（${WEBINAR_NEXT.label}）の希望が届きました：\n${quote(text)}\n\n「このあとご案内します。少々お待ちください」と自動で返信しました。`);
  return 'webinar_pending';
}

// ---------- 同意して申し込む／やめておく／欠席の連絡（consent の講座） ----------

/** 「同意して申し込む」 → 申込完了（1回だけの講座なので、その回で登録） */
export async function handleWebinarAgree(lineUserId, replyToken, { now = clock() } = {}) {
  if (!(await canUse(lineUserId))) return null;
  const sessions = availableSessions(now);
  if (!sessions.length) {
    await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: WEBINAR_CLOSED }], 'webinar:closed');
    return 'webinar_closed';
  }
  const reg = await getRegistration(lineUserId);
  if (isActive(reg) && webinarSession(reg.session_id)) {
    await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: webinarAlreadyRegisteredText(webinarSession(reg.session_id)) }], 'webinar:already');
    return 'webinar_already_registered';
  }
  return handleWebinarSession(lineUserId, replyToken, sessions[0].id, { now });
}

/** 「今回はやめておく」 → 何も保存しない */
export async function handleWebinarDecline(lineUserId, replyToken) {
  if (!(await canUse(lineUserId))) return null;
  await recordEvent(lineUserId, 'webinar_declined');
  await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: WEBINAR_DECLINED }], 'webinar:declined');
  return 'webinar_declined';
}

const ABSENCE = /欠席|参加できな|参加出来な|行けな|いけな|出られな|でられな|出席できな|キャンセル/;
const MAX_ABSENCE_LENGTH = 60;

export function isWebinarAbsenceText(text) {
  const t = String(text || '').normalize('NFKC').replace(/\s/g, '');
  return Boolean(t) && t.length <= MAX_ABSENCE_LENGTH && ABSENCE.test(t);
}

/**
 * 「欠席します」など。申込中の人だけ欠席として記録し（以後リマインドを送らない）、美穂先生に通知。
 * 講座のあとに届いた連絡も記録する（「落ち着いてからご連絡ください」のため）。申込がない人は null。
 */
export async function handleWebinarAbsence(lineUserId, replyToken, text, { now = clock() } = {}) {
  if (!(await canUse(lineUserId))) return null;
  const reg = await getRegistration(lineUserId);
  if (!isActive(reg)) return null;
  const session = webinarSession(reg.session_id);
  const after = session && new Date(session.start) <= now;
  await getDb().query('update parent_webinar_registrations set cancelled_at = $2, updated_at = now() where id = $1', [reg.id, now]);
  await recordEvent(lineUserId, 'webinar_absence', { session: reg.session_id, afterStart: Boolean(after) });
  await replyUntracked(lineUserId, replyToken, [{ type: 'text', text: WEBINAR_ABSENCE_DONE }], 'webinar:absence');
  await notifyAdmins(lineUserId, 'webinar', `無料講座（${session?.label || reg.session_id}）の欠席の連絡がありました${after ? '（講座の開始後の連絡）' : ''}：\n${quote(text)}`);
  return 'webinar_absence';
}
