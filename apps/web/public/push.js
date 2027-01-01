const home = new URL('./', self.location.href);
const addressOf = (link) => {
  const target = new URL(link || './', home);
  return target.origin === home.origin && !target.pathname.startsWith(home.pathname)
    ? new URL(`.${target.pathname}${target.search}${target.hash}`, home).href
    : target.href;
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
  const { title = 'Alert', text = '', link, tone } = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(title, {
      body: text,
      icon: new URL('icon-192.png', home).href,
      badge: new URL('badge.png', home).href,
      tag: link,
      requireInteraction: tone === 'bad',
      data: { link },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const address = addressOf(event.notification.data?.link);
  const open = async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const known = windows.find(({ url }) => url.startsWith(home.href));
    if (!known) return self.clients.openWindow(address);
    await known.focus();
    return known.navigate(address);
  };
  event.waitUntil(open());
});
