/* Globo de pontos em canvas 2D: sem biblioteca, sem rede, só desenha quando algo muda.
   Terra: Natural Earth 110m (domínio público), guardada em 1 bit por ponto.

   const g = Globo.montar(canvas, { lugares: Motor.LUGAR, destinos: ['LIS', 'MIA'], nome: id => '...', aoEscolher: id => {} });
   g.rota(['JPA', 'RIO']);   // [origem, ...paradas, destino]; gira até lá e desenha a linha
   g.redesenhar();           // depois de trocar a língua
   g.parar();                // ao sair da tela

   Cores e posição vêm do CSS: --p-globo-ponto, --p-globo-rota, --p-globo-texto, --p-fundo e
   --p-globo-foco (graus que a rota sobe a partir do centro; 0 = no meio). */
(function (raiz, fabrica) {
  const m = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else raiz.Globo = m;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const N = 7600;
  const TERRA = 'AAAAAAAJIQshJAQEhIADEDcABs7AkZk5ApdiZtvce4tvfa3tr/2dr7329v73ytp9fzt/f+2tvL2Vsfv3Vt7O2kr5Oysz5+Sk3J2Un3NzWmZOyMmZOTE/Z+bk3JyQ23Nzem7Oyc25OTk3p+b03Jyak3Nzem5Ozc25OTUnp+b23Iyek1Nzam5Ozcm4GTUnp2bU3Iye0zMzak5OzKgYGTGnpuZUnJyYUXNickZMzKkYMTGjJsREnJyQUzNyYkZPyMkZMTWjJmT0jJyS0TNiakZMyKgZMSWjJ8TUjJiSURNiSkZPyag5MSWnpsSUnJqSU1NiSk5NyakpJSWnoMSUlJKSU1JKSk5JiakoJSWnoNSUlJISU1BKCk5JqSgoJQWmpJQUnJKCU1NKCkhJqaApJQWmpJRUkJpCQ0JKCkhJoSAgNRWGhJQUkJJCQ0BqCghJoSAgNQWFgNQUEJJCQkBqCghBKSAgNIWEgJQQEIpCQkAKCAhBKSAgFIWEgBRQEIpCQkBIKAgBLaAgFJSEgJBQEApKQkFIKAgFKaEgBJSFgpRQEAJKQkEIKAgBJaEgABSEghJUEABKUlEBKAgABaEgABSEogJUEAAKUkEBKAhEBaggABSEogJQFIgKUEEAKAhFBaggEBWAggJQEIiKQFEBKABFBaigEBWAgiJQRAgKQFExKCAFRaiAGBSQoiJQQAgKwEExKCAFBaCAGBSQgiJQQAgKQEEhKCAFBaCAEBSAggJQQAwKQEEhKCAFBaCAEBSAggJQQAgKQAEhKAIFBaCAEBSAgiJQBAoKQBEhKAIFRaCIFBSAIiJQFAoKQBEBKAJFRKAoBBSBIgJQBIqIQBEBKAJFROAoFBGBIiJQBIqIQFEAKgJFRKAIFBGBoiBUBIqAQFEQKgJFQKgIFAGBIiBUBIqAQBE4IgJFQKgIFAGBIiBEBIqAQBEgAgJFQIgIFAGBImAEBIqAABEgAgIFQAgIFAABAkAEBAqAEBEgAAIEgAAIEAABAEAgBAiAAQAgAAIEgAAAEAAAAEAgAAAAAQAgAAAAgAAAAAACAEAAAAAAgQAAAAIAgAAAAAACAQAAAAAAAQAAAAQCAAAAAAACAAAAAAAAAQAAAAQAAAAAAAACAAAACAAAAAAAAAQAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const RAD = Math.PI / 180;

  let pontos = null;
  function carregar() {
    if (pontos) return pontos;
    const bits = atob(TERRA), ouro = Math.PI * (3 - Math.sqrt(5)), l = [];
    for (let i = 0; i < N; i++) {
      if (!(bits.charCodeAt(i >> 3) & (1 << (i & 7)))) continue;
      const z = 1 - 2 * (i + 0.5) / N, c = Math.sqrt(1 - z * z), lon = (i * ouro) % (2 * Math.PI) - Math.PI;
      l.push(c * Math.cos(lon), c * Math.sin(lon), z);
    }
    return (pontos = new Float64Array(l));
  }
  const vetor = p => { const c = Math.cos(p.lat * RAD); return [c * Math.cos(p.lon * RAD), c * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)]; };
  const angulo = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  function entre(a, b, t) {
    const o = angulo(a, b);
    if (o < 1e-6) return a.slice();
    const s = Math.sin(o), x = Math.sin((1 - t) * o) / s, y = Math.sin(t * o) / s;
    return [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
  }
  const suave = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const limite = (v, a, b) => Math.max(a, Math.min(b, v));

  function montar(canvas, op) {
    const ctx = canvas.getContext('2d'), lugares = op.lugares, terra = carregar();
    const calmo = matchMedia('(prefers-reduced-motion: reduce)'), escuro = matchMedia('(prefers-color-scheme: dark)');
    let L = 0, A = 0, R = 0, cor = {}, foco = 0;
    let vista = { lat: 5, lon: -95 }, alvo = null, rota = [], avanco = 1, quadro = 0, anim = null;
    let sobre = null, arrasto = null, volta = 0;

    function ler() {
      const e = getComputedStyle(canvas), v = (n, p) => e.getPropertyValue(n).trim() || p;
      cor = { ponto: v('--p-globo-ponto', '#999'), rota: v('--p-globo-rota', '#0071e3'), texto: v('--p-globo-texto', '#111'), fundo: v('--p-fundo', '#fff'), fonte: v('--p-fonte', 'system-ui, sans-serif') };
      foco = parseFloat(v('--p-globo-foco', '0')) || 0;
    }
    function medir() {
      const l = canvas.clientWidth, a = canvas.clientHeight, d = Math.min(2, window.devicePixelRatio || 1);
      if (!l || !a) return false;
      if (canvas.width !== Math.round(l * d) || canvas.height !== Math.round(a * d)) { canvas.width = Math.round(l * d); canvas.height = Math.round(a * d); }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      L = l; A = a; R = Math.min(l, a) / 2 - Math.min(16, l * 0.04);
      return true;
    }
    function projetor() {
      const sl = Math.sin(vista.lat * RAD), cl = Math.cos(vista.lat * RAD), so = Math.sin(vista.lon * RAD), co = Math.cos(vista.lon * RAD);
      const cx = L / 2, cy = A / 2;
      return (x, y, z, r) => {
        const leste = y * co - x * so, frente = x * co + y * so;
        const cima = cl * z - sl * frente, fundo = sl * z + cl * frente, k = R * (r || 1);
        return { x: cx + leste * k, y: cy - cima * k, z: fundo, atras: fundo < 0 && (leste * leste + cima * cima) * (r || 1) * (r || 1) < 1 };
      };
    }
    function arco(p, a, b, ate, altura) {
      const o = angulo(a, b), h = altura * Math.min(0.42, 0.1 + o * 0.16), n = Math.max(12, Math.ceil(o * 40));
      let aberto = false, ultimo = null;
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const t = Math.min(i / n, ate), v = entre(a, b, t), q = p(v[0], v[1], v[2], 1 + h * Math.sin(Math.PI * t));
        if (q.atras) aberto = false;
        else { aberto ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); aberto = true; ultimo = q; }
        if (t >= ate) break;
      }
      ctx.stroke();
      return ultimo;
    }
    function rotulo(texto, q, dx, dy, tam) {
      if (!texto) return;
      ctx.font = `600 ${tam}px ${cor.fonte}`;
      const w = ctx.measureText(texto).width, horizontal = Math.abs(dx) > Math.abs(dy) * 1.4;
      let x = horizontal ? q.x + (dx > 0 ? 12 : -12 - w) : q.x - w / 2 + limite(dx, -1, 1) * w * 0.3;
      let y = horizontal ? q.y + tam * 0.36 : q.y + (dy > 0 ? tam + 11 : -13);
      x = limite(x, 4, L - w - 4); y = limite(y, tam + 2, A - 6);
      ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = cor.fundo; ctx.fillStyle = cor.texto;
      ctx.strokeText(texto, x, y); ctx.fillText(texto, x, y);
    }
    function desenhar() {
      if (!medir()) return;
      const p = projetor();
      ctx.clearRect(0, 0, L, A);
      ctx.fillStyle = cor.ponto; ctx.globalAlpha = 0.09;
      ctx.beginPath(); ctx.arc(L / 2, A / 2, R, 0, 7); ctx.fill();

      const base = Math.max(0.9, R * 0.0094), camadas = [[], [], []];
      for (let i = 0; i < terra.length; i += 3) {
        const q = p(terra[i], terra[i + 1], terra[i + 2]);
        if (q.z > 0.04) camadas[q.z > 0.62 ? 2 : q.z > 0.3 ? 1 : 0].push(q);
      }
      camadas.forEach((l, i) => {
        ctx.globalAlpha = [0.38, 0.7, 1][i];
        ctx.beginPath();
        for (const q of l) { const r = base * (0.5 + 0.5 * q.z); ctx.moveTo(q.x + r, q.y); ctx.arc(q.x, q.y, r, 0, 7); }
        ctx.fill();
      });

      if (rota.length > 1) {
        const origem = lugares[rota[0]], destino = lugares[rota[rota.length - 1]], v0 = vetor(origem);
        ctx.strokeStyle = cor.rota; ctx.lineCap = 'round';
        ctx.globalAlpha = 0.42 * avanco; ctx.lineWidth = 1;
        for (const id of op.destinos || []) if (!rota.includes(id) && lugares[id]) {
          const q = arco(p, v0, vetor(lugares[id]), avanco, 0.6);
          if (q && avanco === 1) { ctx.fillStyle = cor.rota; ctx.beginPath(); ctx.arc(q.x, q.y, 2.2, 0, 7); ctx.fill(); }
        }
        ctx.globalAlpha = 1; ctx.lineWidth = Math.max(2.2, R * 0.013);
        const n = rota.length - 1;
        for (let i = 0; i < n; i++) { const t = limite(avanco * n - i, 0, 1); if (t > 0) arco(p, vetor(lugares[rota[i]]), vetor(lugares[rota[i + 1]]), t, 1); }
        const pos = rota.map(id => { const v = vetor(lugares[id]); return p(v[0], v[1], v[2]); });
        const marca = (q, r, cheia) => {
          if (q.z < 0) return;
          ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7); ctx.fillStyle = cheia ? cor.rota : cor.fundo; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = cheia ? cor.fundo : cor.rota; ctx.stroke();
        };
        pos.slice(1, -1).forEach(q => marca(q, 3.4, false));
        const a = pos[0], b = pos[pos.length - 1], tam = L < 340 ? 13 : 15;
        marca(a, 5.5, true);
        if (avanco > 0.92) marca(b, 5.5, true);
        if (a.z > 0) rotulo(op.nome(rota[0]), a, a.x - b.x, a.y - b.y, tam);
        if (b.z > 0 && avanco > 0.92) rotulo(op.nome(destino.id), b, b.x - a.x, b.y - a.y, tam);
      }
      if (sobre && !rota.includes(sobre)) {
        const v = vetor(lugares[sobre]), q = p(v[0], v[1], v[2]);
        if (q.z > 0) {
          ctx.globalAlpha = 1; ctx.fillStyle = cor.rota; ctx.beginPath(); ctx.arc(q.x, q.y, 4.5, 0, 7); ctx.fill();
          rotulo(op.nome(sobre), q, 0, -1, 14);
        }
      }
      ctx.globalAlpha = 1;
    }
    function pedir() { if (!quadro) quadro = requestAnimationFrame(passo); }
    function passo(agora) {
      quadro = 0;
      if (anim) {
        if (anim.inicio == null) anim.inicio = agora;
        const t = (agora - anim.inicio) / anim.giro, k = suave(limite(t, 0, 1));
        vista = { lat: anim.de.lat + (alvo.lat - anim.de.lat) * k, lon: anim.de.lon + anim.dLon * k };
        if (anim.linha) avanco = suave(limite((agora - anim.inicio - anim.giro * 0.45) / anim.linha, 0, 1));
        if (t >= 1 && avanco >= 1) anim = null;
      }
      desenhar();
      if (anim) pedir();
    }
    function mirar(ids) {
      const a = vetor(lugares[ids[0]]), b = vetor(lugares[ids[ids.length - 1]]), m = entre(a, b, 0.5);
      const lat = Math.asin(limite(m[2], -1, 1)) / RAD, lon = Math.atan2(m[1], m[0]) / RAD;
      // olhar um pouco de lado: rota que sobe e desce o mapa aparece como arco, não como reta
      const o = lugares[ids[0]], d = lugares[ids[ids.length - 1]], larg = Math.abs(((d.lon - o.lon + 540) % 360) - 180) * Math.cos(lat * RAD), alt = Math.abs(d.lat - o.lat);
      const deLado = alt / (alt + larg + 1e-6);
      return { lat: limite(lat * 0.92 - (foco || 16 * (1 - deLado)), -58, 58), lon: lon + 22 * deLado };
    }
    function girar(para, giro, linha) {
      const dLon = ((para.lon - vista.lon + 540) % 360) - 180;
      alvo = para;
      if (calmo.matches) { vista = { lat: para.lat, lon: para.lon }; avanco = 1; anim = null; desenhar(); return; }
      anim = { de: vista, dLon, giro, linha, inicio: null };
      if (linha) avanco = 0;
      pedir();
    }

    /* mouse e toque: girar com o dedo, escolher uma cidade. Só vale se o CSS deixar o canvas receber toque. */
    const cidade = e => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, p = projetor();
      let melhor = null, d = 20;
      for (const id in lugares) {
        const v = vetor(lugares[id]), q = p(v[0], v[1], v[2]);
        if (q.z < 0.12) continue;
        const k = Math.hypot(q.x - x, q.y - y);
        if (k < d) { d = k; melhor = id; }
      }
      return melhor;
    };
    const voltar = () => { clearTimeout(volta); volta = setTimeout(() => { if (alvo && !arrasto) girar(alvo, 900, 0); }, 2600); };
    const eventos = {
      pointerdown(e) { arrasto = { x: e.clientX, y: e.clientY, andou: 0 }; clearTimeout(volta); try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* sem captura, segue */ } },
      pointermove(e) {
        if (arrasto) {
          const dx = e.clientX - arrasto.x, dy = e.clientY - arrasto.y;
          arrasto.andou += Math.abs(dx) + Math.abs(dy); arrasto.x = e.clientX; arrasto.y = e.clientY;
          if (arrasto.andou > 6) { anim = null; avanco = 1; sobre = null; vista = { lat: limite(vista.lat + dy / R / RAD, -70, 70), lon: vista.lon - dx / R / RAD }; canvas.style.cursor = 'grabbing'; pedir(); }
        } else if (e.pointerType === 'mouse') {
          const c = op.aoEscolher ? cidade(e) : null;
          canvas.style.cursor = c ? 'pointer' : 'grab';
          if (c !== sobre) { sobre = c; pedir(); }
        }
      },
      pointerup(e) {
        const foi = arrasto; arrasto = null; canvas.style.cursor = 'grab';
        if (foi && foi.andou <= 6 && op.aoEscolher) { const c = cidade(e); if (c && !rota.includes(c)) { sobre = null; op.aoEscolher(c); return; } }
        voltar();
      },
      pointercancel() { arrasto = null; voltar(); },
      pointerleave() { if (sobre) { sobre = null; pedir(); } }
    };
    for (const n in eventos) canvas.addEventListener(n, eventos[n]);
    canvas.style.touchAction = 'pan-y';

    const redesenhar = () => { ler(); if (rota.length) { alvo = mirar(rota); if (!anim) vista = { lat: alvo.lat, lon: alvo.lon }; } if (!anim) desenhar(); };
    const obs = typeof ResizeObserver === 'function' ? new ResizeObserver(redesenhar) : null;
    if (obs) obs.observe(canvas); else addEventListener('resize', redesenhar);
    escuro.addEventListener('change', redesenhar);
    ler();
    return {
      rota(ids, semMovimento) {
        ids = ids.filter(id => lugares[id]);
        const igual = ids.join() === rota.join();
        rota = ids;
        if (ids.length < 2) { desenhar(); return; }
        ler();
        if (igual || semMovimento) { alvo = mirar(ids); vista = { lat: alvo.lat, lon: alvo.lon }; avanco = 1; anim = null; desenhar(); } else girar(mirar(ids), 1100, 900);
      },
      redesenhar,
      parar() {
        cancelAnimationFrame(quadro); quadro = 0; anim = null; clearTimeout(volta);
        if (obs) obs.disconnect(); else removeEventListener('resize', redesenhar);
        escuro.removeEventListener('change', redesenhar);
        for (const n in eventos) canvas.removeEventListener(n, eventos[n]);
      }
    };
  }
  return { montar };
});
