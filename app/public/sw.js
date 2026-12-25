// Service worker: shows reminder notifications pushed by the server and handles their buttons.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : {};
  const opts = { body: d.body || '', icon: 'icon.svg', badge: 'icon.svg', tag: d.id || 'test', renotify: true, data: { id: d.id } };
  if (d.id) opts.actions = [{ action: 'done', title: '완료' }, { action: 'snooze', title: '1시간 뒤' }];
  e.waitUntil(self.registration.showNotification(d.title || '승인형 AI 비서', opts));
});

self.addEventListener('notificationclick', e => {
  const id = e.notification.data && e.notification.data.id;
  e.notification.close();
  if (id && (e.action === 'done' || e.action === 'snooze')) {
    e.waitUntil(fetch(`/api/tasks/${encodeURIComponent(id)}/${e.action}`, { method: 'POST' })
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(list => list.forEach(c => c.postMessage({ refresh: true }))));
    return;
  }
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(x => new URL(x.url).origin === self.location.origin);
    if (c) { if (id) c.postMessage({ remind: id }); return c.focus(); }
    return self.clients.openWindow(id ? `/?remind=${encodeURIComponent(id)}` : '/');
  }));
});
