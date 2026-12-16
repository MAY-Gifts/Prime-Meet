/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const OFFLINE_FALLBACK_URL = '/offline.html';

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

// Precache production build assets injected by vite-plugin-pwa
precacheAndRoute(self.__WB_MANIFEST || []);

// Pre-cache offline fallback page during install
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open('primemeet-offline-v1').then((cache) => cache.add(OFFLINE_FALLBACK_URL)).catch(() => undefined)
  );
});

// Security boundary: NEVER cache authentication, private REST data, Edge Functions, or authorized calls
registerRoute(
  ({ url, request }) => {
    const hasAuth = request.headers.has('authorization');
    const isSensitivePath =
      url.pathname.startsWith('/auth/') ||
      url.pathname.startsWith('/rest/v1/') ||
      url.pathname.startsWith('/functions/v1/') ||
      url.pathname.startsWith('/storage/v1/') ||
      url.hostname.endsWith('.supabase.co');

    return hasAuth || isSensitivePath;
  },
  new NetworkOnly()
);

// Cache Google Fonts stylesheets & font files safely
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'primemeet-google-fonts-css',
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'primemeet-google-fonts-files',
  })
);

// Static images and brand icons
registerRoute(
  ({ request, url }) =>
    request.destination === 'image' && url.origin === self.location.origin,
  new StaleWhileRevalidate({
    cacheName: 'primemeet-static-images',
  })
);

// App-shell navigation with network-first + offline fallback
registerRoute(
  ({ request }) => request.mode === 'navigate',
  async (params) => {
    try {
      const networkResponse = await new NetworkFirst({
        cacheName: 'primemeet-pages',
        networkTimeoutSeconds: 4,
      }).handle(params);

      if (networkResponse) {
        return networkResponse;
      }
    } catch {
      // Fall through to cached app shell / offline page
    }

    const cachedShell =
      (await matchPrecache('/index.html')) || (await caches.match('/index.html'));
    if (cachedShell) {
      return cachedShell;
    }

    const offlinePage = await caches.match(OFFLINE_FALLBACK_URL);
    return (
      offlinePage ||
      new Response('You are offline. Reconnect to load PrimeMeet.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    );
  }
);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

interface PushPayload {
  title?: string;
  body?: string;
  meetingId?: string;
  clientCompany?: string;
  meetingTitle?: string;
  dateLabel?: string;
  timeLabel?: string;
  leadLabel?: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
}

self.addEventListener('push', (event) => {
  let payload: PushPayload = {};

  if (event.data) {
    try {
      payload = event.data.json() as PushPayload;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'PRIMEMEET · Upcoming Meeting';
  const structuredBody =
    payload.body ||
    [
      payload.clientCompany ? `Client: ${payload.clientCompany}` : null,
      payload.meetingTitle ? `Meeting: ${payload.meetingTitle}` : null,
      payload.dateLabel ? `Date: ${payload.dateLabel}` : null,
      payload.timeLabel
        ? `Time: ${payload.timeLabel}${payload.leadLabel ? ` (${payload.leadLabel})` : ''}`
        : null,
    ]
      .filter(Boolean)
      .join('\n') ||
    'You have an upcoming scheduled meeting.';

  const targetUrl =
    payload.url ||
    (payload.meetingId ? `/meetings?meetingId=${encodeURIComponent(payload.meetingId)}` : '/meetings');

  const options: NotificationOptions & {
    actions?: Array<{ action: string; title: string }>;
    renotify?: boolean;
  } = {
    body: structuredBody,
    icon: '/pwa-192x192.png',
    badge: '/favicon-48x48.png',
    tag: payload.tag || (payload.meetingId ? `primemeet-meeting-${payload.meetingId}` : 'primemeet-reminder'),
    renotify: true,
    requireInteraction: Boolean(payload.requireInteraction),
    data: {
      url: targetUrl,
      meetingId: payload.meetingId || null,
    },
    actions: [
      { action: 'view', title: 'View Meeting' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  const data = (event.notification.data || {}) as { url?: string; meetingId?: string };
  const relativeTarget =
    data.url ||
    (data.meetingId ? `/meetings?meetingId=${encodeURIComponent(data.meetingId)}` : '/meetings');
  const fullTargetUrl = new URL(relativeTarget, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          await client.focus();
          client.postMessage({
            type: 'NAVIGATE_MEETING',
            url: relativeTarget,
            meetingId: data.meetingId,
          });
          if (typeof client.navigate === 'function' && client.url !== fullTargetUrl) {
            await client.navigate(fullTargetUrl).catch(() => undefined);
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(fullTargetUrl);
      }
    })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
      }
    })
  );
});
