-- ============================================================================
-- 95  ETEN Talent: Connect Aptkin (credentials from an outside assessor)
-- ----------------------------------------------------------------------------
-- Run AFTER 94. Idempotent (safe to re-run).
--
--   talent.oauth_states          one row while a member is on the Aptkin
--                                permission screen. Used once, gone after
--                                10 minutes. Only a hash of the state is kept.
--   talent.external_connections  a member account at an outside provider,
--                                linked with their permission. The refresh
--                                token is encrypted by the gateway before it
--                                is stored; the key is never in the database.
--                                show_to_employers is off until the member
--                                turns it on.
--   talent.external_credentials  read-only copies of their credentials there.
--                                Shown apart from ETEN skill levels, which
--                                they never change. Deleted on disconnect.
--   talent.received_events       ids of webhook events already handled, so
--                                each one counts once. No event content.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.received_events, talent.external_credentials,
--     talent.external_connections, talent.oauth_states;
-- ============================================================================

begin;

create table if not exists talent.oauth_states (
  state_hash   text primary key,
  provider     text not null check (provider in ('aptkin')),
  member_id    uuid not null references public.members (id) on delete cascade,
  verifier_enc text not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '10 minutes'
);
create index if not exists oauth_states_member_idx on talent.oauth_states (member_id, provider);

create table if not exists talent.external_connections (
  member_id         uuid not null references public.members (id) on delete cascade,
  provider          text not null check (provider in ('aptkin')),
  subject           text not null check (char_length(subject) between 1 and 200),
  holder_name       text check (char_length(holder_name) <= 200),
  refresh_token_enc text,
  status            text not null default 'connected' check (status in ('connected', 'reconnect')),
  show_to_employers boolean not null default false,
  connected_at      timestamptz not null default now(),
  last_synced_at    timestamptz,
  last_attempt_at   timestamptz,
  primary key (member_id, provider),
  unique (provider, subject)
);
create index if not exists external_connections_sync_idx
  on talent.external_connections (last_attempt_at) where status = 'connected';

create table if not exists talent.external_credentials (
  member_id         uuid not null,
  provider          text not null,
  external_id       text not null check (char_length(external_id) between 1 and 200),
  role_key          text not null check (char_length(role_key) <= 120),
  role_title        text not null check (char_length(role_title) <= 200),
  level             text check (char_length(level) <= 40),
  status            text not null check (status in ('valid', 'revoked', 'expired')),
  verification_code text check (char_length(verification_code) <= 60),
  url               text check (char_length(url) <= 500),
  issued_at         timestamptz,
  expires_at        timestamptz,
  source_at         timestamptz not null default now(),
  primary key (provider, external_id),
  foreign key (member_id, provider)
    references talent.external_connections (member_id, provider) on delete cascade
);
create index if not exists external_credentials_member_idx on talent.external_credentials (member_id, provider);

create table if not exists talent.received_events (
  source      text not null,
  event_id    text not null check (char_length(event_id) <= 200),
  event       text not null check (char_length(event) <= 80),
  received_at timestamptz not null default now(),
  primary key (source, event_id)
);
create index if not exists received_events_age_idx on talent.received_events (received_at);

alter table talent.oauth_states enable row level security;
alter table talent.external_connections enable row level security;
alter table talent.external_credentials enable row level security;
alter table talent.received_events enable row level security;
revoke all on talent.oauth_states, talent.external_connections, talent.external_credentials, talent.received_events
  from public, anon, authenticated;
grant select, insert, delete on talent.oauth_states, talent.received_events to platform_gateway;
grant select, insert, update, delete on talent.external_connections, talent.external_credentials to platform_gateway;

drop policy if exists oauth_states_gateway on talent.oauth_states;
create policy oauth_states_gateway on talent.oauth_states
  for all to platform_gateway using (true) with check (true);
drop policy if exists external_connections_gateway on talent.external_connections;
create policy external_connections_gateway on talent.external_connections
  for all to platform_gateway using (true) with check (true);
drop policy if exists external_credentials_gateway on talent.external_credentials;
create policy external_credentials_gateway on talent.external_credentials
  for all to platform_gateway using (true) with check (true);
drop policy if exists received_events_gateway on talent.received_events;
create policy received_events_gateway on talent.received_events
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  to_regclass('talent.external_connections') is not null as has_connections,
  to_regclass('talent.external_credentials') is not null as has_credentials,
  has_table_privilege('platform_gateway', 'talent.external_credentials', 'delete') as gateway_can_remove;
