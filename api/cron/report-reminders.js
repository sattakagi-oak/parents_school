// GET /api/cron/report-reminders — 個別診断レポートの記入リマインド（美穂先生あて・毎日10時）＋個別レッスン案内の送り直し
// Vercel Cron から呼ばれる。認証: Authorization: Bearer <CRON_SECRET>。&now=<ISO日時> で現在時刻を指定できる（動作確認用）

import { checkBearer, json } from '../_lib/auth.js';
import { runReportReminders } from '../_lib/report-reminders.js';
import { sweepLessonOffers } from '../_lib/lesson.js';
import { log, errorSummary } from '../_lib/log.js';

export async function GET(request) {
  if (!checkBearer(request, 'CRON_SECRET')) return json({ error: 'unauthorized' }, 401);
  const nowParam = new URL(request.url).searchParams.get('now');
  const now = nowParam ? new Date(nowParam) : new Date();
  if (Number.isNaN(now.getTime())) return json({ error: 'invalid now' }, 400);
  // 個別レッスンの案内（約4分後のメッセージ）で送れていない分を送る。失敗してもリマインドは続ける
  let lesson = null;
  try {
    lesson = await sweepLessonOffers({ now });
    if (lesson.candidates) log.info('lesson offer sweep', lesson);
  } catch (err) {
    log.error('lesson offer sweep 失敗', { error: errorSummary(err) });
  }
  try {
    const summary = await runReportReminders({ now });
    log.info('report reminders', { result: summary.results, count: summary.candidates });
    return json({ ...summary, lesson });
  } catch (err) {
    log.error('report reminders 失敗', { error: errorSummary(err) });
    return json({ error: 'failed' }, 500);
  }
}
