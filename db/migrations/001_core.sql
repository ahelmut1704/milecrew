-- MILECREW core schema. Distances: integer meters. Money: integer minor units + ISO currency. Times: timestamptz (UTC).
create extension if not exists citext;
create extension if not exists pgcrypto;

-- Roles used for least-privilege access. The app server connects as the migration owner and,
-- per transaction, SET LOCAL ROLE mc_app (RLS enforced) or mc_service (jobs; bypasses RLS).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'mc_app') then create role mc_app nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'mc_service') then create role mc_service nologin bypassrls; end if;
end $$;
grant usage on schema public to mc_app, mc_service;

-- helper: current app user from transaction-local setting
create or replace function app_user_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;
create or replace function app_has_role(r text) returns boolean language sql stable as $$
  select coalesce(current_setting('app.roles', true), '') like '%' || r || '%'
$$;

-- ───────────── Identity ─────────────
create table users (
  id uuid primary key default gen_random_uuid(),
  email citext unique,              -- null after deletion
  email_hash text,                  -- sha256 of email kept after deletion only for abuse/settlement linkage
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_staff boolean not null default false,
  is_demo boolean not null default false,
  is_test boolean not null default false
);

create table profiles (
  user_id uuid primary key references users(id) on delete cascade,
  display_name text not null default 'Runner' check (char_length(display_name) between 1 and 40),
  locale text not null default 'en',
  units text not null default 'km' check (units in ('km','mi')),
  time_zone text not null default 'UTC',
  residence_country char(2),        -- runner-reported; never inferred from locale/timezone
  payout_country char(2),
  moderation_status text not null default 'ok' check (moderation_status in ('ok','hidden','suspended')),
  updated_at timestamptz not null default now()
);

create table auth_codes (
  id uuid primary key default gen_random_uuid(),
  email citext not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on auth_codes (email, created_at desc);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  device_label text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create table consent_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('terms','privacy','challenge_rules','marketing_email','analytics')),
  version text not null,
  granted boolean not null,
  source text not null,
  created_at timestamptz not null default now()
);

create table role_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('admin','reviewer','support','finance','host')),
  host_id uuid,                     -- scope for host role
  granted_by uuid references users(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index role_grants_active on role_grants (user_id, role, coalesce(host_id, '00000000-0000-0000-0000-000000000000')) where revoked_at is null;

create table notification_preferences (
  user_id uuid primary key references users(id) on delete cascade,
  reminders boolean not null default true,
  marketing boolean not null default false,  -- explicit opt-in only
  quiet_start_hour smallint not null default 21 check (quiet_start_hour between 0 and 23),
  quiet_end_hour smallint not null default 8 check (quiet_end_hour between 0 and 23)
);

-- ───────────── Hosts, crews, invites ─────────────
create table host_profiles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  kind text not null check (kind in ('creator','club','friends','platform')),
  bio text not null default '',
  city text,
  approved_branding boolean not null default false,
  can_publish boolean not null default false,  -- explicit publishing right; otherwise hosts "request" and ops publish
  created_at timestamptz not null default now()
);

create table crews (
  id uuid primary key default gen_random_uuid(),
  host_id uuid references host_profiles(id),
  name text not null,
  visibility text not null default 'public' check (visibility in ('public','private')),
  created_at timestamptz not null default now()
);

create table crew_memberships (
  crew_id uuid not null references crews(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (crew_id, user_id)
);

-- ───────────── Markets (versioned, append-only) ─────────────
create table market_policies (
  id uuid primary key default gen_random_uuid(),
  market_code text not null check (market_code ~ '^([A-Z]{2}|ZZ)$'),
  version int not null,
  capabilities jsonb not null,
  effective_at timestamptz not null default now(),
  created_by uuid references users(id),
  reason text not null,
  unique (market_code, version)
);

-- ───────────── Challenges ─────────────
create table challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  crew_id uuid not null references crews(id),
  host_id uuid not null references host_profiles(id),
  series_key text,                         -- links weekly editions for "join next week"
  title text not null,
  brief text not null default '',
  mode text not null check (mode in ('free','sponsor','cause','paid')),
  visibility text not null check (visibility in ('public','private')),
  status text not null default 'draft' check (status in ('draft','published','active','review','finalized','cancelled')),
  host_time_zone text not null,
  start_local text not null,               -- scheduled wall time in host zone 'YYYY-MM-DDTHH:mm'
  end_local text not null,
  start_at timestamptz not null,           -- resolved instants (start inclusive, end exclusive)
  end_at timestamptz not null,
  time_resolution jsonb not null default '{}'::jsonb,  -- DST resolution notes shown to host
  enroll_opens_at timestamptz,
  enroll_until timestamptz not null,
  late_entry boolean not null default true,
  grace_minutes int not null default 1440 check (grace_minutes between 0 and 4320),
  accepted_sources text[] not null default array['gps_app','manual'],
  is_test boolean not null default false,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  finalized_at timestamptz,
  check (end_at > start_at),
  check (enroll_until <= end_at)
);
create index on challenges (status, start_at);
create index on challenges (series_key, start_at);

create table challenge_goal_options (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references challenges(id) on delete cascade,
  distance_m int not null check (distance_m between 1000 and 300000),
  sort int not null default 0,
  unique (challenge_id, distance_m)
);

create table rule_versions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references challenges(id) on delete cascade,
  version int not null,
  body_md text not null,
  params jsonb not null,
  content_hash text not null,
  published_at timestamptz not null default now(),
  published_by uuid references users(id),
  unique (challenge_id, version)
);

create table invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  challenge_id uuid references challenges(id) on delete cascade,
  crew_id uuid references crews(id) on delete cascade,
  created_by uuid references users(id),
  max_uses int,
  uses int not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (challenge_id is not null or crew_id is not null)
);

-- First-party attribution: creator/campaign tracking links
create table tracking_links (
  code text primary key check (code ~ '^[a-zA-Z0-9_-]{3,40}$'),
  host_id uuid references host_profiles(id),
  challenge_id uuid references challenges(id),
  channel text not null default 'other' check (channel in ('shorts','tiktok','reels','instagram','newsletter','search','friend','other')),
  label text not null default '',
  created_at timestamptz not null default now()
);

create table enrollments (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references challenges(id),
  user_id uuid not null references users(id),
  goal_m int not null check (goal_m between 1000 and 300000),       -- snapshot of selected goal
  goal_option_id uuid references challenge_goal_options(id),
  rule_version_id uuid not null references rule_versions(id),        -- accepted rule version
  status text not null default 'registered' check (status in ('registered','active','completed','missed','cancelled','disqualified')),
  market_code text not null default 'ZZ',
  invite_id uuid references invites(id),
  attribution_code text references tracking_links(code),
  reward_eligible boolean not null default false,  -- sponsor/cause reward eligibility decided by market policy at join
  joined_at timestamptz not null default now(),
  goal_reached_at timestamptz,
  finalized_at timestamptz,
  status_reason text,
  unique (challenge_id, user_id)
);
create index on enrollments (user_id);

-- ───────────── Activities & review ─────────────
create table activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  client_id uuid not null,                 -- device idempotency key
  source text not null check (source in ('gps_app','manual','evidence','simulated','staff_seed')),
  source_external_id text,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  elapsed_s int not null,
  moving_s int not null,
  reported_distance_m int not null check (reported_distance_m >= 0),
  status text not null default 'submitted' check (status in ('submitted','pending_review','accepted','rejected')),
  status_reason text,
  anomaly_flags jsonb not null default '[]'::jsonb,
  duplicate_of uuid references activities(id),
  recorded_offline boolean not null default false,
  device_meta jsonb not null default '{}'::jsonb,
  segments jsonb,                          -- time-stamped distance segments (no coordinates)
  note text,
  submitted_at timestamptz not null default now(),
  unique (user_id, client_id),
  unique (source, source_external_id),
  check (ended_at > started_at)
);
create index on activities (user_id, started_at);
create index on activities (status) where status = 'pending_review';

-- Raw GPS traces: restricted table, retention-limited, never exposed outside review tooling.
create table activity_traces (
  activity_id uuid primary key references activities(id) on delete cascade,
  points jsonb not null,
  retain_until timestamptz not null
);

create table evidence_files (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  storage_key text not null unique,
  content_type text not null,
  size_bytes int not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);

create table review_decisions (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  decision text not null check (decision in ('accept','reject')),
  reason_code text not null,
  note text,
  automated boolean not null default false,
  actor_id uuid references users(id),
  created_at timestamptz not null default now()
);

create table appeals (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  message text not null,
  status text not null default 'open' check (status in ('open','upheld','denied')),
  resolved_by uuid references users(id),
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index appeals_one_open on appeals (activity_id) where status = 'open';

create table challenge_credits (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references enrollments(id) on delete cascade,
  activity_id uuid not null references activities(id) on delete cascade,
  credited_m int not null check (credited_m >= 0),
  reasons text[] not null,
  status text not null check (status in ('provisional','approved','void')),
  computed_at timestamptz not null default now(),
  unique (enrollment_id, activity_id)       -- no double credit
);

-- ───────────── Sponsors, causes, rewards ─────────────
create table organizations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('sponsor','beneficiary')),
  name text not null,
  url text,
  registration_ref text,                    -- e.g. charity registration number
  created_at timestamptz not null default now()
);

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null unique references challenges(id),
  kind text not null check (kind in ('sponsor','cause')),
  sponsor_id uuid not null references organizations(id),
  beneficiary_id uuid references organizations(id),
  reward_description text not null,
  allocation text not null check (allocation in ('guaranteed','reserved_at_join','first_finishers')),
  quantity int check (quantity > 0),
  rate_minor int,                            -- cause: sponsor contribution per finisher
  cap_minor int,                             -- cause: maximum sponsor contribution
  currency char(3),
  status text not null default 'draft' check (status in ('draft','approved','closed')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_test boolean not null default false
);

create table reward_entitlements (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  enrollment_id uuid not null unique references enrollments(id),  -- one entitlement per enrollment
  slot int,                                                      -- allocation slot when quantity-limited
  status text not null check (status in ('reserved','earned','void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, slot)                                     -- prevents oversubscription
);

create table fulfillments (
  id uuid primary key default gen_random_uuid(),
  entitlement_id uuid not null unique references reward_entitlements(id),
  status text not null default 'pending' check (status in ('pending','issued','claimed','expired','failed')),
  code text,
  issued_at timestamptz,
  claimed_at timestamptz,
  expires_at timestamptz,
  failure_reason text,
  is_test boolean not null default true
);

create table cause_ledger (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  kind text not null check (kind in ('projected','obligation','sent','beneficiary_confirmed')),
  amount_minor bigint not null,
  currency char(3) not null,
  note text,
  receipt_url text,                          -- redacted receipt / partner confirmation
  idempotency_key text unique,
  actor_id uuid references users(id),
  created_at timestamptz not null default now()
);

-- ───────────── Financial sandbox ─────────────
create table paid_pools (
  challenge_id uuid primary key references challenges(id),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  entry_minor int not null check (entry_minor > 0),
  fee_bps int not null check (fee_bps between 0 and 10000),
  environment text not null default 'sandbox' check (environment in ('sandbox','live')),
  params_version int not null default 1
);

create table payment_intents (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null unique references enrollments(id),
  provider text not null,
  provider_ref text not null unique,
  amount_minor int not null,
  currency char(3) not null,
  status text not null default 'created' check (status in ('created','authorized','captured','failed','expired','refunded','cancelled')),
  checkout_expires_at timestamptz not null,
  is_test boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  type text not null,
  provider_ref text,
  payload jsonb not null,
  signature_valid boolean not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)                -- duplicate callbacks are no-ops
);

create table ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('authorization','capture','refund','bonus','fee','reversal','payout','adjustment')),
  challenge_id uuid references challenges(id),
  idempotency_key text not null unique,
  memo text not null default '',
  reverses_id uuid references ledger_transactions(id),
  is_test boolean not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

-- Signed amounts: debits positive, credits negative. Each transaction sums to zero per currency.
create table ledger_entries (
  id bigserial primary key,
  txn_id uuid not null references ledger_transactions(id),
  account text not null,                     -- e.g. 'provider_clearing', 'pool:<challenge>', 'user:<id>:payable', 'platform:fees'
  user_id uuid,
  amount_minor bigint not null check (amount_minor <> 0),
  currency char(3) not null
);
create index on ledger_entries (txn_id);
create index on ledger_entries (account);

create or replace function ledger_check_balanced() returns trigger language plpgsql as $$
declare bad record;
begin
  for bad in select currency, sum(amount_minor) s from ledger_entries where txn_id = new.txn_id group by currency having sum(amount_minor) <> 0 loop
    raise exception 'ledger transaction % unbalanced in % by %', new.txn_id, bad.currency, bad.s;
  end loop;
  return null;
end $$;
create constraint trigger ledger_balanced after insert on ledger_entries deferrable initially deferred for each row execute function ledger_check_balanced();

create or replace function forbid_mutation() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;
create trigger ledger_entries_immutable before update or delete on ledger_entries for each row execute function forbid_mutation();
create trigger ledger_txn_immutable before update or delete on ledger_transactions for each row execute function forbid_mutation();

create table settlements (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null unique references challenges(id),   -- one settlement per challenge
  rule_version_id uuid references rule_versions(id),
  inputs jsonb not null,                    -- snapshot: credits, outcomes
  result jsonb not null,                    -- fee calc, lines
  inputs_hash text not null,
  is_test boolean not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

-- Post-finalization corrections. Reviewers can only PROPOSE; finance/admin approve, which posts to the ledger.
create table settlement_adjustments (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements(id),
  enrollment_id uuid references enrollments(id),
  kind text not null check (kind in ('late_completion','hold_payout')),
  status text not null default 'proposed' check (status in ('proposed','posted','rejected')),
  reason text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  txn_id uuid references ledger_transactions(id),
  idempotency_key text not null unique,
  actor_id uuid references users(id),        -- proposer
  approved_by uuid references users(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table payout_jobs (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid references settlements(id),
  user_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  status text not null default 'queued' check (status in ('queued','pending_identity','blocked_country','sent','failed')),
  attempts int not null default 0,
  last_error text,
  idempotency_key text not null unique,
  is_test boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Membership (sandbox) ─────────────
create table memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  plan text not null check (plan in ('crew_plus','host_pro')),
  channel text not null check (channel in ('sandbox','app_store','play','web')),
  status text not null check (status in ('trial','active','grace','expired','cancelled','refunded')),
  current_period_end timestamptz not null,
  auto_renew boolean not null default true,
  is_test boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index memberships_one_live on memberships (user_id, plan) where status in ('trial','active','grace','cancelled');

create table membership_events (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id) on delete cascade,
  type text not null,
  event_key text not null unique,
  created_at timestamptz not null default now()
);

-- ───────────── Analytics, messaging, ops ─────────────
create table attribution_touches (
  id uuid primary key default gen_random_uuid(),
  anon_id text not null,
  user_id uuid references users(id) on delete set null,
  code text not null references tracking_links(code),
  landing_path text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null            -- attribution scope (30 days)
);
create index on attribution_touches (anon_id);

create table product_events (
  id bigserial primary key,
  name text not null,
  user_id uuid references users(id) on delete set null,
  anon_id text,
  challenge_id uuid references challenges(id),
  attribution_code text,
  market_code text,
  props jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  is_internal boolean not null default false,   -- staff/demo/test excluded from cohorts
  occurred_at timestamptz not null default now()
);
create index on product_events (name, occurred_at);
create index on product_events (user_id, name);

create table message_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  to_address text,                           -- cleared after send for non-auth mail
  template text not null,
  kind text not null check (kind in ('auth','transactional','reminder','marketing','ops')),
  channel text not null default 'email',
  dedupe_key text not null unique,
  status text not null default 'queued' check (status in ('queued','sent','failed','suppressed')),
  attempts int not null default 0,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  last_error text,
  subject text,
  body text,
  link text,
  created_at timestamptz not null default now()
);
create index on message_deliveries (status, scheduled_for);

create table audit_log (
  id bigserial primary key,
  actor_id uuid references users(id) on delete set null,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  reason text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create trigger audit_immutable before update or delete on audit_log for each row execute function forbid_mutation();

create table job_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null,
  status text not null check (status in ('running','ok','failed')),
  detail jsonb not null default '{}'::jsonb,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table support_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete set null,
  subject text not null,
  body text not null,
  status text not null default 'open' check (status in ('open','pending','resolved')),
  resolution text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  locale text not null default 'en',
  kind text not null check (kind in ('blog','comparison','help','legal')),
  title text not null,
  summary text not null,
  body_md text not null,
  status text not null check (status in ('draft','demo','review','published')),
  indexable boolean not null default false,
  verified_on date,                          -- date facts (fees, payouts, eligibility) were verified
  updated_at timestamptz not null default now(),
  unique (slug, locale, kind)
);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);

-- ───────────── Row-level security (defense in depth behind server authorization) ─────────────
grant select, insert, update on all tables in schema public to mc_app;
grant usage, select on all sequences in schema public to mc_app;
grant all on all tables in schema public to mc_service;
grant usage, select on all sequences in schema public to mc_service;
-- the app role may never mutate ledgers, settlements or audit history directly
revoke insert, update on ledger_transactions, ledger_entries, settlements, settlement_adjustments, payout_jobs, payment_events, market_policies from mc_app;
revoke update on audit_log from mc_app;
revoke all on activity_traces, evidence_files from mc_app;
grant select on activity_traces, evidence_files to mc_app;

alter table activities enable row level security;
create policy activities_owner on activities for all to mc_app using (user_id = app_user_id() or app_has_role('reviewer') or app_has_role('admin')) with check (user_id = app_user_id() or app_has_role('reviewer') or app_has_role('admin'));

alter table activity_traces enable row level security;
create policy traces_reviewer on activity_traces for select to mc_app using (app_has_role('reviewer') or app_has_role('admin'));

alter table evidence_files enable row level security;
create policy evidence_owner on evidence_files for select to mc_app using (
  app_has_role('reviewer') or app_has_role('admin') or exists (select 1 from activities a where a.id = activity_id and a.user_id = app_user_id()));

alter table challenge_credits enable row level security;
create policy credits_read on challenge_credits for select to mc_app using (true);  -- aggregates only; no location data
create policy credits_write on challenge_credits for insert to mc_app with check (exists (select 1 from enrollments e where e.id = enrollment_id and e.user_id = app_user_id()) or app_has_role('reviewer') or app_has_role('admin'));
grant delete on challenge_credits to mc_app;
create policy credits_delete on challenge_credits for delete to mc_app using (exists (select 1 from enrollments e where e.id = enrollment_id and e.user_id = app_user_id()));
create policy credits_update on challenge_credits for update to mc_app using (exists (select 1 from enrollments e where e.id = enrollment_id and e.user_id = app_user_id()) or app_has_role('reviewer') or app_has_role('admin'));

alter table appeals enable row level security;
create policy appeals_owner on appeals for all to mc_app using (user_id = app_user_id() or app_has_role('reviewer') or app_has_role('admin')) with check (user_id = app_user_id() or app_has_role('reviewer') or app_has_role('admin'));

alter table payment_intents enable row level security;
create policy payments_owner on payment_intents for select to mc_app using (
  app_has_role('finance') or app_has_role('admin') or exists (select 1 from enrollments e where e.id = enrollment_id and e.user_id = app_user_id()));

alter table ledger_entries enable row level security;
create policy ledger_owner on ledger_entries for select to mc_app using (user_id = app_user_id() or app_has_role('finance') or app_has_role('admin'));

grant insert on settlement_adjustments to mc_app;
alter table settlement_adjustments enable row level security;
create policy adj_propose on settlement_adjustments for insert to mc_app with check (status = 'proposed' and txn_id is null and (app_has_role('reviewer') or app_has_role('admin')));
create policy adj_read on settlement_adjustments for select to mc_app using (app_has_role('finance') or app_has_role('admin') or app_has_role('reviewer'));

alter table consent_records enable row level security;
create policy consent_owner on consent_records for all to mc_app using (user_id = app_user_id() or app_has_role('admin')) with check (user_id = app_user_id());

alter table sessions enable row level security;
create policy sessions_owner on sessions for all to mc_app using (user_id = app_user_id()) with check (user_id = app_user_id());

-- Narrow, owner-checked write path for raw traces (the app role cannot write the traces table directly).
create or replace function store_activity_trace(p_activity uuid, p_points jsonb, p_days int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('role', true) <> 'mc_service' and not exists (select 1 from activities where id = p_activity and user_id = app_user_id()) then
    raise exception 'trace owner mismatch';
  end if;
  insert into activity_traces(activity_id, points, retain_until) values (p_activity, p_points, now() + make_interval(days => p_days)) on conflict do nothing;
end $$;
revoke all on function store_activity_trace(uuid, jsonb, int) from public;
grant execute on function store_activity_trace(uuid, jsonb, int) to mc_app, mc_service;
