-- 無料講座: キャンセルポリシーへの同意と、欠席の連絡。
--   consented_at: 「同意して申し込む」を押した日時（同意が必要な講座のみ）
--   cancelled_at: 「欠席します」の連絡を受けた日時。入っている人にはリマインドを送らない。申し込み直すと null に戻す
alter table parent_webinar_registrations add column if not exists consented_at timestamptz;
alter table parent_webinar_registrations add column if not exists cancelled_at timestamptz;
