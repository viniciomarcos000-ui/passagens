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
    const calmo = matchMedia('(prefers-reduced-motion: reduce)');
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
    document.addEventListener('corapp', redesenhar);   // trocou entre branco e preto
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
        document.removeEventListener('corapp', redesenhar);
        for (const n in eventos) canvas.removeEventListener(n, eventos[n]);
      }
    };
  }
  /* ---------- Cena do alto do app: o horizonte ----------
     A câmera fica sobre o Brasil olhando para o mar. O trecho corre da esquerda (origem) para a direita (destino) e o avião voa por cima.
     O chão é desenhado uma vez e guardado; a cada quadro só muda o avião. Para sozinha depois de algumas voltas, fora da tela e com "reduzir movimento".
       const h = Globo.horizonte(canvas, { lugares, de: 'JPA', para: 'GIG', nome: id => '...' });
       h.rota({ dupla: true });   // ida e volta */
  let denso = null;
  /* chão mais fino perto do trecho: cada ponto novo olha os pontos vizinhos do mapa e decide se é terra */
  function adensar(m, grau) {
    const chave = m.map(x => x.toFixed(3)).join() + '|' + grau; if (denso && denso.chave === chave) return denso.l;
    const bits = atob(TERRA), ouro = Math.PI * (3 - Math.sqrt(5)), M = 42000, base = new Float64Array(N * 3), l = [], cap = Math.cos(grau * RAD);
    const lugar = (i, n) => { const z = 1 - 2 * (i + 0.5) / n, c = Math.sqrt(1 - z * z), lon = i * ouro; return [c * Math.cos(lon - Math.PI), c * Math.sin(lon - Math.PI), z]; };
    for (let i = 0; i < N; i++) { const v = lugar(i, N); base[3 * i] = v[0]; base[3 * i + 1] = v[1]; base[3 * i + 2] = v[2]; }
    for (let i = 0; i < M; i++) {
      const v = lugar(i, M); if (v[0] * m[0] + v[1] * m[1] + v[2] * m[2] < cap) continue;
      const c = Math.round(i * N / M); let sim = 0, tudo = 0;
      for (let j = Math.max(0, c - 150), f = Math.min(N, c + 150); j < f; j++) {
        const x = v[0] - base[3 * j], y = v[1] - base[3 * j + 1], z = v[2] - base[3 * j + 2], d = x * x + y * y + z * z;
        if (d < 0.0042) { const p = 1 / (d + 0.0004); tudo += p; if (bits.charCodeAt(j >> 3) & (1 << (j & 7))) sim += p; }
      }
      if (sim > tudo * 0.5) l.push(v[0], v[1], v[2]);
    }
    denso = { chave, l: new Float64Array(l) }; return denso.l;
  }
  const AVIAO = 'M0-10C1.300-10 1.900-7.800 1.900-5.800V-2.600L10 2.700V4.900L1.900 2.500V6.700L4.500 8.700V10.200L0 9L-4.500 10.200V8.700L-1.900 6.700V2.500L-10 4.900V2.700L-1.900-2.600V-5.800C-1.900-7.800-1.300-10 0-10Z';

  function horizonte(canvas, op) {
    const ctx = canvas.getContext('2d'), folha = document.createElement('canvas'), calmo = matchMedia('(prefers-reduced-motion: reduce)'), aviao = new Path2D(AVIAO);
    let va, vb, meio, abre, dir, lado, chao, alvo = op.para;


    const VOO = 4200, PAUSA = 650, VEZES = 4;
    let L = 0, A = 0, R = 0, D = 1, topo = 0, cy = 0, phi = 1, alt = 0.15, cor = {}, dupla = false, inverso = false;
    let gira = 0, longe = 1, p = null, pronto = false, chega = null, parte = null, solta = null, quadro = 0, antes = 0, vendo = true, arrasto = null;
    /* o trecho na tela: muda quando a pessoa escolhe outro lugar */
    function trecho(id) {
      alvo = id; va = vetor(op.lugares[op.de]); vb = vetor(op.lugares[id]); meio = entre(va, vb, 0.5); abre = Math.acos(limite(va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2], -1, 1));
      const t = vb.map((x, i) => x - va[i]), n = Math.hypot(t[0], t[1], t[2]) || 1; dir = t.map(x => x / n);
      lado = [meio[1] * dir[2] - meio[2] * dir[1], meio[2] * dir[0] - meio[0] * dir[2], meio[0] * dir[1] - meio[1] * dir[0]]; chao = adensar(meio, abre > 0.6 ? 100 : 62); pronto = false;
    }
    trecho(op.para);
    /* o tamanho da Terra: perto chega mais, longe se afasta até caberem as duas cidades */
    function raio(l, a) {
      const c = Math.cos(abre / 2), corda = 2 * Math.sin(abre / 2) || 0.001, perto = Math.min(l, 440) * 0.3; let r = limite(l * 1.5, 420, 660);
      if (corda * r > l * 0.62) r = l * 0.62 / corda; else if (corda * r < perto) r = Math.min(1500, perto / corda);
      for (let i = 0; i < 6; i++) r = Math.min(r, (a * 0.67 - 30) / (1 - c * Math.max(0.1, 1 - a * 0.3 / r)));
      return r;
    }

    function ler() {
      const e = getComputedStyle(canvas), v = (n, x) => e.getPropertyValue(n).trim() || x;
      cor = { ponto: v('--p-globo-ponto', '#999'), rota: v('--p-globo-rota', '#0071e3'), texto: v('--p-globo-texto', '#111'), fundo: v('--p-fundo', '#fff'), mar: v('--p-globo-mar', '#e8eff8'), ceu: v('--p-globo-ceu', 'rgb(0 113 227 / .2)'), some: v('--p-globo-some', 'rgb(0 113 227 / 0)'), estrela: parseFloat(v('--p-globo-estrela', '0')) || 0, fonte: v('--p-fonte', 'system-ui, sans-serif') };
    }
    function medir() {
      const l = canvas.clientWidth, a = canvas.clientHeight; if (!l || a < 40) return false;
      D = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [canvas, folha]) if (c.width !== Math.round(l * D) || c.height !== Math.round(a * D)) { c.width = Math.round(l * D); c.height = Math.round(a * D); pronto = false; }
      L = l; A = a; R = raio(l, a); topo = a * (0.33 - 0.08 * limite((abre - 0.35) / 0.4, 0, 1)); cy = topo + R;
      phi = Math.asin(Math.max(0.1, 1 - a * 0.3 / R)); alt = Math.min(0.6, a * 0.46 / (R * Math.sin(phi)));
      return true;
    }
    /* câmera: x = direção do voo, y = para o horizonte, z = para quem olha */
    function camera() {
      const c = Math.cos(gira), s = Math.sin(gira), m = meio.map((x, i) => x * c + dir[i] * s), x = dir.map((d, i) => d * c - meio[i] * s), f = Math.sin(phi), g = Math.cos(phi);
      const y = m.map((v, i) => v * f + lado[i] * g), z = m.map((v, i) => v * g - lado[i] * f), k = R * longe, yc = topo + k;
      p = (v, r) => { const q = k * (r || 1); return { x: L / 2 + (v[0] * x[0] + v[1] * x[1] + v[2] * x[2]) * q, y: yc - (v[0] * y[0] + v[1] * y[1] + v[2] * y[2]) * q, z: v[0] * z[0] + v[1] * z[1] + v[2] * z[2] }; };
      p.k = k; p.yc = yc; p.x = x; p.y = y; p.z = z;
    }
    function solo(g) {
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, L, A);
      const k = p.k, yc = p.yc, cx = L / 2;
      if (cor.estrela) { g.fillStyle = cor.texto; for (let i = 0; i < 26; i++) { const x = (i * 97.3 + 31) % L, y = (i * 41.7) % (topo * 1.5); if (Math.hypot(x - cx, y - yc) < k + 8) continue; g.globalAlpha = cor.estrela * (0.35 + ((i * 7) % 5) / 8); g.beginPath(); g.arc(x, y, i % 4 ? 0.7 : 1.2, 0, 7); g.fill(); } g.globalAlpha = 1; }
      const ar = g.createRadialGradient(cx, yc, k * 0.985, cx, yc, k + 30); ar.addColorStop(0, cor.ceu); ar.addColorStop(1, cor.some);
      g.fillStyle = ar; g.beginPath(); g.arc(cx, yc, k + 30, 0, 7); g.fill();
      g.fillStyle = cor.mar; g.beginPath(); g.arc(cx, yc, k, 0, 7); g.fill();
      const r = Math.max(1.3, k * 0.0045), { x: X, y: Y, z: Z } = p, cam = [[], [], []];
      for (let i = 0; i < chao.length; i += 3) {
        const a = chao[i], b = chao[i + 1], c = chao[i + 2], z = a * Z[0] + b * Z[1] + c * Z[2]; if (z < 0.05) continue;
        const y = yc - (a * Y[0] + b * Y[1] + c * Y[2]) * k; if (y > A + 4) continue;
        const x = cx + (a * X[0] + b * X[1] + c * X[2]) * k; if (x < -4 || x > L + 4) continue;
        cam[z > 0.5 ? 2 : z > 0.28 ? 1 : 0].push(x, y, z);
      }
      g.fillStyle = cor.ponto;
      cam.forEach((l, i) => { g.globalAlpha = [0.45, 0.75, 1][i]; g.beginPath(); for (let j = 0; j < l.length; j += 3) { const h = r * (0.35 + 0.65 * l[j + 2]); g.moveTo(l[j] + r, l[j + 1]); g.ellipse(l[j], l[j + 1], r, h, 0, 0, 7); } g.fill(); });
      g.globalAlpha = 1;
    }
    const noAr = (t, h) => p(entre(va, vb, t), 1 + h * Math.sin(Math.PI * t));
    function linha(h, de, ate, estilo) {
      const n = 40; ctx.beginPath();
      for (let i = 0; i <= n; i++) { const q = noAr(de + (ate - de) * i / n, h); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }
      ctx.lineWidth = estilo.w; ctx.globalAlpha = estilo.a; ctx.strokeStyle = cor.rota; ctx.setLineDash(estilo.d || []); ctx.lineCap = 'round'; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    /* voo: k de 0 a 1 no trecho; vem = voltando para casa */
    function desenhar(voo) {
      if (!medir()) return false;
      camera();
      if (chega || arrasto || gira) { solo(ctx); pronto = false; } else { if (!pronto) { solo(folha.getContext('2d')); pronto = true; } ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(folha, 0, 0); }
      ctx.setTransform(D, 0, 0, D, 0, 0);
      const baixo = alt * 0.42, vem = voo.vem, h = dupla && vem ? baixo : alt, t = vem ? 1 - voo.k : voo.k, w = L < 480 ? 2.4 : 2.8;
      linha(alt, 0, 1, { w, a: 0.32, d: [1, 7] }); if (dupla) linha(baixo, 0, 1, { w, a: 0.32, d: [1, 7] });
      if (dupla && vem) linha(alt, 0, 1, { w, a: 0.55 });
      if (voo.k > 0.01) linha(h, vem ? 1 : 0, t, { w, a: 1 });
      const a = p(va), b = p(vb), tam = L < 480 ? 13 : 14;
      [a, b].forEach(q => { ctx.beginPath(); ctx.arc(q.x, q.y, 5, 0, 7); ctx.fillStyle = cor.rota; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = cor.fundo; ctx.stroke(); });
      ctx.font = `600 ${tam}px ${cor.fonte}`; ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = cor.mar; ctx.fillStyle = cor.texto;
      const nomes = [[a, op.nome(op.de)], [b, op.nome(alvo)]].map(([q, n]) => ({ q, n, w: ctx.measureText(n).width })), junto = Math.abs(a.x - b.x) < (nomes[0].w + nomes[1].w) / 2 + 14, mx = (a.x + b.x) / 2;
      nomes.forEach((o, i) => { const x = limite(junto ? (i ? mx + 7 : mx - 7 - o.w) : o.q.x - o.w / 2, 6, L - o.w - 6), y = o.q.y + tam + 9; ctx.strokeText(o.n, x, y); ctx.fillText(o.n, x, y); });
      /* o avião e a sombra dele no chão */
      const some = limite(Math.min(voo.k, 1 - voo.k) / 0.05, 0, 1); if (!some) return true;
      const q = noAr(t, h), z = noAr(limite(t + (vem ? -0.012 : 0.012), 0, 1), h), s = p(entre(va, vb, t)), g = (L < 480 ? 1.05 : 1.3) * (0.72 + 0.28 * some);
      ctx.globalAlpha = 0.16 * some; ctx.fillStyle = cor.texto; ctx.beginPath(); ctx.ellipse(s.x, s.y, 9 * g, 3 * g, 0, 0, 7); ctx.fill();
      ctx.globalAlpha = some; ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(Math.atan2(z.y - q.y, z.x - q.x) + Math.PI / 2); ctx.scale(g, g);
      ctx.lineWidth = 3; ctx.strokeStyle = cor.fundo; ctx.stroke(aviao); ctx.fillStyle = cor.rota; ctx.fill(aviao); ctx.restore(); ctx.globalAlpha = 1;
      return true;
    }
    const DEVAGAR = { k: 0.5, vem: false };
    const mole = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    function agoraVoo(agora) {
      if (parte == null) return null;
      const passo = VOO + PAUSA, d = agora - parte; if (d < 0) return { k: 0, vem: inverso };
      const i = Math.floor(d / passo); if (i >= (dupla ? VEZES * 2 : VEZES)) { parte = null; return null; }
      return { k: mole(limite((d - i * passo) / VOO, 0, 1)), vem: dupla ? i % 2 === 1 : inverso };
    }
    function passo(agora) {
      quadro = 0;
      if (agora - antes < 28 && !arrasto) return pedir();   // 30 quadros por segundo bastam e poupam bateria
      antes = agora;
      if (chega) { if (chega.t == null) chega.t = agora; const k = limite((agora - chega.t) / 1300, 0, 1), e = 1 - Math.pow(1 - k, 3); longe = 0.62 + 0.38 * e; gira = -0.42 * (1 - e); if (k >= 1) { chega = null; longe = 1; gira = 0; parte = agora; } }
      if (solta) { const k = limite((agora - solta.t) / 700, 0, 1); gira = solta.g * Math.pow(1 - k, 3); if (k >= 1) { solta = null; gira = 0; } }
      const v = agoraVoo(agora);
      if (!desenhar(v || (chega ? { k: 0, vem: inverso } : { ...DEVAGAR, vem: inverso }))) return;
      if (v || chega || solta || arrasto) pedir();
    }
    function pedir() { if (!quadro && vendo) quadro = requestAnimationFrame(passo); }
    function parado() { ler(); pronto = false; if (calmo.matches || !(chega || parte != null)) { chega = null; longe = 1; desenhar({ ...DEVAGAR, vem: inverso }); } else pedir(); }
    const eventos = {
      pointerdown(e) { if (calmo.matches) return; arrasto = { x: e.clientX, g: gira, andou: 0 }; solta = null; try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* segue sem captura */ } },
      pointermove(e) { if (!arrasto) return; const d = e.clientX - arrasto.x; arrasto.andou = Math.max(arrasto.andou, Math.abs(d)); gira = limite(arrasto.g - d / R, -0.6, 0.6); pedir(); },
      pointerup() { if (!arrasto) return; const toque = arrasto.andou < 6; arrasto = null; if (toque) { gira = 0; parte = performance.now(); } else solta = { t: performance.now(), g: gira }; pedir(); },
      pointercancel() { if (!arrasto) return; arrasto = null; solta = { t: performance.now(), g: gira }; pedir(); }
    };
    for (const n in eventos) canvas.addEventListener(n, eventos[n]);
    canvas.style.touchAction = 'pan-y';
    const tam = typeof ResizeObserver === 'function' ? new ResizeObserver(parado) : null; if (tam) tam.observe(canvas); else addEventListener('resize', parado);
    const olho = typeof IntersectionObserver === 'function' ? new IntersectionObserver(l => { vendo = l[l.length - 1].isIntersecting; if (vendo && (chega || parte != null)) pedir(); }) : null; if (olho) olho.observe(canvas);
    document.addEventListener('corapp', parado);
    ler();
    let nasceu = false;
    return {
      rota(o) {
        const outro = !!o.para && o.para !== alvo; if (outro) trecho(o.para); const mudou = dupla !== !!o.dupla || inverso !== !!o.inverso; dupla = !!o.dupla; inverso = !!o.inverso;
        if (calmo.matches) { parado(); return; }
        if (!nasceu || outro) { nasceu = true; parte = null; chega = { t: null }; } else if (mudou && !chega) parte = performance.now(); else return;
        pedir();
      },
      redesenhar: parado
    };
  }

  return { montar, horizonte };
});
