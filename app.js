"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WDL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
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
const durTxt = (v) => (v.dur_min ? `${Math.floor(v.dur_min / 60)}h${v.dur_min % 60 ? String(v.dur_min % 60).padStart(2, "0") : ""}` : v.dur ? v.dur.replace("min", "") : "");
const hm = (s) => { const m = /(\d\d):(\d\d)/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : 0; };
const arrTxt = (a) => { const m = /^(.*?)\+(\d)$/.exec(String(a || "")); return m ? `${esc(m[1])}<sup title="Chega ${m[2] === "1" ? "no dia seguinte" : m[2] + " dias depois"}">+${m[2]}</sup>` : esc(a || ""); };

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
const ui = { all: false, day: null, direct: false, sort: "preco", per: "", tar: "", aero: "", open: null, mala: false, chart: "menor", graf_dia: null, leg: "ida", volta: null, esc: {} };
/* Ida e volta: ui.day é a ida, ui.volta é a volta e ui.leg diz qual das duas está na tela. ui.esc = voo escolhido em cada uma. */
const TIPO = "passagens.tipo", PAR = "passagens.par", MALA = "passagens.mala";
const temVolta = (t = data) => !!t?.v;
const iv = () => temVolta() && LS.getItem(TIPO) === "iv";
const naVolta = () => ui.leg === "volta" && iv();
const T = () => (naVolta() ? data.v : data);          // de qual viagem são os dias e voos da tela
const diaT = () => (naVolta() ? ui.volta : ui.day);
/* Mala: "" = mochila e mala de mão; "classic" = com mala grande; "flex" = mala grande e remarcação.
   Só a Gol mostra esse preço antes da compra, e só nos dias acompanhados. Onde ele não existe, vale o preço sem mala, com aviso. */
const MALAS = { "": ["Só mala de mão", "Mochila e mala de mão", "É o preço mais baixo"], classic: ["Com mala grande", "Com mala grande", "23 kg, e escolha de assento"], flex: ["Mala e remarcação", "Mala grande e remarcação", "Dá para mudar ou pedir reembolso"] };
if (MALAS[LS.getItem(MALA)]) ui.tar = LS.getItem(MALA);
const tarDe = (x) => (ui.tar && x?.voos.some((v) => v.gol?.[ui.tar]) ? ui.tar : "");
const valor = (v, tar) => (tar && v.gol?.[tar]) || v.total;
const voosDe = (x) => { const k = tarDe(x); return k ? x.voos.filter((v) => v.gol?.[k]) : x?.voos || []; };
let raw = null, data = null, casa = null, started = false;

const TRIP = "passagens.viagem";
/* ---------- Cadastro (fica só neste aparelho) ---------- */
const PERFIL = "passagens.perfil", AUTH = "passagens.auth";
const HASH = "424886daf0e1066c298ed7162b2ce994612e2406e2ea02c378b201b2657a8846";
const perfil = () => { try { const p = JSON.parse(LS.getItem(PERFIL)); return p && p.nome && p.pax >= 1 ? p : null; } catch { return null; } };
const npax = () => perfil()?.pax || data?.adultos || 1;
const pessoas = (n = npax()) => (n === 1 ? "1 pessoa" : `${n} pessoas`);
const base = (t) => t?.adultos || 1;
/* Escolhe a viagem mostrada; todo o resto do app lê "data". */
/* "casa" é a viagem acompanhada o dia todo, dona dos avisos. "data" é a que está na tela: ela mesma ou outro lugar do mundo escolhido em "Para onde". */
const LUG = "passagens.lugares";
const meusLugares = () => { try { const l = JSON.parse(LS.getItem(LUG)); return Array.isArray(l) ? l.filter((m) => /^[A-Z]{3}$/.test(m?.c) && m.n) : []; } catch { return []; } };
/* lugar recém-escolhido, que ainda não chegou no pacote de preços */
const esqueleto = (m) => ({ id: "x-" + m.c, lugar: m.c, adultos: base(raw.viagens[raw.viagens.length - 1]), de: ["JPA"], para: m.a?.length ? m.a : [m.c], atualizado_em: null, intervalo_min: 360, rota: { de_nome: "João Pessoa", para_nome: m.n, pais: m.p, preferida: null }, dias: [], historico: [], ofertas: [], eventos: [] });
const lista = () => { const l = [...(raw?.viagens || []), ...(raw?.lugares || [])]; return [...l, ...meusLugares().filter((m) => !l.some((t) => t.lugar === m.c)).map(esqueleto)]; };
function useTrip(id) {
  const v = raw?.viagens || [], c = v[v.length - 1], t = lista().find((x) => x.id === id);
  casa = c ? scaleTrip(c) : null;
  data = !t || t.id === casa?.id ? casa : scaleTrip(t);
}
/* A busca é feita para o grupo da viagem (ex.: 4 adultos). Aqui o total vira o do grupo de quem usa o app:
   preço por pessoa × quantidade de pessoas do cadastro. */
/* Só companhia aérea no app. Preço de agência (de dados antigos guardados no aparelho) cai fora aqui também. */
const CIAS = /^(gol|latam|azul)\b/i;
function soCias(c) {
  (c.dias || []).forEach((x) => {
    x.voos = (x.voos || []).filter((v) => {
      v.sites = (v.sites || []).filter((q) => q.cia || CIAS.test(q.site));
      if (!v.vendedor || v.vendedor_cia || CIAS.test(v.vendedor)) return true;
      const q = v.sites.sort((a, b) => a.total - b.total)[0];
      if (!q) return false;
      v.total = q.total; v.vendedor = q.site; v.vendedor_cia = true; return true;
    });
    if (x.voos.length) x.menor = Math.min(...x.voos.map((v) => v.total));
  });
  c.eventos = (c.eventos || []).filter((e) => !/, na (?!(gol|latam|azul)\b)/i.test(e.texto || ""));
  ["alerta_preco", "ofertas"].forEach((k) => (c[k] = (c[k] || []).filter((a) => !/, na (?!(gol|latam|azul)\b)/i.test(a.como || ""))));
}
function scaleTrip(t) {
  const n = npax(), b = base(t), k = n / b;
  const c = JSON.parse(JSON.stringify(t)), H = hoje(), volta = c.volta; delete c.volta;
  if ((c.dias || []).some((x) => x.data >= H)) c.dias = c.dias.filter((x) => x.data >= H);   // dia que já passou sai da lista
  const sc = (o, keys) => keys.forEach((f) => { if (o && typeof o[f] === "number") o[f] = Math.round(o[f] * k); });
  const scTxt = (str) => String(str ?? "").replace(/R\$\s?(\d{1,3}(?:\.\d{3})*)/g, (m, v) => BRL.format(Math.round(+v.replace(/\./g, "") * k)).replace(/\u00a0/g, " "));
  const gol = (u) => (typeof u === "string" ? u.replace(/ADT=\d+/, "ADT=" + n) : u);
  soCias(c);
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
  c.cal = lerCal(c, c.calendario, n, k);
  (c.ofertas || []).forEach((a) => { sc(a, ["total"]); a.link = gfLink(a.data, c, n, true); a.id = c.cal[a.data]?.voos.find((f) => f.cia === a.cia && f.dep === a.dep)?.id; });
  precosDe(c);
  /* a volta é outra viagem, no sentido contrário: mesmos campos, só com os dias do calendário */
  if (volta?.dias && volta.de?.length && volta.para?.length) {
    const v = { id: c.id + "-volta", volta: true, lugar: c.lugar, adultos: c.adultos, de: volta.de, para: volta.para, rota: { de_nome: volta.de_nome, para_nome: volta.para_nome, pais: c.rota?.pais }, dias: [], calendario: { em: volta.em } };
    v.cal = lerCal(v, volta, n, k);
    if (Object.keys(v.cal).length) { precosDe(v); c.v = v; }
  }
  return c;
}
function lerCal(c, cal, n, k) {
  const H = hoje(), agora = new Date().getHours() * 60 + new Date().getMinutes(), r = {}, fora = !!c.lugar;   // outro lugar do mundo: o preço vale com ou sem parada
  Object.entries(cal?.dias || {}).forEach(([iso, d]) => {
    if (iso < H || !(d?.p > 0)) return;
    const link = gfLink(iso, c, n, !fora);
    r[iso] = { data: iso, fora: true, p: Math.round(d.p * k), em: d.em || cal.em, link_gf: link, voos: (d.voos || []).filter((f) => iso > H || hm(f[2]) > agora).map((f, i) => {
      const [total, cias, dep, arr, dur] = f, cia = cias.replace(/tap air portugal/i, "TAP"), stops = fora ? +f[5] || 0 : 0, dest = (fora ? f[7] : f[5]) || null, cod = f[6] || null, m = /(?:(\d+)h)?(?:(\d+)min)?/.exec(dur || "") || [], h = hm(dep) / 60;
      return { id: `${c.volta ? "v" : "c"}${iso}-${i}`, total: Math.round(total * k), cia, dep, arr, dur, dur_min: (+m[1] || 0) * 60 + (+m[2] || 0) || null, stops, dest, cod,
        periodo: h < 6 ? "madrugada" : h < 12 ? "manha" : h < 18 ? "tarde" : "noite", link: (cod && vooLink({ cod, dest }, iso, c, n)) || link };
    }) };
  });
  return r;
}
/* o voo direto mais barato de cada dia e a cor dele no calendário */
function precosDe(c) {
  c.precos = {};
  ordem(c).forEach((d) => {
    const x = c.dias.find((y) => y.data === d), dir = x ? x.voos.filter((v) => v.stops === 0).map((v) => v.total) : [];
    const p = dir.length ? Math.min(...dir) : c.cal[d]?.p;
    if (p) c.precos[d] = p;
  });
  c.cor = cores(c.precos);
}
/* todos os dias que o app conhece, em ordem */
const ordem = (t = data) => [...new Set([...(t?.dias || []).map((x) => x.data), ...Object.keys(t?.cal || {})])].sort();
/* Verde = mais baratos do mês, cinza ("r") = mais caros do mês (cerca de 1 em cada 4 dias; preços iguais ficam sempre com a mesma cor).
   Verde nunca passa do preço do meio de todo o calendário, e cinza nunca fica abaixo dele. */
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
const limpaTela = () => { ui.day = ui.volta = ui.open = null; ui.leg = "ida"; ui.esc = {}; ui.per = ui.aero = ""; ui.direct = ui.all = false; };
/* troca de lugar: as datas que a pessoa escolheu continuam, quando existem no lugar novo */
function setTrip(id) {
  if (!raw || id === data?.id) return;
  const dia = ui.meuDia && ui.day, volta = ui.meuDia && ui.volta;
  useTrip(id); LS.setItem(TRIP, data.id); limpaTela();
  if (dia && dayOf(dia, data)) { ui.day = dia; ui.volta = volta || null; }
  render(); globoRota();
}
/* os avisos são todos da viagem principal: quem toca em um alerta volta para ela */
function irCasa() { if (!raw || data === casa) return; useTrip(casa.id); LS.setItem(TRIP, data.id); limpaTela(); }
const chaveVoo = (v) => `${v.cia}|${v.dep}|${v.arr}`;
function load(pack) {
  const v = data && ui.open ? dayOf(diaT())?.voos.find((f) => f.id === ui.open) : null;
  raw = pack; useTrip(data?.id || LS.getItem(TRIP) || pack.viagens[pack.viagens.length - 1]?.id);
  if (!iv()) ui.leg = "ida"; else if (ui.day) ajustarPar();
  if (v) ui.open = dayOf(diaT())?.voos.find((f) => chaveVoo(f) === chaveVoo(v))?.id || null;   // o voo aberto continua aberto, mesmo que o número dele mude
}
/* Dias dos avisos: cada pessoa escolhe os seus neste aparelho. Sem escolha, valem os dias acompanhados o tempo todo. */
const DIAS = "passagens.dias", GUIA = "passagens.guia";   // GUIA: já viu o recado da primeira visita
const escolhidos = () => { try { const l = JSON.parse(LS.getItem(DIAS)); return Array.isArray(l) && l.length ? l : null; } catch { return null; } };
const diasPadrao = (t = data) => (t?.dias || []).map((x) => x.data).filter((d) => d >= hoje());
const diasDe = (t = data) => (t.lugar ? ordem(t) : diasPadrao(t));   // em outro lugar do mundo não há dias fixos: valem todos os do calendário
const diasAviso = () => (escolhidos() || diasPadrao(casa)).filter((d) => d >= hoje());
function guardarDias(l) {
  l = [...new Set(l)].filter((d) => d >= hoje()).sort();
  if (l.join() === diasPadrao(casa).join()) LS.removeItem(DIAS); else LS.setItem(DIAS, JSON.stringify(l));
}
/* Aviso de ida e volta: dias da ida, dias da volta e até quanto a pessoa paga pelos dois voos. Fica neste aparelho e vai para o robô junto com a inscrição. */
const IVK = "passagens.iv", SOK = "passagens.so", IMIN = 600, IMAX = 2500;
const soOn = () => LS.getItem(SOK) !== "0";
function cfgIv() {
  try {
    const c = JSON.parse(LS.getItem(IVK)), H = hoje(), l = (x) => [...new Set(x)].filter((d) => /^\d{4}-\d\d-\d\d$/.test(d) && d >= H).sort().slice(0, 100), ida = l(c.ida), volta = l(c.volta).filter((d) => d > ida[0]);
    return { on: !!c.on && !!ida.length && !!volta.length, ida, volta, max: c.max >= IMIN && c.max <= IMAX ? c.max : IMAX };
  } catch { return null; }
}
const guardarIv = (c) => LS.setItem(IVK, JSON.stringify(c));
/* primeira vez: o par que está na tela, com um dia de folga para cada lado */
function ivBase() {
  const aqui = data === casa, vai = (aqui && ui.day) || melhorDia(diasPadrao(casa), casa) || ordem(casa)[0], vem = (aqui && ui.volta > vai && ui.volta) || melhorVolta(vai, casa), perto = (d, t) => (d ? Object.keys(t.precos).filter((x) => Math.abs(dObj(x) - dObj(d)) < 1.5 * 864e5).sort() : []);
  const ida = perto(vai, casa); return { on: false, ida, volta: perto(vem, casa.v).filter((d) => d > ida[0]), max: Math.min(IMAX, 2 * limite()) };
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
const menorDe = (d, t = T()) => t.dias.find((x) => x.data === d)?.menor ?? t.cal[d]?.p ?? null;
const dayOf = (d, t = T()) => (t?.dias || []).find((x) => x.data === d) || t?.cal?.[d];

/* ---------- Pedaços ---------- */
function varTag(x, small) {
  if (x == null || Math.abs(x) < 1) return "";
  return x < 0 ? `<span class="var down${small ? " sm" : ""}" title="Caiu desde a busca anterior">${icon("down")}caiu ${money(Math.abs(x))}</span>`
               : `<span class="var up${small ? " sm" : ""}" title="Subiu desde a busca anterior">${icon("up")}subiu ${money(x)}</span>`;
}
/* ---------- Render: alertas ---------- */
const EV = { meta: ["bell", "red", "Alerta vermelho"], alerta: ["bell", "red", "Alerta vermelho"], queda: ["down", "green", "Baixou"], duvida: ["ext", "orange", "Confira antes"], acabou: ["clock", "", "Acabou"] };
const evWhen = (s) => {
  const t = parseTs(s); if (!t) return "";
  const h = t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), k = (d) => d.toDateString(), o = new Date(Date.now() - 864e5);
  return (k(t) === k(new Date()) ? "hoje" : k(t) === k(o) ? "ontem" : `${t.getDate()} ${MES[t.getMonth()]}`) + " " + h;
};
const vistoEm = (s) => evWhen(s).replace(/ (?=\d\d:)/, " às ");
/* só mexe na tela quando o conteúdo mudou: não perde a rolagem nem o foco à toa */
function pintarEm(el, html) { if (el._h === html) return false; el._h = html; el.innerHTML = html; return true; }
/* busca parada (o computador que pesquisa desligou): os preços podem ter mudado, então nada de "passagem barata" nem de "hoje" */
const velho = (q = data) => { const t = parseTs(q?.atualizado_em); return !!t && Date.now() - t > Math.max((q.intervalo_min || 30) * 12e4 + 9e5, 24e5); };
/* Três cores, sempre com o mesmo sentido:
   vermelho = chegou no preço da pessoa (alto do app e notificação); laranja = barato demais, conferir antes; verde = baixou, mas ainda acima do limite (só no app). */
function alertas() {
  if (velho(casa) || !soOn()) return { ap: [], b: null, queda: null };
  const meus = diasAviso(), n = npax();
  const ap = [...(casa.alerta_preco || []), ...(casa.ofertas || [])].filter((a) => meus.includes(a.data) && Math.round(a.total / n) <= limite()).sort((x, y) => !!x.duvida - !!y.duvida || x.total - y.total);
  const queda = ap.length ? null : (casa.eventos || []).filter((e) => e.tipo === "queda" && meus.includes(e.data) && Date.now() - parseTs(e.em) < 864e5)
    .map((e) => ({ ...e, p: menorDe(e.data, casa), visto: +(/R\$\s?([\d.]+)/.exec(e.titulo)?.[1] || "0").replace(/\./g, "") }))
    .filter((e) => e.p && e.p <= e.visto * 1.01 && Math.round(e.p / n) > limite()).sort((x, y) => x.p - y.p)[0] || null;
  return { ap, b: ap[0] || null, queda };
}
/* o par mais barato entre estes dias (a volta é sempre depois da ida) */
function menorPar(idas, voltas, t = data, min = 1) {
  const V = voltas.filter((d) => t.v?.precos[d]).sort(); let m = null;
  idas.forEach((i) => { const p = t.precos[i]; if (p) for (const v of V) if (v > i && (!m || p + t.v.precos[v] < m.total) && dObj(v) - dObj(i) > (min - .5) * 864e5) m = { ida: i, volta: v, total: p + t.v.precos[v] }; });
  return m;
}
/* alerta de ida e volta: a soma dos dois voos chegou no preço da pessoa */
function alertaIv() {
  const c = cfgIv(); if (!c?.on || !temVolta(casa) || velho(casa)) return null;
  const m = menorPar(c.ida, c.volta, casa); return m && Math.round(m.total / npax()) <= c.max ? { ...m, max: c.max } : null;
}
/* empate de preço: vale o dia preferido da viagem ou o primeiro. Só ele leva o selo "Mais barato". */
function melhorDia(dias, v = T()) {
  let l = dias.filter((d) => precoDia(d, v));
  if (ui.tar && l.some((d) => temMala(d, v))) l = l.filter((d) => temMala(d, v));   // com mala: só concorre quem tem o preço com mala
  const m = Math.min(...l.map((d) => precoDia(d, v))), t = l.filter((d) => precoDia(d, v) === m);
  return t.includes(v.rota?.preferida) ? v.rota.preferida : t[0] || null;
}
/* a melhor passagem da viagem: o voo direto mais barato; se com 1 parada sair por menos, ela vai junto em uma linha */
function melhorOpcao() {
  const dias = diasDe().filter((d) => dayOf(d, data)), d = melhorDia(dias, data); if (!d) return null;
  const x = dayOf(d, data), tar = tarDe(x), p = precoDia(d, data), v = vooDoPreco(x, p);
  const um = dias.flatMap((k) => { const y = dayOf(k, data), q = tarDe(y); return q === tar ? voosDe(y).filter((f) => f.stops > 0).map((f) => ({ d: k, v: f, p: valor(f, q) })) : []; }).sort((a, b) => a.p - b.p)[0];
  return { d, x, p, v, tar, um: um && um.p < p - 1 ? um : null };
}
const vooDoPreco = (x, p) => { const k = tarDe(x); return voosDe(x).filter((v) => Math.abs(valor(v, k) - p) < 2).sort((a, b) => a.stops - b.stops)[0] || null; };
/* os preços são lidos para o grupo da viagem; com outro número de pessoas a conta é uma estimativa */
const estimado = () => npax() !== (data.adultos || npax());
const paradas = (v) => (!v.stops ? "direto" : v.stops === 1 ? "1 parada" : `${v.stops} paradas`);
/* onde comprar: no site da companhia. Fora do Brasil, ou com duas companhias, na página do Google que já abre no voo certo.
   gf = o mesmo voo no Google, para quando o site da companhia não abrir. */
const compra = (v, x, t, n = npax()) => {
  if (!v) return { loja: null, gf: null, link: t.lugar ? gfLink(x.data, t, n) : null };
  const loja = lojaDe(v.cia, t), gf = (v.cod && vooLink(v, x.data, t, n)) || safeUrl(v.link) || safeUrl(x.link_gf) || gfLink(x.data, t, n);
  return { loja, gf, link: loja ? loja[1](x.data, t, n, v.dest) : gf };
};
const elo = ({ loja, gf }) => (loja && gf ? ` data-loja="${esc(loja[0])}" data-gf="${esc(gf)}"` : "");
const rotuloCompra = ({ loja, gf }) => (loja ? `Comprar na ${loja[0]}` : gf ? "Ver e comprar" : "Ver no Google");
const comprarEm = (o) => (o.link ? `<a class="botao principal" href="${esc(o.link)}" target="_blank" rel="noopener"${elo(o)}>${rotuloCompra(o)}</a>` : "");
/* um cartão só, no alto: a cor diz o que é (vermelho, laranja, verde ou sem alerta) */
function cartaoAlerta(b, mais) {
  const n = npax(), red = !b.duvida, x = dayOf(b.data, data), v = x?.voos.find((v) => v.id === b.id), l = lojaDe(b.cia), onde = v ? compra(v, x, data, n) : { loja: l, link: l ? l[1](b.data, data, n) : safeUrl(b.link), gf: safeUrl(b.link) };
  return `<section class="melhor ${red ? "vermelho" : "laranja"}" role="alert"><div>
      <h2 class="rotulo">${icon(red ? "bell" : "ext")}${red ? "Alerta vermelho" : "Confira antes de comprar"}</h2>
      <p class="melhor-preco"><strong class="total">${money(b.total)}</strong> <span>para ${pessoas()}${estimado() ? ", estimado" : ""}${n > 1 ? `, ${money(Math.round(b.total / n))} cada` : ""}</span></p>
      <p class="melhor-dia">${esc(dLong(b.data))}</p>
      <p class="melhor-voo">${esc(b.cia)} ${esc(b.dep)}, ${paradas(b)}${/mala 23/.test(b.como) ? ", com mala grande" : ""}</p>
      <p class="melhor-nota">${red ? `Chegou no seu preço: até ${money(limite())} por pessoa.` : "Barato demais. Pode ser o preço de 1 pessoa só."}${mais ? ` Tem mais ${mais} ${mais > 1 ? "opções" : "opção"}.` : ""}</p></div>
      <div class="acoes-2">${comprarEm(onde)}<button type="button" class="botao" data-open-day="${esc(b.data)}|${esc(b.id || "")}">Detalhes</button></div></section>`;
}
function cartaoMelhor(queda) {
  const m = melhorOpcao(), n = npax(), parou = velho();
  if (!m) return `<section class="melhor superficie"><div><h2 class="rotulo">${esc(data.rota.de_nome)} para ${esc(data.rota.para_nome)}</h2><p class="melhor-dia">Nenhum preço agora</p><p class="melhor-voo">O app procura de novo sozinho.</p></div></section>`;
  const { d, x, p, v, um, tar } = m, onde = compra(v, x, data, n), link = onde.link;
  const verde = !tar && !!queda && queda.data === d && Math.abs(queda.p - p) < 2, juntas = !tar && !!queda && !!um && queda.data === um.d && Math.abs(queda.p - um.p) < 2;
  const nota = verde ? "" : tar ? "" : v && x.minimo_hist != null && v.total <= x.minimo_hist && x.maximo_hist > x.minimo_hist ? `<span class="bom">Menor preço já visto nesse dia</span>` : v && x.menor != null && Math.abs(v.total - x.menor) < 2 ? varTag(x.variacao) : "";
  const linha = (dia, id, t, valor, ic = "") => `<button type="button" class="link melhor-linha" data-open-day="${esc(dia)}|${esc(id)}">${ic ? icon(ic) : ""}<span>${t} <b>${money(valor)}</b> em ${esc(curta(dia))}</span>${icon("chev")}</button>`;
  return `<section class="melhor ${verde ? "verde" : "superficie"}"><div>
      <h2 class="rotulo">${verde ? icon("down") + "Baixou! Melhor opção de hoje" : parou ? "Menor preço visto" : data.lugar ? `Mais barato para ${esc(data.rota.para_nome)}` : "Melhor opção de hoje"}</h2>
      <p class="melhor-preco"><strong class="total">${money(p)}</strong> <span>para ${pessoas()}${estimado() ? ", estimado" : ""}${n > 1 ? `, ${money(Math.round(p / n))} cada` : ""}</span></p>
      <p class="melhor-dia">${esc(dLong(d))}</p>
      <p class="melhor-voo">${v ? `${esc(v.cia)} ${esc(v.dep)}, ${paradas(v)}` : data.lugar ? "Menor preço do dia, com ou sem parada" : "Voo direto. Horários no site da companhia"}${tar ? (tar === "flex" ? ", com mala grande e remarcação" : ", com mala grande") : ui.tar ? ". Mala grande: some no site" : ""}</p>
      ${nota ? `<p class="melhor-nota">${nota}</p>` : ""}
      ${um ? linha(um.d, um.v.id, juntas ? "Baixou, com 1 parada:" : "Com 1 parada:", um.p, juntas ? "down" : "") : ""}${queda && !verde && !juntas ? linha(queda.data, "", "Baixou:", queda.p, "down") : ""}</div>
      <div class="acoes-2${link ? "" : " so-um"}">${comprarEm(onde)}<button type="button" class="botao" data-open-day="${esc(d)}|${esc(v?.id || "")}">Detalhes</button></div>
      ${data.lugar || ligado() ? "" : `<button type="button" class="link melhor-sino" data-sino>${icon("bell")}<span>Ligar o alerta vermelho</span></button>`}</section>`;
}
/* ---------- Ida e volta ---------- */
const curta = (d) => dShort(d).split(", ").pop();
/* a volta mais barata depois dessa ida, de preferência em até 30 dias */
function melhorVolta(ida, q = data) {
  const t = q.v; if (!t || !ida) return null;
  const dias = (d) => (dObj(d) - dObj(ida)) / 864e5, l = Object.keys(t.precos).filter((d) => d > ida).sort(), perto = l.filter((d) => dias(d) < 31), bons = q.lugar ? perto.filter((d) => dias(d) > 4.5) : perto;   // viagem para outro lugar: de preferência 5 dias ou mais
  return (bons.length ? bons : perto.length ? perto : l).sort((a, b) => t.precos[a] - t.precos[b] || (a < b ? -1 : 1))[0] || null;
}
function ajustarPar() {
  if (!iv()) return;
  if (!ui.volta || ui.volta <= ui.day || !dayOf(ui.volta, data.v)) { ui.volta = melhorVolta(ui.day); ui.esc.volta = null; }
  if (!ui.volta) ui.leg = "ida";
  LS.setItem(PAR, JSON.stringify({ t: data.id, ida: ui.day, volta: ui.volta, vi: ui.esc.ida || null, vv: ui.esc.volta || null }));
}
/* cada lado do par: o voo que a pessoa escolheu ou o direto mais barato do dia */
function lado(leg) {
  const t = leg === "volta" ? data.v : data, d = leg === "volta" ? ui.volta : ui.day, x = d && dayOf(d, t); if (!x) return null;
  const tar = tarDe(x), esco = ui.esc[leg] && x.voos.find((v) => chaveVoo(v) === ui.esc[leg]), p0 = precoDia(d, t), v = esco || vooDoPreco(x, p0);
  return { leg, t, d, x, tar, v, p: esco ? valor(esco, tar) : p0, meu: !!esco };
}
const linkDe = (L, n = npax()) => compra(L.v, L.x, L.t, n);
const deCasa = () => (data === casa ? "" : `${esc(casa.rota.de_nome)} → ${esc(cidade(casa.rota.para_nome))}. `);
/* linha vermelha para o alerta que não está no cartão */
const linhaAlerta = (cor, h, s, attr) => `<button type="button" class="estado ${cor}" ${attr}>${icon("bell")}<span><b>${h}</b><small>${s}</small></span>${icon("chev")}</button>`;
const linhaIv = (A) => linhaAlerta("vermelho", `Alerta vermelho, ida e volta: ${money(A.total)}`, `${deCasa()}Ida ${esc(curta(A.ida))}, volta ${esc(curta(A.volta))}. ${money(Math.round(A.total / npax()))} por pessoa`, `data-par="${A.ida}|${A.volta}"`);
const linhaSo = (b) => linhaAlerta(b.duvida ? "laranja" : "vermelho", `${b.duvida ? "Confira antes" : "Alerta vermelho"}, só ida: ${money(b.total)}`, `${deCasa()}${esc(dLong(b.data))}. ${money(Math.round(b.total / npax()))} por pessoa`, `data-so="${esc(b.data)}|${esc(b.id || "")}"`);
function cartaoIv(A) {
  const n = npax(), I = lado("ida"), V = lado("volta"), fora = !!data.lugar;
  if (!I?.p || !V?.p) return `<section class="melhor superficie"><div><h2 class="rotulo">Ida e volta</h2><p class="melhor-dia">Sem preço de volta depois desse dia</p><p class="melhor-voo">Escolha uma ida mais cedo.</p></div><div class="acoes-2 so-um"><button type="button" class="botao" data-perna="ida">Escolher a ida</button></div></section>`;
  const total = I.p + V.p, cada = Math.round(total / n), red = !!A && A.ida === I.d && A.volta === V.d && cada <= A.max, m = ui.tar && !fora ? null : menorPar(Object.keys(data.precos), Object.keys(data.v.precos), data, fora ? 5 : 1);
  const cod = (L, fim) => pontas(L.t, L.v?.dest)[fim];
  const perna = (L, nome) => {
    const v = L.v, o = linkDe(L), qual = nome.toLowerCase();
    return `<div class="perna"><p class="perna-topo"><b>${nome}</b><span>${esc(dShort(L.d))}</span><strong>${money(L.p)}</strong></p>
      <div class="perna-rota"><span><b>${v ? esc(v.dep) : cod(L, 0)}</b><small>${v ? cod(L, 0) : ""}</small></span><span class="perna-ar"><i>${icon("jet")}</i><small>${v ? `${esc(v.cia)}, ${paradas(v)}` : fora ? "menor preço" : "voo direto"}</small></span><span><b>${v ? arrTxt(v.arr) : cod(L, 1)}</b><small>${v ? cod(L, 1) : ""}</small></span></div>
      <div class="acoes-2">${o.link ? `<a class="botao principal" href="${esc(o.link)}" target="_blank" rel="noopener"${elo(o)} aria-label="${v ? "Comprar" : "Ver"} a ${qual}${o.loja ? ` na ${o.loja[0]}` : " no Google"}">${rotuloCompra(o)}</a>` : `<button type="button" class="botao principal" data-perna="${L.leg}">Ver horários</button>`}<button type="button" class="botao" data-perna="${L.leg}" aria-label="Trocar a ${qual}">Trocar</button></div></div>`;
  };
  const mala = !ui.tar ? "" : I.tar ? " Mala grande somada só na ida: na volta, some no site." : " Mala grande não está somada: some no site.";
  ui.zapPar = `${data.rota.de_nome} e ${data.rota.para_nome}, ida e volta\n${[["Ida", I], ["Volta", V]].map(([nome, L]) => { const { link } = linkDe(L); return `${nome}: ${dLong(L.d).toLowerCase()}, ${L.v ? `${L.v.cia} ${L.v.dep}, ` : ""}${money(L.p)}${link ? `\n${link}` : ""}`; }).join("\n")}\nTotal: ${money(total)} para ${pessoas(n)}${n > 1 ? ` (${money(cada)} cada)` : ""}`;
  return `<section class="melhor par ${red ? "vermelho" : "superficie"}"${red ? ` role="alert"` : ""}>
      <div class="par-topo"><h2 class="rotulo">${red ? icon("bell") + "Alerta vermelho" : fora ? `Ida e volta, ${esc(data.rota.para_nome)}` : "Ida e volta"}</h2>
        <p class="melhor-preco"><strong class="total">${money(total)}</strong> <span>para ${pessoas()}${estimado() ? ", estimado" : ""}${n > 1 ? `, ${money(cada)} cada` : ""}</span></p>
        ${red ? `<p class="melhor-nota">Chegou no seu preço: até ${money(A.max)} por pessoa. Confirme no site antes de pagar.</p>` : m && m.total < total - 1 ? `<button type="button" class="link melhor-linha" data-par="${m.ida}|${m.volta}" data-aqui><span>Mais barata${fora ? ", 5 dias ou mais" : ""}: ${esc(curta(m.ida))} a ${esc(curta(m.volta))}, <b>${money(m.total)}</b></span>${icon("chev")}</button>` : m && (!fora || Math.abs(m.total - total) < 2) ? `<p class="melhor-nota"><span class="bom">São as datas mais baratas agora</span></p>` : ""}</div>
      <div class="pernas">${perna(I, "Ida")}${perna(V, "Volta")}</div>
      <div class="par-pe"><p>${fora && data.rota.pais !== "BR" ? "Fora do Brasil, a ida e volta na mesma passagem pode sair mais barata. Compare antes de comprar." : "São duas compras, uma para cada voo."}${mala}</p>${fora ? `<a class="link" href="${esc(idaVoltaLink(I.d, V.d, data, n))}" target="_blank" rel="noopener">${icon("ext")}<span>Ver as duas juntas</span></a>` : `<button type="button" class="link" data-avisar-iv>${icon(red || parVigiado() ? "check" : "bell")}<span>${parVigiado() ? "Aviso ligado" : "Avisar quando baixar"}</span></button>`}<button type="button" class="link" data-mandar-par>${icon("share")}<span>Compartilhar</span></button></div></section>`;
}
/* lugar novo, ainda sem preço: diz o que está acontecendo e já deixa um caminho */
function cartaoEspera() {
  const nome = esc(data.rota.para_nome), c = data.lugar, dia = isoDe(new Date(Date.now() + 30 * 864e5)), min = (Date.now() - (pedidos()[`${c}||`] || Date.now())) / 6e4, bot = (attr, t) => `<button type="button" class="botao principal" ${attr}>${t}</button>`;
  const [h, p, b, gira] = data.vazio ? [`Sem voos para ${nome} agora`, "O Google não mostra passagem saindo de João Pessoa nessas datas. O app procura de novo sozinho.", bot("data-onde", "Escolher outro lugar")]
    : semEnvio.has(c) ? ["O pedido não saiu", "Confira a internet. O app tenta de novo sozinho.", bot("data-pedir", "Tentar de novo")]
    : velho(casa) ? ["As buscas estão paradas", `Os preços de ${nome} chegam quando elas voltarem.`, ""]
    : min > 12 ? ["Está demorando mais que o normal", `Peça de novo os preços de ${nome}.`, bot("data-pedir", "Pedir de novo")]
    : [`Buscando os preços de ${nome}`, "Costuma levar uns 5 minutos. Pode fechar o app: eles ficam guardados aqui.", "", true];
  return `<section class="melhor superficie espera"><div><h2 class="rotulo">${gira ? `<i class="roda" aria-hidden="true"></i>` : ""}João Pessoa para ${nome}</h2><p class="melhor-dia">${h}</p><p class="melhor-voo">${p}</p></div><div class="acoes-2${b ? "" : " so-um"}">${b}<a class="botao" href="${esc(gfLink(dia, data))}" target="_blank" rel="noopener">Ver no Google</a></div></section>`;
}
const parVigiado = () => { const c = cfgIv(); return data === casa && ligado() && !!c?.on && c.ida.includes(ui.day) && c.volta.includes(ui.volta); };
/* troca entre "Ida e volta" e "Só ida": a ida escolhida continua a mesma */
const trocarCena = (f) => {
  if (!document.startViewTransition || calmo()) return f();
  const t = document.startViewTransition(f); [t.ready, t.finished, t.updateCallbackDone].forEach((p) => p?.catch(() => {}));
};
function mudarTipo(t) {
  if (!data || (t === "iv") === (LS.getItem(TIPO) === "iv" && (temVolta() || !!data.lugar))) return;
  trocarCena(() => { LS.setItem(TIPO, t); ui.leg = "ida"; ui.open = null; ui.all = false; ajustarPar(); render(); globoRota(); });
}
function irPar(ida, volta) {
  if (!temVolta() || !dayOf(ida, data) || !dayOf(volta, data.v)) return false;
  LS.setItem(TIPO, "iv"); ui.leg = "ida"; ui.day = ida; ui.volta = volta; ui.esc = {}; ui.open = null; ui.all = false; ajustarPar(); return true;
}
function mudarPerna(leg, rola) {
  if (leg === "volta" && !ui.volta) return;
  const outra = leg !== ui.leg; ui.leg = leg; ui.open = null; ui.all = false;
  renderDays(); renderFlights(); renderVoo();
  if (outra) { surgir(); if (!calmo()) $("#days").animate([{ opacity: 0, transform: `translateX(${leg === "volta" ? 28 : -28}px)` }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.16,1,.3,1)" }); }
  if (rola) { $("#quando").scrollIntoView({ behavior: smooth(), block: "start" }); $(`#leg [data-leg="${leg}"]`)?.focus({ preventScroll: true }); }
}
function escolherVoo() {
  const v = vooDe(ui.open), leg = naVolta() ? "volta" : "ida"; if (!v) return;
  ui.esc[leg] = chaveVoo(v); ajustarPar(); fecharDlg(DVOO); renderAlerts();
  if (leg === "ida" && !ui.esc.volta && ui.volta) mudarPerna("volta", true);
  else { renderFlights(); scrollTo({ top: 0, behavior: smooth() }); }
}
function renderAlerts() {
  const parou = (renderAlerts.parou = velho() || velho(casa)), meus = diasAviso(), { ap, b, queda } = alertas(), A = alertaIv(), dupla = iv(), fora = data !== casa;
  const ev = (casa.eventos || []).filter((e) => !e.data || meus.includes(e.data)), red = (!!b && !b.duvida) || !!A, noCartao = !fora && dupla && A && A.ida === ui.day && A.volta === ui.volta && !tarDe(dayOf(ui.day, data));
  if (pintarEm($("#melhor"), (A && !noCartao ? linhaIv(A) : "") + ((dupla || fora) && b ? linhaSo(b) : "") + (fora && !ordem(data).length ? cartaoEspera() : dupla ? cartaoIv(fora ? null : A) : b && !fora ? cartaoAlerta(b, ap.length - 1) : cartaoMelhor(fora ? null : queda)))) contar();
  /* o resto dos avisos mora no sino */
  const c = cfgIv(), algum = soOn() || c?.on;
  pintarEm($("#av-estado"), (b ? linhaSo(b) : "") + (A ? linhaIv(A) : "") || `<p class="estado"><span><b>${!algum ? "Nenhum aviso escolhido" : soOn() && !meus.length ? "Os dias dos seus avisos já passaram" : parou ? "As buscas pararam" : "Sem alerta vermelho agora"}</b><small>${!algum ? "Ligue um dos dois aqui embaixo." : "Ele aparece quando chegar no seu preço."}</small></span></p>`);
  const row = (e) => {
    const [ic, c, nome] = EV[e.tipo] || EV.queda;
    return `<li><span class="ev-ic ${c}">${icon(ic)}</span><div><small class="ev-nivel ${c}">${nome}</small><b>${esc(String(e.titulo).replace(/^Acabou: /, ""))}</b><p>${e.data ? `Voo de ${ddmm(e.data)}. ` : ""}${esc(e.texto)}</p></div><time>${evWhen(e.em)}</time></li>`;
  };
  pintarEm($("#hist"), ev.length ? `<ul class="evs">${ev.slice(0, 8).map(row).join("")}</ul>` : `<p class="nada">Nenhum aviso por enquanto.</p>`);
  $("#bell").classList.toggle("alerta", red); $("#bell").setAttribute("aria-label", red ? "Avisos de preço. Há um alerta vermelho" : "Avisos de preço");
  document.title = red ? `Alerta vermelho: ${money(b && !b.duvida ? b.total : A.total)}` : "Passagens";
  const a = $("#av-dia"); if (a) { const foco = a === document.activeElement; a.outerHTML = avDia(a.dataset.avDia); if (foco) $("#av-dia").focus({ preventScroll: true }); }
}
/* bolinha vermelha no ícone do app: aparece com a notificação e some quando a pessoa abre */
const limparSelo = () => { try { navigator.clearAppBadge?.()?.catch(() => {}); } catch {} };

/* ---------- Links de busca para qualquer data ---------- */
/* Google Voos. Cada perna: [de, para, dia, trechos, só direto]. pag "booking" + trechos = abre no voo exato; duas pernas = ida e volta na mesma passagem. */
function gfUrl(pernas, n, pag = "search") {
  const enc = (t) => [...t].map((c) => c.charCodeAt(0)), ap = (tag, l) => l.flatMap((x) => [tag, 7, 8, 1, 0x12, 3, ...enc(x)]), tam = (k) => { const o = []; while (k > 127) { o.push((k & 127) | 128); k >>= 7; } o.push(k); return o; };
  const perna = ([de, para, dia, tr, direto]) => {
    const c = [0x12, 10, ...enc(dia), ...(tr || []).flatMap(([o, dt, d, cia, num]) => { const x = [10, 3, ...enc(o), 0x12, 10, ...enc(dt), 0x1a, 3, ...enc(d), 0x2a, 2, ...enc(cia), 0x32, num.length, ...enc(num)]; return [0x22, x.length, ...x]; }), ...(direto ? [0x28, 0] : []), ...ap(0x6a, de), ...ap(0x72, para)];
    return [0x1a, ...tam(c.length), ...c];
  };
  const b = [8, 0x1c, 0x10, 2, ...pernas.flatMap(perna), ...Array(n).fill([0x40, 1]).flat(), 0x48, 1, 0x98, 1, pernas.length > 1 ? 1 : 2];
  return `https://www.google.com/travel/flights/${pag}?tfs=${btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}&hl=pt-BR&curr=BRL&gl=BR`;
}
function gfLink(iso, trip = T(), n = npax(), direto = false) { return gfUrl([[trip.de, trip.para, iso, null, direto]], n); }
const idaVoltaLink = (ida, volta, t, n = npax()) => gfUrl([[t.de, t.para, ida], [t.para, t.de, volta]], n);
/* "LA3505 BSB TP58+1" = números dos voos e as escalas no meio (+1 = sai no dia seguinte) */
function trechos(v, iso, t) {
  const p = String(v?.cod || "").trim().split(/\s+/), [de, para] = pontas(t, v?.dest), r = []; let o = de;
  if (!v?.cod || p.length % 2 === 0) return null;
  for (let i = 0; i < p.length; i += 2) {
    const m = /^([A-Z\d]{2})(\d{1,4})(?:\+(\d))?$/.exec(p[i]), d = p[i + 1] || para; if (!m || !/^[A-Z]{3}$/.test(d)) return null;
    const dia = dObj(iso); dia.setDate(dia.getDate() + (+m[3] || 0)); r.push([o, isoDe(dia), d, m[1], m[2]]); o = d;
  }
  return r;
}
function vooLink(v, iso, t = T(), n = npax()) { const tr = trechos(v, iso, t), [de, para] = pontas(t, v?.dest); return tr ? gfUrl([[[de], [para], iso, tr]], n, "booking") : null; }
/* Site de cada companhia, já no dia, no trecho e com o grupo certo. "dest" é o aeroporto do Rio: chegada na ida, saída na volta */
const pontas = (t, dest) => (t.volta ? [dest || t.de[0], t.para[0]] : [t.de[0], dest || t.para[0]]);
const golLink = (iso, trip = T(), n = npax(), dest) => { const [de, para] = pontas(trip, dest); return `https://b2c.voegol.com.br/compra/busca-parceiros?pv=br&tipo=DF&de=${de}&para=${para}&ida=${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}&ADT=${n}&CHD=0&INF=0`; };
const latamLink = (iso, trip = T(), n = npax(), dest) => { const [de, para] = pontas(trip, dest); return `https://www.latamairlines.com/br/pt/oferta-voos?origin=${de}&inbound=null&outbound=${iso}T12%3A00%3A00.000Z&destination=${para}&adt=${n}&chd=0&inf=0&trip=OW&cabin=Economy&redemption=false&sort=RECOMMENDED`; };
const azulLink = (iso, trip = T(), n = npax(), dest) => { const [de, para] = pontas(trip, dest); return `https://www.voeazul.com.br/br/pt/home/selecao-voo?c%5B0%5D.ds=${de}&c%5B0%5D.std=${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}&c%5B0%5D.as=${para}&p%5B0%5D.t=ADT&p%5B0%5D.c=${n}&p%5B0%5D.cp=false&f.dl=3&f.dr=3&cc=BRL`; };
const LOJA = { gol: ["Gol", golLink], latam: ["LATAM", latamLink], azul: ["Azul", azulLink] };
/* só quando o voo inteiro é de uma delas; fora do Brasil o site da Gol, da LATAM e da Azul costuma falhar, então vai pelo Google */
const lojaDe = (cia, t = data) => ((t?.lugar && t.rota?.pais !== "BR") || / e /.test(cia || "") ? null : LOJA[CIAS.exec(cia || "")?.[1].toLowerCase()] || null);

/* ---------- 1. Busca: quem, para onde, quando ---------- */
/* nomes do grupo: só neste aparelho; sem nome, vale o número da pessoa */
const nomeDe = (i) => (i === 0 ? perfil()?.nome : perfil()?.nomes?.[i]) || "";
const letra = (i) => esc([...nomeDe(i).trim()][0]?.toUpperCase() || String(i + 1));
const bola = (i) => `<span class="bola cor-${i + 1}" aria-hidden="true">${letra(i)}</span>`;
function capsula(n = npax(), cls = "") {
  return `<span class="capsulas ${cls}" role="img" aria-label="${pessoas(n)}">${Array.from({ length: n }, (_, i) => `<span class="lugar${i === 0 ? " inicio" : ""}${i === n - 1 ? " fim" : ""}">${bola(i)}</span>`).join("")}</span>`;
}
const cidade = (s) => String(s || "").replace(" de Janeiro", "");
/* preço que representa o dia: o voo direto mais barato; sem direto, o mais barato que houver */
const comMala = (x) => { const k = tarDe(x); if (!k) return null; const l = voosDe(x), d = l.filter((v) => !v.stops); return Math.min(...(d.length ? d : l).map((v) => v.gol[k])); };
const temMala = (d, t = T()) => !!tarDe(dayOf(d, t));
const precoDia = (d, t = T()) => comMala(dayOf(d, t)) ?? t.precos[d] ?? menorDe(d, t);
function renderBusca() {
  const n = npax();
  $("#v-quem").textContent = pessoas(n);
  pintarEm($("#v-caps"), capsula(n));
  $("#c-quem").setAttribute("aria-label", `Quem vai: ${pessoas(n)}. Mudar`);
  pintarEm($("#v-onde"), `<span class="inteiro">${esc(data.rota.para_nome)}</span><span class="curto">${esc(cidade(data.rota.para_nome))}</span>`);
  $("#c-onde").setAttribute("aria-label", `De ${data.rota.de_nome} para ${data.rota.para_nome}. Mudar`);
  const dupla = iv();
  const ivTela = dupla || (!!data.lugar && !temVolta() && LS.getItem(TIPO) === "iv"); $("#tipo").hidden = !temVolta() && !data.lugar; $$("[data-tipo]").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.tipo === "iv") === ivTela));
  $("#busca").classList.toggle("dupla", dupla); $("#cal-volta").hidden = !dupla;
  $("#cal-b").disabled = !Object.keys(data.precos).length; $("#cal-r").textContent = dupla ? "Ida" : "Data";
  $("#cal-d").textContent = ui.day ? dShort(ui.day) : $("#cal-b").disabled ? "Aguarde" : "Escolher";
  $("#cal-b").setAttribute("aria-label", `${dupla ? "Ida" : "Data da viagem"}: ${ui.day ? dLong(ui.day) : "nenhuma"}. Abrir o calendário de preços`);
  $("#cal-vd").textContent = ui.volta ? dShort(ui.volta) : "Escolher";
  $("#cal-volta").setAttribute("aria-label", `Volta: ${ui.volta ? dLong(ui.volta) : "nenhuma"}. Abrir o calendário de preços`);
  $("#v-mala").textContent = MALAS[ui.tar][0]; $("#c-mala").setAttribute("aria-label", `Mala: ${MALAS[ui.tar][1]}. Mudar`);
  const p = perfil();
  pintarEm($("#me"), bola(0));
  $("#me").setAttribute("aria-label", p ? `Meu cadastro: ${p.nome}, ${pessoas()}` : "Meu cadastro");
}
function renderQuem() {
  const n = npax();
  pintarEm($("#quem-c"), `<div class="contador"><div class="contador-texto"><strong>Pessoas na viagem</strong><span class="apoio">Contando você</span></div>
      <button type="button" class="botao-icone" data-pax="-1" aria-label="Menos uma pessoa"${n <= 1 ? " disabled" : ""}>−</button><output aria-live="polite">${n}</output><button type="button" class="botao-icone" data-pax="1" aria-label="Mais uma pessoa"${n >= 9 ? " disabled" : ""}>+</button></div>
    <div class="bloco" style="margin-block-start:16px"><h3>Nomes</h3><p class="apoio">Se quiser. Ficam só neste aparelho.</p>
      ${Array.from({ length: n }, (_, i) => `<label class="nome-linha">${bola(i)}<span class="so-leitor">Nome da pessoa ${i + 1}</span><input class="entrada" data-nome="${i}" maxlength="40" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="${i === 0 ? "Você" : `Pessoa ${i + 1}`}" value="${esc(nomeDe(i))}"></label>`).join("")}</div>
    <p class="fine left">Os preços são de adulto. Criança e bebê podem ter outro valor: confira no site da companhia antes de pagar.</p>`);
}

/* o que vai na mala: três escolhas, com o menor preço de cada uma nos dias da viagem */
function renderMala() {
  const volta = ui.tar, dias = diasDe().filter((d) => dayOf(d, data));
  const l = Object.entries(MALAS).map(([k, [, nome, txt]]) => { ui.tar = k; const q = k ? dias.filter((d) => temMala(d, data)) : dias, p = q.length ? Math.min(...q.map((d) => precoDia(d, data)).filter(Boolean)) : null; return { k, nome, txt, p: isFinite(p) ? p : null }; });
  ui.tar = volta;
  pintarEm($("#mala-c"), `<div class="opcoes" role="group" aria-label="O que vai na mala">${l.map((o) => `<button type="button" class="opcao" data-tar="${o.k}" aria-pressed="${o.k === ui.tar}">${icon(o.k === "" ? "mochila" : o.k === "classic" ? "bag" : "volta")}<span class="opcao-t"><strong>${o.nome}</strong><small>${o.txt}</small></span>${o.p ? `<span class="opcao-p"><small>desde</small>${money(o.p)}</span>` : ""}${icon("certo")}</button>`).join("")}</div>
    <p class="fine left">${data.lugar ? "Para este lugar, os preços são sem mala grande. Ela é somada no site da companhia, antes de pagar." : `${l[1].p ? `Preço de ida para ${pessoas()}. ` : ""}Só a Gol mostra o preço com mala antes da compra, e só nos dias da viagem. Na LATAM, na Azul e nos outros dias, a mala grande é somada no site da companhia.`}</p>`);
}

/* ---------- 2. Preço por dia ---------- */
/* Os dias vêm em grupos: primeiro os da viagem, depois cada mês. "Mais barato" é sempre dentro do grupo que está na tela. */
function grupos() {
  const volta = naVolta(), todos = ordem(T()).filter((d) => !volta || d > ui.day), t = volta ? [] : diasPadrao().filter((d) => dayOf(d)), mes = {}, G = [];
  if (t.length) G.push({ id: "viagem", nome: "Sua viagem", dias: t });
  if (todos.length > t.length) todos.forEach((d) => (mes[d.slice(0, 7)] = mes[d.slice(0, 7)] || []).push(d));
  Object.entries(mes).forEach(([k, dias]) => { const m = MESL[+k.slice(5) - 1]; G.push({ id: k, nome: m[0].toUpperCase() + m.slice(1), dias }); });
  return G;
}
function renderDays() {
  const dia = diaT(), G = grupos(), g = G.find((x) => x.id === ui.grupo && x.dias.includes(dia)) || G.find((x) => x.dias.includes(dia)) || G[0], E = $("#days"), S = $("#grupos"), L = $("#leg"), dupla = iv(), volta = naVolta();
  L.hidden = !dupla;
  if (dupla) pintarEm(L, [["ida", "Ida", ui.day], ["volta", "Volta", ui.volta]].map(([k, nome, d]) => `<button type="button" data-leg="${k}" aria-pressed="${k === ui.leg}"${d ? "" : " disabled"}>${nome}${d ? `, ${curta(d)}` : ""}</button>`).join(""));
  $("#quando").hidden = !g; if (!g) return;
  ui.grupo = g.id;
  const V = T(), malas = ui.tar ? g.dias.filter((d) => temMala(d)) : [], conta = malas.length ? malas : g.dias;   // com mala, "mais barato" só entre os dias que têm o preço com mala
  const red = new Set(volta || data !== casa ? [] : alertas().ap.filter((a) => !a.duvida).map((a) => a.data)), ps = conta.map((d) => precoDia(d)).filter(Boolean), min = Math.min(...ps), varia = ps.some((p) => p > min), unico = varia ? melhorDia(g.dias) : null, iguais = varia ? conta.filter((d) => d !== unico && precoDia(d) === min) : [];
  const f = document.activeElement, foco = f && $("#quando").contains(f) ? (f.dataset.day ? `[data-day="${f.dataset.day}"]` : f.dataset.grupo ? `[data-grupo="${f.dataset.grupo}"]` : f.dataset.leg ? `[data-leg="${f.dataset.leg}"]` : "") : "";
  S.hidden = G.length < 2;
  pintarEm(S, G.map((x) => `<button type="button" data-grupo="${x.id}" aria-pressed="${x === g}">${x.nome}</button>`).join(""));
  pintarEm(E, g.dias.map((d) => {
    const t = dObj(d), p = precoDia(d), sem = malas.length > 0 && !malas.includes(d), alerta = red.has(d), menor = d === unico, bom = !sem && ((varia && p === min) || (!malas.length && g.id !== "viagem" && V.cor[d] === "g")), selo = alerta ? "Alerta" : menor ? "Mais barato" : sem ? "sem mala" : "";
    return `<button type="button" class="dia${bom ? " bom" : ""}${alerta ? " alerta" : menor ? " menor" : ""}" aria-pressed="${d === dia}" data-day="${d}" aria-label="${dLong(d)}, ${p ? money(p) : "sem preço"}${selo ? `, ${selo.toLowerCase()}` : ""}"><span class="dia-sem">${WD[t.getDay()].toLowerCase()}</span><span class="dia-num">${t.getDate()}</span><strong>${p ? money(p) : "—"}</strong><span class="dia-selo">${selo}</span></button>`;
  }).join(""));
  if (foco) $(`#quando ${foco}`)?.focus({ preventScroll: true });
  const mala = malas.length ? (ui.tar === "flex" ? ", com mala grande e remarcação" : ", com mala grande") : ui.tar ? ", sem mala grande: ela é somada no site" : "";
  $("#days-h").textContent = `${ps.length ? `Total ${estimado() ? "estimado " : ""}${volta ? "só da volta " : dupla ? "só da ida " : ""}para ${pessoas()}, ${data.lugar ? "com ou sem parada" : "voo direto"}${mala}.` : ""}${iguais.length ? ` ${iguais.length > 1 ? "Mesmo preço em" : "Mesmo preço no dia"} ${listaDias(iguais)}.` : ""}`;
  posDias();
}
/* leva a faixa até o dia escolhido, sempre com os dias inteiros; não mexe se a pessoa só rolou */
function posDias() {
  const E = $("#days"), w = E.clientWidth, b = $('[aria-pressed="true"]', E);
  if (!w || !b) return;
  const g = `${ui.leg}-${ui.grupo}|`, k = `${g}${diaT()}|${w}`;
  if (E._pos !== k) {
    const junto = E._pos?.startsWith(g) && E._pos.endsWith("|" + w), c = [...E.children], i = c.indexOf(b);
    E._pos = k;
    if (!junto || b.offsetLeft < E.scrollLeft - 4 || b.offsetLeft + b.offsetWidth > E.scrollLeft + w + 4) E.scrollTo({ left: c[Math.max(0, i - 1)].offsetLeft, behavior: junto ? smooth() : "auto" });
  }
  setas();
}
function setas() {
  const E = $("#days"), fim = E.scrollWidth - E.clientWidth;
  $("#setas").hidden = fim < 4;
  $("#setas .antes").disabled = E.scrollLeft < 4; $("#setas .depois").disabled = E.scrollLeft > fim - 4;
}
$("#days").addEventListener("scroll", setas, { passive: true });
if (window.ResizeObserver) new ResizeObserver(() => data && posDias()).observe($("#days"));

/* ---------- 3. Sugestões ---------- */
const vooDe = (id, x = dayOf(diaT())) => x?.voos.find((v) => v.id === id) || null;
/* Os melhores do dia, no máximo 3 e sem repetir voo: o que ganha em duas coisas aparece uma vez, com os dois nomes. */
function escolhas(x) {
  const l = voosDe(x), tar = tarDe(x); if (!l.length) return [];
  const L = [], tem = (v) => L.find((e) => e.v === v), total = (v) => valor(v, tar), por = (l, f) => l.slice().sort((a, b) => f(a) - f(b) || total(a) - total(b) || !!tem(a) - !!tem(b))[0];
  const poe = (v, t, junto = t, mala = false) => { const e = v && tem(v); if (e) { if (junto) e.t.push(junto); } else if (v && L.length < 3) L.push({ v, t: t ? [t] : [], mala }); };
  const dir = l.filter((v) => v.stops === 0), par = l.filter((v) => v.stops > 0), d = por(dir, total), u = por(par, total);
  poe(l.find((v) => escolhido(v)), ""); poe(l.find((v) => noAlerta(v, x)), "");
  if (u && (!d || total(u) < total(d) - 1)) { poe(u, "Mais barato"); poe(d, "Direto mais barato"); } else poe(d, "Mais barato");
  const m = tar ? null : por(dir.some((v) => v.total_malas) ? dir.filter((v) => v.total_malas) : par.filter((v) => v.total_malas), (v) => v.total_malas);
  if (m) poe(m, "Com mala grande", `Com mala grande: ${money(m.total_malas)}`, true);
  poe(por(l.filter((v) => v.dur_min), (v) => v.dur_min), "Mais rápido");
  while (L.length < 3) { const v = por(dir.filter((v) => !tem(v)), total) || por(par.filter((v) => !tem(v)), total); if (!v) break; poe(v, v.stops ? `Com ${paradas(v)}` : "Outro horário"); }
  return L;
}
/* no ida e volta, o voo que a pessoa escolheu nesta perna */
const escolhido = (v) => iv() && ui.esc[ui.leg] === chaveVoo(v);

/* ---------- 4. Lista de voos ---------- */
const noAero = (v) => !!data.lugar || !ui.aero || (v.dest === "SDU" ? "SDU" : "GIG") === ui.aero;
const nFiltros = () => [ui.direct, ui.per, ui.aero].filter(Boolean).length;
function visibleFlights() {
  const x = dayOf(diaT()), tar = tarDe(x), preco = (v) => valor(v, tar);
  if (!x) return [];
  let l = voosDe(x).filter(noAero);
  if (ui.direct) l = l.filter((v) => v.stops === 0);
  if (ui.per) l = l.filter((v) => v.periodo === ui.per);
  const key = { preco: (v) => v.stops * 1e7 + preco(v), valor: preco, saida: (v) => hm(v.dep), duracao: (v) => v.dur_min ?? 9999 }[ui.sort];
  return l.sort((a, b) => key(a) - key(b) || preco(a) - preco(b));
}
const escalas = (v) => (v.cod ? v.cod.split(/\s+/).filter((_, i) => i % 2) : v.via && !/\d/.test(v.via) ? [v.via] : []);
const paradaTxt = (v) => paradas(v) + (v.stops && escalas(v).length ? " em " + esc(escalas(v).join(" e ")) : "");
/* a queda ou alta é do menor preço do dia: aparece junto do voo que mudou, não de outro */
const mudou = (v, x) => (!tarDe(x) && x.menor != null && Math.abs(v.total - x.menor) < 2 ? varTag(x.variacao) : "");
const noAlerta = (v, x) => data === casa && !naVolta() && alertas().ap.some((a) => !a.duvida && a.data === x.data && a.id === v.id);
/* cartão curto: horário, companhia, direto ou com parada, e o total. O resto abre no toque. */
function cartao(v, x, e) {
  const mala = !!e?.mala, p = mala ? v.total_malas : valor(v, tarDe(x)), t = e ? e.t : (escolhas(x).find((y) => y.v === v)?.t || []).filter((y) => /barato|rápido/.test(y));
  const selos = (escolhido(v) ? `<span class="meu">${icon("certo")}Escolhido</span>` : "") + (noAlerta(v, x) ? `<span class="alerta">Alerta vermelho</span>` : "") + t.map((y) => `<span class="${/barato/.test(y) ? "bom" : ""}">${y}</span>`).join("");
  return `<article class="voo superficie" data-voo="${esc(v.id)}">
    ${selos ? `<div class="voo-selos">${selos}</div>` : ""}
    <span class="hora">${esc(v.dep)} → ${arrTxt(v.arr)}</span><strong class="total">${money(p)}</strong>${icon("chev")}
    <span class="voo-info"><b>${esc(v.cia)}</b>, ${paradaTxt(v)}${v.dur ? ", " + esc(durTxt(v)) : ""}</span>
    <button type="button" class="voo-abrir" data-open="${esc(v.id)}"${mala ? " data-mala" : ""} aria-label="${esc(v.cia)} ${esc(v.dep)}, ${paradaTxt(v)}, ${money(p)}${mala ? " com mala grande" : ""}: ver detalhes e comprar"></button></article>`;
}
/* dia do calendário sem horários lidos: há o preço, os horários estão no site de cada companhia */
/* o pedido dos horários está a caminho? (não saiu, a busca parou ou já passou da hora: melhor mandar para o Google) */
const vemHorario = (d) => { const c = data.lugar, l = Object.entries(pedidos()).filter(([k]) => k.startsWith(c + "|") && k.includes(d)).map((x) => x[1]); return !semEnvio.has(c) && !velho(casa) && (!l.length || Date.now() - Math.max(...l) < 12e5); };
function soPreco(x) {
  if (data.lugar) return `<div class="superficie vazio" style="padding-block:28px">${icon("clock")}<h2>${money(x.p)} para ${pessoas()}</h2><p class="apoio">Menor preço do dia, com ou sem parada, visto ${vistoEm(x.em)}. ${vemHorario(x.data) ? "Os horários chegam aqui em 5 a 15 minutos." : "Veja os horários no Google."}</p><a class="botao" href="${esc(gfLink(x.data))}" target="_blank" rel="noopener">Ver os voos no Google</a></div>`;
  return `<div class="superficie vazio" style="padding-block:28px">${icon("clock")}<h2>${money(x.p)} para ${pessoas()}</h2><p class="apoio">Voo direto, preço visto ${vistoEm(x.em)}. Veja os horários no site da companhia.</p>
    <div class="lojas">${Object.values(LOJA).map((l) => `<a class="botao" href="${esc(l[1](x.data))}" target="_blank" rel="noopener"${elo({ loja: l, gf: x.link_gf })}>${l[0]}</a>`).join("")}</div><a class="link" href="${esc(x.link_gf)}" target="_blank" rel="noopener">Ver no Google</a>${iv() ? "" : avDia(x.data)}</div>`;
}
function renderFlights() {
  const x = dayOf(diaT()), todos = voosDe(x), seco = !!x?.fora && !x.voos.length, nf = nFiltros(), E = escolhas(x), sobra = !!x && todos.length > E.length;
  const curto = !ui.all && !nf, l = curto ? E.map((e) => e.v) : visibleFlights(), dia = x ? dShort(x.data).toLowerCase() : "", qual = !iv() ? "" : naVolta() ? "Volta: " : "Ida: ", M = (t) => (qual ? t[0].toLowerCase() + t.slice(1) : t);
  $("#sec-list").hidden = !x && !!data.lugar; $("#f-rio").hidden = !!data.lugar;
  $("#count").textContent = !x ? "" : seco || !x.voos.length ? qual + (qual ? dia : dShort(x.data)) : qual + (curto && sobra ? M(`Melhores voos de ${dia}`) : `${l.length} ${l.length === 1 ? "voo" : "voos"} em ${dia}`);
  /* filtros e ordem só fazem sentido com a lista inteira aberta */
  ["#b-filtros", "#b-direto", ".ferramentas .seletor"].forEach((s) => ($(s).hidden = seco || curto || !(sobra || nf)));
  $("#f-direct").checked = ui.direct; $("#b-direto").setAttribute("aria-pressed", ui.direct);
  $("#f-n").hidden = !nf; $("#f-n").textContent = nf; $("#ordem").value = ui.sort;
  ["per", "aero"].forEach((k) => $$(`[data-${k}]`).forEach((b) => b.setAttribute("aria-pressed", b.dataset[k] === ui[k])));
  $("#f-ver").textContent = l.length ? `Ver ${l.length} ${l.length === 1 ? "voo" : "voos"}` : "Nenhum voo"; $("#clear").disabled = !nf;
  $("#flights").classList.toggle("tres", curto);
  pintarEm($("#flights"), !x ? `<div class="vazio superficie"><h2>Escolha uma data</h2></div>` : seco ? soPreco(x)
    : l.length ? (curto ? E.map((e) => cartao(e.v, x, e)) : l.map((v) => cartao(v, x))).join("") + (nf || !sobra ? "" : `<button type="button" class="botao mais-voos" id="${curto ? "all" : "menos"}">${curto ? `Ver todos os ${todos.length} voos` : "Ver só os melhores"}</button>`)
    : `<div class="vazio superficie"><h2>${nf ? "Nenhum voo com esses filtros" : "Nenhum voo nesse dia"}</h2>${nf ? `<button type="button" class="botao" data-limpar>Mostrar todos</button>` : ""}</div>`);
  const mala = tarDe(x) ? " e mala grande. LATAM e Azul não aparecem aqui: a mala delas é somada no site" : ui.tar ? ". A mala grande é somada no site da companhia" : "";
  $("#foot").textContent = x && !seco && l.length ? `Total ${estimado() ? "estimado " : ""}para ${pessoas()}, com taxas${mala}${x.fora ? `. Preços vistos ${vistoEm(x.em)}` : ""}. Toque no voo para ${iv() ? "escolher" : "ver os detalhes"}.` : "";
}

/* ---------- 5. Detalhe do voo ---------- */
function golBlock(v, tar) {
  if (!v.gol) return "";
  const t = v.gol;
  const cell = (n, p, d, hl) => `<div class="fare${hl ? " hl" : ""}"><span>${n}</span><b>${money(p)}</b><small>${d}</small></div>`;
  return `<section><h3>Opções na Gol, para ${pessoas()}</h3><div class="fares">
    ${cell("Básica", t.light, "mala de mão", tar === "")}
    ${cell("Com mala", t.classic, "+ mala grande e assento", tar === "classic")}
    ${t.flex ? cell("Flexível", t.flex, "remarca e reembolsa", tar === "flex") : ""}</div></section>`;
}
const avDia = (d) => { const on = ligado() && diasAviso().includes(d); return `<button type="button" class="link${on ? " on" : ""}" id="av-dia" data-av-dia="${d}">${icon(on ? "check" : "bell")}<span>${on ? "Aviso ligado" : "Avisar deste dia"}</span></button>`; };
const DVOO = $("#voo");
function renderVoo() {
  const x = dayOf(diaT()), v = x && vooDe(ui.open, x), t = T(), volta = naVolta(), dupla = iv(), rio = data.lugar ? v?.dest || (volta ? t.de[0] : t.para[0]) : v?.dest === "SDU" ? "Santos Dumont" : "Galeão";
  if (!v) { pintarEm($("#voo-c"), ""); if (aberto(DVOO)) fecharDlg(DVOO); return; }
  $("#voo-h").textContent = dupla ? (volta ? "Voo de volta" : "Voo de ida") : "Como comprar";
  /* quem tocou no cartão "Com mala grande" vê aqui o mesmo preço que tocou */
  const tar0 = tarDe(x), mala = !tar0 && ui.mala && !!v.total_malas, tar = mala ? "classic" : tar0, n = npax(), bse = data.adultos || n, base1 = valor(v, tar0), p = mala ? v.total_malas : base1;
  const onde = compra(v, x, t, n), { loja, gf, link: buy } = onde;
  const comprar = buy ? `<a class="${dupla ? "link" : "botao principal"}" id="comprar" href="${esc(buy)}" target="_blank" rel="noopener"${elo(onde)}>${loja ? `Comprar ${dupla ? "só este voo " : ""}na ${loja[0]}` : "Ver e comprar"}${icon("ext")}</a>` : "";
  const nota = v.avaliacao === "baixo" ? "O Google considera este preço baixo." : v.avaliacao === "alto" ? "O Google considera este preço alto." : "";
  const dado = (ic, txt) => `<p class="linha-dado">${icon(ic)}<span>${txt}</span></p>`;
  const separado = n > 1 ? `<section><h3>Comprar juntos ou separado?</h3><p class="apoio">Às vezes sobram poucos lugares no preço menor, e comprar em partes sai mais barato. Vale a pena se 1 pessoa custar menos de <b>${money(Math.round(base1 / n))}</b>.</p>
      <div class="separado">${[1, 2].filter((q) => q < n).map((q) => `<a class="chip" href="${esc(loja ? loja[1](x.data, t, q, v.dest) : (v.cod && vooLink(v, x.data, t, q)) || gfLink(x.data, t, q, v.stops === 0))}" target="_blank" rel="noopener">Preço para ${q}${icon("ext")}</a>`).join("")}</div></section>` : "";
  pintarEm($("#voo-c"), `<section>
      <p class="apoio">${esc(dLong(x.data))}</p>
      <div class="trajeto"><div><b class="hora">${esc(v.dep)}</b><small>${esc(t.rota.de_nome)}${volta ? `<br>${rio}` : ""}</small></div>
        <div class="meio"><span>${esc(durTxt(v))}</span><i class="${v.stops ? "p1" : ""}"></i><span>${paradaTxt(v)}</span></div>
        <div><b class="hora">${arrTxt(v.arr)}</b><small>${volta ? esc(t.rota.para_nome) : `${esc(cidade(t.rota.para_nome))}<br>${rio}`}</small></div></div>
      <div class="total-bloco">${capsula(n)}<strong class="total">${money(p)}</strong>
        <p class="apoio">${n > 1 ? `${money(Math.round(p / n))} por pessoa, ` : ""}com taxas${tar ? (tar === "classic" ? " e mala grande" : ", mala grande e remarcação") : ""}</p>${!mala && mudou(v, x) ? `<p>${mudou(v, x)}</p>` : ""}
        ${n !== bse ? `<p class="apoio">Estimado para ${pessoas()}. Confira o total no site antes de pagar.</p>` : ""}</div>
      <div class="acoes">${dupla ? comprar : data.lugar ? "" : avDia(x.data)}<button type="button" class="link" id="mandar">${icon("share")}<span>Compartilhar</span></button></div>
    </section>
    <section><h3>Antes de comprar</h3>
      ${dado("plane", `<b>${esc(v.cia)}</b>. ${x.fora ? `Preço visto ${vistoEm(x.em)}.` : v.vendedor ? "Preço da própria companhia." : `Confirme o preço no site ${loja ? "da " + loja[0] : "da companhia"} antes de pagar.`}${nota ? " " + nota : ""}`)}
      ${dado("bag", tar ? (tar === "classic" ? "Já com mala grande e escolha de assento." : "Com mala grande, e dá para remarcar ou pedir reembolso.") : v.total_malas ? `Mochila e mala de mão incluídas. Com mala grande: <b>${money(v.total_malas)}</b>.` : data.lugar ? "Antes de pagar, veja no site o que a passagem inclui. Mala grande costuma ser à parte." : "Mochila e mala de mão incluídas. Mala grande é paga à parte, no site da companhia.")}
      ${dado("ext", loja ? `Você paga no site da ${loja[0]}, nunca aqui. Se ele não abrir, <a class="link" href="${esc(gf)}" target="_blank" rel="noopener">veja este voo no Google</a>.` : "O botão abre este voo no Google. Lá, compre no site da própria companhia.")}
    </section>${golBlock(v, tar)}${separado}`);
  pintarEm($("#voo-pe"), `<div class="quanto"><strong class="total">${money(p)}</strong>${n > 1 ? `para ${pessoas(n)}` : "com taxas"}</div>${!dupla ? comprar : `<button type="button" class="botao principal" id="escolher">${escolhido(v) ? "Escolhido" : `Escolher esta ${volta ? "volta" : "ida"}`}</button>`}`);
  ui.zap = `${t.rota.de_nome} → ${t.rota.para_nome}, ${dLong(x.data).toLowerCase()}\n${money(p)} para ${pessoas(n)}${n > 1 ? ` (${money(Math.round(p / n))} cada)` : ""}\n${v.cia} ${v.dep}, ${paradas(v)}${mala ? ", com mala grande" : ""}${buy ? `\nVer e comprar: ${buy}` : ""}`;
}
function abrirVoo(id, mala = false) {
  ui.open = id; ui.mala = mala; renderVoo();
  $("#voo .painel-corpo").scrollTop = 0; abrirDlg(DVOO); DVOO.focus({ preventScroll: true });
}
DVOO.addEventListener("close", () => { ui.open = null; ui.mala = false; });

/* ---------- Movimento ---------- */
const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
const surgir = () => { if (calmo()) return; $$("#flights .voo").slice(0, 6).forEach((c, i) => c.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: i * 35, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" })); };

/* o total "corre" até o valor novo quando a pessoa muda dia, mala ou quantidade de gente */
function contar() {
  const el = $("#melhor .total"); if (!el) return;
  const fim = +el.textContent.replace(/\D/g, ""), ini = contar.v, certo = el.textContent; contar.v = fim;
  if (!ini || !fim || ini === fim || calmo()) return;
  const t0 = performance.now(), anda = (t) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (t - t0) / 480), e = 1 - (1 - k) ** 3;
    el.textContent = k < 1 ? money(Math.round(ini + (fim - ini) * e)) : certo;
    if (k < 1) requestAnimationFrame(anda); else el.removeAttribute("aria-hidden");
  };
  el.setAttribute("aria-hidden", "true"); requestAnimationFrame(anda);
}
const balancar = () => { if (calmo()) return; const b = $("#bell"); b.classList.remove("toca"); void b.offsetWidth; b.classList.add("toca"); };
/* a pílula dos botões lado a lado desliza até a escolha */
const deslizar = (s) => {
  const b = s.querySelector('[aria-pressed="true"]'); if (!b || !b.offsetWidth) { if (!b) s.classList.remove("movel"); return; }
  s.style.setProperty("--x", b.offsetLeft + "px"); s.style.setProperty("--w", b.offsetWidth + "px");
  if (!s.classList.contains("movel")) requestAnimationFrame(() => s.classList.add("movel"));
};
if (window.ResizeObserver && window.MutationObserver) {
  const R = new ResizeObserver((l) => l.forEach((e) => deslizar(e.target))), M = new MutationObserver((l) => new Set(l.map((m) => m.target.closest?.(".segmento"))).forEach((s) => s && deslizar(s)));
  $$(".segmento").forEach((s) => { R.observe(s); M.observe(s, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed"] }); });
}

/* ---------- Som do alerta ----------
   Um sino de aeroporto feito na hora, sem baixar arquivo. Os navegadores só deixam tocar depois do primeiro toque na tela. */
const SOM = "passagens.som", comSino = () => LS.getItem(SOM) !== "0";
let som = null, tocou = 0, dorme = 0;
function acordarSom() {
  try { som = som || new (window.AudioContext || window.webkitAudioContext)(); if (som.state !== "running") som.resume()?.catch?.(() => {}); } catch { return; }
  clearTimeout(dorme); dorme = setTimeout(() => { if (som.state === "running") som.suspend()?.catch?.(() => {}); }, 6000);   // parado não gasta bateria
}
["pointerup", "keydown"].forEach((e) => addEventListener(e, acordarSom, { once: true, capture: true }));
async function tocar(teste = false) {
  if (!teste && (!comSino() || !som || Date.now() - tocou < 20000)) return false;
  try {
    acordarSom(); if (!som) return false;
    if (som.state !== "running") await ate(som.resume(), 1500);
    if (som.state !== "running") return false;
    tocou = Date.now();
    const t0 = som.currentTime + .04, vol = som.createGain(), freio = som.createDynamicsCompressor(); vol.gain.value = .55; vol.connect(freio); freio.connect(som.destination);
    const nota = (f, t) => [[1, .5], [2, .16], [3, .06]].forEach(([m, g]) => {
      const o = som.createOscillator(), a = som.createGain(), d = 1.15 / m; o.frequency.value = f * m;
      a.gain.setValueAtTime(.0001, t); a.gain.exponentialRampToValueAtTime(g, t + .012); a.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(a); a.connect(vol); o.start(t); o.stop(t + d + .05);
    });
    (teste ? [0] : [0, 1.35]).forEach((k) => [659.3, 830.6, 987.8, 1318.5].forEach((f, i) => nota(f, t0 + k + i * .17)));
    return true;
  } catch { return false; }
}

/* muda a quantidade de pessoas: todos os totais da tela acompanham na hora */
function mudarPax(k) {
  const p = perfil(); if (!p) return;
  const pax = Math.min(9, Math.max(1, p.pax + k)); if (pax === p.pax) return;
  LS.setItem(PERFIL, JSON.stringify({ ...p, pax }));
  load(raw); render(); renderQuem();
  ($(`#quem [data-pax="${k}"]:not(:disabled)`) || $("#quem [data-pax]:not(:disabled)"))?.focus({ preventScroll: true });
}
$("#quem").addEventListener("input", (e) => {
  const i = e.target.dataset.nome, p = perfil(); if (i == null || !p) return;
  const nome = e.target.value.trim().replace(/\s+/g, " ");
  if (+i === 0) { if (!nome) return; p.nome = nome; } else { p.nomes = p.nomes || []; p.nomes[+i] = nome; }
  LS.setItem(PERFIL, JSON.stringify(p));
  e.target.previousElementSibling.previousElementSibling.textContent = [...nome][0]?.toUpperCase() || +i + 1;
  renderBusca();
});
$("#quem").addEventListener("close", () => { $("#quem-c")._h = null; if (data) renderVoo(); });
async function mandarVoo(texto = ui.zap) {
  if (navigator.share) { try { await navigator.share({ text: texto }); } catch {} return; }
  open("https://wa.me/?text=" + encodeURIComponent(texto), "_blank", "noopener");
}

/* ---------- Render: gráfico ---------- */
/* o gráfico só existe para os dias acompanhados */
const diaGraf = () => [ui.graf_dia, data === casa && ui.day, melhorDia(diasPadrao(casa), casa)].find((d) => d && (casa.dias || []).some((x) => x.data === d)) || null;
function renderChart() {
  if ($("#graf").hidden || !aberto($("#notif"))) return;
  const k = ui.chart, dia = diaGraf();
  $$("[data-chart]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.chart === k));
  const h = (casa.historico || []).map((p) => ({ ...p, t: parseTs(p.em) })).filter((p) => p.t && typeof p[k] === "number");
  const datas = (casa.dias || []).map((x) => x.data);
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
  [...datas.filter((d) => d !== dia), ...datas.filter((d) => d === dia)].forEach((dt) => {
    const pts = h.filter((p) => p.data === dt).sort((a, b) => a.t - b.t);
    if (!pts.length) return;
    const sel = dt === dia, c = css(sel ? "--p-link" : "--p-barra");
    s += `<polyline fill="none" stroke="${c}" stroke-width="${sel ? 3 : 1.4}" opacity="${sel ? 1 : .6}" stroke-linecap="round" stroke-linejoin="round" points="${pts.map((p) => `${X(+p.t).toFixed(1)},${Y(p[k]).toFixed(1)}`).join(" ")}"/>`;
    const last = pts[pts.length - 1];
    linhas.push({ dt, c, sel, pts: pts.map((p) => [+p.t, p[k]]) });
    if (sel) s += `<circle cx="${X(+last.t)}" cy="${Y(last[k])}" r="5" fill="${c}"/>`;
  });
  $("#chart").innerHTML = s + `<g id="mira" hidden></g></svg>`;
  ui.graf = { W, H, P, t0, t1, X, Y, linhas, fmt }; mirar(null);
  $("#legend").innerHTML = datas.map((dt) => `<button type="button" class="lg${dt === dia ? " on" : ""}" data-graf="${dt}" aria-pressed="${dt === dia}">${ddmm(dt)}</button>`).join("");
}

/* Passar o dedo (ou o mouse) no gráfico mostra o preço daquele momento */
function mirar(cx) {
  const g = ui.graf, tip = $("#tip"), m = $("#mira"); if (!g) return;
  if (cx == null) { m?.setAttribute("hidden", ""); tip.textContent = `Voo de ${ddmm(diaGraf())} em azul. Passe o dedo para ver o preço em cada momento.`; return; }
  const r = $("#chart svg").getBoundingClientRect(), x = Math.min(g.W - g.P.r, Math.max(g.P.l, ((cx - r.left) / r.width) * g.W));
  const t = g.t0 + ((x - g.P.l) / (g.W - g.P.l - g.P.r)) * (g.t1 - g.t0);
  const at = g.linhas.filter((l) => l.sel).map((l) => { let q = l.pts[0]; for (const y of l.pts) { if (y[0] > t) break; q = y; } return { ...l, v: q[1] }; });
  m.removeAttribute("hidden");
  m.innerHTML = `<line x1="${x}" x2="${x}" y1="${g.P.t}" y2="${g.H - g.P.b}" stroke="${css("--label2")}" stroke-width="1"/>` + at.map((l) => `<circle cx="${x}" cy="${g.Y(l.v)}" r="${l.sel ? 6 : 4}" fill="${l.c}" stroke="${css("--card")}" stroke-width="2"/>`).join("");
  tip.innerHTML = at.map((l) => `Em <b>${g.fmt(t)}</b>, o voo de ${ddmm(l.dt)} custava <b>${money(l.v)}</b>`).join("");
}
["pointerdown", "pointermove"].forEach((e) => $("#chart").addEventListener(e, (ev) => mirar(ev.clientX)));
$("#chart").addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") mirar(null); });

/* ---------- Render: topo ---------- */
function renderMeta() {
  const t = parseTs(data.atualizado_em), parou = velho() || velho(casa), diz = parou && !semRede && !primeira;   // sem internet no aparelho não dá para saber se a busca parou
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000));
  $("#updated").textContent = !t ? (!data.lugar ? "" : parou ? "Buscas paradas" : data.vazio ? "Sem voos agora" : "Buscando os preços…") : min < 1 ? "Atualizado agora" : min < 60 ? `Atualizado há ${min} min` : min < 1440 ? `Atualizado há ${Math.floor(min / 60)} h ${min % 60} min` : `Atualizado há ${Math.floor(min / 1440)} dia(s)`;
  if (diz) $("#stale").textContent = `As buscas pararam. Os preços são de ${vistoEm((t ? data : casa).atualizado_em)} e podem ter mudado.`;
  $("#stale").hidden = !diz; $("#app .status").classList.toggle("parou", parou);
  if (parou !== renderAlerts.parou || esperaLugar()) renderAlerts();
}

/* ---------- Troca de viagem ---------- */
/* ---------- Para onde: qualquer lugar do mundo ----------
   A lista de cidades com aeroporto vem de lugares.json, só quando a pessoa abre a folha. */
const limpo = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const pais = (() => { try { const n = new Intl.DisplayNames("pt-BR", { type: "region" }); return (c) => n.of(c) || c; } catch { return (c) => c; } })();
const SUGERE = ["GRU", "FOR", "SSA", "LIS", "EZE", "MIA", "CDG", "SCL"];
/* outros nomes de país (2 letras) e regiões inteiras */
const REGIAO = { US: "eua|usa|america", GB: "inglaterra|gales|gra bretanha|uk", NL: "holanda", AE: "emirados", CZ: "tchequia|republica tcheca", KR: "coreia", TR: "turquia", ZA: "africa do sul",
  europa: "PT ES FR IT GB IE NL BE DE AT CH CZ PL HU GR HR DK SE NO FI IS TR RO BG MT", caribe: "DO CU AW CW JM BS BB PR LC AG TT KY SX TC", "america do sul": "AR CL UY PY BO PE CO EC VE GY SR GF", "america do norte": "US CA MX", "america central": "PA CR GT SV HN NI BZ", asia: "JP CN KR TH SG ID IN VN MY PH HK TW AE QA IL MV LK", africa: "ZA EG MA KE TZ NG SN CV AO MZ ET MU SC", oceania: "AU NZ FJ PF" };
let mundo = null, abrindo = null;
function carregarMundo() {
  if (mundo) return Promise.resolve();
  return (abrindo = abrindo || pedir("lugares.json?v=33").then(({ r, corpo }) => {
    if (!r.ok) throw new Error(r.status);
    mundo = JSON.parse(corpo).map(([n, p, la, lo, a, , ap = ""]) => {
      const pa = pais(p), ps = [limpo(pa), ...(REGIAO[p] || "").split("|"), ...Object.keys(REGIAO).filter((r) => r[2] && REGIAO[r].includes(p))], as = ap.split("|").map(limpo);
      return { n, p, la, lo, a: a.split(" "), pais: pa, ps, as, k: " " + limpo(n), ka: " " + [...as, a.toLowerCase(), ...ps].join(" ") };
    }).filter((m) => !m.a.includes("JPA"));
  }).catch(() => {}).finally(() => { abrindo = null; if (data) renderTrips(); }));
}
/* cidade, país, região, estado, aeroporto ou apelido, com ou sem acento; lugares.json já vem com os mais procurados primeiro */
function achar(q) {
  const w = limpo(q), s = " " + w, partes = w.split(" ");
  const nota = (m) => (m.ps.includes(w) || m.a.includes(w.toUpperCase()) ? 0 : m.k === s || m.as.includes(w) ? 1 : m.k.startsWith(s) ? 2 : m.k.includes(s) ? 3 : m.ka.includes(s) ? 4 : partes.length > 1 && partes.every((x) => (m.k + m.ka).includes(" " + x)) ? 5 : 9);
  return (mundo || []).map((m, i) => [nota(m), i, m]).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 40).map((x) => x[2]);
}
function renderTrips() {
  const q = $("#onde-q").value, s = limpo(q), E = $("#trips"), n = npax();
  const linha = (c, nome, sub, cods, on) => `<button type="button" class="cidade" aria-pressed="${on}" data-lugar="${esc(c)}"><span class="cidade-texto"><strong>${esc(nome)}</strong><span class="apoio">${esc(sub)}</span></span><span class="codigos">${esc(cods)}</span>${icon("certo")}</button>`;
  $("#onde-rio").hidden = !!s || !!data.lugar;
  if (s) {
    const l = achar(q);
    pintarEm(E, l.length ? l.map((m) => linha(m.a[0], m.n, m.pais, m.a.slice(0, 2).join(", "), m.a[0] === (data.lugar || casa.para[0]))).join("") : `<p class="nada">${mundo ? /^(jpa|joao pessoa|paraiba)/.test(s) ? "João Pessoa é de onde vocês saem. Escolha o destino." : "Nenhum aeroporto com esse nome. Tente a cidade grande mais perto." : abrindo ? "Abrindo a lista de lugares…" : "Não consegui abrir a lista. Confira a internet e tente de novo."}</p>`);
    return;
  }
  const preco = (t) => { const p = Object.values(t.calendario?.dias || {}).map((d) => d.p).filter(Boolean); return p.length ? `desde ${money(Math.round(Math.min(...p) * n / base(t)))}` : t.vazio ? "sem voos agora" : "buscando os preços"; };
  const L = lista().filter((t) => t.lugar), S = SUGERE.map((c) => mundo?.find((m) => m.a.includes(c))).filter((m) => m && !L.some((t) => t.lugar === m.a[0]));
  pintarEm(E, linha(casa.para[0], casa.rota.para_nome, "Preço acompanhado o dia todo, com alerta", casa.para.join(", "), data === casa)
    + (L.length ? `<h3>Lugares que vocês pesquisam</h3>${L.map((t) => linha(t.lugar, t.rota.para_nome, `${pais(t.rota.pais)}, ${preco(t)}`, t.lugar, t.id === data.id)).join("")}` : "")
    + (S.length ? `<h3>Sugestões</h3><div class="chips">${S.map((m) => `<button type="button" class="chip" data-lugar="${m.a[0]}">${esc(m.n)}</button>`).join("")}</div>` : ""));
}
function abrirOnde() {
  $("#onde-q").value = ""; carregarMundo(); renderTrips(); $("#onde .painel-corpo").scrollTop = 0; abrirDlg($("#onde"));
  if (matchMedia("(pointer: fine)").matches) $("#onde-q").focus();
}
$("#onde-q").addEventListener("input", () => { if (!mundo) carregarMundo(); renderTrips(); $("#onde .painel-corpo").scrollTop = 0; });
$("#onde-q").addEventListener("keydown", (e) => { if (e.key === "Enter" && limpo(e.target.value)) { e.preventDefault(); $("#trips .cidade")?.click(); } });
function escolherLugar(c) {
  const rio = casa.para.includes(c);
  if (!rio) {
    const m = mundo?.find((x) => x.a[0] === c), t = (raw.lugares || []).find((x) => x.lugar === c), eu = meusLugares();
    const novo = m ? { c, n: m.n, p: m.p, a: m.a.slice(0, 3), la: m.la, lo: m.lo } : eu.find((x) => x.c === c) || (t && { c, n: t.rota.para_nome, p: t.rota.pais, a: t.para }); if (!novo) return;
    LS.setItem(LUG, JSON.stringify([novo, ...eu.filter((x) => x.c !== c)].slice(0, 5)));
  }
  fecharDlg($("#onde")); setTrip(rio ? casa.id : "x-" + c); scrollTo({ top: 0 });
}
/* Pedido para a busca: vai lacrado, como a inscrição dos avisos. O mesmo pedido sai no máximo 1 vez a cada 30 min. */
const PEDI = "passagens.pedidos", semEnvio = new Set();
const pedidos = () => { try { return JSON.parse(LS.getItem(PEDI)) || {}; } catch { return {}; } };
async function pedirLugar(c, ida = "", volta = "", ja = false) {
  const k = `${c}|${ida}|${volta}`;
  if (pedirLugar.vai === k || (!ja && Date.now() - (pedidos()[k] || 0) < 18e5)) return !semEnvio.has(c);
  pedirLugar.vai = k;
  try {
    await mandar({ rota: c, ...(ida && { ida }), ...(volta && { volta }) }); semEnvio.delete(c);
    LS.setItem(PEDI, JSON.stringify({ ...Object.fromEntries(Object.entries(pedidos()).filter(([, t]) => Date.now() - t < 864e5)), [k]: Date.now() })); return true;
  } catch { semEnvio.add(c); return false; } finally { pedirLugar.vai = ""; }
}
const seco = (d, t) => (d && t && dayOf(d, t) && !dayOf(d, t).voos.length ? d : "");   // dia com preço, mas ainda sem os horários
const esperaLugar = () => !!data?.lugar && !ordem(data).length && !data.vazio;
const esperando = () => esperaLugar() || (!!data?.lugar && Object.entries(pedidos()).some(([k, t]) => { const [c, i, v] = k.split("|"); return c === data.lugar && Date.now() - t < 12e5 && !!(seco(i, data) || seco(v, data.v)); }));
/* pede o que falta na tela: o lugar novo inteiro ou os horários do dia escolhido. Também renova o lugar em uso, para ele não sair da fila. */
function pedirFalta() {
  clearTimeout(pedirFalta.t); if (!data?.lugar) return;
  pedirFalta.t = setTimeout(async () => {
    const c = data?.lugar; if (!c || !started) return;
    const cheio = ordem(data).length, i = cheio ? seco(ui.day, data) : "", v = cheio && iv() ? seco(ui.volta, data.v) : "";
    if (cheio && !i && !v && Date.now() - (pedidos()[`${c}||`] || 0) < 432e5) return;
    const antes = semEnvio.has(c), ok = await pedirLugar(c, i, v);
    if (antes === ok && data?.lugar === c) renderAlerts();
  }, ordem(data).length ? 1200 : 50);
}

/* ---------- Ciclo ---------- */
/* o que veio no endereço: ?dia= (só ida), ?dia=&volta= (ida e volta) ou ?tipo= (atalho do ícone). Abre assim que houver preços. */
const naUrl = (k, re) => { const v = new URLSearchParams(location.search).get(k); return v && re.test(v) ? v : null; };
let pedido = { dia: naUrl("dia", /^\d{4}-\d\d-\d\d$/), volta: naUrl("volta", /^\d{4}-\d\d-\d\d$/), tipo: naUrl("tipo", /^(iv|ida)$/) };
if (pedido.dia || pedido.tipo) history.replaceState(history.state, "", location.pathname); else pedido = null;
function atender({ dia, volta, tipo }) {
  if (tipo) { LS.setItem(TIPO, tipo); ui.leg = "ida"; }
  if (dia && volta && irPar(dia, volta)) return;
  if (dia && dayOf(dia, data)) { LS.setItem(TIPO, "ida"); ui.leg = "ida"; ui.open = null; ui.day = dia; }
}
function irDia(p) {
  if (!data || $("#app").hidden) { pedido = p; return; }
  $$("dialog").filter((x) => aberto(x) && x !== DV).reverse().forEach(fecharDlg); if (p.dia && !p.aqui) irCasa(); atender(p); render(); globoRota(); scrollTo({ top: 0 });
}
function render() {
  if (pedido) { if (pedido.dia) irCasa(); atender(pedido); pedido = null; }
  if (!ui.day && iv()) {   // abre no alerta de ida e volta, ou no último par que a pessoa escolheu
    const A = alertaIv(); let s = null; try { s = JSON.parse(LS.getItem(PAR)); } catch {}
    if (A && data === casa) irPar(A.ida, A.volta);
    else if (s && (s.t || casa.id) === data.id && dayOf(s.ida, data)) { ui.day = s.ida; ui.volta = s.volta; ui.esc = { ida: s.vi, volta: s.vv }; }
    else if (data.lugar) { const m = menorPar(Object.keys(data.precos), Object.keys(data.v.precos), data, 5); if (m) { ui.day = m.ida; ui.volta = m.volta; } }
  }
  if (!ui.day || !dayOf(ui.day, data)) ui.day = [data === casa && alertas().b?.data, data.rota?.preferida, melhorDia(diasDe(), data), data.dias?.[0]?.data, ordem(data)[0]].find((d) => d && dayOf(d, data)) || null;
  ajustarPar();
  renderTrips(); renderMeta(); renderBusca(); renderAlerts(); renderDays(); renderFlights(); renderVoo(); renderChart(); pedirFalta();
  if (cenaPara !== (data.lugar || "GIG")) globoRota();
}
function setDay(d) {
  if (!d || !dayOf(d)) return;
  const outro = d !== diaT();
  if (naVolta()) ui.volta = d; else ui.day = d;
  if (outro) { ui.esc[ui.leg] = null; ui.meuDia = true; }
  ajustarPar();
  ui.open = ui.graf_dia = null; ui.mala = false; ui.all = false;
  renderBusca(); if (iv()) renderAlerts(); renderDays(); renderFlights(); renderVoo(); renderChart();
  pedirFalta(); if (outro) surgir();
}
/* Busca os preços novos. Só pede quando vale a pena: app na tela e dados com mais de 4 min e meio. */
const PACOTE = "passagens.dados";
let pedindo = null, semRede = false, primeira = true;
function refresh(ja = false) {
  if (!started) return;   // só busca depois do login e do cadastro
  if (pedindo) return pedindo;
  if (!ja && raw && !semRede && (document.hidden || (!esperando() && Date.now() - (parseTs(raw.gerado_em) || 0) < 27e4))) { if (data) renderMeta(); return; }
  pedindo = baixar().finally(() => { pedindo = null; });
  return pedindo;
}
async function baixar() {
  try {
    const next = await fetchData(), changed = !raw || next.gerado_em !== raw.gerado_em, vazio = !raw, estreia = primeira;
    semRede = primeira = false; $("#error").hidden = true;
    const falta = esperaLugar() && data.id; load(next);
    if (changed) { LS.setItem(PACOTE, JSON.stringify(next)); render(); if (!$("#app").hidden) notifyNew(estreia); if (falta && falta === data?.id && ordem(data).length && $("#toast").hidden) recado("Preços prontos", `João Pessoa para ${data.rota.para_nome}`); } else renderMeta();
    if (vazio) pronto();
  } catch (e) {
    semRede = true;
    $("#error").textContent = raw ? "Sem internet agora. Mostrando os últimos preços." : "Não consegui carregar os preços. Tentando de novo sozinho.";
    $("#error").hidden = false;
    if (data) renderMeta();
  }
}
const pronto = () => { renderDays(); surgir(); };
/* últimos preços guardados no aparelho: o app abre na hora, mesmo sem internet */
function guardados() {
  try {
    const p = JSON.parse(LS.getItem(PACOTE));
    if (p?.viagens?.length && Date.now() - parseTs(p.gerado_em) < 3 * 864e5) { load(p); render(); pronto(); }
  } catch { raw = data = null; }
}
/* recado na hora em que o alerta chega com o app aberto; quem acabou de abrir já vê o cartão no alto */
const AVISADO = "passagens.avisado";
function notifyNew(first) {
  const { b, queda } = alertas(), A = alertaIv(), n = npax();
  const a = [b && { c: b.duvida ? "laranja" : "vermelho", h: b.duvida ? "Confira antes de comprar" : "Alerta vermelho", ic: "bell", p: b.total, d: b.data, s: `${dLong(b.data)}, ${b.cia} ${b.dep}`, ir: `data-so="${esc(b.data)}|${esc(b.id || "")}"` },
    A && { c: "vermelho", h: "Alerta vermelho, ida e volta", ic: "bell", p: A.total, d: `${A.ida}|${A.volta}`, s: `Ida ${curta(A.ida)}, volta ${curta(A.volta)}`, ir: `data-par="${A.ida}|${A.volta}"` },
    queda && { c: "verde", h: "O preço baixou", ic: "down", p: queda.p, d: queda.data, s: `${dLong(queda.data)}. Ainda acima do seu limite.`, ir: `data-so="${esc(queda.data)}|"` }].filter(Boolean);
  let ja = []; try { ja = JSON.parse(LS.getItem(AVISADO)) || []; } catch {}
  const chave = (x) => [casa.id, x.c, x.d, Math.round(x.p / n)].join("|"), novo = a.find((x) => !ja.includes(chave(x)));
  if (!Array.isArray(ja)) ja = [];
  LS.setItem(AVISADO, JSON.stringify([...new Set([...a.map(chave), ...ja])].slice(0, 12)));
  if (!novo || first) return;
  $("#toast").className = `toast ${novo.c}`;
  $("#toast").innerHTML = `${icon(novo.ic)}<div><b>${novo.h}</b><p>${money(novo.p)} para ${pessoas()}</p><small>${esc(novo.s)}</small></div><button type="button" class="link" ${novo.ir}>Ver</button>`;
  $("#toast").hidden = false;
  if (novo.c !== "verde") { tocar(); balancar(); }
  try { navigator.vibrate?.(novo.c === "verde" ? 200 : [400, 150, 400]); } catch {}
  clearTimeout(notifyNew.t); notifyNew.t = setTimeout(() => ($("#toast").hidden = true), 20000);
}
/* recado curto no alto da tela (ou dentro da folha dos avisos, quando ela está aberta) */
function recado(titulo, texto) {
  if (aberto($("#notif"))) { $("#av-msg").textContent = `${titulo}. ${texto}`; $("#av-msg").classList.toggle("falha", /^Sem/.test(titulo)); return; }
  $("#toast").className = "toast"; $("#toast").innerHTML = `${icon("bell")}<div><b>${esc(titulo)}</b><p>${esc(texto)}</p></div>`; $("#toast").hidden = false;
  clearTimeout(notifyNew.t); notifyNew.t = setTimeout(() => ($("#toast").hidden = true), 5000);
}
function startApp() {
  limparSelo();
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
let marc = null, modoCal = "", pernaCal = "ida";   // marc: dias marcados enquanto a pessoa escolhe os dias dos avisos. modoCal: "" (escolher a data), "so", "iv-ida" ou "iv-volta"
function abrirCal(modo = "", perna = "ida") {
  if (!Object.keys((modo ? casa : data)?.precos || {}).length) return;
  const c = modo.startsWith("iv") && (cfgIv() || ivBase());
  modoCal = modo; pernaCal = modo === "iv-volta" || (!modo && iv() && perna === "volta") ? "volta" : "ida";
  marc = modo === "so" ? new Set(diasAviso()) : c ? new Set(pernaCal === "volta" ? c.volta : c.ida) : null;
  pintarCal(); abrirDlg(CAL); focarCal();
}
function pintarCal() {
  const B = modoCal ? casa : data, V = pernaCal === "volta" ? B.v : B, P = V.precos, c = modoCal === "iv-volta" && (cfgIv() || ivBase()), depois = modoCal === "iv-volta" ? c.ida[0] : !modoCal && pernaCal === "volta" ? ui.day : "", ds = Object.keys(P).filter((d) => d > (depois || "")).sort(), dupla = !modoCal && iv(), sel = pernaCal === "volta" ? ui.volta : ui.day;
  CAL.classList.toggle("esc", !!marc);
  $("#cal-h").textContent = modoCal === "so" ? "Dias do aviso" : modoCal ? `Dias da ${pernaCal}` : dupla ? `Escolha a ${pernaCal}` : "Escolha a data";
  $("#cal-a").hidden = $("#cal-l").hidden = !!marc || !ds.length; $("#cal-f").hidden = !marc;
  $("#cal-p").hidden = !dupla;
  if (dupla) pintarEm($("#cal-p"), [["ida", "Ida", ui.day], ["volta", "Volta", ui.volta]].map(([k, nome, d]) => `<button type="button" data-cal-perna="${k}" aria-pressed="${k === pernaCal}">${nome}${d ? `, ${curta(d)}` : ""}</button>`).join(""));
  const curto = (p) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(p);
  const v = ds.map((d) => P[d]), menor = Math.min(...v), maior = Math.max(...v), viagem = pernaCal === "volta" ? [] : diasPadrao(B);
  $("#cal-v").hidden = !viagem.length;
  $("#cal-s").textContent = marc ? `Toque nos dias que servem · total para ${pessoas()}` : `${B.lugar ? "Com ou sem parada" : "Voo direto"}, total para ${pessoas()}, em reais${ui.tar ? ". Preço sem mala grande" : ""}`;
  const atalho = (p, c, t) => {
    const l = ds.filter((d) => P[d] === p), m = MES[dObj(l[0]).getMonth()], mm = l.filter((d) => d.slice(0, 7) === l[0].slice(0, 7)).map((d) => dObj(d).getDate());
    const quais = mm.length > 5 ? `${mm.length} dias de ${m}` : `${mm.length > 1 ? mm.slice(0, -1).join(", ") + " e " : ""}${mm[mm.length - 1]} ${m}`;
    return `<button type="button" class="${c}" data-cal-ir="${l[0]}|${p}"><span>${t}</span><b>${money(p)}</b><small>${quais}</small></button>`;
  };
  const verm = new Set(pernaCal === "volta" || B !== casa ? [] : alertas().ap.filter((a) => !a.duvida).map((a) => a.data));   // só o alerta é vermelho no app
  $("#cal-a").innerHTML = !ds.length ? "" : atalho(menor, "g", "Mais barato") + atalho(maior, "r", "Mais caro");
  const meses = [], a = dObj(depois || ds[0]), z = dObj(ds[ds.length - 1] || depois);
  for (let t = new Date(a.getFullYear(), a.getMonth(), 1, 12); t <= z; t = new Date(t.getFullYear(), t.getMonth() + 1, 1, 12)) meses.push(t);
  $("#cal-m").innerHTML = !ds.length ? `<p class="nada">Nenhum preço depois da ida. Escolha uma ida mais cedo.</p>` : meses.map((t) => {
    const y = t.getFullYear(), m = t.getMonth(), n = new Date(y, m + 1, 0).getDate(), nome = MESL[m][0].toUpperCase() + MESL[m].slice(1);
    const pm = ds.filter((d) => +d.slice(0, 4) === y && +d.slice(5, 7) === m + 1).map((d) => P[d]);
    if (!pm.length && !(depois && y === a.getFullYear() && m === a.getMonth())) return "";
    const i0 = y === a.getFullYear() && m === a.getMonth() ? Math.max(1, a.getDate() - a.getDay()) : 1;   // semanas que já passaram não aparecem
    let c = "";
    for (let i = i0; i <= n; i++) {
      const d = isoDe(new Date(y, m, i, 12)), p = d > (depois || "") ? P[d] : 0, cor = !marc && verm.has(d) ? "al" : V.cor[d] || "", on = marc ? marc.has(d) : d === sel, meio = !marc && !!depois && d >= depois && sel && d <= sel ? (d === depois ? " ini" : d === sel ? " fim" : " entre") : "", pos = i === i0 ? ` style="grid-column:${new Date(y, m, i, 12).getDay() + 1}"` : "";
      c += p || (on && marc) ? `<button type="button" class="cd ${cor}${viagem.includes(d) ? " v" : ""}${on ? " on" : ""}${meio}" data-cal="${d}"${pos}${marc ? ` aria-pressed="${on}"` : on ? ` aria-current="date"` : ""} aria-label="${dLong(d)}, ${p ? money(p) : B.lugar ? "sem preço" : "sem voo direto"}${cor === "g" ? ", entre os mais baratos do mês" : cor === "r" ? ", entre os mais caros do mês" : ""}${viagem.includes(d) ? ", dia da viagem" : ""}"><b>${i}</b><small>${p ? curto(p) : "—"}</small></button>`
             : `<span class="cd off${meio}"${pos}><b>${i}</b>${meio === " ini" ? "<small>ida</small>" : ""}</span>`;
    }
    return `<section aria-label="${nome} de ${y}"><h3>${nome} ${y}${pm.length ? `<small>desde ${money(Math.min(...pm))}</small>` : ""}</h3>
      <div class="cal-g"><i aria-hidden="true">D</i><i aria-hidden="true">S</i><i aria-hidden="true">T</i><i aria-hidden="true">Q</i><i aria-hidden="true">Q</i><i aria-hidden="true">S</i><i aria-hidden="true">S</i>${c}</div></section>`;
  }).join("");
  const n = npax(), bse = B.adultos || n;
  $("#cal-q").textContent = `Preços vistos ${vistoEm(V.calendario?.em || B.atualizado_em)}${n !== bse ? `, estimados para ${pessoas()}` : ""}. Podem mudar até a compra.`;
  if (marc) { $("#cal-q2").textContent = `${viagem.length ? `${listaDias(viagem)}: preço visto a cada 5 a 10 minutos. Outros dias: ` : "Preço visto "}cerca de 1 vez por hora.`; contarDias(); }
}
function focarCal() {
  const on = $("#cal-m .on"), M = $("#cal-m");
  if (on) { M.scrollTop = on.closest("section").offsetTop; if (on.offsetTop + on.offsetHeight > M.scrollTop + M.clientHeight) on.scrollIntoView({ block: "center" }); on.focus({ preventScroll: true }); } else M.scrollTop = 0;
}
/* troca entre ida e volta sem fechar o calendário */
function pernaDoCal(p) {
  pernaCal = p; pintarCal(); focarCal();
  if (!calmo()) $("#cal-m").animate([{ opacity: 0, transform: `translateX(${p === "volta" ? 32 : -32}px)` }, { opacity: 1, transform: "none" }], { duration: 300, easing: "cubic-bezier(.16,1,.3,1)" });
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
$("#cal-ok").addEventListener("click", () => {
  if (!marc?.size) return;
  const l = [...marc].sort();
  if (modoCal === "so") guardarDias(l);
  else {
    const c = cfgIv() || ivBase(); c.on = true; c[pernaCal] = l.slice(0, 100);
    if (pernaCal === "ida") { c.volta = c.volta.filter((d) => d > l[0]); const v = !c.volta.length && melhorVolta(l[0], casa); if (v) c.volta = [v]; }
    guardarIv(c);
  }
  fecharDlg(CAL); avisos(true, true); renderAlerts(); renderDays(); avisosMudaram();
});
/* Tudo sobre avisos fica no sino. Quem vem de um dia já encontra esse dia na lista. */
async function abrirSino(d) {
  const novo = d && (!soOn() || !diasAviso().includes(d));
  if (novo) { if (!soOn()) { LS.removeItem(SOK); guardarDias([d]); } else guardarDias([...diasAviso(), d]); }
  LS.setItem(GUIA, "1"); $("#av-msg").textContent = "";
  await avisos(true);
  if (novo) avisosMudaram();
}
/* "Avisar quando baixar" no cartão de ida e volta: guarda o par que está na tela */
async function avisarPar() {
  const c = cfgIv() || ivBase(), novo = !c.on || !c.ida.includes(ui.day) || !c.volta.includes(ui.volta);
  if (novo) guardarIv({ ...c, on: true, ida: [...new Set([...c.ida, ui.day])].sort(), volta: [...new Set([...c.volta, ui.volta])].sort() });
  LS.setItem(GUIA, "1"); $("#av-msg").textContent = "";
  await avisos(true); renderAlerts();
  if (novo) avisosMudaram();
}
async function avisosMudaram() {
  const r = await salvarAviso();
  if (r === null) return;   // ainda sem avisos neste aparelho: o sino mostra como ligar
  recado(r ? "Salvo" : "Sem conexão agora", r ? "Vale a partir da próxima busca." : "O app tenta salvar de novo quando você abrir.");
}
$("#cal-b").addEventListener("click", () => abrirCal("", "ida"));
$("#cal-volta").addEventListener("click", () => abrirCal("", "volta"));
$("#cal-x").addEventListener("click", () => fecharDlg(CAL));
CAL.addEventListener("click", (e) => {
  if (e.target === CAL) { fecharDlg(CAL); return; }   // toque fora da folha
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.cal && marc) { marcar(b); return; }
  if (b.dataset.calPerna) { if (b.dataset.calPerna !== pernaCal) pernaDoCal(b.dataset.calPerna); return; }
  if (b.dataset.cal) {
    const dupla = iv(), foi = pernaCal; ui.leg = foi; setDay(b.dataset.cal);
    if (dupla && foi === "ida" && Object.keys(data.v.precos).some((d) => d > ui.day)) { pernaDoCal("volta"); return; }   // depois da ida, a volta
    fecharDlg(CAL);
    if (dupla) { ui.leg = "ida"; renderDays(); renderFlights(); $("#cal-volta").focus({ preventScroll: true }); scrollTo({ top: 0, behavior: smooth() }); }
    else { $("#cal-b").focus({ preventScroll: true }); $("#quando").scrollIntoView({ behavior: smooth(), block: "center" }); }
    return;
  }
  if (b.dataset.calIr) {   // leva até o mês e faz piscar todos os dias com esse preço
    const [d, p] = b.dataset.calIr.split("|"), alvo = $(`#cal-m [data-cal="${d}"]`);
    $("#cal-m").scrollTo({ top: alvo.closest("section").offsetTop, behavior: smooth() });
    $$("#cal-m [data-cal]").forEach((c) => { c.classList.remove("pisca"); if ((pernaCal === "volta" ? data.v : data).precos[c.dataset.cal] === +p) { void c.offsetWidth; c.classList.add("pisca"); } });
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
  if (b.dataset.tipo) { mudarTipo(b.dataset.tipo); return; }
  if (b.dataset.leg) { mudarPerna(b.dataset.leg); return; }
  if (b.dataset.perna) { mudarPerna(b.dataset.perna, true); return; }
  if (b.dataset.par) { const [dia, volta] = b.dataset.par.split("|"); $("#toast").hidden = true; irDia({ dia, volta, aqui: "aqui" in b.dataset }); return; }
  if (b.dataset.so) { $("#toast").hidden = true; irDia({ dia: b.dataset.so.split("|")[0] }); return; }
  if ("avisarIv" in b.dataset) { avisarPar(); return; }
  if ("mandarPar" in b.dataset) { mandarVoo(ui.zapPar); return; }
  if (b.id === "escolher") { escolherVoo(); return; }
  if (b.id === "c-mala") { renderMala(); abrirDlg($("#mala")); return; }
  if ("fechar" in b.dataset) { fecharDlg(b.closest("dialog")); return; }
  if (b.dataset.pax) { mudarPax(+b.dataset.pax); return; }
  if (b.id === "mandar") { mandarVoo(); return; }
  if (b.dataset.avCal) { abrirCal(b.dataset.avCal); return; }
  if ("sino" in b.dataset || b.dataset.avDia) { abrirSino(b.dataset.avDia); return; }
  if (b.id === "c-quem") { renderQuem(); abrirDlg($("#quem")); $("#quem").focus(); return; }
  if (b.id === "c-onde" || "onde" in b.dataset) { abrirOnde(); return; }
  if (b.dataset.lugar) { escolherLugar(b.dataset.lugar); return; }
  if ("pedir" in b.dataset) { b.disabled = true; pedirLugar(data.lugar, "", "", true).then(() => { $("#melhor")._h = null; renderAlerts(); }); return; }
  if (b.id === "b-filtros") { abrirDlg($("#filtros")); return; }
  if (b.id === "b-direto") { ui.direct = !ui.direct; filtrou(); return; }
  if (b.dataset.anda) { const E = $("#days"); E.scrollBy({ left: +b.dataset.anda * (E.clientWidth + 6), behavior: smooth() }); return; }
  if (b.dataset.grupo) {   // abre o grupo já no dia mais barato dele
    const g = grupos().find((x) => x.id === b.dataset.grupo); if (!g) return;
    ui.grupo = g.id; setDay(melhorDia(g.dias) || g.dias[0]); return;
  }
  if (b.dataset.day) { setDay(b.dataset.day); return; }
  if (b.dataset.openDay) {
    const [d, id] = b.dataset.openDay.split("|");
    if (b.closest("dialog")) fecharDlg(b.closest("dialog"));
    semFiltro(); ui.leg = "ida"; setDay(d); if (vooDe(id)) abrirVoo(id); else $("#quando").scrollIntoView({ behavior: smooth(), block: "start" });
    return;
  }
  if (b.id === "all" || b.id === "menos") {
    ui.all = b.id === "all"; renderFlights(); surgir(); $("#count").focus({ preventScroll: true });
    if (!ui.all) $("#sec-list").scrollIntoView({ behavior: smooth(), block: "start" }); return;
  }
  if (b.dataset.aba) { aba(b.dataset.aba); return; }
  if (b.dataset.graf) { ui.graf_dia = b.dataset.graf; renderChart(); return; }
  if (b.dataset.open) { abrirVoo(b.dataset.open, "mala" in b.dataset); return; }
  if ("per" in b.dataset) { ui.per = b.dataset.per; filtrou(); return; }
  if ("tar" in b.dataset) {   // a mala vale para o app inteiro e fica guardada
    ui.tar = b.dataset.tar; if (ui.tar) LS.setItem(MALA, ui.tar); else LS.removeItem(MALA);
    ui.mala = false; render(); renderMala(); $(`#mala [data-tar="${ui.tar}"]`)?.focus({ preventScroll: true }); return;
  }
  if ("aero" in b.dataset) { ui.aero = b.dataset.aero; filtrou(); return; }
  if (b.dataset.chart) { ui.chart = b.dataset.chart; renderChart(); return; }
  if (b.id === "clear" || "limpar" in b.dataset) { semFiltro(); filtrou(); }
});
const semFiltro = () => { ui.per = ui.aero = ""; ui.direct = false; };
const filtrou = () => { ui.open = null; renderFlights(); renderVoo(); };
$$(".folha").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) fecharDlg(d); }));   // toque fora da folha
$("#ordem").addEventListener("change", (e) => { ui.sort = e.target.value; filtrou(); });
$("#f-direct").addEventListener("change", (e) => { ui.direct = e.target.checked; filtrou(); });

document.addEventListener("visibilitychange", () => { if (!document.hidden) { limparSelo(); refresh(); } });
addEventListener("focus", () => refresh());
addEventListener("online", () => refresh());
addEventListener("scroll", () => $(".topo").classList.toggle("scrolled", scrollY > 8), { passive: true });

/* ---------- Voltou do site da companhia ----------
   Às vezes o site dela não abre. Quando a pessoa volta para o app, o mesmo voo no Google fica a um toque. */
let saiu = null;
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-gf]"); if (a) saiu = { loja: a.dataset.loja, gf: a.dataset.gf, t: Date.now() };
  if (e.target.closest("#abriu a, #abriu button")) $("#abriu").hidden = true;
});
function voltou() {
  if (document.hidden || !saiu || Date.now() - saiu.t < 2000) return;
  const { loja, gf, t } = saiu, E = $("#abriu"), D = $$("dialog").filter(aberto).pop(), pe = D && $(".painel-pe", D); saiu = null; if (Date.now() - t > 18e5) return;
  E.innerHTML = `<p>O site da <b>${esc(loja)}</b> não abriu?</p><a class="botao" href="${esc(gf)}" target="_blank" rel="noopener">Ver no Google</a><button type="button" class="botao-icone" aria-label="Fechar">${icon("x")}</button>`;
  if (pe) pe.before(E); else document.body.append(E);
  E.hidden = false; clearTimeout(voltou.t); voltou.t = setTimeout(() => (E.hidden = true), 30000);
}
document.addEventListener("visibilitychange", voltou); addEventListener("focus", voltou);

/* ---------- Cor do app: branco, preto ou igual ao aparelho ---------- */
/* a primeira pintura é feita no <head>; aqui ficam os botões e a troca */
const COR = "passagens.cor", noite = matchMedia("(prefers-color-scheme: dark)");
const corApp = () => (/^(branco|preto)$/.test(LS.getItem(COR) || "") ? LS.getItem(COR) : "auto");
function pintarCor() {
  const q = corApp(), cor = q !== "auto" ? q : noite.matches ? "preto" : "branco", raiz = document.documentElement, mudou = raiz.dataset.cor !== cor, outra = cor === "preto" ? "branco" : "preto";
  raiz.dataset.cor = cor;
  $("#cor-barra").content = cor === "preto" ? "#000000" : "#f5f5f7";
  $$(".troca-cor").forEach((b) => { b.innerHTML = `${icon(outra === "preto" ? "lua" : "sol")}<span class="troca-t">${outra === "preto" ? "Preto" : "Branco"}</span>`; b.setAttribute("aria-label", `Deixar o app ${outra}`); b.title = `Deixar o app ${outra}`; });
  $$("[data-cor-app]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.corApp === q));
  if (mudou) { document.dispatchEvent(new Event("corapp")); if (data) renderChart(); }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".troca-cor, [data-cor-app]"); if (!b) return;
  LS.setItem(COR, b.dataset.corApp || (document.documentElement.dataset.cor === "preto" ? "branco" : "preto")); pintarCor();
});
noite.addEventListener?.("change", pintarCor);
addEventListener("storage", (e) => { if (e.key === COR) pintarCor(); });
pintarCor();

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
const inscr = (sub) => { const c = cfgIv(); return { ...sub.toJSON(), max: limite(), dias: escolhidos(), so: soOn(), ...(c?.on ? { iv: { ida: c.ida, volta: c.volta, max: c.max } } : {}) }; };
const ligado = () => temPush && Notification.permission === "granted" && !!LS.getItem(AV_ENV);
/* manda a escolha (dias e limite) para o robô: true = salvo, false = sem conexão (tenta de novo depois), null = avisos desligados */
async function salvarAviso() {
  const sub = await inscricao(); if (!sub) return null;
  try { await mandar(inscr(sub)); LS.setItem(AV_ENV, Date.now()); return true; } catch { LS.setItem(AV_ENV, 1); return false; }
}
/* os dois avisos, um cartão para cada: quais dias, até quanto e quanto falta */
function cartoesAviso() {
  if (!data) return "";
  const n = npax(), l = diasAviso(), c = temVolta(casa) ? cfgIv() || ivBase() : null, par = c && menorPar(c.ida, c.volta, casa), um = Math.min(...l.map((d) => menorDe(d, casa) ?? Infinity)) / n;
  const dias = (modo, nome, l) => `<button type="button" class="av-dias" data-av-cal="${modo}"><span class="cal-t"><small>${nome}</small><b>${l.length ? listaDias(l) : "Escolha os dias"}</b></span><span class="av-m">Mudar</span></button>`;
  const falta = (p, max) => (!isFinite(p) ? "Nenhum preço nesses dias agora." : `Menor ${velho(casa) ? "visto" : "agora"}: ${money(Math.round(p))}. ${Math.round(p) > max ? `Falta baixar ${money(Math.round(p) - max)}.` : "Já chegou no seu preço."}`);
  const lim = (id, v, a, b, p) => `<label class="lim"><span>Avise quando chegar a <b id="${id}-v">${money(v)}</b> por pessoa</span><input id="${id}" type="range" min="${a}" max="${b}" step="50" value="${v}" data-agora="${isFinite(p) ? Math.round(p) : ""}"><small id="${id}-s">${falta(p, v)}</small></label>`;
  cartoesAviso.falta = falta;
  const cartao = (k, nome, txt, on, corpo) => `<section class="av-cartao${on ? " on" : ""}"><label class="chave"><span class="chave-texto"><strong>${nome}</strong><span class="apoio">${txt}</span></span><input type="checkbox" role="switch" data-av="${k}"${on ? " checked" : ""}></label>${on ? corpo : ""}</section>`;
  return cartao("so", "Só ida", `De ${esc(casa.rota.de_nome)} para ${esc(cidade(casa.rota.para_nome))}`, soOn(), dias("so", "Dias da ida", l) + lim("lim", limite(), LMIN, LMAX, um))
    + (c ? cartao("iv", "Ida e volta", "A soma dos dois voos", c.on, dias("iv-ida", "Dias da ida", c.ida) + dias("iv-volta", "Dias da volta", c.volta) + lim("lim-iv", c.max, IMIN, IMAX, par ? par.total / n : Infinity)) : "");
}
const ate = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error("demorou")), ms))]);
function aba(qual) {
  $$("[data-aba]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.aba === qual));
  $$("[data-parte]").forEach((p) => (p.hidden = p.dataset.parte !== qual));
  $("#notif .painel-corpo").scrollTop = 0; if (data) renderChart();
}
async function avisos(show, fica = false) {
  if (!show) { fecharDlg($("#notif")); return; }
  const B = $("#av-body"), sub = await inscricao(), f = document.activeElement, foco = f && B.contains(f) ? (f.id ? `#${f.id}` : f.dataset.av ? `[data-av="${f.dataset.av}"]` : f.dataset.avCal ? `[data-av-cal="${f.dataset.avCal}"]` : "") : "";
  $("#bell").classList.toggle("on", !!sub);
  if (data) renderAlerts();
  const semTela = ios && !standalone, passos = `<ol class="av-steps"><li>Toque em <b>Compartilhar</b> (o quadrado com a seta). Se não aparecer, toque antes em <b>•••</b>.</li><li>Toque em <b>Adicionar à Tela de Início</b>.</li><li>Abra o app pelo ícone novo e toque no sino.</li></ol><p class="fine left">No iPhone, a Apple só libera avisos para apps na Tela de Início (iOS 16.4 ou mais novo).</p>`;
  const estado = sub ? `<p class="av-on">${icon("check")}<span>Ligados neste aparelho</span><button id="av-off" class="link" type="button">Desligar</button></p>`
    : semTela ? passos
    : !temPush ? `<p class="av-warn">Este navegador não aceita avisos. Abra o app no Chrome, Edge ou Safari atualizado.</p>`
    : Notification.permission === "denied" ? `<p class="av-warn">Os avisos estão bloqueados para este app. Libere em ${ios ? "Ajustes" : "Configurações"} → Notificações (ou no cadeado ao lado do endereço, no computador) e toque no sino de novo.</p>`
    : `<div class="av-ligar"><button id="av-on" class="botao principal" type="button">${icon("bell")}Ligar avisos</button><p class="fine">Quando o aparelho perguntar, toque em <b>Permitir</b>.</p></div>`;
  let T = null; try { T = JSON.parse(LS.getItem(TESTE)); } catch {}
  B.innerHTML = `${estado}${semTela ? "" : cartoesAviso()}
    <section class="av-cartao"><label class="chave"><span class="chave-texto"><strong>Som do alerta</strong><span class="apoio">Toca quando o app está aberto</span></span><input type="checkbox" role="switch" data-av="som"${comSino() ? " checked" : ""}></label>
      <button type="button" class="av-dias" id="av-test"><span class="cal-t"><b>Testar aviso</b><small>${T?.em ? `${T.ok ? "Funcionou" : "Faltou algo"} no teste de ${evWhen(new Date(T.em).toISOString())}` : "Veja e ouça como ele chega"}</small></span>${icon("chev")}</button></section>`;
  if (!fica) aba("meus");
  abrirDlg($("#notif")); if (foco) $(`#av-body ${foco}`)?.focus({ preventScroll: true });
}
async function ligar() {
  const btn = $("#av-on"); if (btn) { btn.disabled = true; btn.textContent = "Ligando…"; }
  try {
    if ((await Notification.requestPermission()) !== "granted") return avisos(true);
    const tem = await inscricao(), sub = tem && LS.getItem(SELO) ? tem : await inscrever(tem);
    await mandar(inscr(sub)); LS.setItem(AV_ENV, Date.now());
    (await swReg()).showNotification("Avisos ligados ✓", { body: "Na próxima busca chega uma confirmação. Depois, só o alerta vermelho.", icon: "icon-192.png", badge: "badge-96.png", tag: "ligou" });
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
  if (b.id === "av-test") testar();
});
const NOLIM = { lim: (v) => LS.setItem(LIM, v), "lim-iv": (v) => guardarIv({ ...cfgIv(), max: v }) };
$("#notif").addEventListener("input", (e) => {
  const k = e.target.id; if (!NOLIM[k]) return;
  const v = +e.target.value, p = e.target.dataset.agora; $(`#${k}-v`).textContent = money(v); $(`#${k}-s`).textContent = cartoesAviso.falta(p ? +p : Infinity, v);
});
$("#notif").addEventListener("change", async (e) => {
  const k = e.target.id, av = e.target.dataset.av, on = e.target.checked;
  if (av === "som") { if (on) { LS.removeItem(SOM); tocar(true); } else LS.setItem(SOM, "0"); return; }
  if (av === "so") { if (on) LS.removeItem(SOK); else LS.setItem(SOK, "0"); }
  else if (av === "iv") guardarIv({ ...(cfgIv() || ivBase()), on });
  else if (NOLIM[k]) NOLIM[k](+e.target.value); else return;
  if (av) await avisos(true, true);
  renderAlerts(); renderDays(); renderFlights();
  avisosMudaram();
});

/* ---------- Testar aviso ----------
   Toca o som, manda uma notificação de verdade para o sistema e, se faltar algo, diz onde ligar em cada aparelho. */
const TESTE = "passagens.teste", android = /android/i.test(navigator.userAgent), mac = !ios && /mac/i.test(navigator.platform || navigator.userAgent), DT = $("#teste");
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
let vez = 0;
const avisoTeste = (corpo) => ["🔴 ALERTA VERMELHO (teste)", { body: corpo, icon: "alerta-192.png", badge: "badge-96.png", tag: "teste", renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 400], data: { teste: true } }];
const dicas = () => (ios ? ["Em <b>Ajustes, Notificações, Passagens</b>, ligue as notificações e os sons.", "Veja se o <b>Foco</b> ou o <b>Não Perturbe</b> está desligado.", "O botão de silencioso, na lateral do iPhone, corta o som."]
  : android ? ["Em <b>Configurações, Notificações</b>, libere o app <b>Passagens</b> (ou o Chrome), com som.", "Veja se o <b>Não perturbe</b> está desligado.", "Aumente o volume das notificações, que é separado do volume da música."]
  : mac ? ["Em <b>Ajustes do Sistema, Notificações</b>, escolha o seu navegador, permita os avisos e ligue o som.", "Veja se o <b>Foco</b> está desligado.", "Confira o volume do Mac."]
  : ["Em <b>Configurações, Sistema, Notificações</b>, ligue o seu navegador e o som.", "Veja se o <b>Não incomodar</b> está desligado.", "Confira o volume do computador."]);
const liga = (st) => ({ ok: icon("check"), nao: icon("x"), vai: `<i class="roda"></i>` })[st] || `<i class="ponto"></i>`;
function pintarTeste(s) {
  const linha = (st, h, p) => `<li class="t-${st || "espera"}">${liga(st)}<div><b>${h}</b><small>${p}</small></div></li>`;
  const pode = temPush && Notification.permission === "granted";
  $("#teste-c").innerHTML = `<div class="t-cena${s.visto ? "" : " entra"}${s.som === "vai" || s.sis === "vai" ? " toca" : ""}" aria-hidden="true"><div class="t-aviso"><img src="alerta-192.png" width="40" height="40" alt=""><div><b>Alerta vermelho</b><span>Chegou no seu preço. Toque para ver.</span></div><small>agora</small></div></div>
    <ul class="t-lista" aria-live="polite">${linha(s.som, "Som do app", s.som === "ok" ? "Tocou agora" : s.som === "nao" ? "O aparelho não deixou tocar" : "Tocando…")}
      ${linha(s.sis, "Notificação do aparelho", { ok: "Enviada. Veja no canto da tela ou no alto do celular", nao: "O sistema não mostrou", vai: "Chegando…", falta: ios && !standalone ? "No iPhone, só com o app na Tela de Início" : !temPush ? "Este navegador não aceita" : Notification.permission === "denied" ? "Está bloqueada neste aparelho" : "Ainda não está ligada" }[s.sis] || "Vem em seguida")}</ul>
    ${s.fim === "sim" ? `<p class="t-fim">${icon("certo")}<b>Tudo certo.</b> É assim que o alerta vai chegar.</p>` : ""}
    ${s.fim === "nao" || s.sis === "nao" || (s.sis === "falta" && temPush && Notification.permission === "denied") ? `<section class="t-dicas"><h3>Confira estes 3 pontos</h3><ol>${dicas().map((d) => `<li>${d}</li>`).join("")}</ol></section>` : ""}
    ${s.conta ? `<p class="t-fim t-conta"><b id="t-conta">Feche o app agora. Chega em ${s.conta} s</b></p>` : ""}`;
  $("#teste-p").innerHTML = s.som === "vai" || s.sis === "vai" || s.conta ? ""
    : s.pronto && !s.fim && pode ? `<p>Apareceu e fez som?</p><div class="acoes-2"><button type="button" class="botao principal" data-t="sim">Sim</button><button type="button" class="botao" data-t="nao">Não</button></div>`
    : `<div class="acoes-2${!pode && temPush && Notification.permission === "default" ? "" : " so-um"}">${!pode && temPush && Notification.permission === "default" ? `<button type="button" class="botao principal" data-t="ligar">Ligar avisos</button>` : ""}<button type="button" class="botao" data-t="outra">Testar de novo</button></div>${pode && !ios ? `<button type="button" class="link" data-t="fechado">Testar com o app fechado</button>` : ""}`;
  s.visto = true;
}
async function testar() {
  const eu = ++vez, s = { som: "vai" }, segue = () => eu === vez && aberto(DT), toque = tocar(true);   // o som sai no próprio toque: é quando o navegador deixa
  abrirDlg(DT); pintarTeste(s);
  s.som = (await toque) ? "ok" : "nao"; await espera(1500); if (!segue()) return;
  if (temPush && Notification.permission === "granted") {
    s.sis = "vai"; pintarTeste(s);
    try {
      const reg = await ate(swReg(), 6000); await reg.showNotification(...avisoTeste("É assim que ele chega. Toque para abrir o app."));
      await espera(900); s.sis = !reg.getNotifications || (await reg.getNotifications({ tag: "teste" })).length ? "ok" : "nao";
    } catch { s.sis = "nao"; }
  } else s.sis = "falta";
  s.pronto = true; if (segue()) { testar.s = s; pintarTeste(s); }
}
async function testarFechado() {
  const eu = ++vez, s = (testar.s = { som: "ok", sis: "vai", visto: true, conta: 8 });
  try { (await swReg()).active.postMessage({ teste: 8000 }); } catch { s.sis = "nao"; s.conta = null; s.pronto = true; return pintarTeste(s); }
  pintarTeste(s);
  while (s.conta > 0) { await espera(1000); if (eu !== vez || !aberto(DT)) return; s.conta--; if (s.conta) $("#t-conta").textContent = `Feche o app agora. Chega em ${s.conta} s`; }
  s.sis = "ok"; s.pronto = true; pintarTeste(s);
}
DT.addEventListener("click", (e) => {
  const q = e.target.closest("[data-t]")?.dataset.t; if (!q) return;
  if (q === "outra") return testar();
  if (q === "fechado") return testarFechado();
  if (q === "ligar") { fecharDlg(DT); return ligar(); }
  LS.setItem(TESTE, JSON.stringify({ em: Date.now(), ok: q === "sim" })); testar.s.fim = q; testar.s.conta = null; pintarTeste(testar.s);
});
DT.addEventListener("close", () => { vez++; if (aberto($("#notif"))) avisos(true, true); });
$("#bell").addEventListener("click", () => abrirSino());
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
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data === "aviso") { refresh(true); scrollTo({ top: 0 }); } else if (e.data?.dia) irDia({ dia: e.data.dia, volta: e.data.volta }); else if (e.data?.som) { refresh(true); tocar(); balancar(); } });
  document.addEventListener("visibilitychange", () => {
    trocar();
    if (!document.hidden && Date.now() - visto > 9e5) { visto = Date.now(); navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {}); }
  });
}

/* Como funciona: abre pelo botão "?" ou pelo recado da primeira visita */
function guia(show) {
  if (!show) { fecharDlg($("#guide")); return; }
  LS.setItem(GUIA, "1"); if (data) renderAlerts();
  const and = /android/i.test(navigator.userAgent);
  $("#inst").hidden = standalone || (!ios && !and);
  $("#inst").innerHTML = `${icon("dl")}<p><b>Deixe na tela inicial:</b> ${ios ? "toque em Compartilhar e depois em “Adicionar à Tela de Início”." : "toque no menu ⋮ do navegador e em “Adicionar à tela inicial”."}</p>`;
  abrirDlg($("#guide"));
}
$("#ver-video").addEventListener("click", () => abrirVideo());
$("#l-video").addEventListener("click", () => abrirVideo());
$("#ver-tour").addEventListener("click", () => { guia(false); passeio(); });
$("#help").addEventListener("click", () => guia(true));

/* ---------- Passeio guiado: destaca os botões de verdade, um por vez ---------- */
const PASSOS = [
  ["#tipo", "Ida e volta ou só ida", "Escolha aqui. No ida e volta, o app soma os dois voos e mostra o total."],
  ["#melhor .melhor", "O preço de hoje", "O total do grupo, com o botão para comprar. Se ficar vermelho, chegou no seu preço."],
  [".busca", "Sua viagem", "Para onde, datas, pessoas e mala. Mudou aqui, todos os preços mudam juntos."],
  ["#quando", "O preço de cada dia", "Toque em um dia para ver os voos dele. O mais barato vem marcado em verde."],
  ["#bell", "Ligue os avisos", "Escolha os dias e até quanto quer pagar. Chegou no preço, vem o alerta vermelho, mesmo com o app fechado."],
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
  $("#t-next").textContent = passo < PASSOS.length - 1 ? "Próximo" : $("#bell").classList.contains("on") ? "Ver avisos" : "Ligar avisos";
  $("#t-dots").innerHTML = PASSOS.map((_, i) => `<i${i === passo ? ` class="on"` : ""}></i>`).join("");
  if (!el.closest(".topo")) el.scrollIntoView({ block: "center" });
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
  scrollTo({ top: 0 }); if (ok) avisos(true);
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
  semGlobo(); // o globo espera o vídeo fechar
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
/* Globo de pontos: na entrada e no alto do app. Desenha só quando algo muda. */
const LUGARES = { JPA: { id: "JPA", lat: -7.15, lon: -34.95 }, GIG: { id: "GIG", lat: -22.81, lon: -43.25 } };
let cena = null, cenaApp = null, cenaPara = null;
const nomeLugar = (id) => (id === "JPA" ? "João Pessoa" : id === "GIG" ? "Rio" : LUGARES[id]?.nome || id);
const montarGlobo = (c) => { try { return Globo.montar(c, { lugares: LUGARES, destinos: [], nome: nomeLugar, aoEscolher: null }); } catch { return null; } };
function globo() {
  if (cena || aberto(DV) || $("#gate").hidden) return;
  cena = montarGlobo($("#globe")); cena?.rota(["JPA", "GIG"]);
}
function semGlobo() { cena?.parar(); cena = null; }
function globoRota() {
  if (!data && /^x-/.test(LS.getItem(TRIP) || "")) return;   // os preços ainda não chegaram: espera para já desenhar o lugar certo
  const c = data?.lugar, m = c && (meusLugares().find((x) => x.c === c && x.la != null) || mundo?.find((x) => x.a[0] === c));
  if (c && !m) { if (!mundo) carregarMundo().then(() => { if (mundo && data?.lugar === c) globoRota(); }); return; }
  if (m) LUGARES[c] = { id: c, lat: m.la, lon: m.lo, nome: data.rota.para_nome };
  if (!cenaApp) try { cenaApp = Globo.horizonte($("#globo"), { lugares: LUGARES, de: "JPA", para: c || "GIG", nome: nomeLugar }); } catch { return; }
  cenaApp.rota({ dupla: iv(), inverso: !!data?.de?.length && data.de[0] !== "JPA", para: c || "GIG" }); cenaPara = c || "GIG";
}
function enter() {
  fecharReg(); $("#app").hidden = false;
  if (raw) { load(raw); render(); }
  manterAviso(); globoRota();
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
  LS.setItem(PERFIL, JSON.stringify({ ...perfil(), nome, pax: regPax }));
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
