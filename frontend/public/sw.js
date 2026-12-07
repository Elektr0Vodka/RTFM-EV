/* Service worker for Web Push notifications. */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// No fetch handler on purpose: nothing is cached, the app always fetches from
// the network. Chrome no longer needs one to install the app (108 on mobile,
// 112 on desktop) and warns that an empty one slows navigation down.

// Multi-radio mode: every radio is its own workspace under /r/<key>/ with its
// own service worker, and the gateway that lists the radios sits two levels up.
function radioKeyOfScope() {
  const match = /\/r\/([^/]+)\/$/.exec(new URL(self.registration.scope).pathname);
  return match ? match[1] : null;
}

// The name of this worker's radio, or null in single-radio mode, with only one
// radio, or when the gateway cannot be asked. Never delays a notification by
// more than the timeout and never prevents it.
async function radioLabel() {
  const key = radioKeyOfScope();
  if (!key) return null;
  try {
    const response = await fetch(new URL('../../gateway/api/radios', self.registration.scope), {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return null;
    const radios = await response.json();
    if (!Array.isArray(radios) || radios.length < 2) return null;
    const radio = radios.find((entry) => entry && entry.url_key === key);
    return radio && typeof radio.name === 'string' ? radio.name : null;
  } catch {
    return null;
  }
}

// Alert pushes carry locale keys; the page stores the push_* strings of its
// language here (frontend/src/lib/pushI18n.ts). Missing: keep the English text.
const PUSH_I18N_CACHE = 'rtfm-push-i18n';
const PUSH_I18N_URL = '/__rtfm_push_i18n__.json';

function fillTemplate(template, params) {
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

async function localizedText(data) {
  const i18n = data.i18n;
  if (!i18n || typeof i18n !== 'object') return { title: data.title, body: data.body };
  try {
    const cache = await caches.open(PUSH_I18N_CACHE);
    const response = await cache.match(PUSH_I18N_URL);
    if (!response) return { title: data.title, body: data.body };
    const { strings } = await response.json();
    const pick = (key, fallback) =>
      strings && typeof strings[key] === 'string'
        ? fillTemplate(strings[key], i18n.params)
        : fallback;
    return { title: pick(i18n.title, data.title), body: pick(i18n.body, data.body) };
  } catch {
    return { title: data.title, body: data.body };
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'New message', body: event.data?.text() || '' };
  }

  event.waitUntil(showPush(data));
});

async function showPush(data) {
  const text = await localizedText(data);
  const title = text.title || 'New message';
  const options = {
    body: text.body || '',
    icon: './favicon-256x256.png',
    badge: './favicon-96x96.png',
    // Notification tags are shared by every page of one origin. Without the
    // scope, two radios replace each other's notification for the same channel.
    tag: `${self.registration.scope}|${data.tag || 'meshcore-push'}`,
    data: { url_hash: data.url_hash || '' },
    // Alerts (e.g. a distress call) stay on screen until the user acts.
    requireInteraction: Boolean(data.require_interaction),
  };

  const label = await radioLabel();
  await self.registration.showNotification(label ? `[${label}] ${title}` : title, options);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const urlHash = event.notification.data?.url_hash || '';
  // Use the SW registration scope as the base URL so subpath deployments
  // (e.g. archworks.co/meshcore/) navigate correctly.
  const base = self.registration.scope;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      // Focus an existing tab if one is open
      for (const client of windowClients) {
        if (client.url.startsWith(base)) {
          await client.focus();
          if (urlHash) {
            await client.navigate(base + urlHash);
          }
          return;
        }
      }
      // Otherwise open a new tab
      return clients.openWindow(base + (urlHash || ''));
    })
  );
});
