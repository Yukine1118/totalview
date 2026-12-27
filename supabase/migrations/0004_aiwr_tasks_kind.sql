-- 首頁任務表:允許 aiwr_items.kind = 'tasks'。
-- 還沒執行時,送任務表的請求會被資料庫拒絕(/api/ingest 回 503,不寫入任何東西);其他資料不受影響。
-- 執行方式:Supabase 專案 ai-war-room → SQL Editor → 整份貼上 → Run。可以重跑。
-- 不刪資料、不改既有列,只放寬 kind 的允許清單。

do $$
declare
  cname text;
begin
  select c.conname into cname
  from pg_constraint c
  where c.conrelid = 'public.aiwr_items'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%kind%';
  if cname is not null then
    execute format('alter table public.aiwr_items drop constraint %I', cname);
  end if;
end $$;

alter table public.aiwr_items
  add constraint aiwr_items_kind_check
  check (
    kind in ('bot_status', 'ai_usage', 'positions_real', 'positions_paper', 'trades', 'equity', 'strategies', 'summary', 'fx', 'tasks')
  );
