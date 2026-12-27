/**
 * NOTIFICAÇÕES • Central FJU
 * Recebe os avisos com o site fechado. Não guarda páginas: o site sempre abre na versão atual.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let aviso = {};
  try {
    aviso = e.data.json();
  } catch (_) {
    // Sem conteúdo: mostra o aviso genérico, porque o celular exige uma notificação
  }
  e.waitUntil(self.registration.showNotification(aviso.titulo || 'Central FJU', {
    body: aviso.texto || 'Você tem um aviso novo.',
    icon: 'icone-192.png',
    badge: 'icone-aviso.png',
    tag: aviso.id,
    lang: 'pt-BR'
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window' });
    if (abertas.length > 0) {
      abertas[0].postMessage('abrir-avisos');
      return abertas[0].focus();
    }
    return self.clients.openWindow('./?aluno=1&avisos=1');
  })());
});
