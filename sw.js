/* Passagens: abre sem internet, atualiza sozinho e recebe os avisos com o app fechado.
   A cada versão nova, troque o número aqui e nos ?v= do index.html. */
const V = "passagens-v33";
const CASCA = ["./", "style.css?v=33", "app.js?v=33", "globo.js?v=33", "lugares.json?v=33", "video-capa.jpg?v=33", "manifest.webmanifest", "icon-192.png", "icon-180.png", "alerta-192.png", "badge-96.png"];

self.addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(V);
  await c.addAll(CASCA.map((u) => new Request(u, { cache: "reload" })));
  await self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("passagens-") && k !== V) await caches.delete(k);
  await self.clients.claim();
})()));

const ate = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error("demorou")), ms))]);
/* a página: internet primeiro, para vir sempre a versão nova; sem internet (ou lenta demais), a guardada */
async function pagina(url) {
  const c = await caches.open(V);
  try {
    const r = await ate(fetch(url, { cache: "no-cache" }), 3500);
    if (r.ok) { c.put("./", r.clone()); return r; }
    return (await c.match("./")) || r;
  } catch { return (await c.match("./")) || Response.error(); }
}
/* arquivos com ?v= nunca mudam: guardado primeiro. Os outros: internet primeiro. */
async function arquivo(req, fixo) {
  const c = await caches.open(V), g = await c.match(req);
  if (g && fixo) return g;
  try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; } catch { return g || Response.error(); }
}
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin || r.headers.has("range") || u.pathname.endsWith(".mp4")) return;   // vídeo e preços vão direto
  e.respondWith(r.mode === "navigate" ? pagina(r.url) : arquivo(r, u.searchParams.has("v")));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  /* alerta vermelho (ou laranja): ícone vermelho, vibração forte, bolinha no ícone do app e fica na tela do computador até a pessoa ver */
  const forte = d.nivel === "vermelho" || d.nivel === "laranja";
  if (forte) try { self.navigator.setAppBadge?.(1)?.catch(() => {}); } catch {}
  e.waitUntil(Promise.all([forte && avisarTela(), self.registration.showNotification(d.title || "Passagens", {
    body: d.body || "Tem novidade no preço das passagens.",
    icon: forte ? "alerta-192.png" : "icon-192.png", badge: "badge-96.png", tag: d.tag || "passagem", renotify: true, requireInteraction: forte,
    vibrate: forte ? [400, 150, 400, 150, 400] : [200, 100, 200], data: { url: d.url || "./" },
  })]));
});
/* app aberto na hora do alerta: uma das telas toca o sino e busca os preços */
async function avisarTela() {
  const l = await self.clients.matchAll({ type: "window" });
  (l.find((c) => c.visibilityState === "visible") || l[0])?.postMessage({ som: true });
}
/* "Testar com o app fechado": espera uns segundos e mostra o aviso */
self.addEventListener("message", (e) => {
  const ms = Math.min(15000, +e.data?.teste || 0); if (!ms) return;
  e.waitUntil(new Promise((ok) => setTimeout(ok, ms)).then(() => self.registration.showNotification("🔴 ALERTA VERMELHO (teste)", {
    body: "Chegou com o app fechado. Está tudo certo.", icon: "alerta-192.png", badge: "badge-96.png", tag: "teste", renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 400], data: { url: "./" } })));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const raiz = self.registration.scope, u = new URL(e.notification.data?.url || "./", raiz), url = u.href.startsWith(raiz) ? u.href : raiz, q = new URL(url).searchParams, dia = q.get("dia"), volta = q.get("volta");
  e.waitUntil((async () => {
    const l = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of l) if ("focus" in c) { try { const w = await c.focus(); (w || c).postMessage("aviso"); if (dia) (w || c).postMessage({ dia, volta }); return; } catch {} }
    await self.clients.openWindow(url);
  })());
});
