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

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v) => (typeof v === "number" ? BRL.format(v) : "—");
const icon = (id, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const dObj = (d) => new Date(d + "T12:00:00");
const dShort = (d) => { const t = dObj(d); return `${WD[t.getDay()]}, ${t.getDate()} ${MES[t.getMonth()]}`; };
const MESL = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dLong = (d) => { const t = dObj(d); return `${WDL[t.getDay()]}, ${t.getDate()} de ${MESL[t.getMonth()]}`; };
const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
const parseTs = (s) => { if (!s) return null; const t = new Date(String(s).replace(/T(\d{2}:\d{2})([+-])/, "T$1:00$2")); return isNaN(t) ? null : t; };
const stopsTxt = (v) => (v.stops === 0 ? "Direto" : `1 parada${v.via ? " · " + v.via : ""}`) + (v.dest === "SDU" ? " · chega no Santos Dumont" : "");
const durTxt = (v) => (v.dur ? v.dur.replace("min", "").replace(/h(\d)/, "h $1") : "");
const hm = (s) => { const m = /(\d\d):(\d\d)/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : 0; };
const arrTxt = (a) => esc(String(a || "").replace("+1", "")) + (String(a).includes("+1") ? `<sup title="Chega no dia seguinte">+1</sup>` : "");

/* ---------- Dados ---------- */
const REPO = "viniciomarcos000-ui/passagens";
async function fetchData() {
  let r;
  try { r = await fetch(`https://api.github.com/repos/${REPO}/contents/dados.json?ref=dados`, { cache: "no-cache", headers: { Accept: "application/vnd.github.raw+json" } }); } catch {}
  if (!r || !r.ok) r = await fetch(`https://raw.githubusercontent.com/${REPO}/dados/dados.json?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error(r.status);
  const pack = await r.json();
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
let raw = null, data = null, poll = null, tick = null, started = false;

const TRIP = "passagens.viagem";
/* ---------- Cadastro (fica só neste aparelho) ---------- */
const PERFIL = "passagens.perfil", AUTH = "passagens.auth";
const HASH = "424886daf0e1066c298ed7162b2ce994612e2406e2ea02c378b201b2657a8846";
const perfil = () => { try { const p = JSON.parse(localStorage.getItem(PERFIL)); return p && p.nome && p.pax >= 1 ? p : null; } catch { return null; } };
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
  const c = JSON.parse(JSON.stringify(t));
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
  return c;
}
function setTrip(id) {
  if (!raw || id === data?.id) return;
  useTrip(id); localStorage.setItem(TRIP, data.id);
  ui.day = null; ui.open = null; ui.per = ""; ui.direct = false;
  render(); flash();
}
function load(pack) { raw = pack; useTrip(data?.id || localStorage.getItem(TRIP) || pack.viagens[pack.viagens.length - 1]?.id); }
/* Prioridade: voo direto. Só mostra 1 parada em primeiro quando o dia não tem direto. */
const topOf = (x) => x.voos.filter((v) => v.stops === 0).sort((a, b) => priceOf(a) - priceOf(b))[0] || x.voos[0];
const dayOf = (d) => (data?.dias || []).find((x) => x.data === d);
const flightOf = (ref) => { if (!ref) return null; const x = dayOf(ref.data); const v = x?.voos.find((f) => f.id === ref.id); return v ? { x, v } : null; };

/* ---------- Pedaços ---------- */
function varTag(x, small) {
  if (x == null || Math.abs(x) < 1) return "";
  return x < 0 ? `<span class="var down${small ? " sm" : ""}" title="Caiu desde a busca anterior">${icon("down")}${money(Math.abs(x))}</span>`
               : `<span class="var up${small ? " sm" : ""}" title="Subiu desde a busca anterior">${icon("up")}${money(x)}</span>`;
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
function goalLine(best) {
  const lim = data.alerta_max, meta = data.meta;
  if (best == null) return "";
  if (meta && best <= meta) return `<b>Meta de ${money(meta)} atingida</b>`;
  const p = [];
  if (best > lim) p.push(`faltam <b>${money(best - lim)}</b> para o limite`);
  if (meta) p.push(`${p.length ? "" : "faltam "}<b>${money(best - meta)}</b> para a meta`);
  return p.join(" e ");
}
function renderAlerts() {
  const ap = Array.isArray(data.alerta_preco) ? data.alerta_preco : [], ev = Array.isArray(data.eventos) ? data.eventos : [];
  const lim = data.alerta_max, meta = data.meta;
  let top = "";
  if (ap.length) {
    const b = ap[0];
    top = `<div class="alarm" role="alert"><div class="alarm-h">${icon("bell")}${b.duvida ? "Preço baixo demais: confira" : "Passagem barata encontrada!"}</div>
      <div class="alarm-p">${money(b.total)} <span>total para ${pessoas()} · ${esc(b.como)}</span></div>
      <div class="alarm-s">${esc(dShort(b.data))} · ${esc(b.cia)} ${esc(b.dep)} → ${arrTxt(b.arr)} · ${b.stops === 0 ? "direto" : "1 parada"}${ap.length > 1 ? ` · +${ap.length - 1} ${ap.length > 2 ? "opções" : "opção"}` : ""}</div>
      <div class="alarm-s">${b.duvida ? "Pode ser o preço de 1 pessoa só." : `Abaixo do aviso de ${money(lim)}.`}${/, na /.test(b.como) ? " Compre só na empresa indicada e confira o total." : ""}</div>
      <div class="alarm-b">${safeUrl(b.link) ? `<a class="btn" href="${esc(b.link)}" target="_blank" rel="noopener">Ver e comprar${icon("ext")}</a>` : ""}<button type="button" class="btn secondary" data-open-day="${esc(b.data)}|${esc(b.id)}">Ver no app</button></div></div>`;
  } else if (lim) {
    const all = data.dias.flatMap((x) => x.voos.map((v) => v.total));
    const best = all.length ? Math.min(...all) : null;
    top = `<div class="watch">${icon("bell")}<p>Avisamos aqui quando o total para ${pessoas()} ficar abaixo de <b>${money(lim)}</b>.${best == null ? "" : ` Hoje o menor é ${money(best)}.`}</p></div>`;
  }
  const row = (e) => {
    const [ic, c] = EV[e.tipo] || EV.alerta;
    return `<li><span class="ev-ic ${c}">${icon(ic)}</span><div><b>${esc(e.titulo)}</b><p>${e.data ? `Voo de ${ddmm(e.data)} · ` : ""}${esc(e.texto)}</p></div><time>${evWhen(e.em)}</time></li>`;
  };
  const open = $("#hist .evs")?.open;
  $("#hist").innerHTML = ev.length ? `<details class="card fold evs"${open ? " open" : ""}><summary>Últimos avisos${icon("chev")}</summary><ul>${ev.slice(0, 8).map(row).join("")}</ul></details>` : "";
  $("#alerts").innerHTML = top;
  const hot = (raw.viagens || []).find((t) => t.alerta_preco?.length);
  document.title = hot ? `🚨 ${money(hot.alerta_preco[0].total)} · Passagens` : "Passagens";
}

/* ---------- Links de busca para qualquer data ---------- */
function gfLink(iso, trip = data, n = npax()) {
  const enc = (t) => [...t].map((c) => c.charCodeAt(0));
  const ap = (tag, l) => l.flatMap((x) => [tag, 0x07, 0x08, 0x01, 0x12, 0x03, ...enc(x)]);
  const body = [0x12, 0x0a, ...enc(iso), ...ap(0x6a, trip.de), ...ap(0x72, trip.para)];
  const b = [0x08, 0x1c, 0x10, 0x02, 0x1a, body.length, ...body, ...Array(n).fill([0x40, 0x01]).flat(), 0x48, 0x01, 0x98, 0x01, 0x02];
  const tfs = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `https://www.google.com/travel/flights/search?tfs=${tfs}&hl=pt-BR&curr=BRL&gl=BR`;
}
const golLink = (iso) => `https://b2c.voegol.com.br/compra/busca-parceiros?pv=br&tipo=DF&de=${data.de[0]}&para=${data.para[0]}&ida=${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}&ADT=${npax()}&CHD=0&INF=0`;

/* ---------- 1. Datas ---------- */
function renderDays() {
  const dias = data.dias || [];
  const pr = (x) => { const v = topOf(x); return v ? priceOf(v) : Infinity; };
  const minAll = Math.min(...dias.map(pr));
  const unico = dias.filter((x) => pr(x) === minAll).length === 1;
  $("#days").innerHTML = dias.map((x) => {
    const t = dObj(x.data), on = x.data === ui.day, v = topOf(x), low = unico && pr(x) === minAll;
    return `<button type="button" role="tab" aria-selected="${on}" class="dchip${on ? " on" : ""}" data-day="${x.data}">
      <span class="dw">${WD[t.getDay()]} ${t.getDate()}/${String(t.getMonth() + 1).padStart(2, "0")}${x.preferida ? icon("star", "pref-ic") : ""}</span>
      <span class="dp${low ? " low" : ""}">${v ? money(priceOf(v)) : "—"}</span>
      <span class="dk">${v ? (v.stops === 0 ? "direto" : "1 parada") : "sem voo"}</span></button>`;
  }).join("");
}

/* ---------- 2. Melhor passagem do dia escolhido ---------- */
function renderBest() {
  const x = dayOf(ui.day);
  if (!x) {
    const iso = ui.day;
    if (!iso) { $("#best").innerHTML = `<div class="empty">Escolha uma data acima.</div>`; return; }
    $("#best").innerHTML = `
      <h3 class="route">${esc(dLong(iso))}</h3>
      <p class="meta">A equipe ainda não pesquisa esse dia automaticamente.</p>
      <p class="hint-in">Você pode pesquisar agora, já com só ida, ${pessoas()}, ${esc(data.rota.de_nome)} → ${esc(data.rota.para_nome)}:</p>
      <a class="btn" href="${esc(gfLink(iso))}" target="_blank" rel="noopener">Pesquisar no Google Flights${icon("ext")}</a>
      <a class="btn secondary" href="${esc(golLink(iso))}" target="_blank" rel="noopener">Pesquisar no site da Gol${icon("ext")}</a>
      <p class="hint-in small">Para a equipe acompanhar esse dia a cada 5 minutos, peça no chat do OpenBot: “acompanhe também o dia ${esc(ddmm(iso))}, ${esc(data.nome)}”.</p>`;
    return;
  }
  const tl = ui.tar ? x.voos.filter((f) => f.gol && f.gol[ui.tar]) : x.voos;
  const v = tl.length ? topOf({ voos: tl }) : null;
  const c1 = v && v.stops === 0 ? tl.filter((f) => f.stops === 1 && priceOf(f) < priceOf(v)).sort((a, b) => priceOf(a) - priceOf(b))[0] : null;
  if (!v) { $("#best").innerHTML = `<div class="empty">${ui.tar ? "Nenhum voo da Gol com essa tarifa nesse dia." : "Nenhum voo direto ou com 1 parada nesse dia."}</div>`; return; }
  const gol = safeUrl(v.link_gol), gf = safeUrl(v.link) || safeUrl(x.link_gf);
  const n = npax(), bse = raw.viagens.find((t) => t.id === data.id)?.adultos || n;
  const buy = gol || gf;
  $("#best").innerHTML = `
    <div class="hero-top"><h3 class="route">${esc(dLong(x.data))}</h3>${x.minimo_hist != null && v.total <= x.minimo_hist ? `<span class="badge">Menor já visto</span>` : ""}</div>
    <p class="price">${money(priceOf(v))}</p>
    <p class="price-sub">total para ${pessoas()}${n > 1 ? ` · <b>${money(Math.round(priceOf(v) / n))}</b> cada` : ""}${varTag(x.variacao)}</p>
    <div class="facts">
      <p>${icon("plane")}<span><b>${esc(v.dep)} → ${arrTxt(v.arr)}</b> · ${esc(v.cia)} · ${v.stops === 0 ? "direto" : `1 parada${v.via ? " em " + esc(v.via) : ""}`}${v.dest === "SDU" ? " · Santos Dumont" : ""}</span></p>
      <p>${icon("bag")}<span>${ui.tar ? (ui.tar === "classic" ? "Com mala grande e assento" : "Flexível: remarca e reembolsa") : v.total_malas ? `Mala grande à parte · com ela: ${money(v.total_malas)}` : "Mochila e mala de mão · mala grande à parte"}</span></p>
      ${ui.tar ? "" : `<p>${icon("check")}<span>${v.vendedor ? `Vendido por ${esc(v.vendedor)}` : "Confira quem vende antes de pagar"}</span></p>`}
    </div>
    ${c1 ? `<button type="button" class="alt1" data-open-go="${esc(c1.id)}">Com 1 parada sai por <b>${money(priceOf(c1))}</b> (${esc(c1.cia)} ${esc(c1.dep)})${icon("chev")}</button>` : ""}
    ${buy ? `<a class="btn" href="${esc(buy)}" target="_blank" rel="noopener">${gol ? "Comprar no site da Gol" : "Ver e comprar"}${icon("ext")}</a>` : ""}
    ${gol && gf ? `<a class="link sm" href="${esc(gf)}" target="_blank" rel="noopener">Comparar no Google Flights</a>` : ""}
    ${n !== bse ? `<p class="fine">Preço estimado para ${pessoas()}. Confira o total no site antes de pagar.</p>` : ""}`;
}

/* ---------- Comparar dias ---------- */
function renderTiles() {
  if (!$("#tiles")) return;
  const dias = data.dias || [];
  const minAll = Math.min(...dias.map((x) => x.menor ?? Infinity));
  const unico = dias.filter((x) => x.menor === minAll).length === 1;
  $("#tiles").innerHTML = dias.map((x) => {
    const v = x.voos[0];
    const on = x.data === ui.day;
    return `<button type="button" class="tile${on ? " on" : ""}${unico && x.menor === minAll ? " best" : ""}" data-day="${x.data}">
      <div class="tile-h">${icon(x.preferida ? "star" : "plane")}${esc(dShort(x.data))}</div>
      <div class="tile-p">${money(x.menor)}</div>
      <div class="tile-s">${v ? `${esc(v.cia)} ${esc(v.dep)} · ${v.stops === 0 ? "direto" : "1 parada"}` : "sem voo"}</div>
      <div class="tile-x">${x.menor_direto ? `Direto ${money(x.menor_direto)}` : "Sem direto"}${x.menor_malas ? ` · c/ mala ${money(x.menor_malas)}` : ""}</div></button>`;
  }).join("");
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
          <small${ui.tar || v.vendedor ? ` class="g"` : ""}>${ui.tar ? (ui.tar === "classic" ? "com mala" : "flexível") : v.vendedor ? `na ${esc(v.vendedor)}` : "loja a confirmar"}</small></div>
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
  const l = visibleFlights();
  $("#count").textContent = x ? `${l.length} ${l.length === 1 ? "voo" : "voos"}` : "";
  $("#f-direct").checked = ui.direct;
  $$(".filters [data-sort]").forEach((b) => b.classList.toggle("on", b.dataset.sort === ui.sort));
  $$(".filters [data-per]").forEach((b) => b.classList.toggle("on", b.dataset.per === ui.per));
  $$(".filters [data-tar]").forEach((b) => b.classList.toggle("on", b.dataset.tar === ui.tar));
  $("#tar-info").textContent = TAR[ui.tar];
  if (!x) { $("#flights").innerHTML = `<div class="empty">Escolha um dos dias acompanhados para ver a lista de voos.</div>`; return; }
  const act = [ui.direct && "só direto", ui.tar && (ui.tar === "classic" ? "com mala" : "flexível"), ui.per && PER[ui.per].toLowerCase(), ui.sort !== "preco" && (ui.sort === "saida" ? "mais cedo" : "mais rápido")].filter(Boolean);
  $("#f-sum").textContent = act.join(" · ");
  const MAX = 5, cut = !ui.all && l.length > MAX + 1 ? l.slice(0, MAX) : l;
  if (ui.open && !cut.some((v) => v.id === ui.open) && l.some((v) => v.id === ui.open)) { ui.all = true; return renderFlights(); }
  $("#flights").innerHTML = l.length ? cut.map((v) => flightRow(v, x)).join("") + (cut.length < l.length ? `<button type="button" class="more-btn" id="all">Ver todos os ${l.length} voos</button>` : "")
    : `<div class="empty">Nenhum voo com esses filtros. <button type="button" class="link" id="clear">Mostrar todos</button></div>`;
}

/* ---------- Render: gráfico ---------- */
function renderChart() {
  const k = ui.chart;
  $$("[data-chart]").forEach((b) => b.classList.toggle("on", b.dataset.chart === k));
  const h = (data.historico || []).map((p) => ({ ...p, t: parseTs(p.em) })).filter((p) => p.t && typeof p[k] === "number");
  const datas = (data.dias || []).map((x) => x.data);
  if (new Set(h.map((p) => +p.t)).size < 2) {
    $("#chart").innerHTML = `<div class="empty">O gráfico aparece depois da segunda busca.</div>`; $("#legend").innerHTML = ""; return;
  }
  const W = 600, H = 210, P = { l: 46, r: 12, t: 10, b: 24 };
  const t0 = Math.min(...h.map((p) => +p.t)), t1 = Math.max(...h.map((p) => +p.t));
  let v0 = Math.min(...h.map((p) => p[k])), v1 = Math.max(...h.map((p) => p[k]));
  if (v0 === v1) { v0 -= 200; v1 += 200; }
  const pad = (v1 - v0) * 0.12; v0 -= pad; v1 += pad;
  const X = (t) => P.l + ((t - t0) / ((t1 - t0) || 1)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - v0) / (v1 - v0)) * (H - P.t - P.b);
  const sep = css("--sep"), lab = css("--label2");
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
    s += `<circle cx="${X(+last.t)}" cy="${Y(last[k])}" r="${sel ? 4.5 : 3}" fill="${c}"/>`;
  });
  $("#chart").innerHTML = s + "</svg>";
  $("#legend").innerHTML = datas.map((dt, i) => `<button type="button" class="lg${dt === ui.day ? " on" : ""}" data-day="${dt}"><i style="background:var(${COLORS[i % COLORS.length]})"></i>${ddmm(dt)}</button>`).join("");
}

/* ---------- Render: topo ---------- */
function renderMeta() {
  const t = parseTs(data.atualizado_em);
  const iv = (data.intervalo_min || 30) * 60000;
  if (!t) { $("#updated").textContent = ""; $("#next").textContent = ""; return; }
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000));
  $("#updated").textContent = min < 1 ? "Atualizado agora" : min < 60 ? `Atualizado há ${min} min` : min < 1440 ? `Atualizado há ${Math.floor(min / 60)} h ${min % 60} min` : `Atualizado há ${Math.floor(min / 1440)} dia(s)`;
  // próxima busca: a equipe roda a cada N minutos (múltiplos de N); os dados chegam uns minutos depois
  const n = data.intervalo_min || 5, now = new Date(), nx = new Date(now);
  nx.setSeconds(0, 0); nx.setMinutes(Math.floor(now.getMinutes() / n) * n + n);
  const left = Math.max(0, Math.round((nx - now) / 1000));
  $("#next").textContent = ` · nova busca em ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  $("#stale").hidden = Date.now() - t <= Math.max(iv * 2 + 15 * 60000, 40 * 60000);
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
  const p = perfil(), b = raw.viagens.find((t) => t.id === data.id)?.adultos || npax();
  $("#me").textContent = p ? p.nome.trim().charAt(0).toUpperCase() : "?";
  $("#me").setAttribute("aria-label", p ? `Meu cadastro: ${p.nome}, ${pessoas()}` : "Cadastro");
  $("#me").title = p ? `${p.nome} · ${pessoas()}` : "Cadastro";
}

/* ---------- Ciclo ---------- */
function render() {
  if (!ui.day || !dayOf(ui.day)) ui.day = data.rota?.preferida && dayOf(data.rota.preferida) ? data.rota.preferida
    : (data.destaques?.melhor?.data || data.dias?.[0]?.data);
  renderTrips(); renderMeta(); renderAlerts(); renderDays(); renderBest(); renderTiles(); renderFlights(); renderChart();
}
function setDay(d, keepOpen) {
  if (!d) return;
  ui.day = d; if (!keepOpen) { ui.open = null; ui.all = false; }
  renderDays(); renderBest(); renderTiles(); renderFlights(); renderChart();
}
async function refresh() {
  if (!started) return;   // só busca depois do login e do cadastro
  try {
    const next = await fetchData();
    $("#error").hidden = true;
    const first = !raw, changed = first || next.gerado_em !== raw.gerado_em;
    load(next);
    if (changed) { render(); notifyNew(first); } else renderMeta();
    if (first) requestAnimationFrame(() => $("#app").classList.add("ready")); else if (changed) flash();
  } catch (e) {
    $("#error").textContent = raw ? "Sem conexão agora. Mostrando a última atualização." : "Não consegui carregar os preços. Tentando de novo sozinho.";
    $("#error").hidden = false;
  }
}
const SEEN = "passagens.visto";
function notifyNew(first) {
  const e = (data.eventos || [])[0];
  if (!e || !["meta", "alerta", "queda", "duvida"].includes(e.tipo)) return;
  const key = `${data.id}|${e.em}|${e.titulo}`;
  if (localStorage.getItem(SEEN) === key) return;
  localStorage.setItem(SEEN, key);
  const t = parseTs(e.em);
  if (first && (!t || Date.now() - t > 30 * 60000)) return;   // aviso antigo: fica só na lista
  const head = { meta: "Meta atingida!", alerta: "Passagem barata!", queda: "O preço caiu", duvida: "Preço baixo: confira" }[e.tipo];
  $("#toast").innerHTML = `${icon("bell")}<div><b>${esc(head)}</b><p>${esc(e.titulo)}${e.data ? ` · voo de ${ddmm(e.data)}` : ""}</p><small>${esc(e.texto)}</small></div><button type="button" class="link" data-toast-day="${esc(e.data || "")}">Ver</button>`;
  $("#toast").hidden = false;
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  try { if (document.hidden && Notification.permission === "granted") new Notification(head, { body: `${e.titulo} · ${e.texto}`, icon: "icon-192.png" }); } catch {}
  clearTimeout(notifyNew.t); notifyNew.t = setTimeout(() => ($("#toast").hidden = true), 20000);
}
function flash() {
  const el = $("#best");
  el.classList.remove("fresh"); void el.offsetWidth; el.classList.add("fresh");
}
function startApp() {
  ["passagens.pass"].forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); });
  refresh();
  poll = setInterval(refresh, POLL_MS);
  tick = setInterval(() => data && renderMeta(), 1000);
}

/* ---------- Eventos ---------- */
const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b || !data) return;
  if ("toastDay" in b.dataset) { $("#toast").hidden = true; if (b.dataset.toastDay) setDay(b.dataset.toastDay); scrollTo({ top: 0, behavior: smooth() }); return; }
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
addEventListener("focus", refresh);
addEventListener("online", refresh);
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
async function mandar(obj) {
  if (!raw?.caixa) await refresh?.();
  if (!raw?.caixa) throw new Error("sem caixa");
  const r = await fetch(raw.caixa, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status);
}
const ate = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error("demorou")), ms))]);
async function avisos(show) {
  $("#notif").hidden = !show;
  if (!show) return;
  const B = $("#av-body"), sub = await inscricao();
  $("#bell").classList.toggle("on", !!sub);
  if (sub) {
    B.innerHTML = `<p class="av-on">${icon("check")}Avisos ligados neste aparelho</p>
      <div class="guide-b"><button id="av-test" class="btn" type="button">Testar aviso</button><button id="av-off" class="btn secondary" type="button">Desligar</button></div>`;
  } else if (ios && !standalone) {
    B.innerHTML = `<ol class="av-steps"><li>Toque em <b>Compartilhar</b> (o quadrado com a seta, embaixo).</li><li>Toque em <b>Adicionar à Tela de Início</b>.</li><li>Abra o app pelo ícone novo e toque no sino de novo.</li></ol><p class="fine left">No iPhone, a Apple só libera avisos para apps na Tela de Início (iOS 16.4 ou mais novo).</p>`;
  } else if (!temPush) {
    B.innerHTML = `<p class="av-warn">Este navegador não aceita avisos. Abra o app no Chrome, Edge ou Safari atualizado.</p>`;
  } else if (Notification.permission === "denied") {
    B.innerHTML = `<p class="av-warn">Os avisos estão bloqueados para este app. Libere em Configurações → Notificações (ou no cadeado ao lado do endereço, no computador) e toque no sino de novo.</p>`;
  } else {
    B.innerHTML = `<div class="guide-b"><button id="av-on" class="btn" type="button">${icon("bell")}Ligar avisos</button></div><p class="fine left">Quando o celular perguntar, toque em <b>Permitir</b>.</p>`;
  }
}
async function ligar() {
  const btn = $("#av-on"); btn.disabled = true; btn.textContent = "Ligando…";
  try {
    if ((await Notification.requestPermission()) !== "granted") return avisos(true);
    const reg = await swReg();
    const sub = (await reg.pushManager.getSubscription()) || (await ate(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) }), 30000));
    await mandar(sub.toJSON()); localStorage.setItem(AV_ENV, Date.now());
    reg.showNotification("Avisos ligados ✓", { body: "Em alguns minutos chega um aviso de confirmação. Depois, só quando a passagem ficar barata.", icon: "icon-192.png", tag: "ligou" });
  } catch (e) {
    $("#av-body").insertAdjacentHTML("beforeend", `<p class="av-warn">Não consegui ligar agora. Confira a internet e tente de novo.</p>`);
  }
  avisos(true);
}
async function desligar() {
  const sub = await inscricao();
  if (sub) { try { await mandar({ sair: sub.endpoint }); } catch {} await sub.unsubscribe(); }
  localStorage.removeItem(AV_ENV); avisos(true);
}
$("#notif").addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id === "av-on") ligar();
  if (b.id === "av-off") desligar();
  if (b.id === "av-test") (await swReg()).showNotification("Passagem barata! (teste)", { body: "É assim que o aviso aparece. Toque para abrir o app.", icon: "icon-192.png", tag: "teste" });
});
$("#av-ok").addEventListener("click", () => avisos(false));
$("#bell").addEventListener("click", () => { $("#guide").hidden = true; avisos($("#notif").hidden); if ($("#notif").hidden === false) scrollTo({ top: 0, behavior: smooth() }); });
/* reenvia a inscrição 1 vez por dia, para nunca se perder */
async function manterAviso() {
  const sub = await inscricao(); $("#bell").classList.toggle("on", !!sub);
  if (sub && Date.now() - (+localStorage.getItem(AV_ENV) || 0) > 864e5) { try { await mandar(sub.toJSON()); localStorage.setItem(AV_ENV, Date.now()); } catch {} }
}

/* Guia de primeiro uso: aparece uma vez, volta pelo botão "?" */
const GUIA = "passagens.guia";
function guia(show) {
  $("#guide").hidden = !show;
  if (!show) return;
  const and = /android/i.test(navigator.userAgent);
  $("#inst").hidden = standalone || (!ios && !and);
  $("#inst").innerHTML = `${icon("dl")}<p><b>Deixe na tela inicial:</b> ${ios ? "toque em Compartilhar e depois em “Adicionar à Tela de Início”." : "toque no menu ⋮ do navegador e em “Adicionar à tela inicial”."}</p>`;
}
$("#guide-ok").addEventListener("click", () => { localStorage.setItem(GUIA, "1"); guia(false); avisos(true); return; scrollTo({ top: 0, behavior: smooth() }); });
$("#help").addEventListener("click", () => { $("#notif").hidden = true; guia($("#guide").hidden); if (!$("#guide").hidden) scrollTo({ top: 0, behavior: smooth() }); });

/* ---------- Login e cadastro ----------
   O site é estático: o login só protege a tela. O cadastro fica guardado neste aparelho. */
async function sha(t) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
let regPax = 1;
function showReg(edit) {
  const p = perfil();
  $("#r-name").value = p?.nome || ""; regPax = p?.pax || 1; paxOut();
  $("#reg-h").textContent = edit ? "Meu cadastro" : "Seu cadastro";
  $("#login").hidden = true; $("#reg").hidden = false; $("#gate").hidden = false; $("#r-err").hidden = true; globo();
  setTimeout(() => $("#r-name").focus(), 50);
}
function paxOut() {
  $("#r-pax").textContent = regPax;
  $("#r-pax-s").textContent = regPax === 1 ? "Só você." : `Você e mais ${regPax - 1}. Os preços mostram o total do grupo e o valor por pessoa.`;
  $$("#reg [data-step]").forEach((b) => (b.disabled = (b.dataset.step < 0 && regPax <= 1) || (b.dataset.step > 0 && regPax >= 9)));
}
/* Globo 3D atrás do login (Three.js). Sem WebGL, fica só o fundo. */
let cena = null;
async function globo() {
  if (cena || $("#gate").hidden) return;
  try { const m = await import("./cena3d.js?v=13"); if (!$("#gate").hidden && !cena) cena = m.iniciar($("#globe")); } catch {}
  $("#gate").classList.toggle("has3d", !!cena);
}
function semGlobo() { cena?.parar(); cena = null; $("#gate").classList.remove("has3d"); }
function enter() {
  semGlobo();
  $("#gate").hidden = true; $("#app").hidden = false;
  if (raw) { load(raw); render(); }
  if (!localStorage.getItem(GUIA)) guia(true);
  manterAviso();
  if (!started) { started = true; startApp(); }
}
$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const u = $("#l-user").value.trim().toLowerCase(), p = $("#l-pass").value;
  if ((await sha(`passagens-app|${u}|${p}`)) !== HASH) { $("#l-err").hidden = false; $("#l-pass").select(); return; }
  localStorage.setItem(AUTH, HASH); $("#l-err").hidden = true; $("#l-pass").value = "";
  perfil() ? enter() : showReg(false);
});
$("#reg").addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (!b) return; regPax = Math.min(9, Math.max(1, regPax + +b.dataset.step)); paxOut(); });
$("#reg").addEventListener("submit", (e) => {
  e.preventDefault();
  const nome = $("#r-name").value.trim().replace(/\s+/g, " ");
  if (!nome) { $("#r-err").hidden = false; $("#r-name").focus(); return; }
  localStorage.setItem(PERFIL, JSON.stringify({ nome, pax: regPax }));
  enter();
});
$("#r-out").addEventListener("click", () => { localStorage.removeItem(AUTH); $("#reg").hidden = true; $("#login").hidden = false; $("#app").hidden = true; $("#gate").hidden = false; globo(); });
$("#me").addEventListener("click", () => showReg(true));
if (localStorage.getItem(AUTH) === HASH && perfil()) enter();
else if (localStorage.getItem(AUTH) === HASH) showReg(false);
else { $("#gate").hidden = false; $("#login").hidden = false; }
if (!$("#gate").hidden) globo();
