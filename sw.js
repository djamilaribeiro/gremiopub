/* sw.js · guarda no celular o que quase nunca muda, para o site abrir rápido na segunda visita.
   - Páginas, CSS e JS: sempre tenta a internet primeiro (mudança publicada aparece na hora); sem sinal, usa a cópia.
   - Fontes e imagens: mostra a cópia guardada na hora e busca a versão nova por trás (troca de foto aparece na visita seguinte).
   - Nada do Supabase passa por aqui: avisos, jogos e relatos vêm sempre direto do banco.
   Para desligar: apague este arquivo e o trecho "serviceWorker" no fim do index.html. */
const VERSAO = 'gremio-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== VERSAO) await caches.delete(k);
  await self.clients.claim();
})()));

const guardar = async (req, res) => {
  if (res && res.ok && res.type === 'basic') { const c = await caches.open(VERSAO); await c.put(req, res.clone()); }
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.search) return;   /* só arquivos do próprio site */
  const estatico = /\/(fonts|img)\//.test(url.pathname);
  if (estatico) {
    e.respondWith((async () => {
      const salvo = await caches.match(req);
      const rede = fetch(req).then(r => guardar(req, r)).catch(() => salvo || Response.error());
      if (salvo) { e.waitUntil(rede); return salvo; }
      return rede;
    })());
  } else {
    e.respondWith(fetch(req).then(r => guardar(req, r)).catch(async () =>
      (await caches.match(req)) || (req.mode === 'navigate' ? caches.match(new URL('./', location).href) : Response.error())));
  }
});
