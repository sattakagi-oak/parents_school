// 管理用スクリプト（.env.local の DATABASE_URL を使用。LINE送信は一切しない）
//
//   npm run admin -- pending                          美穂先生の対応待ち一覧（チェック数回答済み・新しい順）
//   npm run admin -- followup-done <id>               個別対応済みにする
//   npm run admin -- followup-not-needed <id>         対応不要にする
//   npm run admin -- followup-pending <id>            対応待ちに戻す
//   npm run admin -- segment --education_stage=preschool,elementary_lower --count_min=5 --diagnosis_applied=false
//   npm run admin -- segment --parenting_check_sheet=present_2 --manual_followup_status=pending
//   npm run admin -- mark-applied <id> / unmark-applied <id>   診断申込済みの登録・取消
//   npm run admin -- stats                            件数集計
//   npm run admin -- audit                            送信監査（テストユーザー以外への送信が0件か）
//   npm run admin -- webinar                          無料講座の申込状況（回ごと）
import { getDb } from '../api/_lib/db.js';
import { buildSegmentQuery } from '../api/_lib/segments.js';
import { setManualFollowup } from '../api/_lib/users.js';
import { stageLabel, SHEETS, WEBINAR } from '../api/_lib/messages.js';
import { testUserIds } from '../api/_lib/config.js';

const [cmd, ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(rest.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const args = rest.filter((a) => !a.startsWith('--'));
const db = getDb();

const date = (d) => (d ? new Date(d).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '');

try {
  if (cmd === 'pending') {
    const { rows } = await db.query('select * from parent_line_pending_followups');
    console.log(`対応待ち: ${rows.length}件（新しい順）`);
    for (const r of rows) {
      console.log([
        '────────────────────────',
        `名前: ${r.display_name || '(不明)'}    id: ${r.id}`,
        `【学年】${r.education_stage ? stageLabel(r.education_stage) : '(未回答・旧①②入力)'}`,
        `【シート】${SHEETS[r.parenting_check_sheet]?.label || ''}${r.parenting_check_sheet_source === 'legacy_text' ? '（旧①②入力）' : ''}`,
        `【チェック数】${r.parenting_check_count}個`,
        `回答日時: ${date(r.parenting_check_answered_at)}`,
        `個別診断CTAクリック: ${date(r.diagnosis_cta_clicked_at) || 'なし'}    申込: ${date(r.diagnosis_applied_at) || 'なし'}`,
      ].join('\n'));
    }
  } else if (['followup-done', 'followup-not-needed', 'followup-pending'].includes(cmd)) {
    const status = { 'followup-done': 'completed', 'followup-not-needed': 'not_needed', 'followup-pending': 'pending' }[cmd];
    console.log((await setManualFollowup(args[0], status)) ? `updated: ${status}` : 'not found');
  } else if (cmd === 'segment') {
    const q = buildSegmentQuery(flags, { limit: flags.limit });
    const { rows: [c] } = await db.query(q.countSql, q.params);
    const { rows } = await db.query(q.listSql, q.params);
    console.log(`count: ${c.count}`);
    console.table(rows.map((r) => ({
      id: r.id, display_name: r.display_name, stage: r.education_stage, sheet: r.parenting_check_sheet,
      count: r.parenting_check_count, followup: r.manual_followup_status, applied: Boolean(r.diagnosis_applied_at) })));
  } else if (cmd === 'mark-applied' || cmd === 'unmark-applied') {
    const value = cmd === 'mark-applied' ? 'coalesce(diagnosis_applied_at, now())' : 'null';
    const { rowCount } = await db.query(
      `update parent_line_users set diagnosis_applied_at = ${value}, updated_at = now() where id = $1`, [args[0]]);
    console.log(rowCount ? 'updated' : 'not found');
  } else if (cmd === 'stats') {
    const { rows } = await db.query(`
      select count(*)::int as users,
             count(parenting_check_sheet)::int as sheet_sent,
             count(parenting_check_answered_at)::int as check_answered,
             count(*) filter (where manual_followup_status = 'pending')::int as followup_pending,
             count(*) filter (where manual_followup_status = 'completed')::int as followup_completed,
             count(diagnosis_cta_clicked_at)::int as cta_clicked,
             count(diagnosis_applied_at)::int as applied,
             count(blocked_at)::int as blocked
        from parent_line_users`);
    console.table(rows);
  } else if (cmd === 'webinar') {
    const { rows } = await db.query(
      `select u.display_name, r.session_id, r.registered_at, r.session_changed_at, r.consented_at, r.cancelled_at,
              r.day_before_sent_for = r.session_id as day_before_sent, r.morning_sent_for = r.session_id as morning_sent
         from parent_webinar_registrations r join parent_line_users u using (line_user_id)
        where r.webinar_key = $1 order by r.session_id, r.registered_at`, [WEBINAR.key]);
    for (const s of WEBINAR.sessions) {
      const list = rows.filter((r) => r.session_id === s.id);
      console.log(`■ ${s.label}  ${list.length}名（うち欠席の連絡 ${list.filter((r) => r.cancelled_at).length}名）`);
      for (const r of list) {
        console.log(`  - ${r.display_name || '(不明)'}  申込 ${date(r.registered_at)}${r.session_changed_at ? '（日程変更あり）' : ''}${r.cancelled_at ? `  【欠席の連絡あり ${date(r.cancelled_at)}】` : ''}  前日リマインド:${r.day_before_sent ? '済' : '未'} 当日朝:${r.morning_sent ? '済' : '未'}`);
      }
    }
  } else if (cmd === 'audit') {
    // 実送信（message_sent）と許可外で止めた送信（send_blocked）を、宛先がテスト用ユーザーかどうかで集計
    const { rows } = await db.query(
      `select event_type, detail->>'message' as message, to_test_user, count(*)::int as n
         from (select e.*, (e.line_user_id = any($1) or exists (
                 select 1 from parent_line_test_users t where t.line_user_id = e.line_user_id)) as to_test_user
                 from parent_line_events e
                where e.event_type in ('message_sent', 'send_blocked')) x
        group by 1, 2, 3 order by 1, 2, 3`, [[...testUserIds()]]);
    console.table(rows);
    const bad = rows.filter((r) => r.event_type === 'message_sent' && !r.to_test_user).reduce((a, r) => a + r.n, 0);
    console.log(`テストユーザー以外への実送信: ${bad}件`);
  } else {
    console.log('commands: pending | webinar | followup-done <id> | followup-not-needed <id> | followup-pending <id> | segment | mark-applied <id> | unmark-applied <id> | stats | audit');
  }
} finally {
  await db.end();
}
