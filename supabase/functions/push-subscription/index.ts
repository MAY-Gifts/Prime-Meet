// Supabase Edge Function: push-subscription
// Authenticated user endpoint for:
//   - register: upsert PushSubscription for current user
//   - unregister: deactivate/remove PushSubscription
//   - send_test: send a real encrypted Web Push test notification to user's active devices
//
// Required Edge Function Secrets:
//   SUPABASE_URL
//   SUPABASE_ANON_KEY
//   SUPABASE_SERVICE_ROLE_KEY
//   VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT (e.g. "mailto:support@koastatech.com")

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { sendWebPush } from '../_shared/webpush.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is missing Supabase credentials.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing bearer authorization token.' }, 401);
  }

  // Verify user JWT explicitly
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return jsonResponse({ error: 'Unauthorized session.' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const action = String(body.action || '');

  if (action === 'register') {
    const rawSub = (body.subscription && typeof body.subscription === 'object'
      ? body.subscription
      : body) as {
      endpoint?: unknown;
      expirationTime?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    const endpoint = String(body.endpoint || rawSub.endpoint || '').trim();
    const p256dh = String(body.p256dh || rawSub.keys?.p256dh || '').trim();
    const authSecret = String(body.auth || rawSub.keys?.auth || '').trim();
    const expirationTime =
      typeof rawSub.expirationTime === 'number' && Number.isFinite(rawSub.expirationTime)
        ? rawSub.expirationTime
        : null;

    try {
      const parsed = new URL(endpoint);
      if (parsed.protocol !== 'https:') {
        return jsonResponse({ error: 'Push endpoint must use HTTPS.' }, 400);
      }
    } catch {
      return jsonResponse({ error: 'Invalid push endpoint URL.' }, 400);
    }

    if (!p256dh || !authSecret) {
      return jsonResponse({ error: 'Missing subscription encryption keys.' }, 400);
    }

    const serializedSubscription = {
      endpoint,
      expirationTime,
      keys: {
        p256dh,
        auth: authSecret,
      },
    };

    const { data, error } = await adminClient
      .from('push_subscriptions')
      .upsert(
        {
          user_id: user.id,
          endpoint,
          subscription: serializedSubscription,
        },
        { onConflict: 'endpoint' }
      )
      .select('id, user_id, endpoint, subscription, created_at, updated_at')
      .single();

    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }

    return jsonResponse({ ok: true, subscription: data });
  }

  if (action === 'unregister') {
    const endpoint = String(body.endpoint || '').trim();
    const subscriptionId = String(body.subscriptionId || '').trim();

    let query = adminClient.from('push_subscriptions').delete().eq('user_id', user.id);
    if (subscriptionId) {
      query = query.eq('id', subscriptionId);
    } else if (endpoint) {
      query = query.eq('endpoint', endpoint);
    } else {
      return jsonResponse({ error: 'Provide endpoint or subscriptionId to unregister.' }, 400);
    }

    const { error } = await query;
    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }

    return jsonResponse({ ok: true });
  }

  if (action === 'send_test') {
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@koastatech.com';

    if (!vapidPublic || !vapidPrivate) {
      return jsonResponse(
        {
          error: 'VAPID keys are not configured on the Supabase Edge Function.',
          code: 'VAPID_NOT_CONFIGURED',
        },
        503
      );
    }

    const { data: subs, error: subsError } = await adminClient
      .from('push_subscriptions')
      .select('id, endpoint, subscription')
      .eq('user_id', user.id);

    if (subsError) {
      return jsonResponse({ error: subsError.message }, 500);
    }

    if (!subs || subs.length === 0) {
      return jsonResponse(
        { error: 'No active push subscriptions found for your account on this device.' },
        404
      );
    }

    const testPayload = {
      title: 'PRIMEMEET',
      body: 'Test Push Notification\nClient: Meridian Financial\nMeeting: Architecture Walkthrough\nStatus: Native device reminders are active.',
      url: '/meetings',
      tag: 'primemeet-test-push',
      requireInteraction: false,
    };

    let sent = 0;
    let failed = 0;
    let expired = 0;

    for (const sub of subs) {
      const subObj = (sub.subscription || {}) as {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      const endpoint = subObj.endpoint || sub.endpoint;
      const p256dh = subObj.keys?.p256dh || '';
      const authKey = subObj.keys?.auth || '';

      if (!endpoint || !p256dh || !authKey) {
        expired += 1;
        await adminClient.from('push_subscriptions').delete().eq('id', sub.id).eq('user_id', user.id);
        continue;
      }

      const result = await sendWebPush(
        { endpoint, p256dh, auth: authKey },
        testPayload,
        { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject }
      );

      if (result.ok) {
        sent += 1;
      } else if (result.expired) {
        expired += 1;
        await adminClient
          .from('push_subscriptions')
          .delete()
          .eq('id', sub.id)
          .eq('user_id', user.id);
      } else {
        failed += 1;
      }
    }

    return jsonResponse({ ok: sent > 0, sent, failed, expired });
  }

  return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
});
