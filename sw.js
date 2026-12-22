/* Retires the previous app's offline copy. Stat Trax itself does not work offline.
   Devices that opened the old app still check this address for updates; without this
   file they would keep showing the old app from their cache. Keep it in place. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Other sites on the same github.io address share this storage, so touch only the old app's.
  const old = (await caches.keys()).filter((k) => k.startsWith('baseline-'));
  await Promise.all(old.map((k) => caches.delete(k)));
  await self.clients.claim();
  const pages = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  // Reload only when there was an old copy, so this can never loop. Not awaited: the reload
  // itself waits for this handler to finish, so waiting for it here would hang the page.
  if (old.length) pages.forEach((c) => { c.navigate(c.url).catch(() => {}); });
})()));
