"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WDL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const COLORS = ["--c1", "--c2", "--c3", "--c4"];
const PER = { madrugada: "Madrugada", manha: "Manhã", tarde: "Tarde", noite: "Noite" };
const POLL_MS = 90 * 1000;

/* Alguns navegadores bloqueiam o armazenamento (aba privada, cookies desligados): nesse caso vale só enquanto o app está aberto. */
const LS = (() => {
  const m = new Map(); let s = null;
  try { s = window.localStorage; s.getItem("x"); } catch { s = null; }
  return {
    getItem(k) { if (m.has(k)) return m.get(k); try { return s ? s.getItem(k) : null; } catch { return null; } },
    setItem(k, v) { try { s.setItem(k, v); m.delete(k); } catch { m.set(k, String(v)); } },
    removeItem(k) { m.delete(k); try { s.removeItem(k); } catch {} },
  };
})();

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v) => (typeof v === "number" ? BRL.format(v) : "—");
const icon = (id, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const dObj = (d) => new Date(d + "T12:00:00");
const dShort = (d) => { const t = dObj(d); return `${WD[t.getDay()]}, ${t.getDate()} ${MES[t.getMonth()]}`; };
const MESL = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dLong = (d) => { const t = dObj(d); return `${WDL[t.getDay()]}, ${t.getDate()} de ${MESL[t.getMonth()]}`; };
const isoDe = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
const hoje = () => isoDe(new Date());
const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
const parseTs = (s) => { if (!s) return null; const t = new Date(String(s).replace(/T(\d{2}:\d{2})([+-])/, "T$1:00$2")); return isNaN(t) ? null : t; };
const stopsTxt = (v) => (v.stops === 0 ? "Direto" : `1 parada${v.via ? " · " + v.via : ""}`) + (v.dest === "SDU" ? " · chega no Santos Dumont" : "");
const durTxt = (v) => (v.dur_min ? `${Math.floor(v.dur_min / 60)}h${v.dur_min % 60 ? String(v.dur_min % 60).padStart(2, "0") : ""}` : v.dur ? v.dur.replace("min", "") : "");
const hm = (s) => { const m = /(\d\d):(\d\d)/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : 0; };
const arrTxt = (a) => esc(String(a || "").replace("+1", "")) + (String(a).includes("+1") ? `<sup title="Chega no dia seguinte">+1</sup>` : "");

/* ---------- Dados ---------- */
const REPO = "viniciomarcos000-ui/passagens";
let apiVolta = 0; // o GitHub limita os pedidos por hora; quando o limite acaba, usa só o endereço reserva até essa hora
async function pedir(url, opt = {}, ms = 20000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { ...opt, signal: c.signal }); return { r, corpo: r.ok ? await r.text() : "" }; } finally { clearTimeout(t); }
}
async function fetchData() {
  let x = null;
  if (Date.now() > apiVolta) {
    try { x = await pedir(`https://api.github.com/repos/${REPO}/contents/dados.json?ref=dados`, { cache: "no-cache", headers: { Accept: "application/vnd.github.raw+json" } }); } catch {}
    if (x && (x.r.status === 403 || x.r.status === 429)) apiVolta = Math.min(Date.now() + 36e5, (+x.r.headers.get("x-ratelimit-reset") || 0) * 1000 || Date.now() + 6e5);
  }
  if (!x || !x.r.ok) x = await pedir(`https://raw.githubusercontent.com/${REPO}/dados/dados.json?t=${Date.now()}`, { cache: "no-store" });
  if (!x.r.ok) throw new Error(x.r.status);
  const pack = JSON.parse(x.corpo);
  if (!pack.viagens?.length) throw new Error("vazio");
  return pack;
}

/* ---------- Estado ---------- */
const ui = { all: false, day: null, direct: false, sort: "preco", per: "", tar: "", open: null, chart: "menor" };
const TAR = {
  "": "O preço mais baixo de cada voo. Leva mochila e mala de mão; mala grande é paga à parte.",
  classic: "Já inclui mala grande (23 kg) e escolha de assento. Só aparece nos voos da Gol.",
  flex: "Inclui mala grande e permite remarcar ou pedir reembolso. Só aparece nos voos da Gol.",
};
const priceOf = (v) => (ui.tar && v.gol ? v.gol[ui.tar] : v.total);
let raw = null, data = null, started = false;

const TRIP = "passagens.viagem";
/* ---------- Cadastro (fica só neste aparelho) ---------- */
const PERFIL = "passagens.perfil", AUTH = "passagens.auth";
const HASH = "424886daf0e1066c298ed7162b2ce994612e2406e2ea02c378b201b2657a8846";
const perfil = () => { try { const p = JSON.parse(LS.getItem(PERFIL)); return p && p.nome && p.pax >= 1 ? p : null; } catch { return null; } };
const npax = () => perfil()?.pax || data?.adultos || 1;
const pessoas = (n = npax()) => (n === 1 ? "1 pessoa" : `${n} pessoas`);
const base = (t) => t?.adultos || 1;
/* Escolhe a viagem mostrada; todo o resto do app lê "data". */
function useTrip(id) {
  const l = raw?.viagens || [];
  const t = l.find((x) => x.id === id) || l[0] || null;
  data = t ? scaleTrip(t) : null;
}
/* A busca é feita para o grupo da viagem (ex.: 4 adultos). Aqui o total vira o do grupo de quem usa o app:
   preço por pessoa × quantidade de pessoas do cadastro. */
function scaleTrip(t) {
  const n = npax(), b = base(t), k = n / b;
  const c = JSON.parse(JSON.stringify(t)), H = hoje();
  if ((c.dias || []).some((x) => x.data >= H)) c.dias = c.dias.filter((x) => x.data >= H);   // dia que já passou sai da lista
  const sc = (o, keys) => keys.forEach((f) => { if (o && typeof o[f] === "number") o[f] = Math.round(o[f] * k); });
  const scTxt = (str) => String(str ?? "").replace(/R\$\s?(\d{1,3}(?:\.\d{3})*)/g, (m, v) => BRL.format(Math.round(+v.replace(/\./g, "") * k)).replace(/\u00a0/g, " "));
  const gol = (u) => (typeof u === "string" ? u.replace(/ADT=\d+/, "ADT=" + n) : u);
  sc(c, ["alerta_max", "meta"]);
  (c.dias || []).forEach((x) => {
    sc(x, ["menor", "variacao", "minimo_hist", "maximo_hist", "menor_malas", "menor_direto"]);
    if (Array.isArray(x.faixa)) x.faixa = x.faixa.map((v) => Math.round(v * k));
    if (n !== b) x.link_gf = gfLink(x.data, c, n);
    x.link_gol = gol(x.link_gol);
    (x.voos || []).forEach((v) => {
      sc(v, ["total", "total_malas", "cia_total"]);
      if (Array.isArray(v.faixa)) v.faixa = v.faixa.map((y) => Math.round(y * k));
      (v.sites || []).forEach((st) => sc(st, ["total"]));
      if (v.gol) sc(v.gol, ["light", "classic", "flex"]);
      if (n !== b) v.link = x.link_gf;
      v.link_gol = gol(v.link_gol);
    });
  });
  (c.historico || []).forEach((h) => sc(h, ["menor", "menor_malas"]));
  (c.alerta_preco || []).forEach((a) => { sc(a, ["total"]); if (n !== b) a.link = gfLink(a.data, c, n); });
  (c.eventos || []).forEach((e) => { e.titulo = scTxt(e.titulo); e.texto = scTxt(e.texto); });
  /* dias do calendário fora da busca principal: mesmo formato de um dia normal, só com voo direto */
  c.cal = {};
  const agora = new Date().getHours() * 60 + new Date().getMinutes();
  Object.entries(c.calendario?.dias || {}).forEach(([iso, d]) => {
    if (iso < H) return;
    const link = gfLink(iso, c, n, true);
    c.cal[iso] = { data: iso, fora: true, p: Math.round(d.p * k), em: d.em || c.calendario.em, link_gf: link, voos: (d.voos || []).filter((f) => iso > H || hm(f[2]) > agora).map((f, i) => {
      const [total, cia, dep, arr, dur, dest] = f, m = /(?:(\d+)h)?(?:(\d+)min)?/.exec(dur || "") || [], h = hm(dep) / 60;
      return { id: `c${iso}-${i}`, total: Math.round(total * k), cia, dep, arr, dur, dur_min: (+m[1] || 0) * 60 + (+m[2] || 0) || null, stops: 0, dest: dest || null,
        periodo: h < 6 ? "madrugada" : h < 12 ? "manha" : h < 18 ? "tarde" : "noite", link, link_gol: /^gol/i.test(cia) ? golLink(iso, c, n) : null };
    }) };
  });
  (c.ofertas || []).forEach((a) => { sc(a, ["total"]); a.link = gfLink(a.data, c, n, true); a.id = c.cal[a.data]?.voos.find((f) => f.cia === a.cia && f.dep === a.dep)?.id; });
  c.precos = {};
  ordem(c).forEach((d) => {
    const x = c.dias.find((y) => y.data === d), dir = x ? x.voos.filter((v) => v.stops === 0).map((v) => v.total) : [];
    const p = dir.length ? Math.min(...dir) : c.cal[d]?.p;
    if (p) c.precos[d] = p;
  });
  c.cor = cores(c.precos);
  return c;
}
/* todos os dias que o app conhece, em ordem */
const ordem = (t = data) => [...new Set([...(t?.dias || []).map((x) => x.data), ...Object.keys(t?.cal || {})])].sort();
/* Verde = mais baratos do mês, vermelho = mais caros do mês (cerca de 1 em cada 4 dias; preços iguais ficam sempre com a mesma cor).
   Verde nunca passa do preço do meio de todo o calendário, e vermelho nunca fica abaixo dele. */
function cores(precos) {
  const mes = {}, cor = {}, tudo = Object.values(precos).sort((a, b) => a - b), meio = tudo[tudo.length >> 1];
  Object.entries(precos).forEach(([d, p]) => (mes[d.slice(0, 7)] = mes[d.slice(0, 7)] || []).push([d, p]));
  Object.values(mes).forEach((l) => {
    const n = l.length, u = [...new Set(l.map((x) => x[1]))].sort((a, b) => a - b), max = Math.max(3, Math.round(n / 4));
    if (n < 4 || u.length < 2) return;
    const grupo = (ord) => { const g = new Set(); let q = 0; for (const p of ord) { const m = l.filter((x) => x[1] === p).length; if (g.size ? q + m > max : m > n * 2 / 3) break; g.add(p); q += m; } return g; };
    const b = grupo(u), a = grupo([...u].reverse());
    l.forEach(([d, p]) => { if (b.has(p) && p <= meio) cor[d] = "g"; else if (a.has(p) && p >= meio) cor[d] = "r"; });
  });
  return cor;
}
function setTrip(id) {
  if (!raw || id === data?.id) return;
  useTrip(id); LS.setItem(TRIP, data.id);
  ui.day = null; ui.open = null; ui.per = ""; ui.direct = false;
  render(); flash();
}
function load(pack) { raw = pack; useTrip(data?.id || LS.getItem(TRIP) || pack.viagens[pack.viagens.length - 1]?.id); }
/* Dias dos avisos: cada pessoa escolhe os seus neste aparelho. Sem escolha, valem os dias acompanhados o tempo todo. */
const DIAS = "passagens.dias", GUIA = "passagens.guia";   // GUIA: já viu o recado da primeira visita
const escolhidos = () => { try { const l = JSON.parse(LS.getItem(DIAS)); return Array.isArray(l) && l.length ? l : null; } catch { return null; } };
const diasPadrao = () => data.dias.map((x) => x.data).filter((d) => d >= hoje());
const diasAviso = () => (escolhidos() || diasPadrao()).filter((d) => d >= hoje());
function guardarDias(l) {
  l = [...new Set(l)].filter((d) => d >= hoje()).sort();
  if (l.join() === diasPadrao().join()) LS.removeItem(DIAS); else LS.setItem(DIAS, JSON.stringify(l));
}
/* "7 a 10 jan, 7 e 28 fev" (muitos dias soltos viram "12 dias") */
function listaDias(l) {
  const mes = {}; let q = 0;
  l.forEach((d) => (mes[d.slice(0, 7)] = mes[d.slice(0, 7)] || []).push(+d.slice(8)));
  const t = Object.entries(mes).map(([m, ds]) => {
    const p = [];
    for (let i = 0; i < ds.length;) { let j = i; while (ds[j + 1] === ds[j] + 1) j++; if (j - i > 1) { p.push(`${ds[i]} a ${ds[j]}`); i = j + 1; } else p.push(ds[i++]); }
    q += p.length;
    return `${p.length > 1 ? p.slice(0, -1).join(", ") + " e " : ""}${p[p.length - 1]} ${MES[+m.slice(5) - 1]}`;
  }).join(", ");
  return q > 6 ? `${l.length} dias` : t;
}
/* menor preço conhecido de um dia (total do grupo) */
const menorDe = (d) => data.dias.find((x) => x.data === d)?.menor ?? data.cal[d]?.p ?? null;
/* Prioridade: voo direto. Só mostra 1 parada em primeiro quando o dia não tem direto. */
const topOf = (x) => x.voos.filter((v) => v.stops === 0).sort((a, b) => priceOf(a) - priceOf(b))[0] || x.voos[0];
const dayOf = (d) => (data?.dias || []).find((x) => x.data === d) || data?.cal?.[d];

/* ---------- Pedaços ---------- */
function varTag(x, small) {
  if (x == null || Math.abs(x) < 1) return "";
  return x < 0 ? `<span class="var down${small ? " sm" : ""}" title="Caiu desde a busca anterior">${icon("down")}caiu ${money(Math.abs(x))}</span>`
               : `<span class="var up${small ? " sm" : ""}" title="Subiu desde a busca anterior">${icon("up")}subiu ${money(x)}</span>`;
}
function ratingChip(v) {
  if (!v?.avaliacao) return "";
  const c = v.avaliacao === "baixo" ? "green" : v.avaliacao === "alto" ? "red" : "";
  return `<span class="chip ${c}">Preço ${esc(v.avaliacao)} no Google</span>`;
}

/* ---------- Render: alertas ---------- */
const EV = { meta: ["trophy", "green"], alerta: ["bell", "red"], queda: ["down", "green"], duvida: ["ext", "orange"], acabou: ["clock", ""] };
const evWhen = (s) => {
  const t = parseTs(s); if (!t) return "";
  const h = t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), k = (d) => d.toDateString(), o = new Date(Date.now() - 864e5);
  return (k(t) === k(new Date()) ? "hoje" : k(t) === k(o) ? "ontem" : `${t.getDate()} ${MES[t.getMonth()]}`) + " " + h;
};
const vistoEm = (s) => evWhen(s).replace(/ (?=\d\d:)/, " às ");
/* "7 a 10 de janeiro" */
function faixaDias() {
  const l = data.dias.map((x) => dObj(x.data)), a = l[0], b = l[l.length - 1], m = (t) => MESL[t.getMonth()];
  return !a ? "" : +a === +b ? `${a.getDate()} de ${m(a)}` : m(a) === m(b) ? `${a.getDate()} a ${b.getDate()} de ${m(a)}` : `${a.getDate()} de ${m(a)} a ${b.getDate()} de ${m(b)}`;
}
/* busca parada (o computador que pesquisa desligou): os preços podem ter mudado, então nada de "passagem barata" nem de "hoje" */
const velho = () => { const t = parseTs(data?.atualizado_em); return !!t && Date.now() - t > Math.max((data.intervalo_min || 30) * 12e4 + 9e5, 24e5); };
function renderAlerts() {
  const parou = (renderAlerts.parou = velho()), meus = diasAviso(), ev = (Array.isArray(data.eventos) ? data.eventos : []).filter((e) => !e.data || meus.includes(e.data));
  const ap = [...(data.alerta_preco || []), ...(data.ofertas || [])].filter((a) => !parou && meus.includes(a.data) && a.total / npax() <= limite()).sort((a, b) => a.total - b.total);
  let top = "";
  if (ap.length) {
    const b = ap[0];
    top = `<div class="alarm" role="alert"><div class="alarm-h">${icon("bell")}${b.duvida ? "Preço baixo demais: confira" : "Passagem barata encontrada!"}</div>
      <div class="alarm-p">${money(b.total)} <span>total para ${pessoas()} · ${esc(b.como)}</span></div>
      <div class="alarm-s">${esc(dShort(b.data))} · ${esc(b.cia)} ${esc(b.dep)} → ${arrTxt(b.arr)} · ${b.stops === 0 ? "direto" : "1 parada"}${ap.length > 1 ? ` · +${ap.length - 1} ${ap.length > 2 ? "opções" : "opção"}` : ""}</div>
      <div class="alarm-s">${b.duvida ? "Pode ser o preço de 1 pessoa só." : `Dentro do seu aviso de ${money(limite())} por pessoa.`}${/, na /.test(b.como) ? " Compre só na empresa indicada e confira o total." : ""}</div>
      <div class="alarm-b">${safeUrl(b.link) ? `<a class="btn" href="${esc(b.link)}" target="_blank" rel="noopener">Ver e comprar${icon("ext")}</a>` : ""}<button type="button" class="btn secondary" data-open-day="${esc(b.data)}|${esc(b.id || "")}">Ver no app</button></div></div>`;
  } else if (!ligado() && !LS.getItem(GUIA)) {   // primeira visita: um recado curto, e os preços logo abaixo
    top = `<div class="ola"><p>Os preços já estão aqui embaixo. Quer que o app te avise quando baixar?</p><div><button type="button" class="btn" data-sino>${icon("bell")}Ligar avisos</button><button type="button" class="link" id="ola-guia">Como funciona</button></div>
      <button type="button" class="ola-x" id="ola-x" aria-label="Fechar este recado">${icon("x")}</button></div>`;
  } else {
    const p = meus.map(menorDe).filter((x) => x != null), m = Math.min(...p);
    const hj = p.length && !parou ? `<small>${meus.length > 1 ? "Hoje o menor é" : "Hoje está"} ${money(m)}${npax() > 1 ? ` para ${npax()}` : ""}${ligado() && m / npax() <= limite() ? ", conferindo quem vende" : ""}.</small>` : "";
    top = `<div class="watch">${icon("bell")}` + (!ligado() ? `<p>Os avisos estão desligados neste aparelho.${hj}</p><button type="button" class="link" data-sino>Ligar</button>`
      : `<p>${meus.length ? `Avisos para <b>${listaDias(meus)}</b>, até <b>${money(limite())}</b> por pessoa.${hj}` : "Os dias dos seus avisos já passaram."}</p><button type="button" class="link" data-sino aria-label="Mudar os avisos">Mudar</button>`) + `</div>`;
  }
  const row = (e) => {
    const [ic, c] = EV[e.tipo] || EV.alerta;
    return `<li><span class="ev-ic ${c}">${icon(ic)}</span><div><b>${esc(e.titulo)}</b><p>${e.data ? `Voo de ${ddmm(e.data)} · ` : ""}${esc(e.texto)}</p></div><time>${evWhen(e.em)}</time></li>`;
  };
  const open = $("#hist .evs")?.open;
  $("#hist").innerHTML = ev.length ? `<details class="card fold evs"${open ? " open" : ""}><summary>Últimos avisos${icon("chev")}</summary><ul>${ev.slice(0, 8).map(row).join("")}</ul></details>` : "";
  $("#alerts").innerHTML = top;
  document.title = ap.length ? `🚨 ${money(ap[0].total)} · Passagens` : "Passagens";
  const b = $("#av-dia"); if (b) { const foco = b === document.activeElement; b.outerHTML = avDia(b.dataset.avDia); if (foco) $("#av-dia").focus({ preventScroll: true }); }
}

/* ---------- Links de busca para qualquer data ---------- */
function gfLink(iso, trip = data, n = npax(), direto = false) {
  const enc = (t) => [...t].map((c) => c.charCodeAt(0));
  const ap = (tag, l) => l.flatMap((x) => [tag, 0x07, 0x08, 0x01, 0x12, 0x03, ...enc(x)]);
  const body = [0x12, 0x0a, ...enc(iso), ...(direto ? [0x28, 0] : []), ...ap(0x6a, trip.de), ...ap(0x72, trip.para)];
  const b = [0x08, 0x1c, 0x10, 0x02, 0x1a, body.length, ...body, ...Array(n).fill([0x40, 0x01]).flat(), 0x48, 0x01, 0x98, 0x01, 0x02];
  const tfs = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `https://www.google.com/travel/flights/search?tfs=${tfs}&hl=pt-BR&curr=BRL&gl=BR`;
}
const golLink = (iso, trip = data, n = npax()) => `https://b2c.voegol.com.br/compra/busca-parceiros?pv=br&tipo=DF&de=${trip.de[0]}&para=${trip.para[0]}&ida=${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}&ADT=${n}&CHD=0&INF=0`;

/* ---------- 1. Datas ---------- */
function renderDays() {
  const dias = data.dias || [];
  $("#cal-b").hidden = !Object.keys(data.cal).length;
  $("#cal-d").textContent = ui.day ? dLong(ui.day) : "Escolher a data";
  $("#cal-b").setAttribute("aria-label", `Data da viagem: ${ui.day ? dLong(ui.day) : "nenhuma"}. Abrir o calendário de preços`);
  $("#days-h").textContent = `Acompanhados o tempo todo: ${faixaDias()}`;
  const pr = (x) => { const v = topOf(x); return v ? priceOf(v) : Infinity; };
  const minAll = Math.min(...dias.map(pr));
  const unico = dias.filter((x) => pr(x) === minAll).length === 1;
  $("#days").innerHTML = dias.map((x) => {
    const t = dObj(x.data), on = x.data === ui.day, v = topOf(x), low = unico && pr(x) === minAll;
    return `<button type="button" aria-pressed="${on}" class="dchip${on ? " on" : ""}" data-day="${x.data}">
      <span class="dw">${WD[t.getDay()]} ${t.getDate()}/${String(t.getMonth() + 1).padStart(2, "0")}${x.preferida ? icon("star", "pref-ic") : ""}</span>
      <span class="dp${low ? " low" : ""}">${v ? money(priceOf(v)) : "—"}</span>
      <span class="dk">${v ? (v.stops === 0 ? "direto" : "1 parada") : "sem voo"}</span></button>`;
  }).join("");
}

/* ---------- 2. Melhor passagem do dia escolhido ---------- */
const avDia = (d) => { const on = ligado() && diasAviso().includes(d); return `<button type="button" class="link${on ? " on" : ""}" id="av-dia" data-av-dia="${d}">${icon(on ? "check" : "bell")}<span>${on ? "Aviso ligado" : "Avisar deste dia"}</span></button>`; };
function renderBest() {
  const x = dayOf(ui.day);
  if (!x) { $("#best").innerHTML = `<div class="empty">Escolha uma data acima.</div>`; return; }
  const ds = ordem(), k = ds.indexOf(x.data), n = npax(), bse = raw.viagens.find((t) => t.id === data.id)?.adultos || n;
  const mes = MESL[dObj(x.data).getMonth()], cor = data.cor[x.data];
  const topo = `<div class="hero-top"><button type="button" class="nav prev" data-day="${ds[k - 1] || ""}"${k > 0 ? "" : " disabled"} aria-label="Dia anterior">${icon("chev")}</button>
      <h3 class="route">${esc(dLong(x.data))}</h3>
      <button type="button" class="nav" data-day="${ds[k + 1] || ""}"${k < ds.length - 1 ? "" : " disabled"} aria-label="Próximo dia">${icon("chev")}</button></div>`;
  const selo = cor === "g" ? `<span class="badge g">Um dos dias mais baratos de ${mes}</span>` : cor === "r" ? `<span class="badge r">Um dos dias mais caros de ${mes}</span>` : "";
  const grupo = (p) => `<div class="pax"><div class="pax-s" role="group" aria-label="Quantas pessoas vão">
        <button type="button" data-pax="-1" aria-label="Menos uma pessoa"${n <= 1 ? " disabled" : ""}>−</button><output aria-live="polite">${pessoas(n)}</output>
        <button type="button" data-pax="1" aria-label="Mais uma pessoa"${n >= 9 ? " disabled" : ""}>+</button></div>
      ${n > 1 ? `<span><b>${money(Math.round(p / n))}</b> cada</span>` : ""}</div>`;
  const estimado = n !== bse ? `<p class="fine">Preço estimado para ${pessoas()}. Confira o total no site antes de pagar.</p>` : "";
  if (x.fora && !x.voos.length) {   // o calendário tem o preço, mas os horários ainda não foram lidos
    $("#best").innerHTML = `${topo}${selo}<p class="price" id="preco">${money(x.p)}</p>${grupo(x.p)}
      <div class="facts solta"><p>${icon("check")}<span><b>Voo direto</b> · preço visto ${vistoEm(x.em)}</span></p><p>${icon("clock")}<span>Os horários desse dia aparecem no Google.</span></p></div>
      <a class="btn" id="comprar" href="${esc(x.link_gf)}" target="_blank" rel="noopener">Ver horários e comprar${icon("ext")}</a>
      <div class="acoes">${avDia(x.data)}<button type="button" class="link" id="mandar">${icon("share")}<span>Compartilhar</span></button></div>${estimado}`;
    contar($("#preco"), x.p);
    ui.zap = `✈️ ${data.rota.de_nome} → ${data.rota.para_nome}, ${dLong(x.data).toLowerCase()}\n${money(x.p)} para ${pessoas(n)}, voo direto\nVer: ${x.link_gf}`;
    return;
  }
  const tl = ui.tar ? x.voos.filter((f) => f.gol && f.gol[ui.tar]) : x.voos;
  const v = tl.length ? topOf({ voos: tl }) : null;
  const c1 = v && v.stops === 0 ? tl.filter((f) => f.stops === 1 && priceOf(f) < priceOf(v)).sort((a, b) => priceOf(a) - priceOf(b))[0] : null;
  if (!v) { $("#best").innerHTML = `${topo}<div class="empty">${ui.tar ? "Nenhum voo da Gol com essa tarifa nesse dia." : "Nenhum voo direto ou com 1 parada nesse dia."}</div>`; return; }
  const gol = safeUrl(v.link_gol), gf = safeUrl(v.link) || safeUrl(x.link_gf);
  const buy = gol || gf, p = priceOf(v), rio = v.dest === "SDU" ? "Santos Dumont" : "Galeão";
  /* a queda ou alta é do menor preço do dia: aparece junto do voo que mudou, não do outro */
  const mudou = (f, peq) => f && !ui.tar && x.menor != null && Math.abs(f.total - x.menor) < 2 ? varTag(x.variacao, peq) : "";
  $("#best").innerHTML = `${topo}
    ${selo || (x.minimo_hist != null && v.total <= x.minimo_hist ? `<span class="badge">Menor já visto</span>` : "")}
    <p class="price" id="preco">${money(p)}</p>
    ${grupo(p)}
    <div class="pax-v">${mudou(v)}</div>
    <div class="traj">
      <div><b>${esc(v.dep)}</b><small>${esc(data.rota.de_nome)}</small></div>
      <div class="rota${v.stops === 0 ? " ok" : ""}">${v.stops === 0 ? "direto" : `1 parada${v.via ? " em " + esc(v.via) : ""}`}<span class="via">${icon("jet")}</span>${esc(durTxt(v))}</div>
      <div><b>${arrTxt(v.arr)}</b><small>${rio}</small></div>
    </div>
    <div class="facts">
      <p>${icon("check")}<span><b>${esc(v.cia)}</b>${ui.tar ? "" : x.fora ? ` · preço visto ${vistoEm(x.em)}` : v.vendedor ? ` · vendido por ${esc(v.vendedor)}` : " · confira quem vende antes de pagar"}</span></p>
      <p>${icon("bag")}<span>${ui.tar ? (ui.tar === "classic" ? "Com mala grande e assento" : "Flexível: remarca e reembolsa") : v.total_malas ? `Mala grande à parte · com ela: ${money(v.total_malas)}` : "Mochila e mala de mão · mala grande à parte"}</span></p>
    </div>
    ${c1 ? `<button type="button" class="alt1" data-open-go="${esc(c1.id)}"><span>Com 1 parada sai por <b>${money(priceOf(c1))}</b> (${esc(c1.cia)} ${esc(c1.dep)}) ${mudou(v) ? "" : mudou(c1, true)}</span>${icon("chev")}</button>` : ""}
    ${buy ? `<a class="btn" id="comprar" href="${esc(buy)}" target="_blank" rel="noopener">Ver e comprar${icon("ext")}</a>` : ""}
    <div class="acoes">${avDia(x.data)}<button type="button" class="link" id="mandar">${icon("share")}<span>Compartilhar</span></button>
      ${gol && gf ? `<a class="link" href="${esc(gf)}" target="_blank" rel="noopener">Comparar no Google</a>` : ""}</div>
    ${estimado}`;
  contar($("#preco"), p);
  ui.zap = `✈️ ${data.rota.de_nome} → ${data.rota.para_nome}, ${dLong(x.data).toLowerCase()}\n${money(p)} para ${pessoas(n)}${n > 1 ? ` (${money(Math.round(p / n))} cada)` : ""}\n${v.cia} ${v.dep}, ${v.stops === 0 ? "direto" : "1 parada"}${buy ? `\nVer e comprar: ${buy}` : ""}`;
}

/* ---------- Movimento ---------- */
const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
/* o preço "corre" até o valor novo */
function contar(el, v) {
  const de = contar.v, n = (contar.n = (contar.n || 0) + 1); contar.v = v;
  if (de == null || de === v || calmo()) return;
  const t0 = performance.now(), fim = money(v), D = 480;
  el.textContent = money(de);
  const passo = (t) => {
    if (n !== contar.n) return;
    const k = Math.min(1, Math.max(0, (t - t0) / D)), e = 1 - (1 - k) ** 3;
    el.textContent = k < 1 ? money(Math.round(de + (v - de) * e)) : fim;
    if (k < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
  setTimeout(() => { if (n === contar.n) el.textContent = fim; }, D + 200);
}
/* troca de dia: o cartão entra pelo lado certo e o avião faz o trajeto */
function entrar(dir) {
  if (calmo()) return;
  const E = "cubic-bezier(.16,1,.3,1)";
  if (dir) [...$("#best").children].forEach((c) => c.animate([{ transform: `translateX(${dir * 36}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 340, easing: E }));
  $("#best .via .ic")?.animate([{ left: "0%" }, { left: "calc(50% - 9px)" }], { duration: 900, easing: E });
}
function vizinho(k) { const l = ordem(), i = l.indexOf(ui.day); return i < 0 ? null : l[i + k] || null; }
/* deslizar o cartão para o lado troca o dia */
(() => {
  const el = $("#best"); let x0 = null, y0 = 0, dx = 0, lado = false;
  const mover = (v, anim) => [...el.children].forEach((c) => { c.style.transition = anim ? "transform .25s cubic-bezier(.16,1,.3,1)" : "none"; c.style.transform = v ? `translateX(${v}px)` : ""; });
  el.addEventListener("touchstart", (e) => { if (e.touches.length !== 1) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; lado = false; }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (x0 == null) return;
    dx = e.touches[0].clientX - x0;
    if (!lado) { if (Math.abs(dx) < 10) return; if (Math.abs(e.touches[0].clientY - y0) > Math.abs(dx)) { x0 = null; return; } lado = true; }
    mover(vizinho(dx < 0 ? 1 : -1) ? dx : dx / 4);
  }, { passive: true });
  const soltar = () => {
    if (x0 == null || !lado) { x0 = null; return; }
    x0 = null; const d = Math.abs(dx) > 60 && vizinho(dx < 0 ? 1 : -1);
    if (d) { try { navigator.vibrate?.(8); } catch {} setDay(d); } else mover(0, true);
  };
  el.addEventListener("touchend", soltar); el.addEventListener("touchcancel", soltar);
})();
/* muda a quantidade de pessoas direto no cartão do preço */
function mudarPax(k) {
  const p = perfil(); if (!p) return;
  const pax = Math.min(9, Math.max(1, p.pax + k)); if (pax === p.pax) return;
  LS.setItem(PERFIL, JSON.stringify({ ...p, pax }));
  load(raw); render();
  ($(`#best [data-pax="${k}"]:not(:disabled)`) || $("#best [data-pax]:not(:disabled)"))?.focus({ preventScroll: true });
}
async function mandarVoo() {
  if (navigator.share) { try { await navigator.share({ text: ui.zap }); } catch {} return; }
  open("https://wa.me/?text=" + encodeURIComponent(ui.zap), "_blank", "noopener");
}

/* ---------- 3. Lista de voos ---------- */
function visibleFlights() {
  const x = dayOf(ui.day);
  if (!x) return [];
  let l = x.voos.slice();
  if (ui.direct) l = l.filter((v) => v.stops === 0);
  if (ui.per) l = l.filter((v) => v.periodo === ui.per);
  if (ui.tar) l = l.filter((v) => v.gol && v.gol[ui.tar]);
  const key = { preco: (v) => v.stops * 1e7 + priceOf(v), saida: (v) => hm(v.dep), duracao: (v) => v.dur_min ?? 9999 }[ui.sort];
  return l.sort((a, b) => key(a) - key(b) || priceOf(a) - priceOf(b));
}
function sitesBlock(v) {
  if (!v.sites?.length) return "";
  const ok = v.sites.filter((s) => !s.suspeito), base = ok.length ? ok : v.sites;
  const max = Math.max(...v.sites.map((s) => s.total)), min = Math.min(...base.map((s) => s.total));
  const rows = v.sites.slice(0, 8).map((s) => {
    const w = s.suspeito ? 0 : max === min ? 100 : 35 + ((max - s.total) / (max - min)) * 65;
    return `<div class="site${s.total === min ? " best" : ""}"><span class="sn">${esc(s.site)}${s.cia ? ` <em>oficial</em>` : s.suspeito ? ` <em class="sus">baixo demais, confira</em>` : ""}</span>
      <span class="sb"><i style="width:${w.toFixed(0)}%"></i></span><b>${money(s.total)}</b></div>`;
  }).join("");
  return `<div class="sub-h">Preço em cada loja</div><div class="sites">${rows}</div>`;
}
function golBlock(v) {
  if (!v.gol) return "";
  const t = v.gol;
  const cell = (n, p, d, hl) => `<div class="fare${hl ? " hl" : ""}"><span>${n}</span><b>${money(p)}</b><small>${d}</small></div>`;
  return `<div class="sub-h">Opções na Gol (total para ${pessoas()})</div><div class="fares">
    ${cell("Básica", t.light, "mala de mão", ui.tar === "")}
    ${cell("Com mala", t.classic, "+ mala grande e assento", ui.tar === "classic")}
    ${t.flex ? cell("Flexível", t.flex, "remarca e reembolsa", ui.tar === "flex") : ""}</div>`;
}
function flightRow(v, x) {
  const open = ui.open === v.id;
  const gf = safeUrl(v.link), gol = safeUrl(v.link_gol);
  return `<div class="fl${open ? " open" : ""}" id="f-${esc(v.id)}">
    <button type="button" class="fl-row" data-open="${esc(v.id)}" aria-expanded="${open}">
      <div class="fl-c">
        <div class="fl-a"><b>${esc(v.dep)} → ${arrTxt(v.arr)}</b><b>${money(priceOf(v))}</b></div>
        <div class="fl-b"><span>${esc(v.cia)} · ${v.stops === 0 ? `<span class="ok">direto</span>` : `1 parada${v.via ? " em " + esc(v.via) : ""}`}${v.dur ? " · " + esc(durTxt(v)) : ""}${v.dest === "SDU" ? " · Santos Dumont" : ""}</span>
          <small${ui.tar || v.vendedor ? ` class="g"` : ""}>${ui.tar ? (ui.tar === "classic" ? "com mala" : "flexível") : v.vendedor ? `na ${esc(v.vendedor)}` : x.fora ? "" : "loja a confirmar"}</small></div>
      </div>
      ${icon("chev", "chev")}
    </button>
    ${open ? `<div class="fl-body">
      <div class="chips">${v.total_malas ? `<span class="chip green">${icon("bag")}Com mala grande: ${money(v.total_malas)}</span>` : `<span class="chip orange">${icon("bag")}Mala grande cobrada à parte</span>`}${ratingChip(v)}</div>
      ${golBlock(v)}${sitesBlock(v)}
      <div class="fl-links">
        ${gol ? `<a class="btn" href="${esc(gol)}" target="_blank" rel="noopener">Comprar no site da Gol${icon("ext")}</a>` : ""}
        ${gf ? `<a class="btn ${gol ? "secondary" : ""}" href="${esc(gf)}" target="_blank" rel="noopener">${gol ? "Comparar no Google Flights" : "Ver e comprar"}${icon("ext")}</a>` : ""}
      </div></div>` : ""}
  </div>`;
}
function renderFlights() {
  const x = dayOf(ui.day);
  $("#sec-list").hidden = !!x?.fora && !x.voos.length;
  $("#f-tar").hidden = !!x?.fora;             // tarifas com mala só são lidas nos dias acompanhados
  $("#fold-chart").hidden = !!x?.fora;        // o gráfico também só existe para eles
  const l = visibleFlights();
  $("#count").textContent = x ? `${l.length} ${l.length === 1 ? "voo" : "voos"}` : "";
  $("#f-direct").checked = ui.direct;
  $$(".filters [data-sort]").forEach((b) => b.classList.toggle("on", b.dataset.sort === ui.sort));
  $$(".filters [data-per]").forEach((b) => b.classList.toggle("on", b.dataset.per === ui.per));
  $$(".filters [data-tar]").forEach((b) => b.classList.toggle("on", b.dataset.tar === ui.tar));
  $("#tar-info").textContent = TAR[ui.tar];
  if (!x) { $("#flights").innerHTML = `<div class="empty">Escolha uma data para ver a lista de voos.</div>`; return; }
  const act = [ui.direct && "só direto", ui.tar && (ui.tar === "classic" ? "com mala" : "flexível"), ui.per && PER[ui.per].toLowerCase(), ui.sort !== "preco" && (ui.sort === "saida" ? "mais cedo" : "mais rápido")].filter(Boolean);
  $("#f-sum").textContent = act.join(" · ");
  const MAX = 5, cut = !ui.all && l.length > MAX + 1 ? l.slice(0, MAX) : l;
  if (ui.open && !cut.some((v) => v.id === ui.open) && l.some((v) => v.id === ui.open)) { ui.all = true; return renderFlights(); }
  $("#flights").innerHTML = l.length ? cut.map((v) => flightRow(v, x)).join("") + (cut.length < l.length ? `<button type="button" class="more-btn" id="all">Ver todos os ${l.length} voos</button>` : "")
    : `<div class="empty">Nenhum voo com esses filtros. <button type="button" class="link" id="clear">Mostrar todos</button></div>`;
}

/* ---------- Render: gráfico ---------- */
function renderChart() {
  if (!$("#fold-chart").open) return;
  const k = ui.chart;
  $$("[data-chart]").forEach((b) => b.classList.toggle("on", b.dataset.chart === k));
  const h = (data.historico || []).map((p) => ({ ...p, t: parseTs(p.em) })).filter((p) => p.t && typeof p[k] === "number");
  const datas = (data.dias || []).map((x) => x.data);
  if (new Set(h.map((p) => +p.t)).size < 2) {
    $("#chart").innerHTML = `<div class="empty">O gráfico aparece depois da segunda busca.</div>`; $("#legend").innerHTML = ""; return;
  }
  const W = Math.max(260, Math.min(720, $("#chart").clientWidth - 24)), H = 220, P = { l: 46, r: 12, t: 10, b: 24 };
  const t0 = Math.min(...h.map((p) => +p.t)), t1 = Math.max(...h.map((p) => +p.t));
  let v0 = Math.min(...h.map((p) => p[k])), v1 = Math.max(...h.map((p) => p[k]));
  if (v0 === v1) { v0 -= 200; v1 += 200; }
  const pad = (v1 - v0) * 0.12; v0 -= pad; v1 += pad;
  const X = (t) => P.l + ((t - t0) / ((t1 - t0) || 1)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - v0) / (v1 - v0)) * (H - P.t - P.b);
  const sep = css("--sep"), lab = css("--label2");
  const linhas = [];
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do menor preço por dia">`;
  for (let i = 0; i <= 3; i++) {
    const v = v0 + ((v1 - v0) * i) / 3, y = Y(v);
    s += `<line x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}" stroke="${sep}" stroke-width=".7"/><text x="${P.l - 6}" y="${y + 4}" fill="${lab}" font-size="11" text-anchor="end">${(v / 1000).toFixed(1)} mil</text>`;
  }
  const fmt = (t) => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  s += `<text x="${P.l}" y="${H - 6}" fill="${lab}" font-size="11">${fmt(t0)}</text><text x="${W - P.r}" y="${H - 6}" fill="${lab}" font-size="11" text-anchor="end">${fmt(t1)}</text>`;
  datas.forEach((dt, i) => {
    const pts = h.filter((p) => p.data === dt).sort((a, b) => a.t - b.t);
    if (!pts.length) return;
    const c = css(COLORS[i % COLORS.length]);
    const sel = dt === ui.day;
    s += `<polyline fill="none" stroke="${c}" stroke-width="${sel ? 3.2 : 1.8}" opacity="${sel ? 1 : .55}" stroke-linecap="round" stroke-linejoin="round" points="${pts.map((p) => `${X(+p.t).toFixed(1)},${Y(p[k]).toFixed(1)}`).join(" ")}"/>`;
    const last = pts[pts.length - 1];
    linhas.push({ dt, c, sel, pts: pts.map((p) => [+p.t, p[k]]) });
    s += `<circle cx="${X(+last.t)}" cy="${Y(last[k])}" r="${sel ? 4.5 : 3}" fill="${c}"/>`;
  });
  $("#chart").innerHTML = s + `<g id="mira" hidden></g></svg>`;
  ui.graf = { W, H, P, t0, t1, X, Y, linhas, fmt }; mirar(null);
  $("#legend").innerHTML = datas.map((dt, i) => `<button type="button" class="lg${dt === ui.day ? " on" : ""}" data-day="${dt}"><i style="background:var(${COLORS[i % COLORS.length]})"></i>${ddmm(dt)}</button>`).join("");
}

/* Passar o dedo (ou o mouse) no gráfico mostra o preço daquele momento */
function mirar(cx) {
  const g = ui.graf, tip = $("#tip"), m = $("#mira"); if (!g) return;
  if (cx == null) { m?.setAttribute("hidden", ""); tip.textContent = "Passe o dedo no gráfico para ver o preço em cada momento."; return; }
  const r = $("#chart svg").getBoundingClientRect(), x = Math.min(g.W - g.P.r, Math.max(g.P.l, ((cx - r.left) / r.width) * g.W));
  const t = g.t0 + ((x - g.P.l) / (g.W - g.P.l - g.P.r)) * (g.t1 - g.t0);
  const at = g.linhas.map((l) => { let q = l.pts[0]; for (const y of l.pts) { if (y[0] > t) break; q = y; } return { ...l, v: q[1] }; });
  m.removeAttribute("hidden");
  m.innerHTML = `<line x1="${x}" x2="${x}" y1="${g.P.t}" y2="${g.H - g.P.b}" stroke="${css("--label2")}" stroke-width="1"/>` + at.map((l) => `<circle cx="${x}" cy="${g.Y(l.v)}" r="${l.sel ? 6 : 4}" fill="${l.c}" stroke="${css("--card")}" stroke-width="2"/>`).join("");
  tip.innerHTML = `<b>${g.fmt(t)}</b><br>` + at.map((l) => `<span><i style="background:${l.c}"></i>${ddmm(l.dt)} ${l.sel ? `<b>${money(l.v)}</b>` : money(l.v)}</span>`).join("");
}
["pointerdown", "pointermove"].forEach((e) => $("#chart").addEventListener(e, (ev) => mirar(ev.clientX)));
$("#fold-chart").addEventListener("toggle", () => data && renderChart());
$("#chart").addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") mirar(null); });

/* ---------- Render: topo ---------- */
function renderMeta() {
  const t = parseTs(data.atualizado_em);
  if (!t) { $("#updated").textContent = ""; return; }
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000));
  $("#updated").textContent = min < 1 ? "Atualizado agora" : min < 60 ? `Atualizado há ${min} min` : min < 1440 ? `Atualizado há ${Math.floor(min / 60)} h ${min % 60} min` : `Atualizado há ${Math.floor(min / 1440)} dia(s)`;
  const parou = velho(), diz = parou && !semRede && !primeira;   // sem internet no aparelho não dá para saber se a busca parou
  if (diz) $("#stale").textContent = `As buscas pararam. Os preços são de ${vistoEm(data.atualizado_em)} e podem ter mudado.`;
  $("#stale").hidden = !diz; $(".status").classList.toggle("parou", parou);
  if (parou !== renderAlerts.parou) renderAlerts();
}

/* ---------- Troca de viagem ---------- */
function renderTrips() {
  $("#trips").hidden = (raw.viagens || []).length < 2;
  $("#trips").innerHTML = (raw.viagens || []).map((t) => {
    const on = t.id === data.id, min = Math.min(...t.dias.map((x) => x.menor ?? Infinity));
    return `<button type="button" aria-pressed="${on}" class="trip${on ? " on" : ""}" data-trip="${esc(t.id)}">
      <span class="trip-n">${esc(t.nome)}${t.alerta_preco?.length ? `<i class="dot" title="Alerta de preço"></i>` : ""}</span>
      <span class="trip-s">${esc(t.curto)}</span><b>${isFinite(min) ? "desde " + money(min) : "sem preço"}</b></button>`;
  }).join("");
  $("#sub").textContent = `${data.rota.de_nome} → ${data.rota.para_nome.replace(" de Janeiro", "")} · ${pessoas()}`;
  $("#foot").textContent = `Toque num voo para ver detalhes e comprar. Valores com taxas, total para ${pessoas()}.`;
  const p = perfil();
  $("#me").textContent = p ? p.nome.trim().charAt(0).toUpperCase() : "?";
  $("#me").setAttribute("aria-label", p ? `Meu cadastro: ${p.nome}, ${pessoas()}` : "Cadastro");
  $("#me").title = p ? `${p.nome} · ${pessoas()}` : "Cadastro";
}

/* ---------- Ciclo ---------- */
/* dia que veio no toque da notificação (?dia=AAAA-MM-DD): abre nele assim que houver preços */
let diaLink = /[?&]dia=(\d{4}-\d\d-\d\d)/.exec(location.search)?.[1] || null;
if (diaLink) history.replaceState(history.state, "", location.pathname);
function irDia(d) { if (data && dayOf(d) && !$("#app").hidden) { if (aberto(CAL)) fecharDlg(CAL); setDay(d); } else diaLink = d; }
function render() {
  if (diaLink && dayOf(diaLink)) { ui.day = diaLink; diaLink = null; }
  if (!ui.day || !dayOf(ui.day)) ui.day = [data.rota?.preferida, data.destaques?.melhor?.data, data.dias?.[0]?.data, ordem()[0]].find((d) => d && dayOf(d)) || null;
  renderTrips(); renderMeta(); renderAlerts(); renderDays(); renderBest(); renderFlights(); renderChart();
}
function setDay(d, keepOpen) {
  if (!d) return;
  const dir = !ui.day || d === ui.day ? 0 : d > ui.day ? 1 : -1;
  ui.day = d; if (!keepOpen) { ui.open = null; ui.all = false; }
  if (dayOf(d)?.fora) ui.tar = "";
  renderDays(); renderBest(); renderFlights(); renderChart();
  if (dir) entrar(dir);
}
/* Busca os preços novos. Só pede quando vale a pena: app na tela e dados com mais de 4 min e meio. */
const PACOTE = "passagens.dados";
let pedindo = null, semRede = false, primeira = true;
function refresh(ja = false) {
  if (!started) return;   // só busca depois do login e do cadastro
  if (pedindo) return pedindo;
  if (!ja && raw && !semRede && (document.hidden || Date.now() - (parseTs(raw.gerado_em) || 0) < 27e4)) { if (data) renderMeta(); return; }
  pedindo = baixar().finally(() => { pedindo = null; });
  return pedindo;
}
async function baixar() {
  try {
    const next = await fetchData(), changed = !raw || next.gerado_em !== raw.gerado_em, vazio = !raw, estreia = primeira;
    semRede = primeira = false; $("#error").hidden = true;
    load(next);
    if (changed) { LS.setItem(PACOTE, JSON.stringify(next)); render(); if (!$("#app").hidden) notifyNew(estreia); } else renderMeta();
    if (vazio) pronto(); else if (changed) flash();
  } catch (e) {
    semRede = true;
    $("#error").textContent = raw ? "Sem internet agora. Mostrando os últimos preços." : "Não consegui carregar os preços. Tentando de novo sozinho.";
    $("#error").hidden = false;
    if (data) renderMeta();
  }
}
const pronto = () => requestAnimationFrame(() => $("#app").classList.add("ready"));
/* últimos preços guardados no aparelho: o app abre na hora, mesmo sem internet */
function guardados() {
  try {
    const p = JSON.parse(LS.getItem(PACOTE));
    if (p?.viagens?.length && Date.now() - parseTs(p.gerado_em) < 3 * 864e5) { load(p); render(); pronto(); }
  } catch { raw = data = null; }
}
const SEEN = "passagens.visto";
function notifyNew(first) {
  const meus = diasAviso(), e = (data.eventos || []).find((x) => !x.data || meus.includes(x.data));
  if (!e || !["meta", "alerta", "queda", "duvida"].includes(e.tipo)) return;
  const key = `${data.id}|${e.em}|${e.titulo}`;
  if (LS.getItem(SEEN) === key) return;
  LS.setItem(SEEN, key);
  const t = parseTs(e.em);
  if (!t || Date.now() - t > (first ? 30 : 60) * 60000) return;   // aviso antigo: fica só na lista
  const head = { meta: "Meta atingida!", alerta: "Passagem barata!", queda: "O preço caiu", duvida: "Preço baixo: confira" }[e.tipo];
  $("#toast").innerHTML = `${icon("bell")}<div><b>${esc(head)}</b><p>${esc(e.titulo)}${e.data ? ` · voo de ${ddmm(e.data)}` : ""}</p><small>${esc(e.texto)}</small></div><button type="button" class="link" data-toast-day="${esc(e.data || "")}">Ver</button>`;
  $("#toast").hidden = false;
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  clearTimeout(notifyNew.t); notifyNew.t = setTimeout(() => ($("#toast").hidden = true), 20000);
}
/* recado curto no alto da tela */
function recado(titulo, texto) {
  $("#toast").innerHTML = `${icon("bell")}<div><b>${esc(titulo)}</b><p>${esc(texto)}</p></div>`; $("#toast").hidden = false;
  clearTimeout(notifyNew.t); notifyNew.t = setTimeout(() => ($("#toast").hidden = true), 5000);
}
function flash() {
  const el = $("#best");
  el.classList.remove("fresh"); void el.offsetWidth; el.classList.add("fresh");
}
function startApp() {
  guardados(); refresh(true);
  setInterval(() => refresh(), POLL_MS);
  setInterval(() => { if (data && !document.hidden) renderMeta(); }, 15000);
}

/* ---------- Botão "voltar" do celular ----------
   Fecha o que está aberto (vídeo, calendário, passeio, cadastro) em vez de sair do app. */
const camadas = []; let ignorar = 0, faltam = 0;
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
function camada(fechar) { camadas.push(fechar); if (ignorar) faltam++; else history.pushState({ camada: camadas.length }, ""); }
function descer(fechar) {
  const i = camadas.lastIndexOf(fechar); if (i < 0) return;
  camadas.splice(i, 1);
  if (faltam) faltam--; else { ignorar++; history.back(); }
}
addEventListener("popstate", () => {
  if (!ignorar) { camadas.pop()?.(); return; }
  ignorar--;
  while (!ignorar && faltam) { faltam--; history.pushState({ camada: camadas.length }, ""); }
});
/* <dialog> com reserva para celulares antigos, que não têm showModal */
const aberto = (d) => d.hasAttribute("open");
function abrirDlg(d) {
  if (aberto(d)) return;
  if (d.showModal) d.showModal(); else { d.classList.add("velho"); d.setAttribute("open", ""); }
  document.documentElement.classList.add("preso");
  d.voltar = d.voltar || (() => fecharDlg(d)); camada(d.voltar);
}
function fecharDlg(d) { if (!aberto(d)) return; if (d.close) d.close(); else { d.removeAttribute("open"); d.dispatchEvent(new Event("close")); } }
$$("dialog").forEach((d) => d.addEventListener("close", () => { if (!$$("dialog").some(aberto)) document.documentElement.classList.remove("preso"); if (d.voltar) descer(d.voltar); }));

/* ---------- Calendário de preços ---------- */
const CAL = $("#cal");
let marc = null;   // dias marcados enquanto a pessoa escolhe os dias dos avisos (null = calendário normal)
function abrirCal(avisos = false) {
  const P = data?.precos || {}, ds = Object.keys(P).sort(); if (!ds.length) return;
  marc = avisos ? new Set(diasAviso()) : null;
  CAL.classList.toggle("esc", !!marc);
  $("#cal-h").textContent = marc ? "Dias dos avisos" : "Escolha a data";
  $("#cal-a").hidden = $("#cal-l").hidden = !!marc; $("#cal-f").hidden = !marc;
  const curto = (p) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(p);
  const v = ds.map((d) => P[d]), menor = Math.min(...v), maior = Math.max(...v), viagem = diasPadrao();
  $("#cal-v").hidden = !viagem.length;
  $("#cal-s").textContent = marc ? `Toque nos dias que servem · total para ${pessoas()}` : `Voo direto, total para ${pessoas()}, em reais`;
  const atalho = (p, c, t) => {
    const l = ds.filter((d) => P[d] === p), m = MES[dObj(l[0]).getMonth()], mm = l.filter((d) => d.slice(0, 7) === l[0].slice(0, 7)).map((d) => dObj(d).getDate());
    const quais = mm.length > 5 ? `${mm.length} dias de ${m}` : `${mm.length > 1 ? mm.slice(0, -1).join(", ") + " e " : ""}${mm[mm.length - 1]} ${m}`;
    return `<button type="button" class="${c}" data-cal-ir="${l[0]}|${p}"><span>${t}</span><b>${money(p)}</b><small>${quais}</small></button>`;
  };
  $("#cal-a").innerHTML = atalho(menor, "g", "Mais barato") + atalho(maior, "r", "Mais caro");
  const meses = [], a = dObj(ds[0]), z = dObj(ds[ds.length - 1]);
  for (let t = new Date(a.getFullYear(), a.getMonth(), 1, 12); t <= z; t = new Date(t.getFullYear(), t.getMonth() + 1, 1, 12)) meses.push(t);
  $("#cal-m").innerHTML = meses.map((t) => {
    const y = t.getFullYear(), m = t.getMonth(), n = new Date(y, m + 1, 0).getDate(), nome = MESL[m][0].toUpperCase() + MESL[m].slice(1);
    const pm = ds.filter((d) => +d.slice(0, 4) === y && +d.slice(5, 7) === m + 1).map((d) => P[d]);
    const i0 = y === a.getFullYear() && m === a.getMonth() ? Math.max(1, a.getDate() - a.getDay()) : 1;   // semanas que já passaram não aparecem
    let c = "";
    for (let i = i0; i <= n; i++) {
      const d = isoDe(new Date(y, m, i, 12)), p = P[d], cor = data.cor[d] || "", on = marc ? marc.has(d) : d === ui.day, pos = i === i0 ? ` style="grid-column:${new Date(y, m, i, 12).getDay() + 1}"` : "";
      c += p || (on && marc) ? `<button type="button" class="cd ${cor}${viagem.includes(d) ? " v" : ""}${on ? " on" : ""}" data-cal="${d}"${pos}${marc ? ` aria-pressed="${on}"` : on ? ` aria-current="date"` : ""} aria-label="${dLong(d)}, ${p ? money(p) : "sem voo direto"}${cor === "g" ? ", entre os mais baratos do mês" : cor === "r" ? ", entre os mais caros do mês" : ""}${viagem.includes(d) ? ", dia da viagem" : ""}"><b>${i}</b><small>${p ? curto(p) : "—"}</small></button>`
             : `<span class="cd off"${pos}><b>${i}</b></span>`;
    }
    return `<section aria-label="${nome} de ${y}"><h3>${nome} ${y}<small>desde ${money(Math.min(...pm))}</small></h3>
      <div class="cal-g"><i aria-hidden="true">D</i><i aria-hidden="true">S</i><i aria-hidden="true">T</i><i aria-hidden="true">Q</i><i aria-hidden="true">Q</i><i aria-hidden="true">S</i><i aria-hidden="true">S</i>${c}</div></section>`;
  }).join("");
  const n = npax(), bse = raw.viagens.find((t) => t.id === data.id)?.adultos || n;
  $("#cal-q").textContent = `Preços vistos ${vistoEm(data.calendario?.em || data.atualizado_em)}${n !== bse ? `, estimados para ${pessoas()}` : ""}. Podem mudar até a compra.`;
  if (marc) { $("#cal-q2").textContent = `${diasPadrao().length ? `${listaDias(diasPadrao())}: preço visto a cada 5 a 10 minutos. Outros dias: ` : "Preço visto "}cerca de 1 vez por hora.`; contarDias(); }
  abrirDlg(CAL);
  const on = $("#cal-m .on"), M = $("#cal-m");
  if (on) { M.scrollTop = on.closest("section").offsetTop; if (on.offsetTop + on.offsetHeight > M.scrollTop + M.clientHeight) on.scrollIntoView({ block: "center" }); on.focus({ preventScroll: true }); }
}
function contarDias() {
  const n = marc.size;
  $("#cal-n").textContent = n ? (n === 1 ? "1 dia escolhido" : `${n} dias escolhidos`) : "Escolha pelo menos 1 dia";
  $("#cal-ok").disabled = !n; $("#cal-0").disabled = !n;
}
function marcar(b) {
  const d = b.dataset.cal, on = !marc.has(d);
  marc[on ? "add" : "delete"](d); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); contarDias();
}
$("#cal-0").addEventListener("click", () => { marc.clear(); $$("#cal-m .on").forEach((b) => { b.classList.remove("on"); b.setAttribute("aria-pressed", false); }); contarDias(); });
$("#cal-ok").addEventListener("click", () => { if (!marc?.size) return; guardarDias([...marc]); fecharDlg(CAL); avisos(true); diasMudaram(); });
/* Tudo sobre avisos fica no sino. Quem vem de um dia já encontra esse dia na lista. */
async function abrirSino(d) {
  const novo = d && !diasAviso().includes(d);
  if (novo) guardarDias([...diasAviso(), d]);
  $("#guide").hidden = true; LS.setItem(GUIA, "1");
  await avisos(true);
  scrollTo({ top: 0 }); $("#notif").focus({ preventScroll: true });
  if (novo) diasMudaram();
}
async function diasMudaram() {
  const r = await salvarAviso(), t = `Avisos para ${listaDias(diasAviso())}`;
  if (r === null) return;   // ainda sem avisos neste aparelho: o sino mostra como ligar
  recado(r ? "Salvo ✓" : "Sem conexão agora", r ? `${t}. Vale a partir da próxima busca.` : "O app tenta salvar de novo quando você abrir.");
}
$("#cal-b").addEventListener("click", () => abrirCal());
$("#cal-x").addEventListener("click", () => fecharDlg(CAL));
CAL.addEventListener("click", (e) => {
  if (e.target === CAL) { fecharDlg(CAL); return; }   // toque fora da folha
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.cal && marc) { marcar(b); return; }
  if (b.dataset.cal) { fecharDlg(CAL); setDay(b.dataset.cal); $("#cal-b").focus({ preventScroll: true }); return; }
  if (b.dataset.calIr) {   // leva até o mês e faz piscar todos os dias com esse preço
    const [d, p] = b.dataset.calIr.split("|"), alvo = $(`#cal-m [data-cal="${d}"]`);
    $("#cal-m").scrollTo({ top: alvo.closest("section").offsetTop, behavior: smooth() });
    $$("#cal-m [data-cal]").forEach((c) => { c.classList.remove("pisca"); if (data.precos[c.dataset.cal] === +p) { void c.offsetWidth; c.classList.add("pisca"); } });
    alvo.focus({ preventScroll: true });
  }
});
CAL.addEventListener("keydown", (e) => {   // setas andam pelos dias
  const k = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], a = document.activeElement?.dataset?.cal;
  if (!k || !a) return;
  const t = dObj(a); t.setDate(t.getDate() + k);
  const b = $(`#cal-m [data-cal="${isoDe(t)}"]`); if (b) { e.preventDefault(); b.focus(); }
});

/* ---------- Eventos ---------- */
const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b || !data) return;
  if ("toastDay" in b.dataset) { $("#toast").hidden = true; if (b.dataset.toastDay) setDay(b.dataset.toastDay); scrollTo({ top: 0, behavior: smooth() }); return; }
  if (b.dataset.pax) { mudarPax(+b.dataset.pax); return; }
  if (b.id === "mandar") { mandarVoo(); return; }
  if ("dias" in b.dataset) { abrirCal(true); return; }
  if ("sino" in b.dataset || b.dataset.avDia) { abrirSino(b.dataset.avDia); return; }
  if (b.id === "ola-guia") { guia(true); scrollTo({ top: 0, behavior: smooth() }); return; }
  if (b.id === "ola-x") { LS.setItem(GUIA, "1"); renderAlerts(); return; }
  if (b.dataset.trip) { setTrip(b.dataset.trip); return; }
  if (b.dataset.day) { setDay(b.dataset.day); return; }
  if (b.dataset.openDay) {
    const [d, id] = b.dataset.openDay.split("|");
    ui.direct = false; ui.per = ""; ui.all = true; ui.open = id; setDay(d, true);
    document.getElementById("f-" + id)?.scrollIntoView({ behavior: smooth(), block: "center" });
    return;
  }
  if (b.dataset.openGo) {
    ui.direct = false; ui.per = ""; ui.open = b.dataset.openGo; renderFlights();
    document.getElementById("f-" + b.dataset.openGo)?.scrollIntoView({ behavior: smooth(), block: "center" });
    return;
  }
  if (b.id === "all") { ui.all = true; renderFlights(); return; }
  if (b.dataset.open) { ui.open = ui.open === b.dataset.open ? null : b.dataset.open; renderFlights(); return; }
  if (b.dataset.sort) { ui.sort = b.dataset.sort; renderFlights(); return; }
  if ("per" in b.dataset) { ui.per = b.dataset.per; renderFlights(); return; }
  if ("tar" in b.dataset) { ui.tar = b.dataset.tar; ui.open = null; renderBest(); renderFlights(); return; }
  if (b.dataset.chart) { ui.chart = b.dataset.chart; renderChart(); return; }
  if (b.id === "clear") { ui.per = ""; ui.direct = false; ui.tar = ""; renderBest(); renderFlights(); }
});
$("#f-direct").addEventListener("change", (e) => { ui.direct = e.target.checked; renderFlights(); });

document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
addEventListener("focus", () => refresh());
addEventListener("online", () => refresh());
addEventListener("scroll", () => $(".top").classList.toggle("scrolled", scrollY > 8), { passive: true });
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => data && renderChart());

/* ---------- Instalação ---------- */
let deferred = null;
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; $("#install").hidden = false; });
addEventListener("appinstalled", () => { $("#install").hidden = true; deferred = null; });
$("#install").addEventListener("click", async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $("#install").hidden = true; });
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/* Avisos do próprio app (notificação do sistema, chega mesmo com o app fechado) */
const VAPID = "BBpxF-PlGlp5X3ogbhBR6FjnMBBZbep1jOmdHkch8LKJ_qLxUMrYCI5T9RXx_lm5soQq_fdpAvhI3N-B66-9Tfg";
// a inscrição do aparelho vai para uma caixa de entrada lida pelo robô de buscas (o endereço vem junto com os preços)
const AV_ENV = "passagens.aviso.env";
const temPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
const swReg = () => navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready);
async function inscricao() { if (!temPush) return null; try { return await (await swReg()).pushManager.getSubscription(); } catch { return null; } }
/* A caixa de entrada é pública, então tudo vai lacrado: só o robô tem a chave que abre. Assim ninguém vê o endereço de um aparelho nem mexe nos avisos dele. */
const ROBO = "BGvIU8iPZ97WR9TWeUQ8RCnoIbzLVtOMCaoa6VfFqUmS1Utal4PhBDDwWvmtTk_tJno61D5fODEpmZXcJlT5oLM", SEQ = "passagens.aviso.n";
async function lacrar(obj) {
  const S = crypto.subtle, EC = { name: "ECDH", namedCurve: "P-256" }, enc = (t) => new TextEncoder().encode(t);
  const par = await S.generateKey(EC, false, ["deriveBits"]), pub = new Uint8Array(await S.exportKey("raw", par.publicKey)), iv = crypto.getRandomValues(new Uint8Array(12));
  const seg = await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", b64(ROBO), EC, false, []) }, par.privateKey, 256);
  const k = await S.deriveKey({ name: "HKDF", hash: "SHA-256", salt: pub, info: enc("passagens-aviso") }, await S.importKey("raw", seg, "HKDF", false, ["deriveKey"]), { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ct = new Uint8Array(await S.encrypt({ name: "AES-GCM", iv }, k, enc(JSON.stringify(obj))));
  return btoa(String.fromCharCode(...pub, ...iv, ...ct));
}
async function mandar(obj) {
  if (!raw?.caixa) await refresh(true);
  if (!raw?.caixa) throw new Error("sem caixa");
  const n = Math.max(Date.now(), (+LS.getItem(SEQ) || 0) + 1); LS.setItem(SEQ, n);   // número que só cresce: mensagem copiada e repetida não vale
  const { r } = await pedir(raw.caixa, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ c: await lacrar({ ...obj, n }) }) }, 15000);
  if (!r.ok) throw new Error(r.status);
}
/* até quanto a pessoa quer pagar para receber o aviso (vai junto com a inscrição) */
const LIM = "passagens.limite", LMAX = 1000, LMIN = 500;
if (!LS.getItem("passagens.lim1000")) { if (LS.getItem(LIM) === "900") LS.removeItem(LIM); LS.setItem("passagens.lim1000", 1); } // 900 era o máximo antigo
const limite = () => { const v = +LS.getItem(LIM); return v >= LMIN && v <= LMAX ? v : LMAX; };
const inscr = (sub) => ({ ...sub.toJSON(), max: limite(), dias: escolhidos() });
const ligado = () => temPush && Notification.permission === "granted" && !!LS.getItem(AV_ENV);
/* manda a escolha (dias e limite) para o robô: true = salvo, false = sem conexão (tenta de novo depois), null = avisos desligados */
async function salvarAviso() {
  const sub = await inscricao(); if (!sub) return null;
  try { await mandar(inscr(sub)); LS.setItem(AV_ENV, Date.now()); return true; } catch { LS.setItem(AV_ENV, 1); return false; }
}
function limHtml() {
  if (!data) return "";
  const l = diasAviso(), m = Math.min(...l.map((d) => menorDe(d) ?? Infinity)) / npax();
  return `<button type="button" class="av-dias" data-dias><span class="cal-t"><small>Dias dos avisos</small><b>${l.length ? listaDias(l) : "Escolha os dias"}</b></span><span class="av-m">Mudar</span></button>
    <label class="lim"><span>Me avise quando ficar até <b id="lim-v">${money(limite())}</b> por pessoa</span>
    <input id="lim" type="range" min="${LMIN}" max="${LMAX}" step="50" value="${limite()}"><small>${isFinite(m) ? `Nesses dias, o menor ${velho() ? "visto" : "hoje"} é ${money(Math.round(m))} por pessoa.` : ""}</small></label>`;
}
const ate = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error("demorou")), ms))]);
async function avisos(show) {
  $("#notif").hidden = !show;
  if (!show) return;
  const B = $("#av-body"), sub = await inscricao();
  $("#bell").classList.toggle("on", !!sub);
  if (data) renderAlerts();
  if (sub) {
    B.innerHTML = `<p class="av-on">${icon("check")}Avisos ligados neste aparelho</p>${limHtml()}
      <div class="guide-b"><button id="av-test" class="btn" type="button">Testar aviso</button><button id="av-off" class="btn secondary" type="button">Desligar</button></div>`;
  } else if (ios && !standalone) {
    B.innerHTML = `<ol class="av-steps"><li>Toque em <b>Compartilhar</b> (o quadrado com a seta). Se não aparecer, toque antes em <b>•••</b>.</li><li>Toque em <b>Adicionar à Tela de Início</b>.</li><li>Abra o app pelo ícone novo, toque no sino e escolha os dias.</li></ol><p class="fine left">No iPhone, a Apple só libera avisos para apps na Tela de Início (iOS 16.4 ou mais novo).</p>`;
  } else if (!temPush) {
    B.innerHTML = `<p class="av-warn">Este navegador não aceita avisos. Abra o app no Chrome, Edge ou Safari atualizado.</p>`;
  } else if (Notification.permission === "denied") {
    B.innerHTML = `<p class="av-warn">Os avisos estão bloqueados para este app. Libere em ${ios ? "Ajustes" : "Configurações"} → Notificações (ou no cadeado ao lado do endereço, no computador) e toque no sino de novo.</p>`;
  } else {
    B.innerHTML = `${limHtml()}<div class="guide-b"><button id="av-on" class="btn" type="button">${icon("bell")}Ligar avisos</button></div><p class="fine left">Quando o celular perguntar, toque em <b>Permitir</b>.</p>`;
  }
}
async function ligar() {
  const btn = $("#av-on"); btn.disabled = true; btn.textContent = "Ligando…";
  try {
    if ((await Notification.requestPermission()) !== "granted") return avisos(true);
    const tem = await inscricao(), sub = tem && LS.getItem(SELO) ? tem : await inscrever(tem);
    await mandar(inscr(sub)); LS.setItem(AV_ENV, Date.now());
    (await swReg()).showNotification("Avisos ligados ✓", { body: "Na próxima busca chega uma confirmação. Depois, só quando a passagem ficar barata.", icon: "icon-192.png", badge: "badge-96.png", tag: "ligou" });
  } catch (e) {
    $("#av-body").insertAdjacentHTML("beforeend", `<p class="av-warn">Não consegui ligar agora. Confira a internet e tente de novo.</p>`);
  }
  avisos(true);
}
async function desligar() {
  const sub = await inscricao();
  if (sub) { try { await mandar({ sair: sub.endpoint }); } catch {} await sub.unsubscribe(); }
  LS.removeItem(AV_ENV); LS.removeItem(SELO); avisos(true);
}
$("#notif").addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id === "av-on") ligar();
  if (b.id === "av-off") desligar();
  if (b.id === "av-test") (await swReg()).showNotification("Passagem barata! (teste)", { body: "É assim que o aviso aparece. Toque para abrir o app.", icon: "icon-192.png", badge: "badge-96.png", tag: "teste" });
});
$("#notif").addEventListener("input", (e) => { if (e.target.id === "lim") $("#lim-v").textContent = money(+e.target.value); });
$("#notif").addEventListener("change", async (e) => {
  if (e.target.id !== "lim") return;
  LS.setItem(LIM, e.target.value);
  renderAlerts();
  const r = await salvarAviso(), s = $("#notif .lim small"); if (r === null || !s) return;
  s.textContent = r ? "Salvo ✓ Vale a partir da próxima busca." : "Sem conexão agora. O app tenta salvar de novo quando você abrir.";
});
$("#av-ok").addEventListener("click", () => avisos(false));
$("#bell").addEventListener("click", () => { if ($("#notif").hidden) abrirSino(); else avisos(false); });
/* cria a inscrição do aparelho. SELO = ela só viajou lacrada; as de antes da v26 passaram abertas, por isso são trocadas uma vez */
const SELO = "passagens.aviso.selo";
async function inscrever(antiga) {
  const reg = await swReg();
  if (antiga) await antiga.unsubscribe();
  const sub = await ate(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) }), 30000);
  LS.setItem(SELO, 1); return sub;
}
/* reenvia a inscrição 1 vez por dia, para nunca se perder */
async function manterAviso() {
  let sub = await inscricao();
  // o celular às vezes descarta a inscrição sozinho; se a pessoa já tinha ligado os avisos, liga de novo
  if (temPush && Notification.permission === "granted" && LS.getItem(AV_ENV) && (!sub || !LS.getItem(SELO))) {
    await refresh(true);   // só troca com a internet funcionando
    if (!semRede && raw?.caixa) {
      const troca = sub?.endpoint; LS.setItem(AV_ENV, 1);   // se algo falhar no meio, a próxima abertura tenta de novo
      try { sub = await inscrever(sub); await mandar({ ...inscr(sub), troca }); LS.setItem(AV_ENV, Date.now()); } catch { sub = await inscricao(); if ((manterAviso.n = (manterAviso.n || 0) + 1) < 4) setTimeout(manterAviso, 3e4); }
    }
  }
  $("#bell").classList.toggle("on", !!sub);
  if (sub && Date.now() - (+LS.getItem(AV_ENV) || 0) > 864e5) { try { await mandar(inscr(sub)); LS.setItem(AV_ENV, Date.now()); } catch {} }
  if (data) renderAlerts();
}

/* App sempre na última versão: confere sozinho e troca quando a pessoa não está usando */
if ("serviceWorker" in navigator) {
  const tinha = !!navigator.serviceWorker.controller; let nova = false, visto = Date.now();
  const trocar = () => { if (nova && !camadas.length && $("#gate").hidden) { nova = false; location.reload(); } };
  swReg().catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!tinha) return; nova = true; if (document.hidden) trocar(); });
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data === "aviso") { refresh(true); scrollTo({ top: 0 }); } else if (e.data?.dia) irDia(e.data.dia); });
  document.addEventListener("visibilitychange", () => {
    trocar();
    if (!document.hidden && Date.now() - visto > 9e5) { visto = Date.now(); navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {}); }
  });
}

/* Como funciona: abre pelo botão "?" ou pelo recado da primeira visita */
function guia(show) {
  $("#guide").hidden = !show;
  if (!show) return;
  LS.setItem(GUIA, "1"); if (data) renderAlerts();
  const and = /android/i.test(navigator.userAgent);
  $("#inst").hidden = standalone || (!ios && !and);
  $("#inst").innerHTML = `${icon("dl")}<p><b>Deixe na tela inicial:</b> ${ios ? "toque em Compartilhar e depois em “Adicionar à Tela de Início”." : "toque no menu ⋮ do navegador e em “Adicionar à tela inicial”."}</p>`;
}
$("#guide-ok").addEventListener("click", () => guia(false));
$("#ver-video").addEventListener("click", () => abrirVideo());
$("#l-video").addEventListener("click", () => abrirVideo());
$("#ver-tour").addEventListener("click", () => { guia(false); passeio(); });
$("#help").addEventListener("click", () => { $("#notif").hidden = true; guia($("#guide").hidden); if (!$("#guide").hidden) scrollTo({ top: 0, behavior: smooth() }); });

/* ---------- Passeio guiado: destaca os botões de verdade, um por vez ---------- */
const PASSOS = [
  ["#cal-b", "Escolha a data", "Abre o calendário com o preço de cada dia: verde é barato, vermelho é caro."],
  ["#preco", "Este é o melhor voo do dia", "Direto vem primeiro. Deslize o cartão para o lado para ver o outro dia."],
  ["#best .pax-s", "Quantas pessoas vão?", "Toque no + ou no − e o preço muda na hora."],
  ["#comprar", "Gostou? É só comprar", "Abre o site da empresa. O pagamento é lá, nunca aqui."],
  ["#bell", "Ligue os avisos", "Escolha os dias e até quanto quer pagar. O app te chama, mesmo fechado."],
];
let passo = -1;
function passeio() {
  if (!data) return;
  passo = 0; $("#tour").hidden = false; $("#app").inert = true; document.documentElement.classList.add("preso"); camada(sairPasseio); mostrarPasso();
}
function mostrarPasso() {
  while (passo < PASSOS.length && !$(PASSOS[passo][0])?.getClientRects().length) passo++;
  if (passo >= PASSOS.length) return fimPasseio(true);
  const [sel, h, p] = PASSOS[passo], el = $(sel);
  $("#t-h").textContent = h; $("#t-p").textContent = p;
  $("#t-next").textContent = passo === PASSOS.length - 1 ? "Ligar avisos" : "Próximo";
  $("#t-dots").innerHTML = PASSOS.map((_, i) => `<i${i === passo ? ` class="on"` : ""}></i>`).join("");
  if (!el.closest(".top")) el.scrollIntoView({ block: "center" });
  focar(); $("#t-next").focus({ preventScroll: true });
}
function focar() {
  if (passo < 0 || !$(PASSOS[passo][0])) return;
  const r = $(PASSOS[passo][0]).getBoundingClientRect(), f = $("#t-foco").style, b = $("#t-box"), m = 8;
  f.left = r.left - m + "px"; f.top = r.top - m + "px"; f.width = r.width + 2 * m + "px"; f.height = r.height + 2 * m + "px";
  const h = b.offsetHeight, baixo = r.bottom + m + 12;
  b.style.top = Math.max(12, Math.min(innerHeight - h - 12, baixo + h + 12 < innerHeight ? baixo : r.top - m - 12 - h)) + "px";
}
const sairPasseio = () => fimPasseio(false);
function fimPasseio(ok) {
  passo = -1; $("#tour").hidden = true; $("#app").inert = false; document.documentElement.classList.remove("preso"); descer(sairPasseio);
  if (ok) { scrollTo({ top: 0 }); avisos(true); }
}
$("#t-next").addEventListener("click", () => { passo++; mostrarPasso(); });
$("#t-out").addEventListener("click", () => fimPasseio(false));
let largura = innerWidth;
addEventListener("resize", () => { focar(); if (innerWidth !== largura) { largura = innerWidth; if (data) renderChart(); } });
addEventListener("keydown", (e) => { if (passo >= 0 && e.key === "Escape") fimPasseio(false); });

/* ---------- Vídeo de boas-vindas ----------
   Abre sozinho sempre que a tela de login aparece e na primeira visita. Tenta tocar com som; se o navegador não deixar, toca sem som e oferece o botão. */
const VISTO = "passagens.video", VSRC = "video.mp4?v=21";
const PARTES = [[0, "Boas-vindas"], [8.48, "Entrar"], [11.96, "Seu cadastro"], [19.79, "Ligar os avisos"], [37.22, "No iPhone"], [47.51, "Escolher o dia"], [53.17, "Melhor voo do dia"], [66.18, "Comprar"], [73.26, "Outros voos e gráfico"], [80.25, "Pronto!"]];
const V = $("#v"), DV = $("#video");
let vPronto = false, bloq = false, falhou = false; // bloq: o navegador não deixou tocar com som
function abrirVideo() {
  if (!vPronto) {
    vPronto = true; V.src = VSRC;
    $("#v-bars").innerHTML = PARTES.map(() => "<i></i>").join("");
  }
  semGlobo(); // o globo 3D espera o vídeo fechar, para o vídeo não engasgar
  $("#v-fim").hidden = true; try { V.currentTime = 0; } catch {} if (!aberto(DV)) { abrirDlg(DV); DV.focus(); }
  V.muted = bloq = false;
  V.play().then(somOk).catch(() => { if (!aberto(DV)) return; V.muted = bloq = true; V.play().catch(() => pausado(true)); somOk(); });
}
const somOk = () => {
  $("#v-som").hidden = !bloq; $("#v-mute").innerHTML = icon(V.muted ? "mudo" : "som");
  $("#v-mute").setAttribute("aria-label", V.muted ? "Ligar o som" : "Tirar o som");
};
const pausado = (p) => ($("#v-ic").hidden = !p || !$("#v-fim").hidden);
const parte = () => { let i = 0; PARTES.forEach((p, k) => { if (V.currentTime >= p[0] - .05) i = k; }); return i; };
function pintar() {
  const d = V.duration || 1, i = parte();
  $$("#v-bars i").forEach((b, k) => { const a = PARTES[k][0], z = PARTES[k + 1]?.[0] ?? d; b.style.setProperty("--p", Math.min(1, Math.max(0, (V.currentTime - a) / (z - a)))); });
  $("#v-cap").textContent = PARTES[i]?.[1] || "";
  if (aberto(DV) && !V.paused) requestAnimationFrame(pintar);
}
const irPara = (i) => { $("#v-fim").hidden = true; V.currentTime = PARTES[Math.max(0, Math.min(PARTES.length - 1, i))][0]; V.play().catch(() => {}); pintar(); };
V.addEventListener("play", () => { pausado(false); pintar(); });
V.addEventListener("pause", () => { if (!V.ended) pausado(true); });
V.addEventListener("ended", () => { LS.setItem(VISTO, "todo"); $("#v-som").hidden = true; $("#v-fim").hidden = false; $("#v-ic").hidden = true; $("#v-go").focus(); });
V.addEventListener("error", () => { if (vPronto && aberto(DV)) { falhou = true; fecharDlg(DV); } });
const comSom = () => { V.muted = bloq = false; V.currentTime = 0; V.play().catch(() => {}); somOk(); };
$("#v-som").addEventListener("click", comSom);
$("#v-mute").addEventListener("click", () => { V.muted = !V.muted; bloq = false; somOk(); });
$("#v-pp").addEventListener("click", () => bloq ? comSom() : (V.paused ? V.play().catch(() => {}) : V.pause()));
$("#v-prev").addEventListener("click", () => irPara(V.currentTime - PARTES[parte()][0] > 2 ? parte() : parte() - 1));
$("#v-next").addEventListener("click", () => (parte() < PARTES.length - 1 ? irPara(parte() + 1) : (V.currentTime = V.duration)));
$("#v-again").addEventListener("click", () => irPara(0));
$("#v-x").addEventListener("click", () => fecharDlg(DV));
$("#v-go").addEventListener("click", () => fecharDlg(DV));
DV.addEventListener("close", () => { V.pause(); if (!falhou && !LS.getItem(VISTO)) LS.setItem(VISTO, "pulou"); globo(); });
let escondeu = false; // saiu da tela com o vídeo tocando: retoma na volta
document.addEventListener("visibilitychange", () => {
  if (!aberto(DV)) return;
  if (document.hidden) { escondeu = !V.paused; V.pause(); }
  else if (escondeu) { escondeu = false; V.play().catch(() => {}); }
});

/* ---------- Login e cadastro ----------
   O site é estático: o login só protege a tela. O cadastro fica guardado neste aparelho. */
async function sha(t) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
let regPax = 1;
function showReg(edit) {
  const p = perfil();
  $("#r-name").value = p?.nome || ""; regPax = p?.pax || 1; paxOut();
  $("#reg-h").textContent = edit ? "Meu cadastro" : "Seu cadastro";
  $("#r-ok").textContent = edit ? "Salvar" : "Salvar e ver passagens"; $("#r-back").hidden = !edit;
  $("#login").hidden = true; $("#reg").hidden = false; $("#gate").hidden = false; $("#gate").scrollTop = 0; $("#r-err").hidden = true; globo();
  if (edit) { $("#app").inert = true; document.documentElement.classList.add("preso"); camada(fecharReg); }
  if (matchMedia("(pointer: fine)").matches) setTimeout(() => $("#r-name").focus(), 50);   // no celular o teclado cobriria a tela
}
/* fecha "Meu cadastro" sem salvar */
function fecharReg() { $("#gate").hidden = true; $("#app").inert = false; document.documentElement.classList.remove("preso"); semGlobo(); descer(fecharReg); }
function paxOut() {
  $("#r-pax").textContent = regPax;
  $("#r-pax-s").textContent = regPax === 1 ? "Só você." : `Você e mais ${regPax - 1}. Os preços mostram o total do grupo e o valor por pessoa.`;
  $$("#reg [data-step]").forEach((b) => (b.disabled = (b.dataset.step < 0 && regPax <= 1) || (b.dataset.step > 0 && regPax >= 9)));
}
/* Globo 3D atrás do login (Three.js). Sem WebGL, fica só o fundo. */
let cena = null;
async function globo() {
  if (cena || aberto(DV) || $("#gate").hidden) return;
  try { const m = await import("./cena3d.js?v=13"); if (!$("#gate").hidden && !aberto(DV) && !cena) cena = m.iniciar($("#globe")); } catch {}
  $("#gate").classList.toggle("has3d", !!cena);
}
function semGlobo() { cena?.parar(); cena = null; $("#gate").classList.remove("has3d"); }
function enter() {
  fecharReg(); $("#app").hidden = false;
  if (raw) { load(raw); render(); }
  manterAviso();
  if (!started) { started = true; startApp(); }
}
$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const u = $("#l-user").value.trim().toLowerCase(), p = $("#l-pass").value;
  if ((await sha(`passagens-app|${u}|${p}`)) !== HASH) { $("#l-err").hidden = false; $("#l-pass").select(); return; }
  LS.setItem(AUTH, HASH); $("#l-err").hidden = true; $("#l-pass").value = "";
  perfil() ? enter() : showReg(false);
});
$("#reg").addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (!b) return; regPax = Math.min(9, Math.max(1, regPax + +b.dataset.step)); paxOut(); });
$("#reg").addEventListener("submit", (e) => {
  e.preventDefault();
  const nome = $("#r-name").value.trim().replace(/\s+/g, " ");
  if (!nome) { $("#r-err").hidden = false; $("#r-name").focus(); return; }
  LS.setItem(PERFIL, JSON.stringify({ nome, pax: regPax }));
  enter();
});
$("#r-out").addEventListener("click", () => { LS.removeItem(AUTH); fecharReg(); $("#reg").hidden = true; $("#login").hidden = false; $("#app").hidden = true; $("#gate").hidden = false; abrirVideo(); });
$("#r-back").addEventListener("click", fecharReg);
$("#me").addEventListener("click", () => showReg(true));
if (LS.getItem(AUTH) === HASH && perfil()) enter();
else if (LS.getItem(AUTH) === HASH) showReg(false);
else { $("#gate").hidden = false; $("#login").hidden = false; }
const noLogin = !$("#gate").hidden && !$("#login").hidden;
if (noLogin || !LS.getItem(VISTO) || new URLSearchParams(location.search).has("video")) abrirVideo();
globo();
