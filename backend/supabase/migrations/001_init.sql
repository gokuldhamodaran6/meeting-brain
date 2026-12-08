-- Meeting Brain backend, first migration. Apply to a new Supabase project.
-- No transcript, audio or file content is ever stored here.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null, created_at timestamptz not null default now(),
  plan text not null default 'free', is_staff boolean not null default false);
alter table public.profiles enable row level security;
create policy "own profile read" on public.profiles for select using (auth.uid() = id);

create table public.events (
  id bigint generated always as identity primary key,
  device_id uuid not null, name text not null check (name in ('install','app_open','onboarded','brief_generated','meeting_started','meeting_ended','reply_used','script_used','practice_used','claude_connected','update_installed','signed_in')),
  props jsonb not null default '{}'::jsonb check (pg_column_size(props) < 512),
  app_version text, platform text, at timestamptz not null default now());
alter table public.events enable row level security;
create policy "anyone can insert events" on public.events for insert to anon, authenticated with check (true);
create index events_name_at on public.events (name, at);

create table public.announcements (
  id bigint generated always as identity primary key,
  title text not null, body text not null, min_version text, max_version text,
  starts_at timestamptz not null default now(), ends_at timestamptz);
alter table public.announcements enable row level security;
create policy "announcements are public" on public.announcements for select to anon, authenticated using (starts_at <= now() and (ends_at is null or ends_at > now()));

create table public.releases (
  version text primary key, channel text not null default 'stable', notes text,
  mac_url text, win_url text, released_at timestamptz not null default now());
alter table public.releases enable row level security;
create policy "releases are public" on public.releases for select to anon, authenticated using (true);

-- Funnel view for the owner (service role only; no policy grants it to anon).
create view public.funnel_daily with (security_invoker = true) as
select date_trunc('day', at) as day,
  count(distinct device_id) filter (where name = 'install') as installs,
  count(distinct device_id) filter (where name = 'onboarded') as onboarded,
  count(distinct device_id) filter (where name = 'meeting_started') as first_meeting,
  count(distinct device_id) filter (where name = 'app_open') as active
from public.events group by 1;

-- Founder / owner access. Only these emails may open the owner console.
create table if not exists public.owners (
  email text primary key,
  created_at timestamptz not null default now()
);
alter table public.owners enable row level security;
insert into public.owners (email) values ('gokuldhamodaran6@gmail.com') on conflict do nothing;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.owners where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
-- Owners can read the owner list; nobody can write it from the client.
drop policy if exists owners_read on public.owners;
create policy owners_read on public.owners for select using (public.is_owner());
