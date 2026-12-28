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
const ui = { all: false, day: null, direct: false, sort: "preco", per: "", tar: "", aero: "", open: null, mala: false, chart: "menor", graf_dia: null };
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
  const c = JSON.parse(JSON.stringify(t)), H = hoje();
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
function setTrip(id) {
  if (!raw || id === data?.id) return;
  useTrip(id); LS.setItem(TRIP, data.id);
  ui.day = null; ui.open = null; ui.per = ui.aero = ""; ui.direct = false;
  render(); globoRota();
}
const chaveVoo = (v) => `${v.cia}|${v.dep}|${v.arr}`;
function load(pack) {
  const v = data && ui.open ? dayOf(ui.day)?.voos.find((f) => f.id === ui.open) : null;
  raw = pack; useTrip(data?.id || LS.getItem(TRIP) || pack.viagens[pack.viagens.length - 1]?.id);
  if (v) ui.open = dayOf(ui.day)?.voos.find((f) => chaveVoo(f) === chaveVoo(v))?.id || null;   // o voo aberto continua aberto, mesmo que o número dele mude
}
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
const dayOf = (d) => (data?.dias || []).find((x) => x.data === d) || data?.cal?.[d];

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
const velho = () => { const t = parseTs(data?.atualizado_em); return !!t && Date.now() - t > Math.max((data.intervalo_min || 30) * 12e4 + 9e5, 24e5); };
/* Três cores, sempre com o mesmo sentido:
   vermelho = chegou no preço da pessoa (alto do app e notificação); laranja = barato demais, conferir antes; verde = baixou, mas ainda acima do limite (só no app). */
function alertas() {
  if (velho()) return { ap: [], b: null, queda: null };
  const meus = diasAviso(), n = npax();
  const ap = [...(data.alerta_preco || []), ...(data.ofertas || [])].filter((a) => meus.includes(a.data) && Math.round(a.total / n) <= limite()).sort((x, y) => !!x.duvida - !!y.duvida || x.total - y.total);
  const queda = ap.length ? null : (data.eventos || []).filter((e) => e.tipo === "queda" && meus.includes(e.data) && Date.now() - parseTs(e.em) < 864e5)
    .map((e) => ({ ...e, p: menorDe(e.data), visto: +(/R\$\s?([\d.]+)/.exec(e.titulo)?.[1] || "0").replace(/\./g, "") }))
    .filter((e) => e.p && e.p <= e.visto * 1.01 && Math.round(e.p / n) > limite()).sort((x, y) => x.p - y.p)[0] || null;
  return { ap, b: ap[0] || null, queda };
}
/* empate de preço: vale o dia preferido da viagem ou o primeiro. Só ele leva o selo "Mais barato". */
function melhorDia(dias) {
  const l = dias.filter(precoDia), m = Math.min(...l.map(precoDia)), t = l.filter((d) => precoDia(d) === m);
  return t.includes(data.rota?.preferida) ? data.rota.preferida : t[0] || null;
}
/* a melhor passagem da viagem: o voo direto mais barato; se com 1 parada sair por menos, ela vai junto em uma linha */
function melhorOpcao() {
  const dias = diasPadrao().filter(dayOf), d = melhorDia(dias); if (!d) return null;
  const x = dayOf(d), p = precoDia(d), igual = x.voos.filter((v) => Math.abs(v.total - p) < 2).sort((a, b) => a.stops - b.stops), v = igual[0] || null;
  const um = dias.flatMap((k) => dayOf(k).voos.filter((f) => f.stops > 0).map((f) => ({ d: k, v: f }))).sort((a, b) => a.v.total - b.v.total)[0];
  return { d, x, p, v, um: um && um.v.total < p - 1 ? um : null };
}
/* os preços são lidos para o grupo da viagem; com outro número de pessoas a conta é uma estimativa */
const estimado = () => npax() !== (raw.viagens.find((t) => t.id === data.id)?.adultos || npax());
const comprarEm = (loja, link) => (link ? `<a class="botao principal" href="${esc(link)}" target="_blank" rel="noopener">${loja ? `Comprar na ${loja[0]}` : "Ver e comprar"}</a>` : "");
/* um cartão só, no alto: a cor diz o que é (vermelho, laranja, verde ou sem alerta) */
function cartaoAlerta(b, mais) {
  const n = npax(), red = !b.duvida, loja = lojaDe(b.cia), link = loja ? loja[1](b.data, data, n, dayOf(b.data)?.voos.find((v) => v.id === b.id)?.dest) : safeUrl(b.link);
  return `<section class="melhor ${red ? "vermelho" : "laranja"}" role="alert"><div>
      <h2 class="rotulo">${icon(red ? "bell" : "ext")}${red ? "Alerta vermelho" : "Confira antes de comprar"}</h2>
      <p class="melhor-preco"><strong class="total">${money(b.total)}</strong> <span>para ${pessoas()}${estimado() ? ", estimado" : ""}${n > 1 ? `, ${money(Math.round(b.total / n))} cada` : ""}</span></p>
      <p class="melhor-dia">${esc(dLong(b.data))}</p>
      <p class="melhor-voo">${esc(b.cia)} ${esc(b.dep)}, ${b.stops === 0 ? "direto" : "1 parada"}${/mala 23/.test(b.como) ? ", com mala grande" : ""}</p>
      <p class="melhor-nota">${red ? `Chegou no seu preço: até ${money(limite())} por pessoa.` : "Barato demais. Pode ser o preço de 1 pessoa só."}${mais ? ` Tem mais ${mais} ${mais > 1 ? "opções" : "opção"}.` : ""}</p></div>
      <div class="acoes-2">${comprarEm(loja, link)}<button type="button" class="botao" data-open-day="${esc(b.data)}|${esc(b.id || "")}">Detalhes</button></div></section>`;
}
function cartaoMelhor(queda) {
  const m = melhorOpcao(), n = npax(), parou = velho();
  if (!m) return `<section class="melhor superficie"><div><h2 class="rotulo">${esc(data.rota.de_nome)} para ${esc(data.rota.para_nome)}</h2><p class="melhor-dia">Nenhum preço agora</p><p class="melhor-voo">O app procura de novo sozinho.</p></div></section>`;
  const { d, x, p, v, um } = m, loja = v && lojaDe(v.cia), link = !v ? null : loja ? loja[1](d, data, n, v.dest) : safeUrl(v.link) || safeUrl(x.link_gf);
  const verde = !!queda && queda.data === d && Math.abs(queda.p - p) < 2, juntas = !!queda && !!um && queda.data === um.d && Math.abs(queda.p - um.v.total) < 2;
  const nota = verde ? "" : v && x.minimo_hist != null && v.total <= x.minimo_hist && x.maximo_hist > x.minimo_hist ? `<span class="bom">Menor preço já visto nesse dia</span>` : v && x.menor != null && Math.abs(v.total - x.menor) < 2 ? varTag(x.variacao) : "";
  const linha = (dia, id, t, valor, ic = "") => `<button type="button" class="link melhor-linha" data-open-day="${esc(dia)}|${esc(id)}">${ic ? icon(ic) : ""}<span>${t} <b>${money(valor)}</b> em ${esc(dShort(dia).split(", ").pop())}</span>${icon("chev")}</button>`;
  return `<section class="melhor ${verde ? "verde" : "superficie"}"><div>
      <h2 class="rotulo">${verde ? icon("down") + "Baixou! Melhor opção de hoje" : parou ? "Menor preço visto" : "Melhor opção de hoje"}</h2>
      <p class="melhor-preco"><strong class="total">${money(p)}</strong> <span>para ${pessoas()}${estimado() ? ", estimado" : ""}</span></p>
      <p class="melhor-dia">${esc(dLong(d))}</p>
      <p class="melhor-voo">${v ? `${esc(v.cia)} ${esc(v.dep)}, ${v.stops === 0 ? "direto" : "1 parada"}` : `Voo direto. Horários no site da companhia`}</p>
      ${nota ? `<p class="melhor-nota">${nota}</p>` : ""}
      ${um ? linha(um.d, um.v.id, juntas ? "Baixou, com 1 parada:" : "Com 1 parada:", um.v.total, juntas ? "down" : "") : ""}${queda && !verde && !juntas ? linha(queda.data, "", "Baixou:", queda.p, "down") : ""}</div>
      <div class="acoes-2${link ? "" : " so-um"}">${comprarEm(loja, link)}<button type="button" class="botao" data-open-day="${esc(d)}|${esc(v?.id || "")}">Detalhes</button></div>
      ${ligado() ? "" : `<button type="button" class="link melhor-sino" data-sino>${icon("bell")}<span>Ligar o alerta vermelho</span></button>`}</section>`;
}
function renderAlerts() {
  const parou = (renderAlerts.parou = velho()), meus = diasAviso(), { ap, b, queda } = alertas();
  const ev = (data.eventos || []).filter((e) => !e.data || meus.includes(e.data)), red = !!b && !b.duvida;
  pintarEm($("#melhor"), b ? cartaoAlerta(b, ap.length - 1) : cartaoMelhor(queda));
  /* o resto dos avisos mora no sino */
  pintarEm($("#av-estado"), b ? `<button type="button" class="estado ${red ? "vermelho" : "laranja"}" data-open-day="${esc(b.data)}|${esc(b.id || "")}"><span><b>${red ? "Alerta vermelho" : "Confira antes"}: ${money(b.total)}</b><small>${esc(dLong(b.data))}</small></span>${icon("chev")}</button>`
    : `<p class="estado"><span><b>${!meus.length ? "Os dias dos seus avisos já passaram" : parou ? "As buscas pararam" : "Sem alerta vermelho agora"}</b><small>${meus.length ? `Ele aparece quando chegar a ${money(limite())} por pessoa.` : "Escolha outros dias aqui embaixo."}</small></span></p>`);
  const row = (e) => {
    const [ic, c, nome] = EV[e.tipo] || EV.queda;
    return `<li><span class="ev-ic ${c}">${icon(ic)}</span><div><small class="ev-nivel ${c}">${nome}</small><b>${esc(String(e.titulo).replace(/^Acabou: /, ""))}</b><p>${e.data ? `Voo de ${ddmm(e.data)}. ` : ""}${esc(e.texto)}</p></div><time>${evWhen(e.em)}</time></li>`;
  };
  pintarEm($("#hist"), ev.length ? `<ul class="evs">${ev.slice(0, 8).map(row).join("")}</ul>` : `<p class="nada">Nenhum aviso por enquanto.</p>`);
  $("#bell").classList.toggle("alerta", red); $("#bell").setAttribute("aria-label", red ? "Avisos de preço. Há um alerta vermelho" : "Avisos de preço");
  document.title = red ? `Alerta vermelho: ${money(b.total)}` : "Passagens";
  const a = $("#av-dia"); if (a) { const foco = a === document.activeElement; a.outerHTML = avDia(a.dataset.avDia); if (foco) $("#av-dia").focus({ preventScroll: true }); }
}
/* bolinha vermelha no ícone do app: aparece com a notificação e some quando a pessoa abre */
const limparSelo = () => { try { navigator.clearAppBadge?.()?.catch(() => {}); } catch {} };

/* ---------- Links de busca para qualquer data ---------- */
function gfLink(iso, trip = data, n = npax(), direto = false) {
  const enc = (t) => [...t].map((c) => c.charCodeAt(0));
  const ap = (tag, l) => l.flatMap((x) => [tag, 0x07, 0x08, 0x01, 0x12, 0x03, ...enc(x)]);
  const body = [0x12, 0x0a, ...enc(iso), ...(direto ? [0x28, 0] : []), ...ap(0x6a, trip.de), ...ap(0x72, trip.para)];
  const b = [0x08, 0x1c, 0x10, 0x02, 0x1a, body.length, ...body, ...Array(n).fill([0x40, 0x01]).flat(), 0x48, 0x01, 0x98, 0x01, 0x02];
  const tfs = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `https://www.google.com/travel/flights/search?tfs=${tfs}&hl=pt-BR&curr=BRL&gl=BR`;
}
/* Site de cada companhia, já no dia, no trecho e com o grupo certo */
const golLink = (iso, trip = data, n = npax(), dest) => `https://b2c.voegol.com.br/compra/busca-parceiros?pv=br&tipo=DF&de=${trip.de[0]}&para=${dest || trip.para[0]}&ida=${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}&ADT=${n}&CHD=0&INF=0`;
const latamLink = (iso, trip = data, n = npax(), dest) => `https://www.latamairlines.com/br/pt/oferta-voos?origin=${trip.de[0]}&inbound=null&outbound=${iso}T12%3A00%3A00.000Z&destination=${dest || trip.para[0]}&adt=${n}&chd=0&inf=0&trip=OW&cabin=Economy&redemption=false&sort=RECOMMENDED`;
const azulLink = (iso, trip = data, n = npax(), dest) => `https://www.voeazul.com.br/br/pt/home/selecao-voo?c%5B0%5D.ds=${trip.de[0]}&c%5B0%5D.std=${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}&c%5B0%5D.as=${dest || trip.para[0]}&p%5B0%5D.t=ADT&p%5B0%5D.c=${n}&p%5B0%5D.cp=false&f.dl=3&f.dr=3&cc=BRL`;
const LOJA = { gol: ["Gol", golLink], latam: ["LATAM", latamLink], azul: ["Azul", azulLink] };
const lojaDe = (cia) => LOJA[CIAS.exec(cia || "")?.[1].toLowerCase()] || null;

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
const precoDia = (d) => data.precos[d] ?? menorDe(d);
function renderBusca() {
  const n = npax();
  $("#v-quem").textContent = pessoas(n);
  pintarEm($("#v-caps"), capsula(n));
  $("#c-quem").setAttribute("aria-label", `Quem vai: ${pessoas(n)}. Mudar`);
  pintarEm($("#v-onde"), `<span class="inteiro">${esc(data.rota.para_nome)}</span><span class="curto">${esc(cidade(data.rota.para_nome))}</span>`);
  $("#c-onde").setAttribute("aria-label", `De ${data.rota.de_nome} para ${data.rota.para_nome}. Mudar`);
  $("#cal-b").disabled = !Object.keys(data.cal).length;
  $("#cal-d").textContent = ui.day ? dShort(ui.day) : "Escolher";
  $("#cal-b").setAttribute("aria-label", `Data da viagem: ${ui.day ? dLong(ui.day) : "nenhuma"}. Abrir o calendário de preços`);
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

/* ---------- 2. Preço por dia ---------- */
/* Os dias vêm em grupos: primeiro os da viagem, depois cada mês. "Mais barato" é sempre dentro do grupo que está na tela. */
function grupos() {
  const todos = ordem(), t = diasPadrao().filter((d) => dayOf(d)), mes = {}, G = [];
  if (t.length) G.push({ id: "viagem", nome: "Sua viagem", dias: t });
  if (todos.length > t.length) todos.forEach((d) => (mes[d.slice(0, 7)] = mes[d.slice(0, 7)] || []).push(d));
  Object.entries(mes).forEach(([k, dias]) => { const m = MESL[+k.slice(5) - 1]; G.push({ id: k, nome: m[0].toUpperCase() + m.slice(1), dias }); });
  return G;
}
function renderDays() {
  const G = grupos(), g = G.find((x) => x.id === ui.grupo && x.dias.includes(ui.day)) || G.find((x) => x.dias.includes(ui.day)) || G[0], E = $("#days"), S = $("#grupos");
  $("#quando").hidden = !g; if (!g) return;
  ui.grupo = g.id;
  const red = new Set(alertas().ap.filter((a) => !a.duvida).map((a) => a.data)), ps = g.dias.map(precoDia).filter(Boolean), min = Math.min(...ps), varia = ps.some((p) => p > min), unico = varia ? melhorDia(g.dias) : null, iguais = varia ? g.dias.filter((d) => d !== unico && precoDia(d) === min) : [];
  const f = document.activeElement, foco = f && (E.contains(f) || S.contains(f)) ? (f.dataset.day ? `[data-day="${f.dataset.day}"]` : `[data-grupo="${f.dataset.grupo}"]`) : "";
  S.hidden = G.length < 2;
  pintarEm(S, G.map((x) => `<button type="button" data-grupo="${x.id}" aria-pressed="${x === g}">${x.nome}</button>`).join(""));
  pintarEm(E, g.dias.map((d) => {
    const t = dObj(d), p = precoDia(d), alerta = red.has(d), menor = d === unico, bom = (varia && p === min) || (g.id !== "viagem" && data.cor[d] === "g"), selo = alerta ? "Alerta" : menor ? "Mais barato" : "";
    return `<button type="button" class="dia${bom ? " bom" : ""}${alerta ? " alerta" : menor ? " menor" : ""}" aria-pressed="${d === ui.day}" data-day="${d}" aria-label="${dLong(d)}, ${p ? money(p) : "sem preço"}${selo ? `, ${selo.toLowerCase()}` : ""}"><span class="dia-sem">${WD[t.getDay()].toLowerCase()}</span><span class="dia-num">${t.getDate()}</span><strong>${p ? money(p) : "—"}</strong><span class="dia-selo">${selo}</span></button>`;
  }).join(""));
  if (foco) $(`#quando ${foco}`)?.focus({ preventScroll: true });
  $("#days-h").textContent = `${ps.length ? `Total ${estimado() ? "estimado " : ""}para ${pessoas()}, voo direto.` : ""}${iguais.length ? ` ${iguais.length > 1 ? "Mesmo preço em" : "Mesmo preço no dia"} ${listaDias(iguais)}.` : ""}`;
  posDias();
}
/* leva a faixa até o dia escolhido, sempre com os dias inteiros; não mexe se a pessoa só rolou */
function posDias() {
  const E = $("#days"), w = E.clientWidth, b = $('[aria-pressed="true"]', E);
  if (!w || !b) return;
  const k = `${ui.grupo}|${ui.day}|${w}`;
  if (E._pos !== k) {
    const junto = E._pos?.startsWith(ui.grupo + "|") && E._pos.endsWith("|" + w), c = [...E.children], i = c.indexOf(b);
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
const vooDe = (id, x = dayOf(ui.day)) => x?.voos.find((v) => v.id === id) || null;
/* Os melhores do dia, no máximo 3 e sem repetir voo: o que ganha em duas coisas aparece uma vez, com os dois nomes. */
function escolhas(x) {
  if (!x?.voos.length) return [];
  const L = [], tem = (v) => L.find((e) => e.v === v), por = (l, f) => l.slice().sort((a, b) => f(a) - f(b) || a.total - b.total || !!tem(a) - !!tem(b))[0], total = (v) => v.total;
  const poe = (v, t, junto = t, mala = false) => { const e = v && tem(v); if (e) { if (junto) e.t.push(junto); } else if (v && L.length < 3) L.push({ v, t: t ? [t] : [], mala }); };
  const dir = x.voos.filter((v) => v.stops === 0), par = x.voos.filter((v) => v.stops > 0), d = por(dir, total), u = por(par, total);
  poe(x.voos.find((v) => noAlerta(v, x)), "");
  if (u && (!d || u.total < d.total - 1)) { poe(u, "Mais barato"); poe(d, "Direto mais barato"); } else poe(d, "Mais barato");
  const m = por(dir.some((v) => v.total_malas) ? dir.filter((v) => v.total_malas) : par.filter((v) => v.total_malas), (v) => v.total_malas);
  if (m) poe(m, "Com mala grande", `Com mala grande: ${money(m.total_malas)}`, true);
  poe(por(x.voos.filter((v) => v.dur_min), (v) => v.dur_min), "Mais rápido");
  while (L.length < 3) { const v = por(dir.filter((v) => !tem(v)), total) || por(par.filter((v) => !tem(v)), total); if (!v) break; poe(v, v.stops ? "Com 1 parada" : "Outro horário"); }
  return L;
}

/* ---------- 4. Lista de voos ---------- */
const noAero = (v) => !ui.aero || (v.dest === "SDU" ? "SDU" : "GIG") === ui.aero;
const nFiltros = () => [ui.direct, ui.per, ui.tar, ui.aero].filter(Boolean).length;
function visibleFlights() {
  const x = dayOf(ui.day);
  if (!x) return [];
  let l = x.voos.filter(noAero);
  if (ui.direct) l = l.filter((v) => v.stops === 0);
  if (ui.per) l = l.filter((v) => v.periodo === ui.per);
  if (ui.tar) l = l.filter((v) => v.gol && v.gol[ui.tar]);
  const key = { preco: (v) => v.stops * 1e7 + priceOf(v), valor: priceOf, saida: (v) => hm(v.dep), duracao: (v) => v.dur_min ?? 9999 }[ui.sort];
  return l.sort((a, b) => key(a) - key(b) || priceOf(a) - priceOf(b));
}
const paradaTxt = (v) => (v.stops === 0 ? "direto" : `1 parada${v.via ? " em " + esc(v.via) : ""}`);
/* a queda ou alta é do menor preço do dia: aparece junto do voo que mudou, não de outro */
const mudou = (v, x) => (!ui.tar && x.menor != null && Math.abs(v.total - x.menor) < 2 ? varTag(x.variacao) : "");
const noAlerta = (v, x) => alertas().ap.some((a) => !a.duvida && a.data === x.data && a.id === v.id);
/* cartão curto: horário, companhia, direto ou com parada, e o total. O resto abre no toque. */
function cartao(v, x, e) {
  const mala = !!e?.mala, p = mala ? v.total_malas : priceOf(v), t = e ? e.t : ui.tar ? [] : (escolhas(x).find((y) => y.v === v)?.t || []).filter((y) => /barato|rápido/.test(y));
  const selos = (noAlerta(v, x) ? `<span class="alerta">Alerta vermelho</span>` : "") + t.map((y) => `<span class="${/barato/.test(y) ? "bom" : ""}">${y}</span>`).join("");
  return `<article class="voo superficie" data-voo="${esc(v.id)}">
    ${selos ? `<div class="voo-selos">${selos}</div>` : ""}
    <span class="hora">${esc(v.dep)} → ${arrTxt(v.arr)}</span><strong class="total">${money(p)}</strong>${icon("chev")}
    <span class="voo-info"><b>${esc(v.cia)}</b>, ${paradaTxt(v)}${v.dur ? ", " + esc(durTxt(v)) : ""}</span>
    <button type="button" class="voo-abrir" data-open="${esc(v.id)}"${mala ? " data-mala" : ""} aria-label="${esc(v.cia)} ${esc(v.dep)}, ${paradaTxt(v)}, ${money(p)}${mala ? " com mala grande" : ""}: ver detalhes e comprar"></button></article>`;
}
/* dia do calendário sem horários lidos: há o preço, os horários estão no site de cada companhia */
function soPreco(x) {
  return `<div class="superficie vazio" style="padding-block:28px">${icon("clock")}<h2>${money(x.p)} para ${pessoas()}</h2><p class="apoio">Voo direto, preço visto ${vistoEm(x.em)}. Veja os horários no site da companhia.</p>
    <div class="lojas">${Object.values(LOJA).map(([nome, f]) => `<a class="botao" href="${esc(f(x.data))}" target="_blank" rel="noopener">${nome}</a>`).join("")}</div>${avDia(x.data)}</div>`;
}
function renderFlights() {
  const x = dayOf(ui.day), seco = !!x?.fora && !x.voos.length, nf = nFiltros(), E = escolhas(x), sobra = !!x && x.voos.length > E.length;
  const curto = !ui.all && !nf, l = curto ? E.map((e) => e.v) : visibleFlights(), dia = x ? dShort(x.data).toLowerCase() : "";
  $("#count").textContent = !x ? "" : seco || !x.voos.length ? dShort(x.data) : curto && sobra ? `Melhores voos de ${dia}` : `${l.length} ${l.length === 1 ? "voo" : "voos"} em ${dia}`;
  /* filtros e ordem só fazem sentido com a lista inteira aberta */
  ["#b-filtros", "#b-direto", ".ferramentas .seletor"].forEach((s) => ($(s).hidden = seco || curto || !(sobra || nf)));
  $("#f-tar").hidden = !!x?.fora;             // tarifas com mala só são lidas nos dias acompanhados
  $("#f-direct").checked = ui.direct; $("#b-direto").setAttribute("aria-pressed", ui.direct);
  $("#f-n").hidden = !nf; $("#f-n").textContent = nf; $("#ordem").value = ui.sort;
  ["per", "tar", "aero"].forEach((k) => $$(`[data-${k}]`).forEach((b) => b.setAttribute("aria-pressed", b.dataset[k] === ui[k])));
  $("#tar-info").textContent = TAR[ui.tar];
  $("#f-ver").textContent = l.length ? `Ver ${l.length} ${l.length === 1 ? "voo" : "voos"}` : "Nenhum voo"; $("#clear").disabled = !nf;
  $("#flights").classList.toggle("tres", curto);
  pintarEm($("#flights"), !x ? `<div class="vazio superficie"><h2>Escolha uma data</h2></div>` : seco ? soPreco(x)
    : l.length ? (curto ? E.map((e) => cartao(e.v, x, e)) : l.map((v) => cartao(v, x))).join("") + (nf || !sobra ? "" : `<button type="button" class="botao mais-voos" id="${curto ? "all" : "menos"}">${curto ? `Ver todos os ${x.voos.length} voos` : "Ver só os melhores"}</button>`)
    : `<div class="vazio superficie"><h2>${nf ? "Nenhum voo com esses filtros" : "Nenhum voo nesse dia"}</h2>${nf ? `<button type="button" class="botao" data-limpar>Mostrar todos</button>` : ""}</div>`);
  $("#foot").textContent = x && !seco && l.length ? `Total ${estimado() ? "estimado " : ""}para ${pessoas()}, com taxas${x.fora ? `. Preços vistos ${vistoEm(x.em)}` : ""}. Toque no voo para ver os detalhes.` : "";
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
  const x = dayOf(ui.day), v = x && vooDe(ui.open, x);
  if (!v) { pintarEm($("#voo-c"), ""); if (aberto(DVOO)) fecharDlg(DVOO); return; }
  /* quem tocou no cartão "Com mala grande" vê aqui o mesmo preço que tocou */
  const mala = !ui.tar && ui.mala && !!v.total_malas, tar = mala ? "classic" : ui.tar, n = npax(), bse = raw.viagens.find((t) => t.id === data.id)?.adultos || n, base1 = priceOf(v), p = mala ? v.total_malas : base1;
  const loja = lojaDe(v.cia), gf = safeUrl(v.link) || safeUrl(x.link_gf), buy = loja ? loja[1](x.data, data, n, v.dest) : gf;
  const comprar = buy ? `<a class="botao principal" id="comprar" href="${esc(buy)}" target="_blank" rel="noopener">${loja ? `Comprar na ${loja[0]}` : "Ver e comprar"}${icon("ext")}</a>` : "";
  const nota = v.avaliacao === "baixo" ? "O Google considera este preço baixo." : v.avaliacao === "alto" ? "O Google considera este preço alto." : "";
  const dado = (ic, t) => `<p class="linha-dado">${icon(ic)}<span>${t}</span></p>`;
  const separado = n > 1 ? `<section><h3>Comprar juntos ou separado?</h3><p class="apoio">Às vezes sobram poucos lugares no preço menor, e comprar em partes sai mais barato. Vale a pena se 1 pessoa custar menos de <b>${money(Math.round(base1 / n))}</b>.</p>
      <div class="separado">${[1, 2].filter((q) => q < n).map((q) => `<a class="chip" href="${esc(loja ? loja[1](x.data, data, q, v.dest) : gfLink(x.data, data, q, v.stops === 0))}" target="_blank" rel="noopener">Preço para ${q}${icon("ext")}</a>`).join("")}</div></section>` : "";
  pintarEm($("#voo-c"), `<section>
      <p class="apoio">${esc(dLong(x.data))}</p>
      <div class="trajeto"><div><b class="hora">${esc(v.dep)}</b><small>${esc(data.rota.de_nome)}</small></div>
        <div class="meio"><span>${esc(durTxt(v))}</span><i class="${v.stops ? "p1" : ""}"></i><span>${paradaTxt(v)}</span></div>
        <div><b class="hora">${arrTxt(v.arr)}</b><small>${v.dest === "SDU" ? "Santos Dumont" : "Galeão"}</small></div></div>
      <div class="total-bloco">${capsula(n)}<strong class="total">${money(p)}</strong>
        <p class="apoio">${n > 1 ? `${money(Math.round(p / n))} por pessoa, ` : ""}com taxas${tar ? (tar === "classic" ? " e mala grande" : ", mala grande e remarcação") : ""}</p>${!mala && mudou(v, x) ? `<p>${mudou(v, x)}</p>` : ""}
        ${n !== bse ? `<p class="apoio">Estimado para ${pessoas()}. Confira o total no site antes de pagar.</p>` : ""}</div>
      <div class="acoes">${avDia(x.data)}<button type="button" class="link" id="mandar">${icon("share")}<span>Compartilhar</span></button></div>
    </section>
    <section><h3>Antes de comprar</h3>
      ${dado("plane", `<b>${esc(v.cia)}</b>. ${x.fora ? `Preço visto ${vistoEm(x.em)}.` : v.vendedor ? "Preço da própria companhia." : `Confirme o preço no site ${loja ? "da " + loja[0] : "da companhia"} antes de pagar.`}${nota ? " " + nota : ""}`)}
      ${dado("bag", tar ? (tar === "classic" ? "Já com mala grande e escolha de assento." : "Com mala grande, e dá para remarcar ou pedir reembolso.") : v.total_malas ? `Mochila e mala de mão incluídas. Com mala grande: <b>${money(v.total_malas)}</b>.` : "Mochila e mala de mão incluídas. Mala grande é paga à parte, no site da companhia.")}
      ${dado("ext", `Você paga no site ${loja ? "da " + loja[0] : "da companhia"}, nunca aqui.${loja?.[0] === "LATAM" && gf ? ` Se ele não abrir, <a class="link" href="${esc(gf)}" target="_blank" rel="noopener">veja no Google</a>.` : ""}`)}
    </section>${golBlock(v, tar)}${separado}`);
  pintarEm($("#voo-pe"), `<div class="quanto"><strong class="total">${money(p)}</strong>${n > 1 ? `para ${pessoas(n)}` : "com taxas"}</div>${comprar}`);
  ui.zap = `${data.rota.de_nome} → ${data.rota.para_nome}, ${dLong(x.data).toLowerCase()}\n${money(p)} para ${pessoas(n)}${n > 1 ? ` (${money(Math.round(p / n))} cada)` : ""}\n${v.cia} ${v.dep}, ${v.stops === 0 ? "direto" : "1 parada"}${mala ? ", com mala grande" : ""}${buy ? `\nVer e comprar: ${buy}` : ""}`;
}
function abrirVoo(id, mala = false) {
  ui.open = id; ui.mala = mala; renderVoo();
  $("#voo .painel-corpo").scrollTop = 0; abrirDlg(DVOO); DVOO.focus({ preventScroll: true });
}
DVOO.addEventListener("close", () => { ui.open = null; ui.mala = false; });

/* ---------- Movimento ---------- */
const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
const surgir = () => { if (calmo()) return; $$("#flights .voo").slice(0, 6).forEach((c, i) => c.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: i * 35, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" })); };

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
async function mandarVoo() {
  if (navigator.share) { try { await navigator.share({ text: ui.zap }); } catch {} return; }
  open("https://wa.me/?text=" + encodeURIComponent(ui.zap), "_blank", "noopener");
}

/* ---------- Render: gráfico ---------- */
/* o gráfico só existe para os dias acompanhados */
const diaGraf = () => [ui.graf_dia, ui.day, melhorDia(diasPadrao())].find((d) => (data.dias || []).some((x) => x.data === d)) || null;
function renderChart() {
  if ($("#graf").hidden || !aberto($("#notif"))) return;
  const k = ui.chart, dia = diaGraf();
  $$("[data-chart]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.chart === k));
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
  const t = parseTs(data.atualizado_em);
  if (!t) { $("#updated").textContent = ""; return; }
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000));
  $("#updated").textContent = min < 1 ? "Atualizado agora" : min < 60 ? `Atualizado há ${min} min` : min < 1440 ? `Atualizado há ${Math.floor(min / 60)} h ${min % 60} min` : `Atualizado há ${Math.floor(min / 1440)} dia(s)`;
  const parou = velho(), diz = parou && !semRede && !primeira;   // sem internet no aparelho não dá para saber se a busca parou
  if (diz) $("#stale").textContent = `As buscas pararam. Os preços são de ${vistoEm(data.atualizado_em)} e podem ter mudado.`;
  $("#stale").hidden = !diz; $("#app .status").classList.toggle("parou", parou);
  if (parou !== renderAlerts.parou) renderAlerts();
}

/* ---------- Troca de viagem ---------- */
function renderTrips() {
  pintarEm($("#trips"), (raw.viagens || []).map((t) => `<button type="button" class="cidade" aria-pressed="${t.id === data.id}" data-trip="${esc(t.id)}"><span class="cidade-texto"><strong>${esc(t.rota.para_nome)}</strong><span class="apoio">Saindo de ${esc(t.rota.de_nome)}</span></span><span class="codigos">${esc((t.para || []).join(", "))}</span>${icon("certo")}</button>`).join(""));
}

/* ---------- Ciclo ---------- */
/* dia que veio no toque da notificação (?dia=AAAA-MM-DD): abre nele assim que houver preços */
let diaLink = /[?&]dia=(\d{4}-\d\d-\d\d)/.exec(location.search)?.[1] || null;
if (diaLink) history.replaceState(history.state, "", location.pathname);
function irDia(d) { if (data && dayOf(d) && !$("#app").hidden) { $$("dialog").filter((x) => aberto(x) && x !== DV).reverse().forEach(fecharDlg); setDay(d); scrollTo({ top: 0 }); } else diaLink = d; }
function render() {
  if (diaLink && dayOf(diaLink)) { ui.day = diaLink; diaLink = null; }
  if (!ui.day || !dayOf(ui.day)) ui.day = [alertas().b?.data, data.rota?.preferida, data.destaques?.melhor?.data, data.dias?.[0]?.data, ordem()[0]].find((d) => d && dayOf(d)) || null;
  renderTrips(); renderMeta(); renderBusca(); renderAlerts(); renderDays(); renderFlights(); renderVoo(); renderChart();
}
function setDay(d) {
  if (!d || !dayOf(d)) return;
  const outro = d !== ui.day;
  ui.day = d; ui.open = ui.graf_dia = null; ui.mala = false; ui.all = false;
  if (dayOf(d).fora) ui.tar = "";
  renderBusca(); renderDays(); renderFlights(); renderVoo(); renderChart();
  if (outro) surgir();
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
  const { b, queda } = alertas(), n = npax();
  const a = b ? { c: b.duvida ? "laranja" : "vermelho", h: b.duvida ? "Confira antes de comprar" : "Alerta vermelho", ic: "bell", p: b.total, d: b.data, s: `${dLong(b.data)}, ${b.cia} ${b.dep}` }
    : queda ? { c: "verde", h: "O preço baixou", ic: "down", p: queda.p, d: queda.data, s: `${dLong(queda.data)}. Ainda acima do seu limite.` } : null;
  const k = a && [data.id, a.c, a.d, Math.round(a.p / n)].join("|");
  if (!a || LS.getItem(AVISADO) === k) return;
  LS.setItem(AVISADO, k); if (first) return;
  $("#toast").className = `toast ${a.c}`;
  $("#toast").innerHTML = `${icon(a.ic)}<div><b>${a.h}</b><p>${money(a.p)} para ${pessoas()}</p><small>${esc(a.s)}</small></div><button type="button" class="link" data-toast-day="${esc(a.d)}">Ver</button>`;
  $("#toast").hidden = false;
  try { navigator.vibrate?.(a.c === "verde" ? 200 : [400, 150, 400]); } catch {}
  clearTimeout(notifyNew.t); notifyNew.t = setTimeout(() => ($("#toast").hidden = true), 20000);
}
/* recado curto no alto da tela (ou dentro da folha dos avisos, quando ela está aberta) */
function recado(titulo, texto) {
  if (aberto($("#notif"))) { $("#av-msg").textContent = `${titulo}. ${texto}`; return; }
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
  const verm = new Set(alertas().ap.filter((a) => !a.duvida).map((a) => a.data));   // só o alerta é vermelho no app
  $("#cal-a").innerHTML = atalho(menor, "g", "Mais barato") + atalho(maior, "r", "Mais caro");
  const meses = [], a = dObj(ds[0]), z = dObj(ds[ds.length - 1]);
  for (let t = new Date(a.getFullYear(), a.getMonth(), 1, 12); t <= z; t = new Date(t.getFullYear(), t.getMonth() + 1, 1, 12)) meses.push(t);
  $("#cal-m").innerHTML = meses.map((t) => {
    const y = t.getFullYear(), m = t.getMonth(), n = new Date(y, m + 1, 0).getDate(), nome = MESL[m][0].toUpperCase() + MESL[m].slice(1);
    const pm = ds.filter((d) => +d.slice(0, 4) === y && +d.slice(5, 7) === m + 1).map((d) => P[d]);
    const i0 = y === a.getFullYear() && m === a.getMonth() ? Math.max(1, a.getDate() - a.getDay()) : 1;   // semanas que já passaram não aparecem
    let c = "";
    for (let i = i0; i <= n; i++) {
      const d = isoDe(new Date(y, m, i, 12)), p = P[d], cor = !marc && verm.has(d) ? "al" : data.cor[d] || "", on = marc ? marc.has(d) : d === ui.day, pos = i === i0 ? ` style="grid-column:${new Date(y, m, i, 12).getDay() + 1}"` : "";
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
  LS.setItem(GUIA, "1"); $("#av-msg").textContent = "";
  await avisos(true);
  if (novo) diasMudaram();
}
async function diasMudaram() {
  const r = await salvarAviso(), t = `Avisos para ${listaDias(diasAviso())}`;
  if (r === null) return;   // ainda sem avisos neste aparelho: o sino mostra como ligar
  recado(r ? "Salvo" : "Sem conexão agora", r ? `${t}. Vale a partir da próxima busca.` : "O app tenta salvar de novo quando você abrir.");
}
$("#cal-b").addEventListener("click", () => abrirCal());
$("#cal-x").addEventListener("click", () => fecharDlg(CAL));
CAL.addEventListener("click", (e) => {
  if (e.target === CAL) { fecharDlg(CAL); return; }   // toque fora da folha
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.cal && marc) { marcar(b); return; }
  if (b.dataset.cal) { fecharDlg(CAL); setDay(b.dataset.cal); $("#cal-b").focus({ preventScroll: true }); $("#quando").scrollIntoView({ behavior: smooth(), block: "center" }); return; }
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
  if ("fechar" in b.dataset) { fecharDlg(b.closest("dialog")); return; }
  if (b.dataset.pax) { mudarPax(+b.dataset.pax); return; }
  if (b.id === "mandar") { mandarVoo(); return; }
  if ("dias" in b.dataset) { abrirCal(true); return; }
  if ("sino" in b.dataset || b.dataset.avDia) { abrirSino(b.dataset.avDia); return; }
  if (b.id === "c-quem") { renderQuem(); abrirDlg($("#quem")); $("#quem").focus(); return; }
  if (b.id === "c-onde") { abrirDlg($("#onde")); return; }
  if (b.id === "b-filtros") { abrirDlg($("#filtros")); return; }
  if (b.id === "b-direto") { ui.direct = !ui.direct; filtrou(); return; }
  if (b.dataset.trip) { setTrip(b.dataset.trip); return; }
  if (b.dataset.anda) { const E = $("#days"); E.scrollBy({ left: +b.dataset.anda * (E.clientWidth + 6), behavior: smooth() }); return; }
  if (b.dataset.grupo) {   // abre o grupo já no dia mais barato dele
    const g = grupos().find((x) => x.id === b.dataset.grupo); if (!g) return;
    const l = g.dias.filter(precoDia); ui.grupo = g.id; setDay(l.sort((x, y) => precoDia(x) - precoDia(y) || (x < y ? -1 : 1))[0] || g.dias[0]); return;
  }
  if (b.dataset.day) { setDay(b.dataset.day); return; }
  if (b.dataset.openDay) {
    const [d, id] = b.dataset.openDay.split("|");
    if (b.closest("dialog")) fecharDlg(b.closest("dialog"));
    semFiltro(); setDay(d); if (vooDe(id)) abrirVoo(id); else $("#quando").scrollIntoView({ behavior: smooth(), block: "start" });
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
  if ("tar" in b.dataset) { ui.tar = b.dataset.tar; filtrou(); return; }
  if ("aero" in b.dataset) { ui.aero = b.dataset.aero; filtrou(); return; }
  if (b.dataset.chart) { ui.chart = b.dataset.chart; renderChart(); return; }
  if (b.id === "clear" || "limpar" in b.dataset) { semFiltro(); filtrou(); }
});
const semFiltro = () => { ui.per = ui.tar = ui.aero = ""; ui.direct = false; };
const filtrou = () => { ui.open = null; renderFlights(); renderVoo(); };
$$(".folha").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) fecharDlg(d); }));   // toque fora da folha
$("#ordem").addEventListener("change", (e) => { ui.sort = e.target.value; filtrou(); });
$("#f-direct").addEventListener("change", (e) => { ui.direct = e.target.checked; filtrou(); });

document.addEventListener("visibilitychange", () => { if (!document.hidden) { limparSelo(); refresh(); } });
addEventListener("focus", () => refresh());
addEventListener("online", () => refresh());
addEventListener("scroll", () => $(".topo").classList.toggle("scrolled", scrollY > 8), { passive: true });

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
function aba(qual) {
  $$("[data-aba]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.aba === qual));
  $$("[data-parte]").forEach((p) => (p.hidden = p.dataset.parte !== qual));
  $("#notif .painel-corpo").scrollTop = 0; if (data) renderChart();
}
async function avisos(show) {
  if (!show) { fecharDlg($("#notif")); return; }
  const B = $("#av-body"), sub = await inscricao();
  $("#bell").classList.toggle("on", !!sub);
  if (data) renderAlerts();
  if (sub) {
    B.innerHTML = `<p class="av-on">${icon("check")}Avisos ligados neste aparelho</p>${limHtml()}
      <div class="guide-b"><button id="av-off" class="btn secondary" type="button">Desligar</button><button id="av-test" class="btn" type="button">Testar aviso</button></div>`;
  } else if (ios && !standalone) {
    B.innerHTML = `<ol class="av-steps"><li>Toque em <b>Compartilhar</b> (o quadrado com a seta). Se não aparecer, toque antes em <b>•••</b>.</li><li>Toque em <b>Adicionar à Tela de Início</b>.</li><li>Abra o app pelo ícone novo, toque no sino e escolha os dias.</li></ol><p class="fine left">No iPhone, a Apple só libera avisos para apps na Tela de Início (iOS 16.4 ou mais novo).</p>`;
  } else if (!temPush) {
    B.innerHTML = `<p class="av-warn">Este navegador não aceita avisos. Abra o app no Chrome, Edge ou Safari atualizado.</p>`;
  } else if (Notification.permission === "denied") {
    B.innerHTML = `<p class="av-warn">Os avisos estão bloqueados para este app. Libere em ${ios ? "Ajustes" : "Configurações"} → Notificações (ou no cadeado ao lado do endereço, no computador) e toque no sino de novo.</p>`;
  } else {
    B.innerHTML = `${limHtml()}<div class="guide-b"><button id="av-on" class="btn" type="button">${icon("bell")}Ligar avisos</button></div><p class="fine left">Quando o celular perguntar, toque em <b>Permitir</b>.</p>`;
  }
  aba("meus"); abrirDlg($("#notif"));
}
async function ligar() {
  const btn = $("#av-on"); btn.disabled = true; btn.textContent = "Ligando…";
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
  if (b.id === "av-test") (await swReg()).showNotification("🔴 ALERTA VERMELHO (teste)", { body: "É assim que ele chega. Toque para abrir o app.", icon: "alerta-192.png", badge: "badge-96.png", tag: "teste", requireInteraction: true, vibrate: [400, 150, 400, 150, 400] });
});
$("#notif").addEventListener("input", (e) => { if (e.target.id === "lim") $("#lim-v").textContent = money(+e.target.value); });
$("#notif").addEventListener("change", async (e) => {
  if (e.target.id !== "lim") return;
  LS.setItem(LIM, e.target.value);
  renderAlerts(); renderDays(); renderFlights();
  const r = await salvarAviso(), s = $("#notif .lim small"); if (r === null || !s) return;
  s.textContent = r ? "Salvo ✓ Vale a partir da próxima busca." : "Sem conexão agora. O app tenta salvar de novo quando você abrir.";
});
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
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data === "aviso") { refresh(true); scrollTo({ top: 0 }); } else if (e.data?.dia) irDia(e.data.dia); });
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
  ["#melhor .melhor", "A melhor opção de hoje", "O menor preço da viagem, com o botão para comprar. Se ficar vermelho, chegou no seu preço."],
  [".busca", "Sua viagem", "Mude as pessoas e todos os totais mudam. Em “Quando?” há o calendário com todos os preços."],
  ["#quando", "O preço de cada dia", "Toque em um dia para ver os voos dele. O mais barato vem marcado em verde."],
  ["#flights .voo", "Os melhores voos", "Toque em um para ver a mala, o aeroporto e o preço por pessoa."],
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
  $("#t-next").textContent = passo === PASSOS.length - 1 ? "Ligar avisos" : "Próximo";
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
let cena = null, cenaApp = null;
const nomeLugar = (id) => (id === "JPA" ? "João Pessoa" : "Rio");
const montarGlobo = (c) => { try { return Globo.montar(c, { lugares: LUGARES, destinos: [], nome: nomeLugar, aoEscolher: null }); } catch { return null; } };
function globo() {
  if (cena || aberto(DV) || $("#gate").hidden) return;
  cena = montarGlobo($("#globe")); cena?.rota(["JPA", "GIG"]);
}
function semGlobo() { cena?.parar(); cena = null; }
function globoRota() {
  cenaApp = cenaApp || montarGlobo($("#globo"));
  const de = data?.de?.[0] === "JPA" || !data ? "JPA" : "GIG"; cenaApp?.rota(de === "JPA" ? ["JPA", "GIG"] : ["GIG", "JPA"]);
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
