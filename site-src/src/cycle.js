/* The cycle page: a checklist of what the earlier bottoms looked like, four cycles laid over each other from their
   peaks, bitcoin against the Nasdaq-100. Everything measured from history comes in cycle.json, rebuilt by the GitHub
   job (tools/cycle.py); the page adds the live price and decides which conditions are met. No sign-in, no manual input. */
(() => {
"use strict";
const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const DAY = 864e5;
const HL = "https://api.hyperliquid.xyz/info", SPOT = "@142";

/* ---------- small helpers (all data goes in as text, never as markup) ---------- */
function h(tag, attrs, ...kids){
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)){
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const kid of kids.flat()){
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function sv(tag, attrs, text){
  const el = document.createElementNS(NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
}
const fmt = (d) => new Intl.NumberFormat("ru-RU", {minimumFractionDigits: d, maximumFractionDigits: d});
const nf0 = fmt(0), nf1 = fmt(1), nf2 = fmt(2);
const num = (v) => typeof v === "number" && isFinite(v) ? v : null;
const isD = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v + "T00:00:00Z"));
const usd = (v) => "$" + nf0.format(v);
const signed = (v, f) => (v > 0 ? "+" : v < 0 ? "−" : "") + f.format(Math.abs(v));
const pct = (v, f = nf1) => signed(v, f) + "%";
const utc = (iso) => Date.parse(iso + "T00:00:00Z");
const isoOf = (t) => new Date(t).toISOString().slice(0, 10);
const today = () => isoOf(Date.now());
const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const MONTH = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTH_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const dShort = (iso) => { const [y, m, d] = iso.split("-").map(Number); return d + " " + MON[m - 1] + " " + y; };
const dFull = (iso) => { const [y, m, d] = iso.split("-").map(Number); return d + " " + MONTH[m - 1] + " " + y; };
const dMonth = (iso) => { const [y, m] = iso.split("-").map(Number); return MONTH_NOM[m - 1] + " " + y; };
function plural(n, one, few, many){
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
}
const nDays = (n) => nf0.format(n) + " " + plural(n, "день", "дня", "дней");
const clock = (t) => new Date(t).toLocaleTimeString("ru-RU", {hour: "2-digit", minute: "2-digit"});
function when(t){
  const d = new Date(t), now = new Date();
  const same = d.toDateString() === now.toDateString();
  return (same ? "сегодня" : d.getDate() + " " + MONTH[d.getMonth()]) + " в " + clock(t);
}
function set(id, text){ $(id).textContent = text; }
function tint(el, v){ el.classList.remove("up", "down"); if (v > 0) el.classList.add("up"); else if (v < 0) el.classList.add("down"); }

/* ---------- state ---------- */
let C = null;                 // cycle.json
let L = null;                 // live price {price, at}
let fails = 0, loaded = false;
let ovMode = "dd";
try { if (localStorage.getItem("desk.cx.mode") === "mv") ovMode = "mv"; } catch (e){}

async function getJson(url, ms){
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {cache: "no-store", signal: ctl.signal});
    if (!r.ok) throw new Error("http " + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}
function sane(d){
  try {
    const okPt = (p) => p && isD(p.d) && num(p.px) > 0;
    if (!d || d.v !== 1 || !num(d.close.v) || !isD(d.close.d) || isNaN(Date.parse(d.updated))) return false;
    const lv = d.live;
    if (!(num(lv.realized.v) > 0) || !isD(lv.realized.d) || !(num(lv.ma200) > 0) || !(num(lv.ma200base) > 0) || !(num(lv.w200) > 0) || !(num(lv.w200base) > 0)) return false;
    for (const s of [lv.rsiW, lv.rsiM]) if (num(s.ag) == null || num(s.al) == null || !(num(s.prev) > 0)) return false;
    const c = d.cur;
    if (!okPt(c.peak) || !okPt(c.low) || !Array.isArray(c.ddLine) || c.ddLine.length < 30 || !Array.isArray(c.mvLine) || !c.min || !c.now || !c.runs) return false;
    if (!Array.isArray(d.cycles) || d.cycles.length < 2 || d.cycles.length > 6) return false;
    for (const x of d.cycles) if (!okPt(x.peak) || !okPt(x.low) || !(num(x.days) > 0) || num(x.dd) == null || !Array.isArray(x.ddLine) || !Array.isArray(x.mvLine) || !x.min || !x.back) return false;
    return true;
  } catch (e){ return false; }
}
async function loadData(){
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname), repo = location.pathname.split("/")[1];
  let got = null;
  // the "data" branch is refreshed every couple of hours; the copy next to the page once a day
  for (const u of [m && repo ? "https://raw.githubusercontent.com/" + m[1] + "/" + repo + "/data/cycle.json" : "", "cycle.json"]){
    if (!u) continue;
    try {
      const d = await getJson(u, 9000);
      if (sane(d) && (!got || Date.parse(d.updated) > Date.parse(got.updated))) got = d;
      if (got && Date.now() - Date.parse(got.updated) < 6 * 3600e3) break;
    } catch (e){}
  }
  if (got) C = got;
  loaded = true;
  render(true);
}
async function tick(){
  if (document.hidden) return;
  try {
    const r = await fetch(HL, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({type: "spotMetaAndAssetCtxs"})});
    const j = await r.json();
    const c = j[1].find((x) => x.coin === SPOT), px = c ? (+c.midPx || +c.markPx) : 0;
    if (!(px > 1000)) throw new Error("price");
    L = {price: px, at: Date.now()};
    fails = 0;
  } catch (e){
    fails++;
    if (L && Date.now() - L.at > 120000) L = null;
  }
  render(false);
}

/* ---------- today's numbers: the job's history plus the live price ---------- */
function view(){
  const live = !!L, P = live ? L.price : C.close.v, t = today();
  const cur = C.cur, lv = C.live, rp = lv.realized.v;
  let peak = cur.peak, low = cur.low, lowR = cur.lowR;
  if (live && P > peak.px){ peak = {d: t, px: P}; low = {d: t, px: P}; lowR = P / rp; }
  else if (live && P < low.px){ low = {d: t, px: P}; lowR = P / rp; }
  const ma200 = live ? (lv.ma200base + P) / 200 : lv.ma200;
  const w200 = live ? (lv.w200base + P) / 200 : lv.w200;
  const step = (s) => { const c = P - s.prev, g = (s.ag * 13 + Math.max(c, 0)) / 14, l = (s.al * 13 + Math.max(-c, 0)) / 14; return l === 0 ? 100 : 100 - 100 / (1 + g / l); };
  const now = {
    dd: (P / peak.px - 1) * 100, mvrv: P / rp, mayer: P / ma200, w200: (P / w200 - 1) * 100,
    rsiW: live ? step(lv.rsiW) : cur.now.rsiW, rsiM: live ? step(lv.rsiM) : cur.now.rsiM,
    puell: cur.now.puell, fng: cur.now.fng, vol: cur.now.vol,
  };
  // the cycle's extreme so far; a live value that undercuts it takes its place
  const ext = (k, v) => { const m = cur.min[k]; return m && num(m.v) != null && !(v < m.v) ? m : (v == null ? null : {v, d: t}); };
  const min = {
    mayer: ext("mayer", now.mayer), w200: ext("w200", now.w200), rsiW: ext("rsiW", now.rsiW), rsiM: ext("rsiM", now.rsiM),
    puell: cur.min.puell || null, fng: cur.min.fng || null, vol: cur.min.vol || null,
  };
  const eta = C.halving && isD(C.halving.eta) ? C.halving.eta : null;
  return {live, P, t, peak, low, lowR, ma200, w200, rp, now, min,
    days: daysBetween(peak.d, t), lowDay: daysBetween(peak.d, low.d), ddMin: (low.px / peak.px - 1) * 100,
    toHalving: eta ? daysBetween(t, eta) : null, eta,
    closeAge: daysBetween(C.close.d, t), fileAge: (Date.now() - Date.parse(C.updated)) / DAY};
}

/* ---------- the checklist ---------- */
const f2 = (v) => nf2.format(v), f1 = (v) => nf1.format(v), f0 = (v) => nf0.format(v);
const times = (v) => "×" + nf1.format(v);
const yearOf = (c) => c.low.d.slice(0, 4);
function groups(V){
  const cs = C.cycles, cur = C.cur, R = C.rules || {hold: 14, quiet: 60};
  const stale = V.closeAge > 3;                       // the daily history stopped coming: nothing that leans on it is judged
  const past = (get, f) => cs.map((c) => { const v = get(c); return v == null ? "—" : f(v); });
  const vals = (get) => cs.map(get).filter((v) => v != null);
  const atMost = (v, get) => { const p = vals(get); return v == null || !p.length ? null : v <= Math.max(...p); };   // not milder than the mildest earlier bottom
  const atLeast = (v, get) => { const p = vals(get); return v == null || !p.length ? null : v >= Math.min(...p); };
  const judge = (ok, dead) => stale || dead ? null : ok;
  const extreme = (m, f) => m ? [h("span", {class: "cx-x", text: f(m.v)}), h("span", {class: "sub", text: m.d === V.t ? "сегодня, по живой цене" : dShort(m.d)})] : "—";
  const fngOld = !V.now.fng || daysBetween(V.now.fng.d, V.t) > 3;
  const volOld = !V.now.vol || daysBetween(V.now.vol.d, V.t) > 3;
  const fail = (k, word) => { const f = cur.failed && cur.failed[k]; return f ? "В этом цикле уже было: " + nDays(f.days) + " " + word + ", до " + dShort(f.to) + "." : ""; };
  const gap = (level) => { const d = (V.P / level - 1) * 100; return "цена " + (d >= 0 ? "выше на " : "ниже на ") + nf1.format(Math.abs(d)) + "%"; };
  const after = (get) => past(get, (v) => v <= 3 ? "сразу" : f0(v));
  const run = (n) => h("span", {class: "cx-x", text: f0(Math.min(n, R.hold)) + " из " + R.hold});
  const ratio = C.ndx && C.ndx.ratio && isD(C.ndx.ratio.d) ? C.ndx.ratio : null;
  const ratioOld = !ratio || daysBetween(ratio.d, V.t) > 6 || daysBetween(C.ndx.last.d, V.t) > 8;

  const G = [
    {key: "time", name: "Время", q: "Прошло ли столько же, сколько до прошлых доньев",
     rule: "Выполнено, если от пика прошло не меньше дней, чем до самого раннего из прошлых доньев, а до халвинга осталось не больше, чем перед самым дальним из них.",
     cols: ["Сейчас", "В этом цикле", "На прошлых доньях"],
     rows: [
      {name: "Дней от пика цикла", sub: "пик " + usd(V.peak.px) + ", " + dFull(V.peak.d),
       now: f0(V.days), ext: [h("span", {class: "cx-x", text: "минимум на " + V.lowDay + "-й день"}), h("span", {class: "sub", text: usd(V.low.px) + ", " + dShort(V.low.d)})],
       past: past((c) => c.days, f0), ok: atLeast(V.days, (c) => c.days)},
      {name: "Дней до халвинга", sub: V.eta ? "ожидается около " + dFull(V.eta) + ", по высоте блока" : "дата халвинга не загрузилась",
       now: V.toHalving == null ? "—" : f0(V.toHalving), ext: "—",
       past: past((c) => c.toHalving, f0), ok: atMost(V.toHalving, (c) => c.toHalving)},
     ]},
    {key: "depth", name: "Глубина", q: "Упала ли цена так же глубоко",
     rule: "Выполнено, если показатель в этом цикле дошёл хотя бы до самого мягкого из трёх прошлых доньев.",
     cols: ["Сейчас", "Крайнее в этом цикле", "На прошлых доньях"],
     rows: [
      {name: "Просадка от пика", sub: "по самой высокой и самой низкой цене сделки",
       now: pct(V.now.dd), ext: extreme({v: V.ddMin, d: V.low.d}, pct),
       past: past((c) => c.dd, pct), ok: judge(atMost(V.ddMin, (c) => c.dd))},
      {name: "Цена к реализованной, MVRV", sub: "реализованная цена " + usd(V.rp) + " на " + dShort(C.live.realized.d) + "; ниже 1 рынок в среднем в убытке",
       now: f2(V.now.mvrv), ext: extreme(V.lowR ? {v: V.lowR, d: V.low.d} : null, f2),
       past: past((c) => c.lowR, f2), ok: judge(atMost(V.lowR, (c) => c.lowR))},
      {name: "Дней с закрытием ниже реализованной цены", sub: V.P < V.rp ? "сегодня цена тоже ниже" : "сегодня цена выше",
       now: f0(cur.below), ext: "—",
       past: past((c) => c.below, f0), ok: judge(atLeast(cur.below, (c) => c.below))},
      {name: "Цена к 200-дневной средней", sub: "множитель Майера; средняя " + usd(V.ma200),
       now: f2(V.now.mayer), ext: extreme(V.min.mayer, f2),
       past: past((c) => c.min.mayer && c.min.mayer.v, f2), ok: judge(atMost(V.min.mayer && V.min.mayer.v, (c) => c.min.mayer && c.min.mayer.v))},
      {name: "Цена к 200-недельной средней", sub: "средняя " + usd(V.w200),
       now: pct(V.now.w200), ext: extreme(V.min.w200, pct),
       past: past((c) => c.min.w200 && c.min.w200.v, pct), ok: judge(atMost(V.min.w200 && V.min.w200.v, (c) => c.min.w200 && c.min.w200.v))},
      {name: "Доход майнеров к среднему за год", sub: "множитель Пуэлла",
       now: V.now.puell == null ? "—" : f2(V.now.puell), nowSub: V.now.puell == null ? "" : "за " + dShort(C.close.d), ext: extreme(V.min.puell, f2),
       past: past((c) => c.min.puell && c.min.puell.v, f2), ok: judge(atMost(V.min.puell && V.min.puell.v, (c) => c.min.puell && c.min.puell.v))},
     ]},
    {key: "cap", name: "Капитуляция", q: "Были ли страх и вынужденные продажи",
     rule: "Выполнено, если показатель в этом цикле дошёл хотя бы до самого мягкого значения прошлых медвежьих рынков.",
     cols: ["Сейчас", "Крайнее в этом цикле", "В прошлых медвежьих рынках"],
     rows: [
      {name: "Недельный RSI", sub: "14 недель, по закрытиям недели",
       now: f1(V.now.rsiW), ext: extreme(V.min.rsiW, f1),
       past: past((c) => c.min.rsiW && c.min.rsiW.v, f1), ok: judge(atMost(V.min.rsiW && V.min.rsiW.v, (c) => c.min.rsiW && c.min.rsiW.v))},
      {name: "Месячный RSI", sub: "14 месяцев, по закрытиям месяца",
       now: f1(V.now.rsiM), ext: extreme(V.min.rsiM, f1),
       past: past((c) => c.min.rsiM && c.min.rsiM.v, f1), ok: judge(atMost(V.min.rsiM && V.min.rsiM.v, (c) => c.min.rsiM && c.min.rsiM.v))},
      {name: "Индекс страха и жадности", sub: "история с февраля 2018 года, поэтому прошлых случаев два",
       now: fngOld ? "—" : f0(V.now.fng.v), nowSub: fngOld ? "" : "за " + dShort(V.now.fng.d), ext: extreme(V.min.fng, f0),
       past: past((c) => c.min.fng && c.min.fng.v, f0), ok: judge(atMost(V.min.fng && V.min.fng.v, (c) => c.min.fng && c.min.fng.v), fngOld)},
      {name: "Всплеск объёма", sub: "объём за день к среднему за 90 дней до него, Bitstamp",
       now: volOld ? "—" : times(V.now.vol.v), nowSub: volOld ? "" : "за " + dShort(V.now.vol.d), ext: extreme(V.min.vol, times),
       past: past((c) => c.min.vol && c.min.vol.v, times), ok: judge(atLeast(V.min.vol && V.min.vol.v, (c) => c.min.vol && c.min.vol.v), volOld)},
     ]},
    {key: "turn", name: "Разворот", q: "Подтверждено ли, что дно позади",
     rule: "Выполнено после " + R.hold + " закрытий подряд выше уровня; для отношения к Nasdaq-100 после " + R.quiet + " дней без нового минимума. Справа: через сколько дней после дна это случалось раньше.",
     cols: ["Уровень", "Закрытий выше подряд", "Через сколько дней после дна"],
     rows: [
      {name: "Цена выше реализованной", sub: fail("realized", "выше"),
       now: usd(V.rp), nowSub: gap(V.rp), ext: run(cur.runs.realized),
       past: after((c) => c.back.realized), ok: judge(cur.runs.realized >= R.hold)},
      {name: "Цена выше 200-дневной средней", sub: fail("ma200", "выше"),
       now: usd(V.ma200), nowSub: gap(V.ma200), ext: run(cur.runs.ma200),
       past: after((c) => c.back.ma200), ok: judge(cur.runs.ma200 >= R.hold)},
      {name: "Цена выше 200-недельной средней", sub: fail("w200", "выше"),
       now: usd(V.w200), nowSub: gap(V.w200), ext: run(cur.runs.w200),
       past: after((c) => c.back.w200), ok: judge(cur.runs.w200 >= R.hold)},
      {name: "Биткойн к Nasdaq-100 перестал обновлять минимум", sub: ratio ? "минимум отношения был " + dShort(ratio.min.d) : "данные по индексу не загрузились",
       now: ratio ? f2(ratio.v) : "—", nowSub: ratio ? "отношение на " + dShort(ratio.d) : "", ext: ratio ? h("span", {class: "cx-x", text: f0(Math.min(ratio.since, R.quiet)) + " из " + R.quiet + " дней"}) : "—",
       cols: ["Отношение", "Дней без нового минимума", null],
       past: past((c) => c.ratioLag, (v) => v <= 3 ? "сразу" : f0(v)), ok: judge(ratio ? ratio.since >= R.quiet : null, ratioOld)},
     ]},
  ];
  if (stale) for (const g of G) if (g.key !== "time") for (const r of g.rows){ r.now = "—"; r.nowSub = ""; if (g.key === "turn") r.ext = "—"; }
  return G;
}
function dot(ok){ return h("i", {class: "cx-dot" + (ok === true ? " ok" : ok == null ? " na" : ""), "aria-hidden": "true"}); }
function renderList(G){
  const box = $("listBox"), years = C.cycles.map(yearOf);
  const kids = [];
  for (const g of G){
    const judged = g.rows.filter((r) => r.ok != null), met = judged.filter((r) => r.ok).length;
    const head = h("div", {class: "cx-ghead"}, h("h3", {text: g.name}),
      h("span", {class: "cx-count", text: judged.length ? met + " из " + judged.length : "нет данных"}), h("p", {class: "cx-rule", text: g.rule}));
    const cols = h("div", {class: "cx-cols", "aria-hidden": "true"}, h("span", {text: "Показатель"}), h("span", {text: g.cols[0]}), h("span", {text: g.cols[1]}),
      h("span", {text: g.cols[2]}), h("span", {text: "Условие"}));
    const rows = g.rows.map((r) => {
      const lab = (i) => (r.cols && r.cols[i]) || g.cols[i];
      return h("div", {class: "cx-row"},
        h("div", {class: "cx-name"}, r.name, r.sub ? h("span", {class: "sub", text: r.sub}) : null),
        h("div", {class: "cx-cell"}, h("div", {class: "cx-lab", text: lab(0)}), h("span", {class: "cx-v", text: r.now}), r.nowSub ? h("span", {class: "sub", text: r.nowSub}) : null),
        h("div", {class: "cx-cell"}, h("div", {class: "cx-lab", text: lab(1)}), r.ext),
        h("div", {class: "cx-cell wide"}, h("div", {class: "cx-lab", text: lab(2)}),
          h("div", {class: "cx-past"}, r.past.map((p, i) => h("span", null, h("i", {text: years[i]}), p)))),
        h("div", {class: "cx-st" + (r.ok ? " ok" : "")}, dot(r.ok), r.ok === true ? "выполнено" : r.ok === false ? "не выполнено" : "нет свежих данных"));
    });
    kids.push(h("div", {class: "cx-group", id: "g-" + g.key}, head, cols, rows));
  }
  box.replaceChildren(...kids);
}
function renderScore(G){
  const tiles = [], said = [];
  const words = {
    time: ["По времени до сроков прошлых доньев ещё далеко.", "По времени сроки прошлых доньев наступили частично.", "По времени срок прошлых доньев уже наступил."],
    depth: ["По глубине падение мельче, чем на любом из прошлых доньев.", "По глубине до прошлых доньев дошла только часть показателей.", "По глубине падение такое же, как на прошлых доньях."],
    cap: ["Капитуляции, какая была в прошлых медвежьих рынках, не видно.", "Признаки капитуляции есть, но не все.", "Страх и продажи такие же, как в прошлых медвежьих рынках."],
    turn: ["Разворот пока ничем не подтверждён.", "Разворот подтверждён частично.", "Разворот подтверждён всеми условиями."],
  };
  for (const g of G){
    const judged = g.rows.filter((r) => r.ok != null), met = judged.filter((r) => r.ok).length, n = judged.length;
    tiles.push(h("a", {class: "tile cx-score", href: "#g-" + g.key},
      h("div", {class: "lab", text: g.name}),
      h("div", {class: "tile-v"}, n ? String(met) : "—", n ? h("small", {text: "из " + n}) : null),
      h("div", {class: "cx-dots", role: "img", "aria-label": n ? "выполнено " + met + " из " + n : "нет данных"}, g.rows.map((r) => dot(r.ok))),
      h("div", {class: "tile-s", text: g.q})));
    if (n) said.push(words[g.key][met === 0 ? 0 : met === n ? 2 : 1] + (met > 0 && met < n ? " Выполнено " + met + " из " + n + "." : ""));
  }
  $("scoreTiles").replaceChildren(...tiles);
  set("verdict", said.join(" "));
}
function renderHow(){
  const R = C.rules || {hold: 14, quiet: 60};
  const items = [
    "«Выполнено» значит, что показатель в этом цикле дошёл хотя бы до самого мягкого из трёх прошлых доньев. Это сравнение с тремя случаями, а не прогноз.",
    "Пик и минимум цикла берутся по самой высокой и самой низкой цене сделки, как на главной странице: у прошлых циклов по свечам Bitstamp, у текущего по свечам Hyperliquid.",
    "Средние и RSI считаются по закрытиям дня в 00:00 UTC. Неделя идёт с понедельника по воскресенье. В строке «сейчас» текущий день, неделя и месяц считаются по живой цене.",
    "Реализованная цена: средняя цена, по которой все биткойны последний раз двигались в блокчейне, то есть средняя цена покупки всего рынка. Она считается как закрытие дня, делённое на MVRV от Coin Metrics.",
    "Доход майнеров к среднему за год: выпуск монет за день в долларах, делённый на его средний уровень за 365 дней.",
    "Всплеск объёма: объём торгов за день на Bitstamp, делённый на средний объём за 90 дней до него. Для прошлых циклов берётся самый большой всплеск за 30 дней до дна и 3 дня после, для текущего за всё падение.",
    "Разворот: цена считается вернувшейся выше уровня после " + R.hold + " закрытий подряд выше него. Отношение к Nasdaq-100 считается развернувшимся после " + R.quiet + " дней без нового минимума.",
    "Цикл 2011 года в сравнение не входит: биржевых данных за его начало нет.",
    "Если дневные данные старше трёх дней, условие показывается как «нет свежих данных» и в сводку не входит.",
  ];
  $("how").replaceChildren(...items.map((t) => h("li", {text: t})));
}

/* ---------- a line chart drawn by hand: its x axis is not time, so the chart library of the main page does not fit ---------- */
function drawChart(host, cfg){
  const W = Math.max(300, Math.round(host.clientWidth || 600)), narrow = W < 560;
  const H = Math.round(Math.min(narrow ? 310 : 420, Math.max(250, W * (narrow ? 0.8 : 0.42))));
  const m = {l: 44, r: cfg.pad != null ? cfg.pad : narrow ? 46 : 66, t: 20, b: 30};
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const X = cfg.x, Y = cfg.y;
  const fx = (v) => m.l + (v - X.min) / (X.max - X.min) * iw;
  const ty = Y.log ? Math.log : (v) => v;
  const fy = (v) => m.t + (ty(Y.max) - ty(v)) / (ty(Y.max) - ty(Y.min)) * ih;
  const svg = sv("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": cfg.label});
  for (const b of cfg.bands || []){
    const x0 = Math.max(fx(b.x0), m.l), x1 = Math.min(fx(b.x1), m.l + iw);
    if (x1 <= x0) continue;
    svg.append(sv("rect", {x: x0, y: m.t, width: x1 - x0, height: ih, class: b.cls}));
    if (b.text) svg.append(sv("text", {x: (x0 + x1) / 2, y: m.t - 6, class: "cx-axt", "text-anchor": "middle"}, b.text));
  }
  for (const t of Y.ticks){
    const y = Math.round(fy(t.v)) + 0.5;
    svg.append(sv("line", {x1: m.l, x2: m.l + iw, y1: y, y2: y, class: t.ref ? "cx-ref" : "cx-gr"}));
    svg.append(sv("text", {x: m.l - 8, y: y + 4, class: "cx-ax", "text-anchor": "end"}, t.label));
    if (t.note && !narrow) svg.append(sv("text", {x: m.l + 6, y: y - 6, class: "cx-axt"}, t.note));
  }
  for (const t of X.ticks){
    if (t.v < X.min || t.v > X.max) continue;
    svg.append(sv("text", {x: fx(t.v), y: H - 9, class: "cx-ax", "text-anchor": "middle"}, t.label));
  }
  const ends = [];
  for (const s of cfg.series){
    const pts = s.pts.filter((p) => p[1] != null && p[0] >= X.min && p[0] <= X.max && (!Y.log || p[1] > 0));
    if (pts.length < 2) continue;
    const dPath = pts.map((p, i) => (i ? "L" : "M") + fx(p[0]).toFixed(1) + " " + fy(Math.min(Math.max(p[1], Y.min), Y.max)).toFixed(1)).join("");
    svg.append(sv("path", {d: dPath, class: "cx-ln" + (s.now ? " now" : ""), style: "stroke:" + s.color}));
    const last = pts[pts.length - 1];
    ends.push({s, x: fx(last[0]), y: fy(Math.min(Math.max(last[1], Y.min), Y.max))});
  }
  for (const k of cfg.marks || []){
    if (k.y == null || k.x < X.min || k.x > X.max) continue;
    svg.append(sv("circle", {cx: fx(k.x), cy: fy(Math.min(Math.max(k.y, Y.min), Y.max)), r: k.now ? 5.5 : 4.5, class: "cx-mk", style: "fill:" + k.color}));
  }
  // names at the right end of every line, pushed apart so they never sit on each other
  ends.sort((a, b) => a.y - b.y);
  let prevY = -1e9;
  for (const e of ends){
    if (!e.s.name) continue;
    let y = e.y;
    if (e.x > m.l + iw - 30){ y = Math.max(y, prevY + 14); prevY = y; }      // only the names that share the right edge can collide
    const tx = Math.min(e.x + 9, W - m.r + 9);
    svg.append(sv("text", {x: tx, y: y + 4, class: "cx-lb" + (e.s.now ? " now" : "")}, e.s.name));
  }
  // the hover layer: a crosshair and a dot on every line, the values go to the line of text above the chart
  const cross = sv("line", {y1: m.t, y2: m.t + ih, class: "cx-cross", visibility: "hidden"});
  const dots = cfg.series.map((s) => sv("circle", {r: 4, class: "cx-mk", style: "fill:" + s.color, visibility: "hidden"}));
  svg.append(cross, ...dots);
  const hit = sv("rect", {x: m.l, y: m.t, width: iw, height: ih, fill: "transparent"});
  svg.append(hit);
  const show = (ev) => {
    const box = svg.getBoundingClientRect();
    const xv = cfg.snap(X.min + ((ev.clientX - box.left) * (W / box.width) - m.l) / iw * (X.max - X.min));
    if (xv == null) return;
    cross.setAttribute("x1", fx(xv)); cross.setAttribute("x2", fx(xv)); cross.setAttribute("visibility", "visible");
    cfg.series.forEach((s, i) => {
      const v = s.at(xv);
      if (v == null || (Y.log && !(v > 0))){ dots[i].setAttribute("visibility", "hidden"); return; }
      dots[i].setAttribute("cx", fx(xv)); dots[i].setAttribute("cy", fy(Math.min(Math.max(v, Y.min), Y.max))); dots[i].setAttribute("visibility", "visible");
    });
    cfg.read(xv);
  };
  const hide = () => { cross.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); cfg.read(null); };
  hit.addEventListener("pointermove", show);
  hit.addEventListener("pointerdown", show);
  hit.addEventListener("pointerleave", hide);
  host.replaceChildren(svg);
  cfg.read(null);
}

/* ---------- four cycles from their peaks ---------- */
const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
function renderOverlay(V){
  const span = (C.rules && C.rules.span) || 700, mv = ovMode === "mv";
  const key = mv ? "mvLine" : "ddLine";
  const label = (c) => c.peak.d.slice(0, 4) + "–" + c.low.d.slice(0, 4);
  const curPts = C.cur[key].map((v, i) => [i, v]);
  const liveV = mv ? V.now.mvrv : V.now.dd;
  if (V.live && V.days > curPts.length - 1) curPts.push([V.days, liveV]);
  const narrow = ($("ovChart").clientWidth || 600) < 560;
  const short = (c) => "’" + c.peak.d.slice(2, 4) + "–’" + c.low.d.slice(2, 4);
  const series = C.cycles.map((c, i) => ({name: narrow ? short(c) : label(c), full: label(c), color: COLORS[i], pts: c[key].map((v, j) => [j, v]), at: (x) => c[key][x] == null ? null : c[key][x]}));
  series.push({name: "сейчас", full: "сейчас", color: "var(--ink)", now: true, pts: curPts, at: (x) => { const p = curPts[x]; return p ? p[1] : null; }});
  const marks = C.cycles.map((c, i) => ({x: c.days, y: mv ? c.lowR : c.dd, color: COLORS[i]}));
  marks.push({x: V.lowDay, y: mv ? V.lowR : V.ddMin, color: "var(--ink)", now: true});
  const ds = C.cycles.map((c) => c.days), d0 = Math.min(...ds), d1 = Math.max(...ds);
  const f = mv ? (v) => nf2.format(v) : (v) => pct(v);
  const read = (x) => {
    const day = x == null ? Math.min(V.days, curPts.length - 1) : x;
    const parts = series.map((s) => { const v = s.at(day); return v == null ? null : s.full + ": " + f(v); }).filter(Boolean);
    set("ovRead", (x != null ? "" : day === V.days ? "Сегодня, " : "Последнее закрытие, ") + day + "-й день от пика. " + parts.join(" · "));
  };
  drawChart($("ovChart"), {
    label: mv ? "Цена к реализованной цене в четырёх циклах, по дням от пика" : "Просадка от пика в четырёх циклах, по дням от пика",
    x: {min: 0, max: span, ticks: [0, 100, 200, 300, 400, 500, 600, 700].filter((v) => v <= span).map((v) => ({v, label: v === 0 ? "пик" : String(v)}))},
    y: mv ? {log: true, min: 0.4, max: 7, ticks: [{v: 0.5, label: "0,5"}, {v: 1, label: "1", ref: true, note: "реализованная цена"}, {v: 2, label: "2"}, {v: 4, label: "4"}]}
          : {min: -92, max: 4, ticks: [0, -20, -40, -60, -80].map((v) => ({v, label: v === 0 ? "0%" : "−" + Math.abs(v) + "%"}))},
    bands: [{x0: d0, x1: d1, cls: "cx-zone", text: "дно прошлых циклов"}],
    series, marks, read, pad: narrow ? 52 : 80,
    snap: (x) => Math.max(0, Math.min(span, Math.round(x))),
  });
  $("ovLegend").replaceChildren(
    ...C.cycles.map((c, i) => h("span", null, h("i", {class: "cx-sw", style: "background:" + COLORS[i]}), label(c))),
    h("span", null, h("i", {class: "cx-sw now"}), "текущий цикл"),
    h("span", null, h("i", {class: "cx-sw zone"}), "дно прошлых циклов, " + d0 + "–" + d1 + "-й день"));
  set("ovNote", (mv ? "Отношение цены закрытия к реализованной цене (MVRV), шкала логарифмическая. " : "Линии идут по закрытиям дня, поэтому не доходят до самой низкой цены. ")
    + "Кружок отмечает минимум цикла по самой низкой цене сделки. По горизонтали дни от пика.");
  const tb = $("ovTable").tBodies[0];
  const row = (name, pk, lw, days, dd, r, liveRow) => h("tr", {class: liveRow ? "cx-live" : null},
    h("td", {text: name}), h("td", {class: "r"}, usd(pk.px), h("span", {class: "sub", text: dShort(pk.d)})), h("td", {class: "r"}, usd(lw.px), h("span", {class: "sub", text: dShort(lw.d)})),
    h("td", {class: "r", text: f0(days)}), h("td", {class: "r", text: pct(dd)}), h("td", {class: "r", text: r == null ? "—" : nf2.format(r)}));
  tb.replaceChildren(...C.cycles.map((c) => row(label(c), c.peak, c.low, c.days, c.dd, c.lowR)),
    row("Текущий, минимум пока", V.peak, V.low, V.lowDay, V.ddMin, V.lowR, true));
  for (const b of $("ovMode").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.m === ovMode));
}

/* ---------- bitcoin against the Nasdaq-100 ---------- */
function renderNdx(V){
  const N = C.ndx, box = $("ndx");
  const ok = N && Array.isArray(N.weekly) && N.weekly.length > 100 && Array.isArray(N.zones) && Array.isArray(N.episodes) && N.last && isD(N.last.d) && N.ratio && N.ratio.min;
  box.hidden = !ok;
  for (const a of document.querySelectorAll('#nav a[data-go="ndx"]')) a.hidden = !ok;
  if (!ok) return;
  const old = daysBetween(N.last.d, V.t) > 8;
  set("ndxStamp", "Индекс: закрытие " + dShort(N.last.d) + ", FRED" + (old ? ". Данные давно не обновлялись" : ""));
  const pts = N.weekly.filter((p) => Array.isArray(p) && isD(p[0]) && num(p[1]) > 0).map((p) => [utc(p[0]), p[1], p[0]]);
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] + 120 * DAY;
  const y0 = new Date(t0).getUTCFullYear() + 1, y1 = new Date(t1).getUTCFullYear();
  const wide = $("rtChart").clientWidth >= 560, every = wide ? 2 : 4, ticks = [];
  for (let y = y0; y <= y1; y++) if ((y - y0) % every === 0) ticks.push({v: Date.UTC(y, 0, 1), label: String(y)});
  const lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  const near = (x) => { let a = 0, b = pts.length - 1; while (b - a > 1){ const mid = (a + b) >> 1; if (pts[mid][0] < x) a = mid; else b = mid; } return Math.abs(pts[a][0] - x) < Math.abs(pts[b][0] - x) ? a : b; };
  const lastP = pts[pts.length - 1];
  drawChart($("rtChart"), {
    label: "Цена биткойна, делённая на индекс Nasdaq-100, по неделям с 2013 года",
    x: {min: t0, max: t1, ticks},
    y: {log: true, min: lo * 0.8, max: hi * 1.35, ticks: [0.01, 0.1, 1].filter((v) => v > lo * 0.8 && v < hi * 1.35).map((v) => ({v, label: String(v).replace(".", ",")}))},
    bands: N.zones.filter((z) => isD(z.from) && isD(z.to)).map((z) => ({x0: utc(z.from), x1: utc(z.to), cls: "cx-weak"})),
    series: [{name: "", color: "var(--s1)", pts: pts.map((p) => [p[0], p[1]]), at: (x) => pts[near(x)][1]}],
    marks: [{x: lastP[0], y: lastP[1], color: "var(--s1)", now: true}], pad: 24,
    snap: (x) => pts[near(x)][0],
    read: (x) => {
      const p = x == null ? lastP : pts[near(x)];
      set("rtRead", (x == null ? "Сейчас, " : "Неделя до ") + dShort(p[2]) + ": " + nf2.format(p[1]) + (x == null ? ". Минимум этого периода слабости " + nf2.format(N.ratio.min.v) + ", " + dShort(N.ratio.min.d) : ""));
    },
  });
  // periods of weakness
  const months = (d) => { const n = Math.round(d / 30.44); return n + " " + plural(n, "месяц", "месяца", "месяцев"); };
  const lagOf = (z) => { const c = C.cycles.find((x) => x.name === z.cycle); return c && num(c.ratioLag) != null ? c.ratioLag : null; };
  const lagText = (v) => v == null ? "—" : v <= 3 ? "в день дна" : "через " + nDays(v);
  $("znTable").tBodies[0].replaceChildren(...N.zones.map((z) => h("tr", {class: z.open ? "cx-live" : null},
    h("td", null, z.open ? "с " + dShort(z.from) : dMonth(z.from) + " – " + dMonth(z.to), z.open ? h("span", {class: "sub", text: "идёт, минимум отношения " + dShort(z.to)}) : null),
    h("td", {class: "r", text: months(z.days)}), h("td", {class: "r", text: pct(z.btc)}), h("td", {class: "r", text: pct(z.ndx)}),
    h("td", {class: "r", text: z.open ? nDays(N.ratio.since) + " без нового минимума" : lagText(lagOf(z))}))));
  const lags = C.cycles.map((c) => c.ratioLag).filter((v) => num(v) != null), maxLag = lags.length ? Math.max(...lags) : null;
  const quiet = (C.rules && C.rules.quiet) || 60;
  set("rtVerdict", "Отношение поставило минимум " + dShort(N.ratio.min.d) + ", с тех пор прошло " + nDays(N.ratio.since) + "."
    + (maxLag == null ? "" : " В прошлых циклах оно разворачивалось " + (maxLag <= 3 ? "в день дна цены." : "в день дна цены или не позже чем через " + nDays(maxLag) + " после него."))
    + " Разворот виден только задним числом, поэтому в чек-листе условие выполняется после " + quiet + " дней без нового минимума.");
  // the index's deep falls and bitcoin's own low
  const lagWord = (e) => e.lag === 0 ? "в тот же день" : e.lag < 0 ? "за " + nDays(-e.lag) + " до дна индекса" : "через " + nDays(e.lag) + " после";
  const eps = N.episodes.filter((e) => isD(e.low) && e.btcLow && isD(e.btcLow.d) && num(e.depth) != null && num(e.lag) != null);
  $("epTable").tBodies[0].replaceChildren(...eps.map((e) => h("tr", {class: e.done ? null : "cx-live"},
    h("td", null, dShort(e.low), h("span", {class: "sub", text: e.done ? "пик " + dShort(e.peak) : "минимум пока; пик " + dShort(e.peak)})),
    h("td", {class: "r", text: pct(e.depth)}),
    h("td", null, dShort(e.btcLow.d), h("span", {class: "sub", text: lagWord(e)})),
    h("td", {class: "r", text: num(e.btc) == null ? "—" : pct(e.btc)}),
    h("td", {class: "r", text: num(e.btc180) == null ? "—" : pct(e.btc180)}))));
  const done = eps.filter((e) => e.done), early = done.filter((e) => e.lag <= 0).length, open = eps.find((e) => !e.done);
  let text = done.length ? "В прошлых падениях индекса на 15% и глубже биткойн ставил минимум раньше индекса или в тот же день: " + early + " из " + done.length + "." : "";
  if (open) text += open.lag > 0
    ? " Сейчас минимум биткойна пришёл на " + nDays(open.lag) + " позже минимума индекса от " + dShort(open.low) + ": либо эта закономерность впервые нарушена, либо индекс ещё обновит свой минимум."
    : " В текущем падении минимум биткойна пока тоже не позже минимума индекса.";
  set("epVerdict", text);
}

/* ---------- the page ---------- */
let drawnAt = 0, drawnW = 0;
function render(force){
  const warn = $("warn");
  set("liveText", L ? "Hyperliquid, живая цена, последние данные в " + clock(L.at)
    : fails > 1 ? "Живая цена сейчас недоступна" + (C ? ", расчёт по закрытию " + dFull(C.close.d) : "") : "Подключаюсь к Hyperliquid…");
  $("liveDot").classList.toggle("off", !L); $("bDot").classList.toggle("off", !L);
  if (!C){
    if (loaded){ warn.hidden = false; warn.textContent = "Данные для этой страницы сейчас не загрузились. Они обновляются автоматически; попробуйте открыть страницу позже."; set("stamp", ""); }
    if (L){ set("hPrice", usd(L.price)); set("hPriceS", "живая цена, спот на Hyperliquid"); set("bPrice", usd(L.price)); }
    for (const id of ["score", "list", "cycles", "ndx"]) $(id).hidden = loaded;
    return;
  }
  for (const id of ["score", "list", "cycles"]) $(id).hidden = false;
  const V = view();
  set("stamp", "Дневные данные: закрытие " + dFull(C.close.d) + " по UTC, файл обновлён " + when(Date.parse(C.updated)));
  const stale = V.closeAge > 3;
  warn.hidden = !stale;
  if (stale) warn.textContent = "Дневные данные не обновлялись с " + dFull(C.close.d) + ". Условия, которые от них зависят, не оцениваются; сравнение с прошлыми циклами остаётся верным.";
  set("hPrice", usd(V.P)); set("bPrice", usd(V.P));
  set("hPriceS", V.live ? "живая цена, спот на Hyperliquid" : "закрытие " + dFull(C.close.d) + ", Coin Metrics");
  const dd = $("hDd"); dd.textContent = pct(V.now.dd); tint(dd, V.now.dd);
  set("hDdS", "пик " + usd(V.peak.px) + ", " + dFull(V.peak.d));
  set("hDays", f0(V.days));
  set("hDaysS", "минимум " + usd(V.low.px) + " на " + V.lowDay + "-й день, " + pct(V.ddMin) + " от пика");
  const G = groups(V);
  renderScore(G); renderList(G);
  if (force) renderHow();
  // the charts are redrawn when the data, the width or the price (by half a percent) changes, not on every tick
  const w = $("ovChart").clientWidth;
  if (force || w !== drawnW || !drawnAt || Math.abs(V.P / drawnAt - 1) > 0.005){
    drawnAt = V.P; drawnW = w;
    renderOverlay(V); renderNdx(V);
  }
}

/* ---------- the bar: where you are, the price once the hero has scrolled away ---------- */
const links = [...document.querySelectorAll("#nav a[data-go]")];
function onScroll(){
  const bar = $("bar"), line = (bar.offsetHeight || 52) + 28;
  let best = null;
  for (const a of links){ const el = $(a.dataset.go); if (el && !el.hidden && el.getBoundingClientRect().top <= line) best = a; }
  for (const a of links){ if (a === best) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); }
  bar.classList.toggle("stuck", window.scrollY > 4);
  const hero = $("hero").getBoundingClientRect();
  bar.classList.toggle("has-px", hero.bottom < line - 20 && $("bPrice").textContent !== "—");
}
window.addEventListener("scroll", onScroll, {passive: true});
for (const b of $("ovMode").querySelectorAll("button")) b.addEventListener("click", () => {
  ovMode = b.dataset.m === "mv" ? "mv" : "dd";
  try { localStorage.setItem("desk.cx.mode", ovMode); } catch (e){}
  if (C) renderOverlay(view());
});
let resizeTimer = 0;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (C) render(false); onScroll(); }, 150); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });

render(false);
loadData();
tick();
setInterval(tick, 30000);
setInterval(loadData, 30 * 60000);
onScroll();
})();
