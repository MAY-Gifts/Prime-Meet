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

-- 9. V2.0 Additive Extensions: Multi-User Email Integration, Attendees, Invitations & Client Report Vault
alter table public.meetings add column if not exists event_uid text;
alter table public.meetings add column if not exists event_sequence integer not null default 0;
update public.meetings set event_uid = id::text || '@primemeet.app' where event_uid is null or trim(event_uid) = '';
alter table public.meetings alter column event_uid set default (gen_random_uuid()::text || '@primemeet.app');

create table if not exists public.email_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_type text not null default 'custom_smtp'
    check (provider_type in ('custom_smtp', 'gmail_oauth', 'microsoft_oauth', 'hosted_provider')),
  sender_name text not null check (char_length(trim(sender_name)) > 0),
  sender_email text not null check (sender_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  smtp_host text not null check (char_length(trim(smtp_host)) > 0),
  smtp_port integer not null check (smtp_port between 1 and 65535),
  encryption_protocol text not null check (encryption_protocol in ('SSL/TLS', 'STARTTLS')),
  smtp_username text not null check (char_length(trim(smtp_username)) > 0),
  transport_type text not null default 'direct_ssl'
    check (transport_type in ('direct_ssl', 'starttls_relay', 'oauth_api')),
  is_active boolean not null default true,
  is_primary boolean not null default true,
  connection_status text not null default 'not_configured'
    check (connection_status in ('not_configured', 'testing', 'connected', 'error', 'disconnected')),
  last_tested_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_email_integrations_user on public.email_integrations (user_id, is_active, is_primary);
create unique index if not exists uq_email_integrations_primary_active
  on public.email_integrations (user_id) where (is_primary = true and is_active = true);

create table if not exists public.email_integration_secrets (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null unique references public.email_integrations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  key_version integer not null default 1,
  wrapped_dek text not null,
  dek_iv text not null,
  encrypted_payload text not null,
  payload_iv text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_attendees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  name text not null default '',
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  response_status text not null default 'NEEDS-ACTION'
    check (response_status in ('NEEDS-ACTION', 'ACCEPTED', 'DECLINED', 'TENTATIVE')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_meeting_attendees_meeting_email on public.meeting_attendees (meeting_id, lower(email));
create index if not exists idx_meeting_attendees_user_meeting on public.meeting_attendees (user_id, meeting_id);

create table if not exists public.meeting_invitations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  attendee_id uuid references public.meeting_attendees(id) on delete set null,
  integration_id uuid references public.email_integrations(id) on delete set null,
  provider_type text not null default 'custom_smtp',
  sender_email text not null,
  recipient_email text not null,
  recipient_name text not null default '',
  event_uid text not null,
  event_sequence integer not null default 0,
  invitation_method text not null default 'REQUEST' check (invitation_method in ('REQUEST', 'CANCEL')),
  invitation_status text not null default 'PENDING'
    check (invitation_status in ('DRAFT', 'PENDING', 'SENT', 'FAILED', 'ACCEPTED', 'DECLINED', 'TENTATIVE', 'CANCELLED')),
  idempotency_key text,
  provider_message_id text,
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_meeting_invitations_meeting_seq on public.meeting_invitations (meeting_id, event_sequence, created_at desc);
create unique index if not exists uq_meeting_invitations_idempotency on public.meeting_invitations (idempotency_key) where (idempotency_key is not null);

create table if not exists public.email_audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  integration_id uuid references public.email_integrations(id) on delete set null,
  action text not null check (action in ('save_config', 'test_connection', 'set_primary', 'disconnect', 'send_invitation', 'send_update', 'send_cancellation', 'rate_limited')),
  transport_type text not null default 'none',
  outcome text not null check (outcome in ('success', 'failure')),
  error_code text,
  created_at timestamptz not null default now()
);

create table if not exists public.client_spaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_client_spaces_user_name on public.client_spaces (user_id, lower(trim(name)));

create table if not exists public.report_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_id uuid not null references public.client_spaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_report_folders_space_name on public.report_folders (space_id, lower(trim(name)));

create table if not exists public.report_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_id uuid not null references public.client_spaces(id) on delete cascade,
  folder_id uuid not null references public.report_folders(id) on delete cascade,
  file_name text not null check (char_length(trim(file_name)) > 0),
  mime_type text not null default 'application/octet-stream',
  file_size bigint not null default 0 check (file_size >= 0),
  storage_path text not null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.email_integrations enable row level security;
alter table public.email_integration_secrets enable row level security;
alter table public.meeting_attendees enable row level security;
alter table public.meeting_invitations enable row level security;
alter table public.email_audit_logs enable row level security;
alter table public.client_spaces enable row level security;
alter table public.report_folders enable row level security;
alter table public.report_files enable row level security;

drop policy if exists "Users can view own email integrations" on public.email_integrations;
create policy "Users can view own email integrations" on public.email_integrations for select using (auth.uid() = user_id);
drop policy if exists "Users can update own email integrations" on public.email_integrations;
create policy "Users can update own email integrations" on public.email_integrations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own email integrations" on public.email_integrations;
create policy "Users can delete own email integrations" on public.email_integrations for delete using (auth.uid() = user_id);

drop policy if exists "Users can view own meeting attendees" on public.meeting_attendees;
create policy "Users can view own meeting attendees" on public.meeting_attendees for select using (auth.uid() = user_id);
drop policy if exists "Users can insert own meeting attendees" on public.meeting_attendees;
create policy "Users can insert own meeting attendees" on public.meeting_attendees for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update own meeting attendees" on public.meeting_attendees;
create policy "Users can update own meeting attendees" on public.meeting_attendees for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own meeting attendees" on public.meeting_attendees;
create policy "Users can delete own meeting attendees" on public.meeting_attendees for delete using (auth.uid() = user_id);

drop policy if exists "Users can view own meeting invitations" on public.meeting_invitations;
create policy "Users can view own meeting invitations" on public.meeting_invitations for select using (auth.uid() = user_id);

drop policy if exists "Users can view own email audit logs" on public.email_audit_logs;
create policy "Users can view own email audit logs" on public.email_audit_logs for select using (auth.uid() = user_id);

drop policy if exists "Users can manage own client spaces" on public.client_spaces;
create policy "Users can manage own client spaces" on public.client_spaces for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can manage own report folders" on public.report_folders;
create policy "Users can manage own report folders" on public.report_folders for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can manage own report files" on public.report_files;
create policy "Users can manage own report files" on public.report_files for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

do $$ begin
  insert into storage.buckets (id, name, public) values ('client-reports', 'client-reports', false) on conflict (id) do nothing;
  drop policy if exists "Users can upload own report objects" on storage.objects;
  create policy "Users can upload own report objects" on storage.objects for insert to authenticated with check (bucket_id = 'client-reports' and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "Users can read own report objects" on storage.objects;
  create policy "Users can read own report objects" on storage.objects for select to authenticated using (bucket_id = 'client-reports' and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "Users can delete own report objects" on storage.objects;
  create policy "Users can delete own report objects" on storage.objects for delete to authenticated using (bucket_id = 'client-reports' and (storage.foldername(name))[1] = auth.uid()::text);
exception when others then null;
end $$;

-- 10. Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
