# PrimeMeet Supabase & Cloudflare Worker Web Push Setup

## 1. Database Schema & Migrations
1. Run `/supabase/schema.sql` in your Supabase **SQL Editor** for initial core tables (`profiles`, `meetings`, `reminders`, etc.).
2. Run `/supabase/migrations/20261214_primemeet_pwa_push.sql` (single consolidated, idempotent migration) in the Supabase **SQL Editor** to reconcile and provision:
   - `push_subscriptions` (12 reconciled columns: `id`, `user_id`, `endpoint`, `subscription`, `p256dh`, `auth`, `device_label`, `platform`, `is_active`, `last_used_at`, `created_at`, `updated_at`, plus RLS, grants, and `NOTIFY pgrst, 'reload schema'`)
   - `notification_preferences`
   - `scheduled_notifications`
   - `notification_delivery_logs`
   - `meetings.push_reminder_intervals`

## 2. VAPID Configuration (Dashboard-Only, No Terminal Required)
Web Push VAPID signing runs inside the Cloudflare Worker (`/workers/push-cron-worker.ts`) so `VAPID_PRIVATE_KEY` is stored exclusively as a **Cloudflare Worker Secret**.

### Google AI Studio (Preview Build)
- Add `VITE_VAPID_PUBLIC_KEY` (public key only — never add `VAPID_PRIVATE_KEY`).

### Cloudflare Dashboard (`Workers & Pages -> primemeet -> Settings -> Variables and Secrets`)
- `VITE_VAPID_PUBLIC_KEY` — **Variable** (available to both Vite build and Worker runtime)
- `VAPID_SUBJECT` — **Variable** (e.g. `mailto:support@koastatech.com`)
- `VAPID_PRIVATE_KEY` — **Secret** (encrypted at rest; never exposed to client bundles or API responses)
- `SUPABASE_URL` — **Variable**
- `SUPABASE_ANON_KEY` — **Variable**
- `SUPABASE_SERVICE_ROLE_KEY` — **Secret** (enables scheduled background Web Push cron dispatch every minute)
- `CRON_SECRET` — **Secret** (optional; used when invoking existing `send-due-reminders` email function)
