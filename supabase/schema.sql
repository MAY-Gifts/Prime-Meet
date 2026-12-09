-- PrimeMeet PostgreSQL Schema & Row Level Security Policies
-- Run this script in your Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- 1. Enums
do $$ begin
  create type public.meeting_category as enum (
    'Discovery',
    'Product Demonstration',
    'POC Review',
    'Technical Discussion',
    'Proposal Presentation',
    'Follow-up',
    'Internal Meeting'
  );
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type public.meeting_status as enum (
    'Scheduled',
    'Completed',
    'Cancelled'
  );
exception
  when duplicate_object then null;
end $$;

-- 2. Profiles Table
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role_title text not null default 'Solutions Architect',
  timezone text not null default 'UTC',
  default_reminder_minutes integer not null default 15
    check (default_reminder_minutes in (15, 30, 60, 1440)),
  default_duration_minutes integer not null default 45
    check (default_duration_minutes in (30, 45, 60, 90)),
  week_starts_on integer not null default 1
    check (week_starts_on in (0, 1)),
  browser_notifications_enabled boolean not null default true,
  email_reminders_enabled boolean not null default false,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure existing deployments upgrade cleanly
alter table public.profiles
  add column if not exists default_duration_minutes integer not null default 45;
alter table public.profiles
  add column if not exists week_starts_on integer not null default 1;

do $$ begin
  alter table public.profiles
    add constraint chk_profiles_default_duration
    check (default_duration_minutes in (30, 45, 60, 90));
exception
  when duplicate_object then null;
end $$;

do $$ begin
  alter table public.profiles
    add constraint chk_profiles_week_starts_on
    check (week_starts_on in (0, 1));
exception
  when duplicate_object then null;
end $$;

-- 3. Meetings Table
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  client_company text not null check (char_length(trim(client_company)) > 0),
  contact_person text not null default '',
  contact_email text not null default ''
    check (contact_email = '' or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  category public.meeting_category not null default 'Discovery',
  meeting_date date not null,
  start_time time not null,
  end_time time not null,
  physical_location text not null default '',
  online_url text not null default ''
    check (online_url = '' or online_url ~* '^https?://'),
  agenda text not null default '',
  notes text not null default '',
  reminder_minutes integer check (reminder_minutes is null or reminder_minutes in (15, 30, 60, 1440)),
  status public.meeting_status not null default 'Scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_time_range check (end_time > start_time)
);

-- 4. Reminders Table
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  minutes_before integer not null check (minutes_before in (15, 30, 60, 1440)),
  remind_at timestamptz not null,
  sent boolean not null default false,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (meeting_id, minutes_before)
);

-- 5. Indexes
create index if not exists idx_meetings_user_date on public.meetings (user_id, meeting_date, start_time);
create index if not exists idx_meetings_user_status on public.meetings (user_id, status);
create index if not exists idx_reminders_user_pending on public.reminders (user_id, sent, remind_at);

-- 6. Updated At Trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_meetings_updated_at on public.meetings;
create trigger trg_meetings_updated_at
  before update on public.meetings
  for each row execute function public.set_updated_at();

-- 7. Auto-create Profile on Signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 8. Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.meetings enable row level security;
alter table public.reminders enable row level security;

-- Profiles RLS
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Meetings RLS
drop policy if exists "Users can view own meetings" on public.meetings;
create policy "Users can view own meetings"
  on public.meetings for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own meetings" on public.meetings;
create policy "Users can insert own meetings"
  on public.meetings for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own meetings" on public.meetings;
create policy "Users can update own meetings"
  on public.meetings for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own meetings" on public.meetings;
create policy "Users can delete own meetings"
  on public.meetings for delete
  using (auth.uid() = user_id);

-- Reminders RLS
drop policy if exists "Users can view own reminders" on public.reminders;
create policy "Users can view own reminders"
  on public.reminders for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own reminders" on public.reminders;
create policy "Users can insert own reminders"
  on public.reminders for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own reminders" on public.reminders;
create policy "Users can update own reminders"
  on public.reminders for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own reminders" on public.reminders;
create policy "Users can delete own reminders"
  on public.reminders for delete
  using (auth.uid() = user_id);

-- 9. Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';

