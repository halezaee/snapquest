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
  theme       text default 'pixel' check (theme in ('pixel','digicam','wedding')),   -- host-chosen look for the event's guest pages (v1.0.13, wedding v1.0.19; null = pixel)
  stamp_bg    text check (stamp_bg ~ '^#[0-9a-f]{6}$'),   -- event-name stamp box colour (v1.0.11; null = #ffffff)
  stamp_fg    text check (stamp_fg ~ '^#[0-9a-f]{6}$'),   -- event-name stamp text colour (v1.0.11; null = #111111)
  closed_at   timestamptz,
  created_at  timestamptz not null default now()
);
alter table eventcam.events add column if not exists stamp_bg text check (stamp_bg ~ '^#[0-9a-f]{6}$');
alter table eventcam.events add column if not exists stamp_fg text check (stamp_fg ~ '^#[0-9a-f]{6}$');
-- v1.0.13: theme per event, chosen by the host ('pixel' | 'digicam' | 'wedding' (v1.0.19); null = pixel)
alter table eventcam.events alter column theme drop not null;
alter table eventcam.events alter column theme set default 'pixel';
alter table eventcam.events drop constraint if exists events_theme_check;
alter table eventcam.events add constraint events_theme_check check (theme in ('pixel','digicam','wedding'));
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
