'use strict';
/*
 * Finance Tracker — a private spending, budget and debt tracker.
 * Everything is stored in this browser's localStorage on the device. Nothing is sent anywhere.
 */

const KEY = 'ledger.v1';

/* ---------- small helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const sum = (arr, f = x => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const fmtGBP = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const fmtGBP0 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const money = (n, whole = false) => (whole ? fmtGBP0 : fmtGBP).format(Math.abs(n) < 0.005 ? 0 : n || 0);
const moneyShort = n => n >= 1e6 ? '£' + (n / 1e6).toFixed(1) + 'm' : n >= 1e4 ? '£' + Math.round(n / 1e3) + 'k' : n >= 1e3 ? '£' + (n / 1e3).toFixed(1) + 'k' : '£' + Math.round(n);
const parseMoney = s => { const v = parseFloat(String(s ?? '').replace(/[£,\s]/g, '')); return isFinite(v) ? v : NaN; };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const todayISO = () => iso(new Date());
const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 864e5);
const fmtDay = s => { const d = parseISO(s); const y = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''; return `${d.getDate()} ${MONTHS[d.getMonth()]}${y}`; };
const fmtMonth = d => `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
const fmtMonthShort = d => `${MONTHS[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
const fmtMonthYr = d => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const monthsText = m => { const y = Math.floor(m / 12), mo = m % 12; return [y ? `${y} yr${y > 1 ? 's' : ''}` : '', mo ? `${mo} mo` : ''].filter(Boolean).join(' ') || '0 mo'; };

/* ---------- data ---------- */
const DEFAULT_CATS = [
  { id: 'groceries', name: 'Groceries', emoji: '🛒', kind: 'spend' },
  { id: 'eating', name: 'Eating out & takeaway', emoji: '🍔', kind: 'spend' },
  { id: 'transport', name: 'Transport', emoji: '🚆', kind: 'spend' },
  { id: 'fuel', name: 'Fuel & car', emoji: '⛽', kind: 'spend' },
  { id: 'housing', name: 'Rent / mortgage', emoji: '🏠', kind: 'spend' },
  { id: 'bills', name: 'Bills & utilities', emoji: '💡', kind: 'spend' },
  { id: 'subs', name: 'Subscriptions', emoji: '📺', kind: 'spend' },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️', kind: 'spend' },
  { id: 'fun', name: 'Going out & fun', emoji: '🎉', kind: 'spend' },
  { id: 'health', name: 'Health & beauty', emoji: '💊', kind: 'spend' },
  { id: 'gifts', name: 'Gifts', emoji: '🎁', kind: 'spend' },
  { id: 'cash', name: 'Cash', emoji: '💷', kind: 'spend' },
  { id: 'interest', name: 'Interest & charges', emoji: '💸', kind: 'spend' },
  { id: 'other', name: 'Other', emoji: '📦', kind: 'spend' },
  { id: 'debtpay', name: 'Debt repayments', emoji: '💳', kind: 'debt' },
  { id: 'savings', name: 'Savings', emoji: '🐷', kind: 'transfer' },
  { id: 'transfer', name: 'Transfers (ignored)', emoji: '🔁', kind: 'transfer' },
  { id: 'income', name: 'Income', emoji: '💰', kind: 'income' },
];
const SYSTEM_CATS = ['interest', 'other', 'debtpay', 'transfer', 'income'];
const KIND_LABEL = { spend: 'Spending', debt: 'Debt repayment', transfer: 'Transfer (not counted)', income: 'Income' };

// Built-in keyword rules for UK merchants. Order matters: first match wins.
const BUILTIN_RULES = [
  [/\b(SALARY|WAGES|PAYROLL|HMRC|DWP|UNIVERSAL CREDIT|CHILD BENEFIT|PENSION)\b/, 'income'],
  [/\bINTEREST\b|LATE (PAYMENT )?FEE|OVER ?LIMIT|OVERDRAFT (FEE|CHARGE|INTEREST)|\bDEBIT INT|ARRANGED OD|\bCASH FEE\b|NON-STERLING|FOREIGN (TRANS|USAGE) FEE/, 'interest'],
  [/BARCLAYCARD|CAPITAL ?ONE|VANQUIS|\bAQUA\b|NEWDAY|\bMBNA\b|AMERICAN EXPRESS|\bAMEX\b|KLARNA|CLEARPAY|PAYPAL CREDIT|PAYPAL PAY IN 3|ZILCH|\bLOAN\b|TESCO BANK|JAJA|MARBLES|\bFLUID\b|ZOPA|CREDIT CARD|HALIFAX CC|LLOYDS CC|NATWEST CC|SANTANDER CC|\bVERY\b|STUDIO RETAIL|JD WILLIAMS|LITTLEWOODS/, 'debtpay'],
  [/TESCO|SAINSBURY|ASDA|ALDI|LIDL|MORRISON|\bCO-?OP\b|WAITROSE|ICELAND|M ?& ?S SIMPLY|M ?& ?S FOOD|OCADO|\bSPAR\b|FARMFOODS|HOME BARGAINS|\bB ?& ?M\b|ONE STOP|NISA|COSTCUTTER|BUDGENS/, 'groceries'],
  [/UBER ?\*?EATS|DELIVEROO|JUST ?EAT|MCDONALD|GREGGS|COSTA|STARBUCKS|\bPRET\b|\bKFC\b|NANDO|BURGER KING|SUBWAY|DOMINO|PIZZA|WETHERSPOON|\bCAFE\b|COFFEE|RESTAURANT|\bLEON\b|TACO BELL|FIVE GUYS|WAGAMAMA|TOOGOODTOGO|CHIPPY|KEBAB/, 'eating'],
  [/NETFLIX|SPOTIFY|DISNEY|AMAZON PRIME|PRIME VIDEO|APPLE\.COM|ITUNES|YOUTUBE|GOOGLE ?(PLAY|ONE|STORAGE)|NOW ?TV|PLAYSTATION|XBOX|AUDIBLE|PATREON|OPENAI|CHATGPT|ANTHROPIC|CLAUDE\.AI|PUREGYM|THE GYM|GYM ?GROUP|DAZN|PARAMOUNT|CRUNCHYROLL/, 'subs'],
  [/\bTFL\b|TRAINLINE|NATIONAL RAIL|\bLNER\b|AVANTI|NORTHERN TRAINS|\bGWR\b|STAGECOACH|ARRIVA|FIRST BUS|\bUBER\b|\bBOLT\b|ADDISON LEE|PARKING|RINGGO|PAYBYPHONE|JUSTPARK|MERSEYRAIL|SCOTRAIL|TRANSPORT FOR/, 'transport'],
  [/\bSHELL\b|\bBP\b|\bESSO\b|TEXACO|\bGULF\b|JET PETROL|PETROL|HALFORDS|KWIK ?FIT|\bDVLA\b|\bMOT\b|CAR WASH|EV CHARG|PODPOINT|INSTAVOLT/, 'fuel'],
  [/MORTGAGE|\bRENT\b|LETTINGS?\b|ESTATE AGENT|HOUSING ASSOC/, 'housing'],
  [/BRITISH GAS|OCTOPUS|\bEDF\b|E\.ON|\bEON\b|\bOVO\b|SCOTTISH ?POWER|\bBULB\b|WATER|COUNCIL TAX|COUNCIL|VODAFONE|\bEE\b|\bO2\b|\bTHREE\b|GIFFGAFF|\bSKY\b|VIRGIN MEDIA|\bBT\b|TALKTALK|PLUSNET|TV LICEN|INSURANCE|AVIVA|ADMIRAL|DIRECT LINE|HASTINGS|LV=|CHURCHILL|VOXI|LEBARA|LYCA|\bID MOBILE\b|COMMUNITY FIBRE|HYPEROPTIC/, 'bills'],
  [/BOOTS|SUPERDRUG|PHARMACY|DENTAL|DENTIST|OPTICIAN|SPECSAVERS|BARBER|HAIRDRESS|SALON|\bNHS\b/, 'health'],
  [/AMAZON|AMZN|EBAY|ARGOS|PRIMARK|\bNEXT\b|ASOS|SHEIN|JD SPORTS|IKEA|CURRYS|TK ?MAXX|\bH ?& ?M\b|ZARA|MATALAN|TEMU|VINTED|DUNELM|SPORTS DIRECT|SCREWFIX|B&Q|WICKES|THE RANGE|POUNDLAND|SAVERS/, 'shopping'],
  [/CINEMA|ODEON|\bVUE\b|CINEWORLD|TICKETMASTER|SEETICKETS|BET365|SKY ?BET|PADDY ?POWER|WILLIAM HILL|LADBROKES|BETFAIR|CORAL|\bSTEAM\b|NINTENDO|\bPUB\b|BOWLING/, 'fun'],
  [/CASH (WITHDRAWAL|MACHINE)|\bATM\b|\bLNK\b|CASHPOINT/, 'cash'],
  [/\bPOT\b|SAVINGS|\bSAVER\b|\bISA\b|PREMIUM BONDS|NS ?& ?I/, 'savings'],
  [/TRANSFER|\bTFR\b|\bFROM A\/?C\b|\bTO A\/?C\b|INTERNAL/, 'transfer'],
];

function defaultState() {
  return {
    version: 1,
    settings: { monthStartDay: 1, income: 0, lastBackup: null, strategy: 'avalanche', planBudget: null, lastCat: 'groceries' },
    categories: DEFAULT_CATS.map(c => ({ ...c, budget: 0 })),
    txns: [],
    debts: [],
    rules: [],
  };
}
function migrate(s) {
  const d = defaultState();
  s.settings = { ...d.settings, ...(s.settings || {}) };
  s.categories = Array.isArray(s.categories) && s.categories.length ? s.categories : d.categories;
  for (const c of d.categories) if (SYSTEM_CATS.includes(c.id) && !s.categories.find(x => x.id === c.id)) s.categories.push(c);
  s.txns = s.txns || []; s.debts = s.debts || []; s.rules = s.rules || [];
  for (const db of s.debts) db.log = db.log || [];
  return s;
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.version) return migrate(s); } catch (e) { /* fall through */ }
  return defaultState();
}
let state = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('Could not save — storage is full. Export a backup.'); }
}

const ui = { tab: 'home', offset: 0, filterCat: '', search: '', imp: null, sheet: null };
const charts = {};

const cat = id => state.categories.find(c => c.id === id) || state.categories.find(c => c.id === 'other');
const kindOf = t => cat(t.catId).kind;

/* ---------- periods (budget months, optionally starting on payday) ---------- */
function periodFor(offset = 0) {
  const sd = Math.min(28, Math.max(1, state.settings.monthStartDay || 1));
  const now = new Date();
  let m = now.getMonth() + offset;
  if (now.getDate() < sd) m -= 1;
  const start = new Date(now.getFullYear(), m, sd);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, sd - 1);
  const label = sd === 1 ? fmtMonth(start) : `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  return { start: iso(start), end: iso(end), startD: start, label, short: fmtMonthShort(sd === 1 ? start : end) };
}
const txnsIn = p => state.txns.filter(t => t.date >= p.start && t.date <= p.end);
const sumKind = (tx, kind) => r2(sum(tx.filter(t => kindOf(t) === kind), t => t.amount));
const spendCats = () => state.categories.filter(c => c.kind === 'spend');
const totalBudget = () => r2(sum(spendCats(), c => c.budget));

/* ---------- debts ---------- */
function rateOn(d, dateISO) { return d.promoEnd && dateISO <= d.promoEnd ? (Number(d.promoApr) || 0) : Number(d.apr) || 0; }
const monthlyInterest = d => r2((Number(d.balance) || 0) * rateOn(d, todayISO()) / 100 / 12);
const plannedPayment = d => Number(d.payment) || Number(d.minPayment) || 0;
const activeDebts = () => state.debts.filter(d => (Number(d.balance) || 0) > 0.005);

function simulate(debts, budget, strategy) {
  const ds = debts.filter(d => d.balance > 0.005).map(d => ({ id: d.id, bal: Number(d.balance), min: Number(d.minPayment) || 0, src: d, interest: 0, month: null }));
  const start = new Date(); start.setDate(1);
  const series = [{ date: new Date(start), total: r2(sum(ds, x => x.bal)) }];
  let totalInterest = 0, m = 0;
  const MAX = 600;
  while (ds.some(x => x.bal > 0.005) && m < MAX) {
    m++;
    const date = new Date(start.getFullYear(), start.getMonth() + m, 1);
    const dISO = iso(date);
    for (const x of ds) if (x.bal > 0.005) { const i = x.bal * rateOn(x.src, dISO) / 100 / 12; x.bal += i; x.interest += i; totalInterest += i; }
    let avail = budget;
    for (const x of ds) if (x.bal > 0.005) { const p = Math.min(x.min, x.bal, avail); x.bal -= p; avail -= p; }
    const order = ds.filter(x => x.bal > 0.005).sort(strategy === 'snowball' ? (a, b) => a.bal - b.bal : (a, b) => rateOn(b.src, dISO) - rateOn(a.src, dISO) || a.bal - b.bal);
    for (const x of order) { if (avail <= 0) break; const p = Math.min(avail, x.bal); x.bal -= p; avail -= p; }
    for (const x of ds) if (x.bal <= 0.005 && x.month === null) { x.bal = 0; x.month = m; }
    series.push({ date, total: r2(sum(ds, x => x.bal)) });
    // Stop early if it is clearly never going to clear (balance growing after a year)
    if (m > 24 && series[m].total >= series[m - 12].total) { m = MAX; break; }
  }
  const never = m >= MAX;
  return { months: m, never, series, totalInterest: r2(totalInterest), per: Object.fromEntries(ds.map(x => [x.id, { month: x.month, interest: r2(x.interest) }])), start };
}
const defaultPlanBudget = () => r2(sum(activeDebts(), plannedPayment));
const planBudget = () => state.settings.planBudget != null ? Number(state.settings.planBudget) : defaultPlanBudget();
const plan = (extra = 0) => simulate(activeDebts(), planBudget() + extra, state.settings.strategy);
const monthDate = (start, m) => new Date(start.getFullYear(), start.getMonth() + m, 1);

/* ---------- categorisation ---------- */
const NOISE = new Set(['CARD', 'PAYMENT', 'TO', 'FROM', 'POS', 'VIS', 'VISA', 'DD', 'SO', 'BGC', 'FPO', 'FPI', 'CPT', 'DEB', 'BP', 'CONTACTLESS', 'PURCHASE', 'ON', 'GB', 'GBR', 'UK', 'LTD', 'LIMITED', 'THE', 'AT', 'DEBIT', 'CREDIT', 'DIRECT', 'FASTER', 'PAYMENTS', 'APPLEPAY', 'APPLE', 'PAY', 'GOOGLE', 'CLEARED', 'REF', 'WWW', 'COM', 'CO']);
function merchantKey(desc) {
  const words = String(desc || '').toUpperCase().replace(/[^A-Z0-9&' ]+/g, ' ').split(/\s+/).filter(w => w.length > 1 && !/\d/.test(w) && !NOISE.has(w));
  return words.slice(0, 2).join(' ');
}
function categorise(desc, isIn, accountIsCard) {
  const D = String(desc || '').toUpperCase();
  for (const r of state.rules) if (r.match && D.includes(r.match.toUpperCase())) return r.catId;
  for (const [re, id] of BUILTIN_RULES) if (re.test(D)) {
    if (isIn && (id === 'interest' || id === 'debtpay')) return accountIsCard ? 'transfer' : 'income';
    if (accountIsCard && id === 'debtpay') return isIn ? 'transfer' : 'other';
    return id;
  }
  if (isIn) return accountIsCard ? 'transfer' : 'income';
  return 'other';
}

/* ---------- UI plumbing ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function setTab(tab) { ui.tab = tab; if (tab !== 'spending') ui.offset = 0; render(); window.scrollTo(0, 0); }

function render() {
  const views = { home: viewHome, spending: viewSpending, debts: viewDebts, budget: viewBudget, more: viewMore, import: viewImport, rules: viewRules };
  const titles = { home: 'Finance Tracker', spending: 'Spending', debts: 'Debts', budget: 'Budget', more: 'More', import: 'Import statement', rules: 'Category rules' };
  for (const k in charts) delete charts[k];
  $('#view').innerHTML = (views[ui.tab] || viewHome)();
  $('#title').textContent = titles[ui.tab];
  $('#subtitle').textContent = ['home', 'budget'].includes(ui.tab) ? periodFor(0).label : '';
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab || (ui.tab === 'import' || ui.tab === 'rules') && b.dataset.tab === 'more'));
  $('#fab').classList.toggle('hidden', ui.tab === 'import');
  bindCharts();
}

function openSheet(html, onOpen) {
  const s = $('#sheet');
  $('.sheet-panel', s).innerHTML = html;
  if (s.hidden) history.pushState({ sheet: 1 }, '');
  s.hidden = false;
  $('.sheet-panel', s).scrollTop = 0;
  document.body.style.overflow = 'hidden';
  if (onOpen) onOpen($('.sheet-panel', s));
}
function closeSheet(fromPop) {
  if ($('#sheet').hidden) return;
  $('#sheet').hidden = true; document.body.style.overflow = ''; ui.sheet = null;
  if (!fromPop && history.state && history.state.sheet) history.back();
}
function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }

/* ---------- charts ---------- */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function lineChart(id, pts, ariaLabel) {
  const W = 340, H = 170, L = 44, R = 10, T = 12, B = 22;
  const max = niceMax(Math.max(1, ...pts.map(p => p.y)));
  const xs = i => L + (pts.length < 2 ? 0 : i * (W - L - R) / (pts.length - 1));
  const ys = v => T + (H - T - B) * (1 - v / max);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p.y).toFixed(1)}`).join('');
  const area = `${line}L${xs(pts.length - 1).toFixed(1)},${ys(0)}L${xs(0)},${ys(0)}Z`;
  const grid = [0, 0.5, 1].map(f => { const y = ys(max * f).toFixed(1); return `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="axis" x="${L - 6}" y="${+y + 3.5}" text-anchor="end">${moneyShort(max * f)}</text>`; }).join('');
  const xi = pts.length > 2 ? [0, Math.floor((pts.length - 1) / 2), pts.length - 1] : pts.map((_, i) => i);
  const xl = xi.map((i, k) => `<text class="axis" x="${xs(i)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === xi.length - 1 ? 'end' : 'middle'}">${esc(pts[i].x)}</text>`).join('');
  charts[id] = { type: 'line', pts, xs, ys, W };
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">${grid}<path class="area" d="${area}"/><path class="line" d="${line}"/>${xl}<line class="xhair" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/><circle class="dot" r="5" visibility="hidden"/></svg><div class="tip" hidden></div></div>`;
}
function barChart(id, bars, ariaLabel, hi = -1) {
  const W = 340, H = 150, L = 40, R = 6, T = 10, B = 22;
  const max = niceMax(Math.max(1, ...bars.map(b => b.y)));
  const slot = (W - L - R) / bars.length, bw = Math.min(34, slot * 0.6);
  const ys = v => T + (H - T - B) * (1 - v / max);
  const grid = [0, 0.5, 1].map(f => { const y = ys(max * f).toFixed(1); return `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="axis" x="${L - 6}" y="${+y + 3.5}" text-anchor="end">${moneyShort(max * f)}</text>`; }).join('');
  const marks = bars.map((b, i) => {
    const cx = L + slot * i + slot / 2, x = cx - bw / 2, y = ys(b.y), h = ys(0) - y, r = Math.min(4, h, bw / 2);
    const path = h <= 0 ? '' : `M${x},${ys(0)}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${ys(0)}Z`;
    return `<path class="barm${hi >= 0 && i !== hi ? ' dim' : ''}" d="${path}"/><text class="axis" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(b.x)}</text><rect class="hit" data-i="${i}" x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T - B}"/>`;
  }).join('');
  charts[id] = { type: 'bar', bars, W, L, slot, ys };
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">${grid}${marks}</svg><div class="tip" hidden></div></div>`;
}
function bindCharts() {
  $$('.chart').forEach(el => {
    const c = charts[el.dataset.chart]; if (!c || el.dataset.bound) return;
    el.dataset.bound = '1';
    const svg = $('svg', el), tip = $('.tip', el);
    const show = (xVB, text, yVB) => {
      const rect = svg.getBoundingClientRect(), k = rect.width / c.W;
      tip.hidden = false; tip.textContent = text;
      const left = Math.max(60, Math.min(rect.width - 60, xVB * k));
      tip.style.left = left + 'px'; tip.style.top = (yVB * k - 8) + 'px';
    };
    const hide = () => { tip.hidden = true; if (c.type === 'line') { $('.xhair', svg).setAttribute('visibility', 'hidden'); $('.dot', svg).setAttribute('visibility', 'hidden'); } };
    const move = e => {
      const rect = svg.getBoundingClientRect(); const x = (e.clientX - rect.left) / rect.width * c.W;
      if (c.type === 'line') {
        let best = 0, bd = Infinity; c.pts.forEach((p, i) => { const d = Math.abs(c.xs(i) - x); if (d < bd) { bd = d; best = i; } });
        const p = c.pts[best], px = c.xs(best), py = c.ys(p.y);
        const xh = $('.xhair', svg); xh.setAttribute('x1', px); xh.setAttribute('x2', px); xh.setAttribute('visibility', 'visible');
        const dot = $('.dot', svg); dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible');
        show(px, `${p.label || p.x}: ${money(p.y, true)}`, py);
      } else {
        const i = Math.max(0, Math.min(c.bars.length - 1, Math.floor((x - c.L) / c.slot)));
        const b = c.bars[i]; show(c.L + c.slot * i + c.slot / 2, `${b.label || b.x}: ${money(b.y)}`, c.ys(b.y));
      }
    };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', hide);
  });
}

/* ---------- shared bits ---------- */
function budgetBar(spent, budget) {
  if (!(budget > 0)) return '';
  const pct = spent / budget;
  const cls = pct > 1 ? 'over' : pct > 0.85 ? 'warn' : '';
  return `<div class="bar ${cls}"><span style="width:${Math.min(100, Math.max(0, pct * 100)).toFixed(1)}%"></span></div>`;
}
function budgetFlag(spent, budget) {
  if (!(budget > 0)) return '';
  if (spent > budget) return `<span class="flag over">⚠ ${money(spent - budget)} over</span>`;
  if (spent / budget > 0.85) return `<span class="flag warn">● ${money(budget - spent)} left</span>`;
  return `<span class="muted small">${money(budget - spent)} left</span>`;
}
function txnItem(t) {
  const c = cat(t.catId), k = c.kind;
  const amt = k === 'income' || t.amount < 0 ? `<span class="good num">+${money(Math.abs(t.amount))}</span>` : `<span class="num">${money(t.amount)}</span>`;
  const title = t.note || t.desc || c.name;
  return `<li data-act="edit-txn" data-id="${t.id}"><span class="emoji">${c.emoji}</span><div class="grow"><div class="title">${esc(title)}</div><div class="muted tiny">${esc(c.name)}${k === 'transfer' ? ' · not counted' : ''}</div></div><div class="right">${amt}</div></li>`;
}

/* ---------- views ---------- */
function viewHome() {
  const p = periodFor(0), tx = txnsIn(p);
  const spent = sumKind(tx, 'spend'), budget = totalBudget();
  const income = -sumKind(tx, 'income'), debtPaid = sumKind(tx, 'debt');
  const interestTx = r2(sum(tx.filter(t => t.catId === 'interest'), t => t.amount));
  const daysLeft = Math.max(1, daysBetween(todayISO(), p.end) + 1);
  let out = '';

  if (!state.txns.length && !state.debts.length && !budget) {
    out += `<div class="card"><h2>Welcome 👋</h2><p class="muted small" style="margin-top:0">Three quick steps to get going. Everything you enter stays on this phone.</p>
      <div class="btn-row" style="flex-direction:column"><button class="btn" data-act="tab" data-tab="budget">1 · Set your monthly budget</button><button class="btn" data-act="tab" data-tab="debts">2 · Add your debts</button><button class="btn" data-act="go-import">3 · Import a bank statement (CSV)</button></div>
      <p class="muted small">After that, tap <b>+</b> whenever you spend something.</p></div>`;
  }

  const lb = state.settings.lastBackup;
  if (state.txns.length > 15 && (!lb || daysBetween(lb, todayISO()) > 30)) {
    out += `<div class="banner warn">Your data only lives on this phone. <button class="link" data-act="export">Save a backup</button> ${lb ? `(last one ${fmtDay(lb)})` : ''}</div>`;
  }

  // Hero
  out += `<div class="card"><div class="muted small">Spent this month</div><div class="hero-num num">${money(spent)}</div>`;
  if (budget > 0) {
    const left = r2(budget - spent);
    out += `<div class="muted small">of ${money(budget, true)} budget</div>${budgetBar(spent, budget).replace('class="bar', 'class="bar thick')}`;
    out += left >= 0
      ? `<div class="row between"><span><b class="num">${money(left)}</b> <span class="muted">left</span></span><span class="muted small">≈ ${money(left / daysLeft)}/day for ${daysLeft} day${daysLeft > 1 ? 's' : ''}</span></div>`
      : `<div class="flag over">⚠ Over budget by ${money(-left)}</div>`;
  } else {
    out += `<p class="small muted">No budget set yet. <button class="link" data-act="tab" data-tab="budget">Set one</button> to see what's left to spend.</p>`;
  }
  out += `</div>`;

  out += `<div class="stats"><div class="stat"><div class="label">Money in</div><div class="value num good">${money(income, true)}</div></div><div class="stat"><div class="label">Paid to debts</div><div class="value num">${money(debtPaid, true)}</div></div><div class="stat"><div class="label">Interest & fees</div><div class="value num ${interestTx > 0 ? 'bad' : ''}">${money(interestTx)}</div></div></div>`;

  // Debts summary
  const ad = activeDebts();
  if (ad.length) {
    const total = r2(sum(ad, d => d.balance)), mi = r2(sum(ad, monthlyInterest)), pl = plan();
    out += `<div class="card" data-act="tab" data-tab="debts" style="cursor:pointer"><div class="card-head"><h2>Debts</h2><span class="muted small">See plan ›</span></div>
      <div class="row between"><div><div class="big-num num">${money(total, true)}</div><div class="muted small">owed across ${ad.length} debt${ad.length > 1 ? 's' : ''}</div></div>
      <div class="right"><div class="big-num num">${pl.never ? '—' : fmtMonthYr(monthDate(pl.start, pl.months))}</div><div class="muted small">${pl.never ? 'won’t clear at this rate' : 'debt-free'}</div></div></div>
      <p class="small" style="margin-bottom:0">Interest is costing you about <b class="bad num">${money(mi)}</b> a month right now.</p></div>`;
  }

  // Categories
  const rows = spendCats().map(c => ({ c, spent: r2(sum(tx.filter(t => t.catId === c.id), t => t.amount)) }))
    .filter(r => r.spent > 0 || r.c.budget > 0).sort((a, b) => b.spent - a.spent);
  if (rows.length) {
    out += `<div class="card"><h2>Where it's going</h2>` + rows.map(({ c, spent: s }) => `
      <div class="cat-row"><div class="row"><span class="emoji">${c.emoji}</span><div class="grow"><div class="row between"><span>${esc(c.name)}</span><span class="num">${money(s)}${c.budget > 0 ? `<span class="muted small"> / ${money(c.budget, true)}</span>` : ''}</span></div>
      ${budgetBar(s, c.budget)}${c.budget > 0 ? `<div class="right">${budgetFlag(s, c.budget)}</div>` : ''}</div></div></div>`).join('') + `</div>`;
  }

  const recent = [...state.txns].sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, 6);
  if (recent.length) out += `<div class="card"><div class="card-head"><h2>Recent</h2><button class="link small" data-act="tab" data-tab="spending">All ›</button></div><ul class="list">${recent.map(txnItem).join('')}</ul></div>`;
  return out;
}

function viewSpending() {
  const p = periodFor(ui.offset);
  let tx = txnsIn(p);
  const spent = sumKind(tx, 'spend');
  // 6-month trend ending at this period
  const bars = [];
  for (let i = 5; i >= 0; i--) { const q = periodFor(ui.offset - i); bars.push({ x: MONTHS[(q.startD.getMonth() + (q.startD.getDate() > 1 ? 1 : 0)) % 12], label: q.label, y: sumKind(txnsIn(q), 'spend') }); }
  if (ui.filterCat) tx = tx.filter(t => t.catId === ui.filterCat);
  if (ui.search) { const q = ui.search.toUpperCase(); tx = tx.filter(t => `${t.note} ${t.desc}`.toUpperCase().includes(q)); }
  tx.sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const groups = {};
  for (const t of tx) (groups[t.date] = groups[t.date] || []).push(t);
  const filteredTotal = r2(sum(tx.filter(t => kindOf(t) === 'spend'), t => t.amount));

  return `<div class="period-nav"><button data-act="period" data-d="-1" aria-label="Previous month">‹</button><div style="text-align:center"><b>${esc(p.label)}</b><div class="muted small">${money(spent)} spent</div></div><button data-act="period" data-d="1" aria-label="Next month" ${ui.offset >= 0 ? 'disabled' : ''}>›</button></div>
  <div class="card"><h2>Last 6 months</h2>${barChart('trend', bars, 'Spending per month for the last six months', 5)}</div>
  <div class="card">
    <div class="field-row"><select data-change="filter-cat" aria-label="Filter by category"><option value="">All categories</option>${state.categories.map(c => `<option value="${c.id}" ${ui.filterCat === c.id ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('')}</select>
    <input type="search" placeholder="Search…" value="${esc(ui.search)}" data-input="search" aria-label="Search"></div>
    ${ui.filterCat || ui.search ? `<p class="small muted">${tx.length} matching · ${money(filteredTotal)} spent</p>` : ''}
    ${tx.length ? Object.keys(groups).map(d => `<div class="day-head">${fmtDay(d)}</div><ul class="list">${groups[d].map(txnItem).join('')}</ul>`).join('') : '<p class="muted">Nothing here yet.</p>'}
  </div>`;
}

function viewDebts() {
  const ad = activeDebts(), all = state.debts;
  let out = '';
  if (!all.length) {
    return `<div class="card"><h2>Track your debts</h2><p class="muted small">Add each credit card, loan, overdraft or Buy-Now-Pay-Later. It works out the interest each month and estimates when you'll be debt-free.</p><button class="btn primary block" data-act="debt-form">Add a debt</button></div>`;
  }
  const total = r2(sum(ad, d => d.balance)), mi = r2(sum(ad, monthlyInterest));
  const budget = planBudget(), mins = r2(sum(ad, d => Number(d.minPayment) || 0));
  const pl = plan();

  out += `<div class="card"><div class="row between"><div><div class="muted small">Total owed</div><div class="hero-num num">${money(total, true)}</div></div>
    <div class="right"><div class="muted small">Interest / month</div><div class="big-num num bad">${money(mi)}</div></div></div>`;
  if (ad.length) {
    out += pl.never
      ? `<div class="banner warn" style="margin:12px 0 0">⚠ At ${money(budget)} a month these debts won't clear — the payments don't beat the interest. Try a higher monthly amount below.</div>`
      : `<p style="margin:12px 0 4px">Debt-free by <b>${fmtMonth(monthDate(pl.start, pl.months))}</b> <span class="muted">(${monthsText(pl.months)})</span></p><p class="small muted" style="margin:0">Total interest still to pay: <b class="bad">${money(pl.totalInterest, true)}</b></p>`;
    if (!pl.never && pl.series.length > 1) {
      const step = Math.max(1, Math.ceil(pl.series.length / 60));
      const pts = pl.series.filter((_, i) => i % step === 0 || i === pl.series.length - 1).map(s => ({ x: fmtMonthShort(s.date), label: fmtMonth(s.date), y: s.total }));
      out += lineChart('payoff', pts, 'Projected total debt over time');
    }
  } else out += `<p class="good">🎉 All debts cleared!</p>`;
  out += `</div>`;

  if (ad.length) {
    out += `<div class="card"><h2>Payoff plan</h2>
      <div class="seg"><button class="${state.settings.strategy !== 'snowball' ? 'on' : ''}" data-act="strategy" data-s="avalanche">Highest interest first</button><button class="${state.settings.strategy === 'snowball' ? 'on' : ''}" data-act="strategy" data-s="snowball">Smallest balance first</button></div>
      <label class="field"><span>Total I can pay towards debts each month</span><input type="text" inputmode="decimal" value="${budget.toFixed(2)}" data-change="plan-budget"></label>
      <p class="small muted" style="margin-top:-6px">Minimums add up to ${money(mins)}. ${state.settings.strategy === 'snowball' ? 'Anything above the minimums goes to the smallest balance first — quick wins.' : 'Anything above the minimums goes to the highest-interest debt first — cheapest overall.'}</p>`;
    if (budget < mins - 0.005) out += `<div class="banner warn">⚠ That's less than your minimum payments (${money(mins)}).</div>`;
    const extras = [25, 50, 100, 200].map(e => ({ e, s: plan(e) }));
    if (!pl.never) {
      out += `<h3>What if I paid a bit more?</h3><table class="data"><tr><th>Extra / month</th><th class="n">Debt-free</th><th class="n">Interest saved</th></tr>` +
        extras.map(({ e, s }) => `<tr><td>+${money(e, true)}</td><td class="n">${fmtMonthYr(monthDate(s.start, s.months))} <span class="muted tiny">(${pl.months - s.months} mo sooner)</span></td><td class="n good">${money(pl.totalInterest - s.totalInterest, true)}</td></tr>`).join('') + `</table>`;
    } else {
      const fix = extras.find(x => !x.s.never);
      if (fix) out += `<p class="small">Adding <b>${money(fix.e, true)}/month</b> would clear everything by ${fmtMonth(monthDate(fix.s.start, fix.s.months))}.</p>`;
    }
    out += `</div>`;
  }

  const sorted = [...all].sort((a, b) => (b.balance > 0) - (a.balance > 0) || rateOn(b, todayISO()) - rateOn(a, todayISO()));
  out += sorted.map(d => {
    const per = pl.per[d.id], rate = rateOn(d, todayISO());
    const paidPct = d.startBalance > 0 ? Math.max(0, Math.min(1, 1 - d.balance / d.startBalance)) : 0;
    const clears = d.balance <= 0.005 ? '<span class="good">Cleared ✓</span>' : per && per.month ? fmtMonthYr(monthDate(pl.start, per.month)) : '—';
    const promo = d.promoEnd && todayISO() <= d.promoEnd ? `<span class="pill">${Number(d.promoApr) || 0}% until ${fmtDay(d.promoEnd)}</span>` : '';
    return `<div class="card debt-card" data-act="debt-detail" data-id="${d.id}">
      <div class="row between"><div><b>${esc(d.name)}</b> ${promo}</div><div class="big-num num">${money(d.balance, true)}</div></div>
      <div class="bar"><span style="width:${(paidPct * 100).toFixed(1)}%;background:var(--good)"></span></div>
      <div class="muted tiny">${Math.round(paidPct * 100)}% paid off since you started tracking</div>
      <div class="debt-meta"><div><div class="label">APR</div><div class="value">${rate}%</div></div><div><div class="label">Interest / mo</div><div class="value ${monthlyInterest(d) > 0 ? 'bad' : ''}">${money(monthlyInterest(d))}</div></div><div><div class="label">Clears</div><div class="value">${clears}</div></div></div>
    </div>`;
  }).join('');
  out += `<button class="btn block" data-act="debt-form">+ Add a debt</button>`;
  return out;
}

function budgetSummary() {
  const budget = totalBudget(), income = Number(state.settings.income) || 0;
  const debtPlan = activeDebts().length ? planBudget() : 0;
  const spare = r2(income - budget - debtPlan);
  return `<table class="data"><tr><td>Income</td><td class="n">${money(income)}</td></tr><tr><td>Spending budgets</td><td class="n">${money(budget)}</td></tr><tr><td>Debt payments (from your plan)</td><td class="n">${money(debtPlan)}</td></tr>
    <tr><td><b>${spare >= 0 ? 'Left over' : 'Short by'}</b></td><td class="n"><b class="${spare >= 0 ? 'good' : 'bad'}">${money(Math.abs(spare))}</b></td></tr></table>
    ${income && spare < 0 ? '<p class="small bad">⚠ You’ve planned more than you earn. Trim a budget or the debt plan.</p>' : ''}
    ${income && spare > 0 && activeDebts().length ? `<p class="small muted">Tip: put some of that ${money(spare, true)} towards debts — see the “What if” table on the Debts tab.</p>` : ''}`;
}
function viewBudget() {
  const cats = spendCats(), income = Number(state.settings.income) || 0;
  return `<div class="card"><h2>Monthly overview</h2>
    <label class="field"><span>Take-home income per month</span><input type="text" inputmode="decimal" value="${income ? income.toFixed(2) : ''}" placeholder="0.00" data-change="income"></label>
    <div id="budgetSummary">${budgetSummary()}</div></div>
  <div class="card"><h2>Budget per category</h2><p class="small muted" style="margin-top:-4px">Leave at 0 to track a category without a limit.</p>
    ${cats.map(c => `<div class="cat-row row"><span class="emoji">${c.emoji}</span><button class="link grow" style="text-align:left;color:inherit;font-weight:400" data-act="cat-form" data-id="${c.id}">${esc(c.name)}</button>
      <input type="text" inputmode="decimal" style="width:110px;text-align:right" value="${c.budget ? Number(c.budget).toFixed(2) : ''}" placeholder="0" data-change="cat-budget" data-id="${c.id}" aria-label="Budget for ${esc(c.name)}"></div>`).join('')}
    <button class="btn block" style="margin-top:12px" data-act="cat-form">+ Add a category</button>
  </div>
  <div class="card"><h2>Budget month</h2>
    <label class="field"><span>My month starts on day… (set to your payday)</span><select data-change="start-day">${Array.from({ length: 28 }, (_, i) => `<option ${state.settings.monthStartDay === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
    <p class="small muted" style="margin:0">Current period: ${esc(periodFor(0).label)}</p>
  </div>
  <div class="card"><h2>Other categories</h2>${state.categories.filter(c => c.kind !== 'spend').map(c => `<div class="cat-row row"><span class="emoji">${c.emoji}</span><button class="link grow" style="text-align:left;color:inherit;font-weight:400" data-act="cat-form" data-id="${c.id}">${esc(c.name)}</button><span class="muted small">${KIND_LABEL[c.kind]}</span></div>`).join('')}</div>`;
}

function viewMore() {
  return `<div class="card"><h2>Statements</h2><p class="small muted" style="margin-top:0">Import a CSV export from your bank or card. It skips anything already imported and auto-sorts it into categories.</p>
    <button class="btn primary block" data-act="go-import">Import a statement</button>
    <button class="btn block" style="margin-top:8px" data-act="tab" data-tab="rules">Category rules (${state.rules.length})</button></div>
  <div class="card"><h2>Backup</h2><p class="small muted" style="margin-top:0">Your data lives only on this phone. If you clear Chrome's data or lose the phone, it's gone — so save a backup now and then (e.g. to Google Drive).</p>
    <div class="btn-row"><button class="btn" data-act="export">Save backup</button><button class="btn" data-act="restore">Restore backup</button></div>
    <p class="tiny muted">${state.settings.lastBackup ? 'Last backup: ' + fmtDay(state.settings.lastBackup) : 'No backup yet.'} · ${state.txns.length} transactions, ${state.debts.length} debts</p>
    <input type="file" id="restoreFile" accept=".json,application/json" hidden></div>
  <div class="card"><h2>Install on your phone</h2>
    ${deferredInstall ? '<button class="btn primary block" data-act="install">Install Finance Tracker</button>' : '<p class="small muted" style="margin:0">In Chrome, tap the ⋮ menu → <b>Add to Home screen</b> → <b>Install</b>. It then opens like a normal app and works offline. Long-press the icon for a quick “Add spend” shortcut.</p>'}</div>
  <div class="card"><h2>Privacy</h2><p class="small muted" style="margin:0">No accounts, no servers, no tracking. Statements are read on the phone and never uploaded anywhere.</p></div>
  <button class="btn danger block" data-act="reset">Erase all data</button>`;
}

function viewRules() {
  return `<div class="card"><h2>Your rules</h2><p class="small muted" style="margin-top:0">If a transaction description contains the text, it goes into that category. Your rules win over the built-in ones.</p>
    ${state.rules.length ? `<table class="data">${state.rules.map(r => `<tr><td>${esc(r.match)}</td><td>${cat(r.catId).emoji} ${esc(cat(r.catId).name)}</td><td class="n"><button class="link bad" data-act="del-rule" data-id="${r.id}">Remove</button></td></tr>`).join('')}</table>` : '<p class="muted small">None yet. They’re created when you re-categorise an imported transaction.</p>'}
  </div>
  <div class="card"><h2>Add a rule</h2>
    <label class="field"><span>Description contains</span><input type="text" id="ruleText" placeholder="e.g. GREGGS" autocapitalize="characters"></label>
    <label class="field"><span>Category</span><select id="ruleCat">${catOptions('other')}</select></label>
    <button class="btn primary block" data-act="add-rule">Add rule</button>
    <button class="btn block" style="margin-top:8px" data-act="reapply-rules">Re-sort everything in “Other”</button></div>
  <button class="btn block" data-act="tab" data-tab="more">‹ Back</button>`;
}
const catOptions = sel => state.categories.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('');

/* ---------- transaction sheet ---------- */
function txnSheet(id) {
  const t = id ? state.txns.find(x => x.id === id) : null;
  const isIn = t ? (t.amount < 0 || kindOf(t) === 'income') : false;
  const last = state.categories.some(c => c.id === state.settings.lastCat) ? state.settings.lastCat : 'other';
  ui.sheet = { id, isIn, catId: t ? t.catId : last };
  if (!t && isIn) ui.sheet.catId = 'income';
  const mk = t && t.desc ? merchantKey(t.desc) : '';
  openSheet(`<h2>${t ? 'Edit' : 'Add'} transaction</h2>
    <div class="seg"><button class="${!isIn ? 'on' : ''}" data-act="txn-dir" data-in="0">Money out</button><button class="${isIn ? 'on' : ''}" data-act="txn-dir" data-in="1">Money in</button></div>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="tAmt" type="text" inputmode="decimal" placeholder="0.00" value="${t ? Math.abs(t.amount).toFixed(2) : ''}" autocomplete="off" aria-label="Amount"></div>
    <div class="chips" id="tChips">${chipsHTML()}</div>
    <label class="field"><span>Note</span><input type="text" id="tNote" value="${esc(t ? t.note || '' : '')}" placeholder="${esc(t && t.desc ? t.desc : 'What was it? (optional)')}"></label>
    <label class="field"><span>Date</span><input type="date" id="tDate" value="${t ? t.date : todayISO()}" max="${todayISO()}"></label>
    ${mk ? `<label class="check"><input type="checkbox" id="tRule"><span>Always put “${esc(mk)}” in this category</span></label>` : ''}
    ${t && t.desc ? `<p class="tiny muted">From statement: ${esc(t.desc)}</p>` : ''}
    <button class="btn primary block" data-act="save-txn">Save</button>
    ${t ? '<button class="btn danger block" data-act="del-txn">Delete</button>' : ''}`,
    panel => { if (!t) setTimeout(() => $('#tAmt', panel).focus(), 60); });
}
function chipsHTML() {
  const s = ui.sheet;
  const cats = s.isIn ? [...state.categories.filter(c => c.kind === 'income'), ...state.categories.filter(c => c.kind !== 'income')]
    : state.categories.filter(c => c.kind !== 'income');
  return cats.map(c => `<button type="button" class="chip ${c.id === s.catId ? 'on' : ''}" data-act="pick-cat" data-id="${c.id}">${c.emoji} ${esc(c.name)}</button>`).join('');
}
function saveTxn() {
  const s = ui.sheet; const amt = r2(parseMoney($('#tAmt').value));
  if (!(amt > 0)) { toast('Enter an amount'); $('#tAmt').focus(); return; }
  const date = $('#tDate').value || todayISO();
  const signed = s.isIn ? -amt : amt;
  if (s.id) {
    const t = state.txns.find(x => x.id === s.id);
    Object.assign(t, { amount: signed, catId: s.catId, note: $('#tNote').value.trim(), date });
    if ($('#tRule') && $('#tRule').checked) {
      const mk = merchantKey(t.desc);
      state.rules = state.rules.filter(r => r.match !== mk); state.rules.unshift({ id: uid(), match: mk, catId: s.catId });
      let n = 0; for (const x of state.txns) if (x.desc && merchantKey(x.desc) === mk && x.catId !== s.catId) { x.catId = s.catId; n++; }
      toast(`Rule saved${n ? ` · ${n} other${n > 1 ? 's' : ''} updated` : ''}`);
    } else toast('Saved');
  } else {
    state.txns.push({ id: uid(), date, amount: signed, catId: s.catId, note: $('#tNote').value.trim(), source: 'manual', created: Date.now() });
    if (!s.isIn) state.settings.lastCat = s.catId;
    const c = cat(s.catId);
    const p = periodFor(0);
    if (c.kind === 'spend' && c.budget > 0 && date >= p.start) {
      const sp = r2(sum(txnsIn(p).filter(t => t.catId === c.id), t => t.amount));
      toast(sp > c.budget ? `⚠ ${c.name}: ${money(sp - c.budget)} over budget` : `Added · ${money(c.budget - sp)} left for ${c.name}`);
    } else toast('Added');
  }
  save(); closeSheet(); render();
}

/* ---------- debt sheets ---------- */
function debtForm(id) {
  const d = id ? state.debts.find(x => x.id === id) : {};
  const v = (k, dp = 2) => d[k] != null && d[k] !== '' ? Number(d[k]).toFixed(dp) : '';
  openSheet(`<h2>${id ? 'Edit' : 'Add'} debt</h2>
    <label class="field"><span>Name</span><input type="text" id="dName" value="${esc(d.name || '')}" placeholder="e.g. Barclaycard, Car loan"></label>
    <label class="field"><span>Type</span><select id="dType">${['Credit card', 'Loan', 'Overdraft', 'Buy now pay later', 'Car finance', 'Store card', 'Other'].map(x => `<option ${d.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <div class="field-row"><label class="field"><span>Balance now (£)</span><input type="text" inputmode="decimal" id="dBal" value="${v('balance')}"></label>
    <label class="field"><span>Interest rate (APR %)</span><input type="text" inputmode="decimal" id="dApr" value="${d.apr != null ? d.apr : ''}" placeholder="e.g. 24.9"></label></div>
    <div class="field-row"><label class="field"><span>Minimum payment (£/mo)</span><input type="text" inputmode="decimal" id="dMin" value="${v('minPayment')}"></label>
    <label class="field"><span>What I actually pay (£/mo)</span><input type="text" inputmode="decimal" id="dPay" value="${v('payment')}" placeholder="same as minimum"></label></div>
    <details ${d.promoEnd ? 'open' : ''}><summary class="small muted" style="margin-bottom:10px">0% / promo rate (optional)</summary>
    <div class="field-row"><label class="field"><span>Promo rate (%)</span><input type="text" inputmode="decimal" id="dPApr" value="${d.promoApr != null ? d.promoApr : '0'}"></label>
    <label class="field"><span>Promo ends</span><input type="date" id="dPEnd" value="${d.promoEnd || ''}"></label></div></details>
    <button class="btn primary block" data-act="save-debt" data-id="${id || ''}">Save</button>
    ${id ? `<button class="btn danger block" data-act="del-debt" data-id="${id}">Delete debt</button>` : ''}`);
}
function saveDebt(id) {
  const name = $('#dName').value.trim(), bal = r2(parseMoney($('#dBal').value)), apr = parseMoney($('#dApr').value);
  const min = r2(parseMoney($('#dMin').value)) || 0, payRaw = $('#dPay').value.trim();
  if (!name) return toast('Give it a name');
  if (!(bal >= 0)) return toast('Enter the balance');
  if (!(apr >= 0)) return toast('Enter the APR (0 if interest-free)');
  const fields = { name, type: $('#dType').value, balance: bal, apr, minPayment: min, payment: payRaw ? r2(parseMoney(payRaw)) : null, promoApr: parseMoney($('#dPApr').value) || 0, promoEnd: $('#dPEnd').value || '' };
  if (id) { const d = state.debts.find(x => x.id === id); Object.assign(d, fields); d.startBalance = Math.max(d.startBalance || 0, bal); }
  else state.debts.push({ id: uid(), ...fields, startBalance: bal, created: todayISO(), log: [{ id: uid(), date: todayISO(), kind: 'start', balance: bal }] });
  state.settings.planBudget = null; // recalc plan from payments
  save(); closeSheet(); render(); toast('Saved');
}
function debtDetail(id) {
  const d = state.debts.find(x => x.id === id); if (!d) return;
  const log = [...d.log].sort((a, b) => b.date.localeCompare(a.date));
  const interestLogged = r2(sum(d.log, l => l.interest));
  const yearAgo = iso(new Date(new Date().getFullYear() - 1, new Date().getMonth(), new Date().getDate()));
  const interest12 = r2(sum(d.log.filter(l => l.date >= yearAgo), l => l.interest));
  const label = { start: 'Started tracking', payment: 'Payment', statement: 'Statement', interest: 'Interest charged' };
  const pts = [...d.log].filter(l => l.balance != null).sort((a, b) => a.date.localeCompare(b.date)).map(l => ({ x: fmtDay(l.date), y: l.balance }));
  openSheet(`<h2>${esc(d.name)}</h2>
    <div class="row between"><div><div class="muted small">Balance</div><div class="hero-num num">${money(d.balance)}</div></div><div class="right"><div class="muted small">${esc(d.type || '')}</div><div><b>${rateOn(d, todayISO())}%</b> APR</div></div></div>
    <div class="stats" style="margin-top:12px"><div class="stat"><div class="label">Interest / mo now</div><div class="value bad num">${money(monthlyInterest(d))}</div></div><div class="stat"><div class="label">Interest, last 12 mo</div><div class="value num">${money(interest12)}</div></div><div class="stat"><div class="label">Interest logged</div><div class="value num">${money(interestLogged)}</div></div></div>
    <div class="btn-row"><button class="btn primary" data-act="debt-pay" data-id="${id}">Record payment</button><button class="btn" data-act="debt-stmt" data-id="${id}">Log statement</button></div>
    ${pts.length > 2 ? `<h3 style="margin:16px 0 0">Balance history</h3>${lineChart('dhist', pts, 'Balance history')}` : ''}
    <h3>History</h3>
    ${log.length ? `<table class="data"><tr><th>Date</th><th>What</th><th class="n">Interest</th><th class="n">Balance</th></tr>${log.map(l => `<tr><td>${fmtDay(l.date)}</td><td>${label[l.kind] || l.kind}${l.amount ? ` ${money(l.amount)}` : ''}${l.payment ? `<div class="tiny muted">paid ${money(l.payment)}</div>` : ''}</td><td class="n ${l.interest ? 'bad' : ''}">${l.interest ? money(l.interest) : ''}</td><td class="n">${l.balance != null ? money(l.balance) : ''}</td></tr>`).join('')}</table>` : '<p class="muted small">Nothing logged yet.</p>'}
    <p class="tiny muted">Tip: each month, log the statement's closing balance and interest charged. That keeps the payoff estimate accurate and shows you exactly what the debt is costing.</p>
    <button class="btn block" data-act="debt-form" data-id="${id}">Edit details</button>`);
  setTimeout(bindCharts, 0);
}
function debtPaySheet(id) {
  const d = state.debts.find(x => x.id === id);
  openSheet(`<h2>Payment to ${esc(d.name)}</h2>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="pAmt" type="text" inputmode="decimal" value="${plannedPayment(d) ? plannedPayment(d).toFixed(2) : ''}" aria-label="Amount"></div>
    <label class="field"><span>Date</span><input type="date" id="pDate" value="${todayISO()}"></label>
    <label class="check"><input type="checkbox" id="pTxn" checked><span>Also add it to my spending log as a debt repayment (untick if you'll import it from a bank statement)</span></label>
    <button class="btn primary block" data-act="save-pay" data-id="${id}">Save payment</button>`, p => setTimeout(() => $('#pAmt', p).select(), 60));
}
function savePay(id) {
  const d = state.debts.find(x => x.id === id), amt = r2(parseMoney($('#pAmt').value)), date = $('#pDate').value || todayISO();
  if (!(amt > 0)) return toast('Enter an amount');
  d.balance = r2(Math.max(0, d.balance - amt));
  d.log.push({ id: uid(), date, kind: 'payment', amount: amt, balance: d.balance });
  if ($('#pTxn').checked) state.txns.push({ id: uid(), date, amount: amt, catId: 'debtpay', note: `Payment to ${d.name}`, source: 'manual', created: Date.now() });
  save(); closeSheet(); render(); toast(d.balance === 0 ? `🎉 ${d.name} cleared!` : `${d.name}: ${money(d.balance)} left`);
}
function debtStmtSheet(id, pre = {}) {
  const d = state.debts.find(x => x.id === id);
  openSheet(`<h2>Log a statement · ${esc(d.name)}</h2>
    <p class="small muted" style="margin-top:0">Copy these from your monthly statement.</p>
    <label class="field"><span>Statement date</span><input type="date" id="sDate" value="${pre.date || todayISO()}"></label>
    <div class="field-row"><label class="field"><span>Closing balance (£)</span><input type="text" inputmode="decimal" id="sBal" value="${Number(d.balance).toFixed(2)}"></label>
    <label class="field"><span>Interest charged (£)</span><input type="text" inputmode="decimal" id="sInt" placeholder="0.00" value="${pre.interest ? pre.interest.toFixed(2) : ''}"></label></div>
    <div class="field-row"><label class="field"><span>Fees charged (£)</span><input type="text" inputmode="decimal" id="sFee" placeholder="0.00"></label>
    <label class="field"><span>New minimum payment (£)</span><input type="text" inputmode="decimal" id="sMin" value="${d.minPayment ? Number(d.minPayment).toFixed(2) : ''}"></label></div>
    <label class="field"><span>APR on statement (%)</span><input type="text" inputmode="decimal" id="sApr" value="${d.apr}"></label>
    <button class="btn primary block" data-act="save-stmt" data-id="${id}">Save statement</button>`);
}
function saveStmt(id) {
  const d = state.debts.find(x => x.id === id);
  const bal = r2(parseMoney($('#sBal').value)), int = r2(parseMoney($('#sInt').value)) || 0, fee = r2(parseMoney($('#sFee').value)) || 0;
  if (!(bal >= 0)) return toast('Enter the closing balance');
  const min = parseMoney($('#sMin').value), apr = parseMoney($('#sApr').value);
  d.balance = bal; d.startBalance = Math.max(d.startBalance || 0, bal);
  if (min >= 0) d.minPayment = r2(min);
  if (apr >= 0) d.apr = apr;
  d.log.push({ id: uid(), date: $('#sDate').value || todayISO(), kind: 'statement', balance: bal, interest: r2(int + fee) || undefined });
  save(); closeSheet(); render(); toast('Statement logged');
}

/* ---------- category sheet ---------- */
function catForm(id) {
  const c = id ? cat(id) : { name: '', emoji: '🏷️', kind: 'spend', budget: 0 };
  const sys = id && SYSTEM_CATS.includes(id);
  openSheet(`<h2>${id ? 'Edit' : 'New'} category</h2>
    <div class="field-row" style="grid-template-columns:80px 1fr"><label class="field"><span>Emoji</span><input type="text" id="cEmoji" value="${esc(c.emoji)}" maxlength="4" style="text-align:center"></label>
    <label class="field"><span>Name</span><input type="text" id="cName" value="${esc(c.name)}"></label></div>
    <label class="field"><span>Counts as</span><select id="cKind" ${sys ? 'disabled' : ''}>${Object.entries(KIND_LABEL).map(([k, l]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <button class="btn primary block" data-act="save-cat" data-id="${id || ''}">Save</button>
    ${id && !sys ? `<button class="btn danger block" data-act="del-cat" data-id="${id}">Delete (moves its transactions to Other)</button>` : ''}`);
}

/* ---------- CSV import ---------- */
function parseCSV(text) {
  const first = text.split(/\r?\n/).slice(0, 10).join('\n');
  const delim = [',', ';', '\t'].map(d => [d, (first.match(new RegExp(d === '\t' ? '\t' : d, 'g')) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c));
}
function parseDate(s) {
  s = String(s || '').trim(); let m, y, mo, d;
  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{2,4})/))) [d, mo, y] = [+m[1], MON[m[2].toUpperCase()], +m[3]];
  else if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/))) [mo, d, y] = [MON[m[1].toUpperCase()], +m[2], +m[3]];
  else return null;
  if (y < 100) y += 2000;
  if (!mo || mo > 12 || !d || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  return dt.getMonth() === mo - 1 ? iso(dt) : null;
}
function parseAmount(s) {
  let t = String(s ?? '').trim(); if (!t) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(t)) { sign = -1; t = t.slice(1, -1); }
  if (/\bDR$/i.test(t)) { sign = -1; t = t.replace(/DR$/i, ''); }
  t = t.replace(/CR$/i, '').replace(/[£$€,\s]/g, '').replace(/^GBP/i, '');
  const v = parseFloat(t);
  return isFinite(v) ? v * sign : null;
}
function guessMapping(header, rows) {
  const H = header.map(h => h.toLowerCase());
  const find = (res, not) => { for (const re of res) { const i = H.findIndex((h, j) => re.test(h) && !(not && not.test(h)) && !used.has(j)); if (i >= 0) { used.add(i); return i; } } return -1; };
  const used = new Set();
  let date = find([/^transaction date$/, /^date$/, /date/], /time/);
  if (date < 0) { date = rows[0] ? rows[0].findIndex(c => parseDate(c)) : -1; if (date >= 0) used.add(date); }
  const amount = find([/^amount$/, /^amount ?\(gbp\)$/, /^value$/, /amount/, /value/], /local|balance|currency|debit|credit|paid|money|out|in\b/);
  const debit = amount >= 0 ? -1 : find([/debit/, /paid out/, /money out/, /withdraw/, /^out$/]);
  const credit = amount >= 0 ? -1 : find([/credit/, /paid in/, /money in/, /deposit/, /^in$/]);
  let desc = find([/^name$/, /^description$/, /transaction description/, /description/, /narrative/, /details/, /merchant/, /payee/, /memo/, /reference/, /counter ?party/]);
  if (desc < 0) desc = header.findIndex((_, j) => !used.has(j) && rows.slice(0, 5).some(r => r[j] && parseAmount(r[j]) === null && !parseDate(r[j])));
  return { date, desc, amount, debit, credit };
}
async function readFileText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
async function handleImportFile(file) {
  if (/\.pdf$/i.test(file.name)) { toast('PDFs can’t be read yet — download the CSV version from your bank'); return; }
  const text = await readFileText(file);
  const rows = parseCSV(text);
  if (rows.length < 2) { toast('That file looks empty'); return; }
  // Find the header row: the first row with a "date" column followed by a row that has a real date
  let hi = -1;
  for (let i = 0; i < Math.min(25, rows.length - 1); i++) {
    const di = rows[i].findIndex(c => /date/i.test(c));
    if (di >= 0 && rows.slice(i + 1, i + 4).some(r => parseDate(r[di]))) { hi = i; break; }
  }
  let header, data;
  if (hi >= 0) { header = rows[hi]; data = rows.slice(hi + 1); }
  else { const n = Math.max(...rows.map(r => r.length)); header = Array.from({ length: n }, (_, i) => `Column ${i + 1}`); data = rows.filter(r => r.some(c => parseDate(c))); }
  data = data.filter(r => r.length > 1);
  const map = guessMapping(header, data);
  const acct = ui.imp.account;
  const isCard = acct !== 'bank';
  ui.imp = { ...ui.imp, step: 'map', fileName: file.name, header, data, map, outPositive: isCard };
  render();
}
function importRows() {
  const { data, map, outPositive, account } = ui.imp;
  const isCard = account !== 'bank';
  const existing = new Set(state.txns.map(t => t.key).filter(Boolean));
  const seen = {};
  const out = [];
  for (const r of data) {
    const date = parseDate(r[map.date]); if (!date) continue;
    let amt;
    if (map.amount >= 0) { const v = parseAmount(r[map.amount]); if (v === null) continue; amt = outPositive ? v : -v; }
    else { const d = parseAmount(r[map.debit]) || 0, c = parseAmount(r[map.credit]) || 0; if (!d && !c) continue; amt = Math.abs(d) - Math.abs(c); }
    amt = r2(amt); if (!amt) continue;
    const desc = (map.desc >= 0 ? r[map.desc] : '') || r.filter((c, j) => j !== map.date && j !== map.amount && j !== map.debit && j !== map.credit && c).join(' ');
    const base = `${account}|${date}|${amt.toFixed(2)}|${desc.toUpperCase().replace(/\s+/g, ' ').slice(0, 40)}`;
    seen[base] = (seen[base] || 0) + 1;
    const key = `${base}#${seen[base]}`;
    out.push({ key, date, amount: amt, desc, catId: categorise(desc, amt < 0, isCard), include: !existing.has(key), dup: existing.has(key) });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
function viewImport() {
  const imp = ui.imp || (ui.imp = { step: 'pick', account: 'bank' });
  if (imp.step === 'pick') {
    return `<div class="card"><h2>1 · Which account is this from?</h2>
      <select data-change="imp-account"><option value="bank">Current / bank account</option>${state.debts.map(d => `<option value="${d.id}" ${imp.account === d.id ? 'selected' : ''}>${esc(d.name)} (${esc(d.type || 'debt')})</option>`).join('')}</select>
      <p class="small muted">Picking a credit card means interest and fees on it are logged against that debt, and payments onto the card aren't counted twice.</p></div>
      <div class="card"><h2>2 · Choose the CSV file</h2>
      <label class="btn primary block" for="impFile">Choose statement file</label><input type="file" id="impFile" accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel,text/plain" hidden>
      <details style="margin-top:12px"><summary class="small muted">Where do I get a CSV?</summary><div class="small muted">
      <p><b>Monzo</b>: app → account → Statements → Export → CSV.</p><p><b>Starling</b>: Account → Statements → Export as CSV.</p>
      <p><b>Barclays, Lloyds, Halifax, NatWest, HSBC, Santander, Nationwide</b>: log in on the website (desktop view), open the account → Export / Download transactions → choose CSV (sometimes called “Excel/CSV” or “Microsoft Excel”).</p>
      <p><b>Credit cards</b> (Barclaycard, Amex, Capital One…): the website's transactions page usually has Download → CSV.</p>
      <p>Most banking apps only give PDFs. If so, use the bank's website in Chrome with “Desktop site” ticked.</p></div></details></div>
      <button class="btn block" data-act="tab" data-tab="more">Cancel</button>`;
  }
  if (imp.step === 'map') {
    const opt = (sel) => `<option value="-1">— none —</option>` + imp.header.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('');
    const rows = importRows();
    return `<div class="card"><h2>Check the columns</h2><p class="small muted" style="margin-top:0">${esc(imp.fileName)} · ${imp.data.length} rows. I've guessed these — fix any that look wrong.</p>
      <label class="field"><span>Date</span><select data-change="imp-map" data-k="date">${opt(imp.map.date)}</select></label>
      <label class="field"><span>Description</span><select data-change="imp-map" data-k="desc">${opt(imp.map.desc)}</select></label>
      <label class="field"><span>Amount (one column)</span><select data-change="imp-map" data-k="amount">${opt(imp.map.amount)}</select></label>
      ${imp.map.amount < 0 ? `<div class="field-row"><label class="field"><span>Money out column</span><select data-change="imp-map" data-k="debit">${opt(imp.map.debit)}</select></label><label class="field"><span>Money in column</span><select data-change="imp-map" data-k="credit">${opt(imp.map.credit)}</select></label></div>`
        : `<label class="field"><span>In this file, spending shows as…</span><select data-change="imp-sign"><option value="0" ${!imp.outPositive ? 'selected' : ''}>Negative, e.g. -12.50 (most bank accounts)</option><option value="1" ${imp.outPositive ? 'selected' : ''}>Positive, e.g. 12.50 (most credit cards)</option></select></label>`}
      <h3>Preview</h3>
      ${rows.length ? `<div class="preview"><table class="data"><tr><th>Date</th><th>Description</th><th class="n">Out / In</th></tr>${rows.slice(0, 6).map(r => `<tr><td>${fmtDay(r.date)}</td><td>${esc(r.desc.slice(0, 40))}</td><td class="n ${r.amount < 0 ? 'good' : ''}">${r.amount < 0 ? '+' + money(-r.amount) : money(r.amount)}</td></tr>`).join('')}</table></div>
        <p class="tiny muted">Check that spending shows as a plain amount and money in shows as a green “+”.</p>` : '<p class="bad small">No rows could be read with these columns.</p>'}
      <div class="btn-row"><button class="btn" data-act="imp-restart">Back</button><button class="btn primary" data-act="imp-review" ${rows.length ? '' : 'disabled'}>Next</button></div></div>`;
  }
  if (imp.step === 'review') {
    const rows = imp.rows, fresh = rows.filter(r => !r.dup), dups = rows.length - fresh.length;
    const inc = rows.filter(r => r.include);
    const spendT = r2(sum(inc.filter(r => cat(r.catId).kind === 'spend'), r => r.amount));
    const intT = r2(sum(inc.filter(r => r.catId === 'interest'), r => r.amount));
    const shown = rows.slice(0, 400);
    return `<div class="card"><h2>Review</h2>
      <p class="small" style="margin-top:0"><b>${fresh.length}</b> new transaction${fresh.length === 1 ? '' : 's'}${dups ? `, <span class="muted">${dups} already imported (skipped)</span>` : ''}.</p>
      <p class="small muted">Spending: ${money(spendT)} · Interest & fees: <span class="${intT ? 'bad' : ''}">${money(intT)}</span> · In “Other”: ${inc.filter(r => r.catId === 'other').length}</p>
      <p class="tiny muted">Change a category and similar ones change too — and it'll remember for next time.</p>
      <button class="btn primary block" data-act="imp-commit" ${inc.length ? '' : 'disabled'}>Import ${inc.length}</button></div>
      <div class="card">${shown.map((r, i) => `<div class="imp-row ${r.dup ? 'dup' : ''}"><input type="checkbox" data-change="imp-inc" data-i="${i}" ${r.include ? 'checked' : ''} ${r.dup ? 'disabled' : ''} aria-label="Include"><div>
        <div class="row between"><span class="small grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.desc)}</span><b class="num small ${r.amount < 0 ? 'good' : ''}">${r.amount < 0 ? '+' + money(-r.amount) : money(r.amount)}</b></div>
        <div class="tiny muted">${fmtDay(r.date)}${r.dup ? ' · already imported' : ''}</div>
        <select data-change="imp-cat" data-i="${i}">${catOptions(r.catId)}</select></div></div>`).join('')}
        ${rows.length > shown.length ? `<p class="small muted">…and ${rows.length - shown.length} more (they'll be imported with their auto categories).</p>` : ''}</div>
      <div class="btn-row"><button class="btn" data-act="imp-back">Back</button><button class="btn primary" data-act="imp-commit" ${inc.length ? '' : 'disabled'}>Import ${inc.length}</button></div>`;
  }
  return '';
}
function commitImport() {
  const imp = ui.imp, inc = imp.rows.filter(r => r.include && !state.txns.some(t => t.key === r.key));
  const debt = state.debts.find(d => d.id === imp.account);
  const now = Date.now();
  for (const r of inc) {
    state.txns.push({ id: uid(), date: r.date, amount: r.amount, catId: r.catId, desc: r.desc, note: '', source: 'import', account: imp.account, key: r.key, created: now });
  }
  save();
  const intT = r2(sum(inc.filter(r => r.catId === 'interest'), r => r.amount));
  ui.imp = null; ui.tab = 'spending'; ui.offset = 0; render();
  toast(`Imported ${inc.length}${intT ? ` · ${money(intT)} interest & fees found` : ''}`);
  if (debt) {
    const latest = inc.reduce((m, r) => r.date > m ? r.date : m, '');
    const intRows = inc.filter(r => r.catId === 'interest' && r.amount > 0);
    setTimeout(() => {
      if (confirm(`Update ${debt.name}'s balance from this statement now?`)) debtStmtSheet(debt.id, { interest: intT, date: latest });
      else if (intRows.length) { for (const r of intRows) debt.log.push({ id: uid(), date: r.date, kind: 'interest', interest: r.amount }); save(); }
    }, 400);
  }
}

/* ---------- backup ---------- */
function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `finance-tracker-backup-${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  state.settings.lastBackup = todayISO(); save(); render(); toast('Backup saved to Downloads');
}
async function restoreData(file) {
  try {
    const s = JSON.parse(await file.text());
    if (!s || !s.version || !Array.isArray(s.txns)) throw new Error('bad');
    if (!confirm(`Replace everything on this phone with the backup (${s.txns.length} transactions, ${(s.debts || []).length} debts)?`)) return;
    state = migrate(s); save(); setTab('home'); toast('Backup restored');
  } catch (e) { toast('That isn’t a Finance Tracker backup file'); }
}

/* ---------- events ---------- */
const actions = {
  tab: el => setTab(el.dataset.tab),
  add: () => txnSheet(null),
  'close-sheet': () => closeSheet(),
  'edit-txn': el => txnSheet(el.dataset.id),
  'txn-dir': el => { ui.sheet.isIn = el.dataset.in === '1'; ui.sheet.catId = ui.sheet.isIn ? 'income' : (state.settings.lastCat || 'groceries'); $$('.seg button', $('#sheet')).forEach(b => b.classList.toggle('on', b === el)); $('#tChips').innerHTML = chipsHTML(); },
  'pick-cat': el => { ui.sheet.catId = el.dataset.id; $$('#tChips .chip').forEach(c => c.classList.toggle('on', c === el)); },
  'save-txn': saveTxn,
  'del-txn': () => { if (!confirm('Delete this transaction?')) return; state.txns = state.txns.filter(t => t.id !== ui.sheet.id); save(); closeSheet(); render(); toast('Deleted'); },
  period: el => { ui.offset = Math.min(0, ui.offset + Number(el.dataset.d)); render(); },
  'debt-form': el => debtForm(el.dataset.id),
  'save-debt': el => saveDebt(el.dataset.id),
  'del-debt': el => { if (!confirm('Delete this debt and its history?')) return; state.debts = state.debts.filter(d => d.id !== el.dataset.id); save(); closeSheet(); render(); },
  'debt-detail': el => debtDetail(el.dataset.id),
  'debt-pay': el => debtPaySheet(el.dataset.id),
  'save-pay': el => savePay(el.dataset.id),
  'debt-stmt': el => debtStmtSheet(el.dataset.id),
  'save-stmt': el => saveStmt(el.dataset.id),
  strategy: el => { state.settings.strategy = el.dataset.s; save(); render(); },
  'cat-form': el => catForm(el.dataset.id),
  'save-cat': el => {
    const id = el.dataset.id, name = $('#cName').value.trim(); if (!name) return toast('Give it a name');
    const emoji = $('#cEmoji').value.trim() || '🏷️', kind = $('#cKind').value;
    if (id) Object.assign(cat(id), { name, emoji }, SYSTEM_CATS.includes(id) ? {} : { kind });
    else state.categories.splice(state.categories.findIndex(c => c.id === 'interest'), 0, { id: 'c' + uid(), name, emoji, kind, budget: 0 });
    save(); closeSheet(); render();
  },
  'del-cat': el => { const id = el.dataset.id; if (!confirm('Delete this category?')) return; state.txns.forEach(t => { if (t.catId === id) t.catId = 'other'; }); state.rules = state.rules.filter(r => r.catId !== id); state.categories = state.categories.filter(c => c.id !== id); save(); closeSheet(); render(); },
  'go-import': () => { ui.imp = { step: 'pick', account: 'bank' }; setTab('import'); },
  'imp-restart': () => { ui.imp = { step: 'pick', account: ui.imp.account }; render(); },
  'imp-review': () => { ui.imp.rows = importRows(); ui.imp.step = 'review'; render(); window.scrollTo(0, 0); },
  'imp-back': () => { ui.imp.step = 'map'; render(); },
  'imp-commit': commitImport,
  export: exportData,
  restore: () => $('#restoreFile').click(),
  install: async () => { if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; render(); } },
  reset: () => { if (confirm('Erase ALL data on this phone? This cannot be undone.') && confirm('Really erase everything? Have you saved a backup?')) { state = defaultState(); save(); setTab('home'); } },
  'add-rule': () => { const m = $('#ruleText').value.trim().toUpperCase(); if (!m) return toast('Type some text to match'); state.rules.unshift({ id: uid(), match: m, catId: $('#ruleCat').value }); save(); render(); toast('Rule added'); },
  'del-rule': el => { state.rules = state.rules.filter(r => r.id !== el.dataset.id); save(); render(); },
  'reapply-rules': () => { let n = 0; for (const t of state.txns) if (t.catId === 'other' && t.desc) { const c = categorise(t.desc, t.amount < 0, t.account && t.account !== 'bank'); if (c !== 'other') { t.catId = c; n++; } } save(); toast(`${n} re-sorted`); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
});
const changes = {
  'filter-cat': el => { ui.filterCat = el.value; render(); },
  'plan-budget': el => { const v = parseMoney(el.value); state.settings.planBudget = v >= 0 ? r2(v) : null; save(); render(); },
  income: el => { state.settings.income = r2(parseMoney(el.value)) || 0; save(); $('#budgetSummary').innerHTML = budgetSummary(); },
  'cat-budget': el => { const v = r2(parseMoney(el.value)) || 0; cat(el.dataset.id).budget = v; el.value = v ? v.toFixed(2) : ''; save(); $('#budgetSummary').innerHTML = budgetSummary(); },
  'start-day': el => { state.settings.monthStartDay = Number(el.value); save(); render(); },
  'imp-account': el => { ui.imp.account = el.value; },
  'imp-map': el => { ui.imp.map[el.dataset.k] = Number(el.value); render(); },
  'imp-sign': el => { ui.imp.outPositive = el.value === '1'; render(); },
  'imp-inc': el => { ui.imp.rows[+el.dataset.i].include = el.checked; rerenderKeepScroll(); },
  'imp-cat': el => {
    const rows = ui.imp.rows, r = rows[+el.dataset.i], from = r.catId, to = el.value, mk = merchantKey(r.desc);
    let n = 0;
    for (const x of rows) if (x === r || (mk && merchantKey(x.desc) === mk && x.catId === from)) { x.catId = to; n++; }
    if (mk) { state.rules = state.rules.filter(x => x.match !== mk); state.rules.unshift({ id: uid(), match: mk, catId: to }); save(); }
    rerenderKeepScroll();
    toast(mk ? `“${mk}” → ${cat(to).name}${n > 1 ? ` (${n} rows)` : ''}` : 'Updated');
  },
};
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'impFile' && el.files[0]) return handleImportFile(el.files[0]);
  if (el.id === 'restoreFile' && el.files[0]) return restoreData(el.files[0]);
  const fn = changes[el.dataset.change]; if (fn) fn(el);
});
let searchTimer;
document.addEventListener('input', e => {
  if (e.target.dataset.input === 'search') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { ui.search = e.target.value; render(); const s = $('[data-input=search]'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250);
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  if (e.key === 'Enter' && e.target.id === 'tAmt') { e.preventDefault(); $('#tNote').focus(); }
});
window.addEventListener('popstate', () => { if (!$('#sheet').hidden) closeSheet(true); });

/* ---------- PWA ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (ui.tab === 'more') render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

render();
if (new URLSearchParams(location.search).get('add')) { history.replaceState(null, '', location.pathname); txnSheet(null); }
