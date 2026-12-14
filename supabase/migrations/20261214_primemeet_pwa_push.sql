-- PrimeMeet 2.0: Consolidated Push Notification Schema Reconciliation & PWA Push Architecture
-- Migration: 20261214_primemeet_pwa_push.sql
-- Safe & idempotent: preserves all existing push_subscriptions rows and user data.
-- Run in Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- 0. Ensure shared updated_at trigger helper exists (self-contained)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Extend public.meetings with optional multi-interval push overrides
alter table public.meetings
  add column if not exists push_reminder_intervals integer[];

do $$ begin
  alter table public.meetings
    add constraint chk_meetings_push_intervals
    check (
      push_reminder_intervals is null
      or push_reminder_intervals <@ array[1440, 720, 60, 30, 15, 5, 0]::integer[]
    );
exception
  when duplicate_object then null;
end $$;

-- 2. Reconcile public.push_subscriptions in place (DO NOT drop or recreate)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~* '^https://'),
  subscription jsonb not null default '{}'::jsonb,
  p256dh text not null default '',
  auth text not null default '',
  device_label text not null default 'Web Push Device',
  platform text not null default 'web',
  is_active boolean not null default true,
  last_used_at timestamptz default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Add any missing columns safely without disturbing existing rows
alter table public.push_subscriptions
  add column if not exists subscription jsonb;
alter table public.push_subscriptions
  add column if not exists p256dh text;
alter table public.push_subscriptions
  add column if not exists auth text;
alter table public.push_subscriptions
  add column if not exists device_label text;
alter table public.push_subscriptions
  add column if not exists platform text;
alter table public.push_subscriptions
  add column if not exists is_active boolean;
alter table public.push_subscriptions
  add column if not exists last_used_at timestamptz;
alter table public.push_subscriptions
  add column if not exists created_at timestamptz;
alter table public.push_subscriptions
  add column if not exists updated_at timestamptz;

-- Backfill existing records cleanly before tightening defaults/NOT NULL
update public.push_subscriptions
set
  p256dh = coalesce(
    nullif(p256dh, ''),
    nullif(subscription->'keys'->>'p256dh', ''),
    ''
  ),
  auth = coalesce(
    nullif(auth, ''),
    nullif(subscription->'keys'->>'auth', ''),
    ''
  ),
  subscription = case
    when subscription is null or subscription = '{}'::jsonb then
      jsonb_build_object(
        'endpoint', endpoint,
        'expirationTime', null,
        'keys', jsonb_build_object(
          'p256dh', coalesce(nullif(p256dh, ''), ''),
          'auth', coalesce(nullif(auth, ''), '')
        )
      )
    else subscription
  end,
  device_label = coalesce(
    nullif(trim(device_label), ''),
    case
      when endpoint ilike '%fcm.googleapis.com%' or endpoint ilike '%updates.push.services.mozilla.com%' then
        case
          when endpoint ilike '%fcm.googleapis.com%' then 'Chrome / Edge Push Device'
          else 'Firefox Push Device'
        end
      when endpoint ilike '%web.push.apple.com%' or endpoint ilike '%push.apple.com%' then 'Apple Safari Push Device'
      when endpoint ilike '%notify.windows.com%' then 'Windows Push Device'
      else 'Web Push Device'
    end
  ),
  platform = coalesce(
    nullif(trim(platform), ''),
    case
      when endpoint ilike '%fcm.googleapis.com%' then 'fcm'
      when endpoint ilike '%web.push.apple.com%' or endpoint ilike '%push.apple.com%' then 'apns'
      when endpoint ilike '%updates.push.services.mozilla.com%' then 'mozilla'
      when endpoint ilike '%notify.windows.com%' then 'wns'
      else 'web'
    end
  ),
  is_active = coalesce(is_active, true),
  last_used_at = coalesce(last_used_at, updated_at, created_at, now()),
  created_at = coalesce(created_at, now()),
  updated_at = coalesce(updated_at, created_at, now());

-- Apply consistent column defaults and non-null guarantees
alter table public.push_subscriptions
  alter column subscription set default '{}'::jsonb,
  alter column subscription set not null,
  alter column p256dh set default '',
  alter column p256dh set not null,
  alter column auth set default '',
  alter column auth set not null,
  alter column device_label set default 'Web Push Device',
  alter column device_label set not null,
  alter column platform set default 'web',
  alter column platform set not null,
  alter column is_active set default true,
  alter column is_active set not null,
  alter column last_used_at set default now(),
  alter column created_at set default now(),
  alter column created_at set not null,
  alter column updated_at set default now(),
  alter column updated_at set not null;

-- Ensure unique endpoint constraint/index for upsert(onConflict: 'endpoint')
do $$ begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'push_subscriptions'
      and c.contype in ('u', 'p')
      and pg_get_constraintdef(c.oid) ~* '\(endpoint\)'
  ) then
    alter table public.push_subscriptions
      add constraint uq_push_subscriptions_endpoint unique (endpoint);
  end if;
exception
  when duplicate_table or duplicate_object then null;
end $$;

do $$ begin
  alter table public.push_subscriptions
    add constraint chk_push_subscriptions_endpoint_https
    check (endpoint ~* '^https://');
exception
  when duplicate_object then null;
end $$;

-- 3. Notification Preferences (Per-user reminder intervals & channels)
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default false,
  email_enabled boolean not null default false,
  reminder_intervals integer[] not null default array[1440, 60, 15]::integer[]
    check (reminder_intervals <@ array[1440, 720, 60, 30, 15, 5, 0]::integer[]),
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start time,
  quiet_hours_end time,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Scheduled Push Notifications Queue (Deduplicated per meeting + interval)
create table if not exists public.scheduled_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  interval_minutes integer not null check (interval_minutes in (1440, 720, 60, 30, 15, 5, 0)),
  scheduled_for timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (meeting_id, interval_minutes)
);

-- 5. Notification Delivery Logs (Audit & troubleshooting trail)
create table if not exists public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scheduled_notification_id uuid references public.scheduled_notifications(id) on delete set null,
  subscription_id uuid references public.push_subscriptions(id) on delete set null,
  meeting_id uuid references public.meetings(id) on delete set null,
  status text not null check (status in ('sent', 'failed', 'expired', 'skipped')),
  http_status integer,
  error_message text,
  delivered_at timestamptz not null default now()
);

-- 6. Performance Indexes
create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id, created_at desc);

create index if not exists idx_push_subscriptions_user_active
  on public.push_subscriptions (user_id, is_active, created_at desc);

create index if not exists idx_scheduled_notifications_due
  on public.scheduled_notifications (status, scheduled_for);

create index if not exists idx_scheduled_notifications_user_meeting
  on public.scheduled_notifications (user_id, meeting_id);

create index if not exists idx_notification_delivery_logs_user_time
  on public.notification_delivery_logs (user_id, delivered_at desc);

-- 7. Updated-At Triggers
drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_notification_preferences_updated_at on public.notification_preferences;
create trigger trg_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

drop trigger if exists trg_scheduled_notifications_updated_at on public.scheduled_notifications;
create trigger trg_scheduled_notifications_updated_at
  before update on public.scheduled_notifications
  for each row execute function public.set_updated_at();

-- 8. Automatically cancel pending push reminders if a meeting leaves Scheduled status
create or replace function public.cancel_push_on_meeting_status_change()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if new.status <> 'Scheduled' then
    update public.scheduled_notifications
      set status = 'cancelled',
          updated_at = now()
      where meeting_id = new.id
        and status in ('pending', 'failed');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_meetings_cancel_push on public.meetings;
create trigger trg_meetings_cancel_push
  after update of status on public.meetings
  for each row execute function public.cancel_push_on_meeting_status_change();

-- 9. Strict Row Level Security (RLS)
alter table public.push_subscriptions enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.scheduled_notifications enable row level security;
alter table public.notification_delivery_logs enable row level security;

-- push_subscriptions policies
drop policy if exists "Users can view own push subscriptions" on public.push_subscriptions;
create policy "Users can view own push subscriptions"
  on public.push_subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own push subscriptions" on public.push_subscriptions;
create policy "Users can insert own push subscriptions"
  on public.push_subscriptions for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own push subscriptions" on public.push_subscriptions;
create policy "Users can update own push subscriptions"
  on public.push_subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own push subscriptions" on public.push_subscriptions;
create policy "Users can delete own push subscriptions"
  on public.push_subscriptions for delete
  using (auth.uid() = user_id);

-- notification_preferences policies
drop policy if exists "Users can view own notification preferences" on public.notification_preferences;
create policy "Users can view own notification preferences"
  on public.notification_preferences for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own notification preferences" on public.notification_preferences;
create policy "Users can insert own notification preferences"
  on public.notification_preferences for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own notification preferences" on public.notification_preferences;
create policy "Users can update own notification preferences"
  on public.notification_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own notification preferences" on public.notification_preferences;
create policy "Users can delete own notification preferences"
  on public.notification_preferences for delete
  using (auth.uid() = user_id);

-- scheduled_notifications policies
drop policy if exists "Users can view own scheduled notifications" on public.scheduled_notifications;
create policy "Users can view own scheduled notifications"
  on public.scheduled_notifications for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own scheduled notifications" on public.scheduled_notifications;
create policy "Users can insert own scheduled notifications"
  on public.scheduled_notifications for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own scheduled notifications" on public.scheduled_notifications;
create policy "Users can update own scheduled notifications"
  on public.scheduled_notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own scheduled notifications" on public.scheduled_notifications;
create policy "Users can delete own scheduled notifications"
  on public.scheduled_notifications for delete
  using (auth.uid() = user_id);

-- notification_delivery_logs policies (read-only for authenticated owner; inserts via service role)
drop policy if exists "Users can view own delivery logs" on public.notification_delivery_logs;
create policy "Users can view own delivery logs"
  on public.notification_delivery_logs for select
  using (auth.uid() = user_id);

-- 10. Verify Data API Permissions & Reload PostgREST Schema Cache
grant usage on schema public to anon, authenticated, service_role;

revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

revoke all on public.notification_preferences from anon;
grant select, insert, update, delete on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;

revoke all on public.scheduled_notifications from anon;
grant select, insert, update, delete on public.scheduled_notifications to authenticated;
grant all on public.scheduled_notifications to service_role;

revoke all on public.notification_delivery_logs from anon;
grant select on public.notification_delivery_logs to authenticated;
grant all on public.notification_delivery_logs to service_role;

notify pgrst, 'reload schema';
