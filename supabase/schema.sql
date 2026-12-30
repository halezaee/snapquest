-- SnapQuest (event disposable camera) schema. Supabase project "event-camera".
-- Tables live in the private schema "eventcam" which is NOT exposed to the REST API.
-- All access goes through the Edge Function "api" (service connection), which checks
-- the host's Supabase Auth JWT or the guest's session token.

create schema if not exists eventcam;
revoke all on schema eventcam from public, anon, authenticated;

create table if not exists eventcam.events (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  event_date  date not null,
  ends_at     timestamptz not null,
  cameras     int  not null check (cameras between 1 and 500),
  shots       int  not null check (shots between 1 and 100),
  reveal      text not null default 'after' check (reveal in ('after','instant')),
  theme       text default 'pixel' check (theme in ('pixel','digicam','wedding','polaroid')),   -- host-chosen look for the event's guest pages (v1.0.13, wedding v1.0.19, polaroid v1.0.25; null = pixel)
  stamp_bg    text check (stamp_bg ~ '^#[0-9a-f]{6}$'),   -- event-name stamp box colour (v1.0.11; null = #ffffff)
  stamp_fg    text check (stamp_fg ~ '^#[0-9a-f]{6}$'),   -- event-name stamp text colour (v1.0.11; null = #111111)
  closed_at   timestamptz,
  created_at  timestamptz not null default now()
);
alter table eventcam.events add column if not exists stamp_bg text check (stamp_bg ~ '^#[0-9a-f]{6}$');
alter table eventcam.events add column if not exists stamp_fg text check (stamp_fg ~ '^#[0-9a-f]{6}$');
-- v1.0.13: theme per event, chosen by the host ('pixel' | 'digicam' | 'wedding' (v1.0.19) | 'polaroid' (v1.0.25); null = pixel)
alter table eventcam.events alter column theme drop not null;
alter table eventcam.events alter column theme set default 'pixel';
alter table eventcam.events drop constraint if exists events_theme_check;
alter table eventcam.events add constraint events_theme_check check (theme in ('pixel','digicam','wedding','polaroid'));
create index if not exists events_owner_idx on eventcam.events(owner_id, ends_at desc);

create table if not exists eventcam.guests (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references eventcam.events(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  recovery_code text not null,
  shots_used    int  not null default 0,
  created_at    timestamptz not null default now(),
  unique (event_id, recovery_code)
);
create index if not exists guests_event_idx on eventcam.guests(event_id);

create table if not exists eventcam.guest_sessions (
  token_hash text primary key,
  guest_id   uuid not null references eventcam.guests(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists eventcam.photos (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references eventcam.events(id) on delete cascade,
  guest_id    uuid not null references eventcam.guests(id) on delete cascade,
  seq         int  not null,
  status      text not null default 'pending' check (status in ('pending','done')),
  path        text not null,
  thumb_path  text not null,
  bytes       int,
  taken_at    timestamptz,
  filter      text check (filter in ('dazz','vivid','bw')),  -- film look chosen in the camera (v1.0.5)
  created_at  timestamptz not null default now(),
  uploaded_at timestamptz,
  unique (guest_id, seq)
);
alter table eventcam.photos add column if not exists filter text check (filter in ('dazz','vivid','bw'));
create index if not exists photos_event_idx on eventcam.photos(event_id, guest_id, seq);

create table if not exists eventcam.attempts (
  key text not null,
  at  timestamptz not null default now()
);
create index if not exists attempts_key_idx on eventcam.attempts(key, at);

alter table eventcam.events enable row level security;
alter table eventcam.guests enable row level security;
alter table eventcam.guest_sessions enable row level security;
alter table eventcam.photos enable row level security;
alter table eventcam.attempts enable row level security;
revoke all on all tables in schema eventcam from public, anon, authenticated;

-- Private bucket: 4 MB max per object, JPEG only. No storage policies => only the
-- service role (Edge Function) can sign URLs; clients only get short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 4194304, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 4194304, allowed_mime_types = array['image/jpeg'];

-- ---------------------------------------------------------------------------
-- v1.0.20: photos auto-delete 72 hours after an event ends (Hale's rule: keep the
-- Free plan's 1 GB storage clear). "Ends" = the earlier of ends_at and closed_at
-- (the same moment the photos are revealed). The event row stays, marked with
-- photos_purged_at; its photo rows and storage objects (full + _t thumb) go.
-- pg_cron (hourly) -> eventcam.trigger_purge() -> pg_net POST to the Edge Function
-- "api" action "purge" with header x-purge-secret (Vault secret
-- 'snapquest_purge_secret'; the function compares it with the same Vault value).
-- The function removes the objects through the Storage API (max 500 per run), then
-- eventcam.finish_purge() deletes the rows + stamps the event once none are left.
-- ---------------------------------------------------------------------------
alter table eventcam.events add column if not exists photos_purged_at timestamptz;

create table if not exists eventcam.purge_log (
  id              bigserial primary key,
  run_at          timestamptz not null default now(),
  events_due      int not null default 0,
  events_purged   int not null default 0,
  objects_removed int not null default 0,
  rows_deleted    int not null default 0,
  note            text
);
alter table eventcam.purge_log enable row level security;
revoke all on eventcam.purge_log from public, anon, authenticated;

-- when an event's photos are due to go (null-safe: an event that has not ended yet gives ends_at + 72h)
create or replace function eventcam.purge_at(ends_at timestamptz, closed_at timestamptz)
returns timestamptz language sql immutable as $$
  select least(ends_at, coalesce(closed_at, ends_at)) + interval '72 hours'
$$;

create or replace function eventcam.purge_due(max_events int default 20)
returns table (id uuid, code text, due_at timestamptz)
language sql stable set search_path = '' as $$
  select e.id, e.code, eventcam.purge_at(e.ends_at, e.closed_at)
  from eventcam.events e
  where e.photos_purged_at is null and eventcam.purge_at(e.ends_at, e.closed_at) <= now()
  order by 3 limit max_events
$$;

-- rows + stamp, only once the event has no storage objects left (idempotent)
create or replace function eventcam.finish_purge(eid uuid)
returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  if exists (select 1 from storage.objects o where o.bucket_id = 'photos' and o.name like eid::text || '/%') then
    return -1;
  end if;
  delete from eventcam.photos p where p.event_id = eid;
  get diagnostics n = row_count;
  update eventcam.events set photos_purged_at = now() where id = eid and photos_purged_at is null;
  return n;
end $$;

revoke all on function eventcam.purge_at(timestamptz, timestamptz), eventcam.purge_due(int), eventcam.finish_purge(uuid) from public, anon, authenticated;

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- the Vault secret is created once, out of band:
--   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'snapquest_purge_secret', 'SnapQuest photo purge (pg_cron -> Edge Function api)');
create or replace function eventcam.trigger_purge()
returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://luyyfrhhjiczvugkjblq.supabase.co/functions/v1/api',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-purge-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'snapquest_purge_secret')),
    body := '{"action":"purge"}'::jsonb,
    timeout_milliseconds := 60000)
$$;
revoke all on function eventcam.trigger_purge() from public, anon, authenticated;

-- hourly at :07 (idempotent: cron.schedule with the same name updates the job)
select cron.schedule('snapquest-purge-photos', '7 * * * *', 'select eventcam.trigger_purge()');

-- v1.0.21/22: shared album. Each guest chooses who sees their photos: 'host' (default, private) or 'event' (fellow guests
-- of the same event, in "Album bersama"). The host can switch the whole feature off per event (shared_album, default on).
alter table eventcam.events add column if not exists shared_album boolean not null default true;
alter table eventcam.guests add column if not exists share_mode text not null default 'host';
alter table eventcam.guests drop constraint if exists guests_share_mode_check;
alter table eventcam.guests add constraint guests_share_mode_check check (share_mode in ('host','event'));
alter table eventcam.guests add column if not exists share_chosen_at timestamptz;   -- null = the guest has not picked yet
create index if not exists guests_event_share_idx on eventcam.guests(event_id) where share_mode = 'event';
