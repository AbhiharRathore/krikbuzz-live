/// <reference lib="webworker" />
export {}; // makes this file a module, so that it can have a `self` of its own
declare const self: ServiceWorkerGlobalScope;

// The service worker: a script that the browser keeps, so that the page opens without a network.
// It has only the files of the page. The score is saved by the page itself, in live/store.ts, and
// nothing under /api goes through here.

/** The build writes both of them at the top of the finished file, see vite.config.ts. */
declare const FILES: string[];
declare const VERSION: string;

self.addEventListener('install', (event) => event.waitUntil(keepFiles()));
self.addEventListener('activate', (event) => event.waitUntil(removeOldVersions()));
self.addEventListener('fetch', (event) => {
  const { origin, pathname } = new URL(event.request.url);
  const isOurs = origin === self.location.origin && FILES.includes(pathname);
  if (isOurs && event.request.method === 'GET') {
    event.respondWith(answer(event.request, pathname));
  }
});

self.addEventListener('push', (event) => event.waitUntil(showAlert(event.data!.json())));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openPage());
});

/** A new alert replaces the one before, and makes a sound again. */
async function showAlert({ title, body }: { title: string; body: string }): Promise<void> {
  const options = { body, icon: '/icon-192.png', tag: 'wicket', renotify: true };
  await self.registration.showNotification(title, options);
}

async function openPage(): Promise<void> {
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  await (pages[0] ? pages[0].focus() : self.clients.openWindow('/'));
}

/** All of them or none, so that the files on the device always fit together. */
async function keepFiles(): Promise<void> {
  const cache = await caches.open(VERSION);
  await cache.addAll(FILES);
  await self.skipWaiting(); // open pages have all they need from the version before
}

async function removeOldVersions(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name !== VERSION).map((name) => caches.delete(name)));
}

/** From the network if possible, so that a new version of the page is seen at once. */
async function answer(request: Request, pathname: string): Promise<Response> {
  const kept = await caches.match(pathname);
  if (!kept) return fetch(request).catch(() => Response.error());
  if (pathname.startsWith('/assets/')) return kept; // it has a new name whenever it changes
  const fresh = await fetch(request).catch(() => null);
  return fresh?.ok ? fresh : kept;
}
