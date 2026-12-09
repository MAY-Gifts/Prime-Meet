# PrimeMeet Supabase Setup & Background Reminders

## 1. Database Schema & RLS
Run `/supabase/schema.sql` in your Supabase **SQL Editor**. It is safe to re-run when upgrading columns or refreshing the PostgREST schema cache (`notify pgrst, 'reload schema';`).

## 2. Background Email Reminders (Optional)
To receive email reminders even when your browser is closed, deploy the included Edge Function:

```bash
supabase functions deploy send-due-reminders --no-verify-jwt
supabase secrets set \
  RESEND_API_KEY="re_..." \
  REMINDER_FROM_EMAIL="PrimeMeet <reminders@yourdomain.com>" \
  CRON_SECRET="your-random-bearer-secret"
```

Then schedule a Supabase Cron job (or external scheduler every 5 minutes) to `POST` to:
`https://<project-ref>.supabase.co/functions/v1/send-due-reminders`
with header `Authorization: Bearer <CRON_SECRET>`.
