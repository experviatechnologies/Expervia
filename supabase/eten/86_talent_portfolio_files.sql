-- ============================================================================
-- ETEN - 86 - ETEN Talent: portfolio files (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 83. Idempotent (safe to re-run).
--
-- Members attach files (PDF, or images saved again as WebP) to a portfolio
-- item. The bytes live in Cloudflare R2 (bucket eten-talent-files); this table
-- holds only the record. Owner decision 18 Dec 2026: strict limits now (PDF,
-- PNG, JPEG, 10 MB; contents checked; images re-saved; files always download),
-- a malware scanner later, before employers can open files. scan_status
-- records that: not_scanned until the scanner exists.
--
--   talent.portfolio_files   one file of one portfolio item
--
-- No ETEN table, view or policy is changed.
--
-- Rollback (delete the R2 objects first if the files are no longer wanted):
--   drop table if exists talent.portfolio_files;
-- ============================================================================

do $$
begin
  if to_regclass('talent.portfolio_items') is null then
    raise exception 'talent.portfolio_items not found: run file 83 first';
  end if;
end $$;

create table if not exists talent.portfolio_files (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.members (id) on delete cascade,
  item_id      uuid not null references talent.portfolio_items (id) on delete cascade,
  r2_key       text not null unique check (char_length(r2_key) <= 200),
  file_name    text not null check (char_length(file_name) between 1 and 120),
  content_type text not null check (content_type in ('application/pdf', 'image/webp')),
  size_bytes   integer not null check (size_bytes between 1 and 10485760),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  scan_status  text not null default 'not_scanned'
               check (scan_status in ('not_scanned', 'clean', 'infected', 'failed')),
  created_at   timestamptz not null default now()
);
create index if not exists portfolio_files_item_idx on talent.portfolio_files (item_id, created_at);
create index if not exists portfolio_files_member_idx on talent.portfolio_files (member_id);

alter table talent.portfolio_files enable row level security;
revoke all on talent.portfolio_files from public, anon, authenticated;
grant select, insert, delete on talent.portfolio_files to platform_gateway;

drop policy if exists portfolio_files_gateway on talent.portfolio_files;
create policy portfolio_files_gateway on talent.portfolio_files
  for all to platform_gateway using (true) with check (true);

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  has_table_privilege('platform_gateway', 'talent.portfolio_files', 'insert') as gateway_can_add,
  has_table_privilege('platform_gateway', 'talent.portfolio_files', 'update') as gateway_can_change;
