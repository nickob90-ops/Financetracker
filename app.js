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
    settings: { monthStartDay: 1, income: 0, lastBackup: null, strategy: 'avalanche', planBudget: null, lastCat: 'groceries', defaultAccount: 'main', dismissed: [] },
    categories: DEFAULT_CATS.map(c => ({ ...c, budget: 0 })),
    accounts: [{ id: 'main', name: 'My current account', type: 'current', low: 100, weekly: 0 }],
    txns: [],
    debts: [],
    rules: [],
    bills: [],
    incomes: [],
  };
}
function migrate(s) {
  const d = defaultState();
  s.settings = { ...d.settings, ...(s.settings || {}) };
  s.categories = Array.isArray(s.categories) && s.categories.length ? s.categories : d.categories;
  for (const c of d.categories) if (SYSTEM_CATS.includes(c.id) && !s.categories.find(x => x.id === c.id)) s.categories.push(c);
  s.txns = s.txns || []; s.debts = s.debts || []; s.rules = s.rules || [];
  s.bills = s.bills || []; s.incomes = s.incomes || [];
  if (!Array.isArray(s.accounts) || !s.accounts.length) s.accounts = d.accounts;
  for (const db of s.debts) db.log = db.log || [];
  const ids = new Set([...s.accounts.map(a => a.id), ...s.debts.map(x => x.id)]);
  for (const t of s.txns) if (!t.account || !ids.has(t.account)) t.account = s.accounts[0].id;
  return s;
}
function load() {
  if (localStorage.getItem('ledger.enc')) return defaultState(); // locked: real data loads after the passcode
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.version) return migrate(s); } catch (e) { /* fall through */ }
  return defaultState();
}
let state = load();
function save() {
  if (cryptoKey) return writeEncrypted();
  if (localStorage.getItem(ENC)) return; // locked: never write plain text over encrypted data
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('Could not save — storage is full. Export a backup.'); }
}

const ui = { tab: 'home', offset: 0, filterCat: '', filterAcc: '', search: '', imp: null, sheet: null };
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
  const views = { home: viewHome, spending: viewSpending, money: viewMoney, bills: viewBills, debts: viewDebts, budget: viewBudget, more: viewMore, import: viewImport, rules: viewRules };
  const titles = { home: 'Finance Tracker', spending: 'Spending', money: 'Accounts & income', bills: 'Bills', debts: 'Debts', budget: 'Budget', more: 'Settings & tools', import: 'Import statement', rules: 'Category rules' };
  for (const k in charts) delete charts[k];
  $('#view').innerHTML = (views[ui.tab] || viewHome)();
  $('#title').textContent = titles[ui.tab];
  $('#subtitle').textContent = ['home', 'budget'].includes(ui.tab) ? periodFor(0).label : '';
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
  $('#menuBtn').classList.toggle('on', ['more', 'import', 'rules', 'budget'].includes(ui.tab));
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
  const lo = Math.min(0, ...pts.map(p => p.y)), min = lo < 0 ? -niceMax(-lo) : 0;
  const xs = i => L + (pts.length < 2 ? 0 : i * (W - L - R) / (pts.length - 1));
  const ys = v => T + (H - T - B) * (max - v) / (max - min);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p.y).toFixed(1)}`).join('');
  const area = `${line}L${xs(pts.length - 1).toFixed(1)},${ys(0)}L${xs(0)},${ys(0)}Z`;
  const ticks = min < 0 ? [min, 0, max] : [0, max / 2, max];
  const fmtTick = v => (v < 0 ? '-' : '') + moneyShort(Math.abs(v));
  const grid = ticks.map(v => { const y = ys(v).toFixed(1); return `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="axis" x="${L - 6}" y="${+y + 3.5}" text-anchor="end">${fmtTick(v)}</text>`; }).join('');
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
  const where = t.toAccount ? `${esc(accountName(t.account))} → ${esc(accountName(t.toAccount))}` : `${esc(c.name)}${state.accounts.length > 1 || isDebtId(t.account) ? ` · ${esc(accountName(t.account))}` : ''}`;
  return `<li data-act="edit-txn" data-id="${t.id}"><span class="emoji">${c.emoji}</span><div class="grow"><div class="title">${esc(title)}</div><div class="muted tiny">${where}${k === 'transfer' && !t.toAccount ? ' · not counted' : ''}</div></div><div class="right">${t.toAccount ? `<span class="num">${money(t.amount)}</span>` : amt}</div></li>`;
}

/* ---------- views ---------- */
function viewHome() {
  const p = periodFor(0), tx = txnsIn(p);
  const spent = sumKind(tx, 'spend'), budget = totalBudget();
  const income = -sumKind(tx, 'income'), debtPaid = sumKind(tx, 'debt');
  const interestTx = r2(sum(tx.filter(t => t.catId === 'interest'), t => t.amount));
  const daysLeft = Math.max(1, daysBetween(todayISO(), p.end) + 1);
  let out = '';

  if (!state.txns.length && !state.debts.length && !budget && !state.bills.length) {
    out += `<div class="card"><h2>Welcome 👋</h2><p class="muted small" style="margin-top:0">A few steps to get going. Everything you enter stays on this phone.</p>
      <div class="btn-row" style="flex-direction:column"><button class="btn" data-act="tab" data-tab="money">1 · Add your accounts & income</button><button class="btn" data-act="tab" data-tab="bills">2 · Add your bills</button><button class="btn" data-act="tab" data-tab="debts">3 · Add your debts</button><button class="btn" data-act="tab" data-tab="budget">4 · Set a spending budget</button><button class="btn" data-act="go-import">5 · Import your statements (PDF or CSV)</button></div>
      <p class="muted small">After that, tap <b>+</b> whenever you spend something.</p></div>`;
  }
  out += homeAlerts();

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
  if (budget > 0) out += `<div class="right"><button class="link small" data-act="tab" data-tab="budget">Edit budget</button></div>`;
  out += `</div>`;

  out += `<div class="stats"><div class="stat"><div class="label">Money in</div><div class="value num good">${money(income, true)}</div></div><div class="stat"><div class="label">Paid to debts</div><div class="value num">${money(debtPaid, true)}</div></div><div class="stat"><div class="label">Interest & fees</div><div class="value num ${interestTx > 0 ? 'bad' : ''}">${money(interestTx)}</div></div></div>`;

  out += homeMoneyCards();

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
  if (ui.filterAcc) tx = tx.filter(t => t.account === ui.filterAcc || t.toAccount === ui.filterAcc);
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
    ${state.accounts.length > 1 || cardDebts().length ? `<select style="margin-top:10px" data-change="filter-acc" aria-label="Filter by account">${accountOptions(ui.filterAcc, { cards: true, none: 'All accounts & cards' })}</select>` : ''}
    ${ui.filterCat || ui.search || ui.filterAcc ? `<p class="small muted">${tx.length} matching · ${money(filteredTotal)} spent</p>` : ''}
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

const incomeMonthly = () => Number(state.settings.income) || r2(sum(state.incomes, perMonth));
const movesMonthly = () => r2(sum(state.incomes, inc => sum(allocPlan(inc, inc.amount), p => p.amount) * (FREQ[inc.freq] || FREQ.monthly).perMonth));
function budgetSummary() {
  const budget = totalBudget(), income = incomeMonthly(), moves = movesMonthly();
  const debtPlan = activeDebts().length ? planBudget() : 0;
  const spare = r2(income - budget - debtPlan - moves);
  const billsPM = r2(sum(state.bills, perMonth));
  return `<table class="data"><tr><td>Income${!state.settings.income && state.incomes.length ? ' <span class="muted tiny">(from your income list)</span>' : ''}</td><td class="n">${money(income)}</td></tr><tr><td>Spending budgets</td><td class="n">${money(budget)}</td></tr><tr><td>Debt payments (from your plan)</td><td class="n">${money(debtPlan)}</td></tr>${moves ? `<tr><td>Moved to savings / investments</td><td class="n">${money(moves)}</td></tr>` : ''}
    <tr><td><b>${spare >= 0 ? 'Left over' : 'Short by'}</b></td><td class="n"><b class="${spare >= 0 ? 'good' : 'bad'}">${money(Math.abs(spare))}</b></td></tr></table>
    ${income && spare < 0 ? '<p class="small bad">⚠ You’ve planned more than you earn. Trim a budget or the debt plan.</p>' : ''}
    ${income && spare > 0 && activeDebts().length ? `<p class="small muted">Tip: put some of that ${money(spare, true)} towards debts — see the “What if” table on the Debts tab.</p>` : ''}
    ${billsPM ? `<p class="small muted">Your bills add up to about ${money(billsPM, true)}/month. Make sure the Bills, Rent/mortgage and Subscriptions budgets cover them.</p>` : ''}`;
}
function viewBudget() {
  const cats = spendCats(), income = Number(state.settings.income) || 0;
  return `<div class="card"><h2>Monthly overview</h2>
    <label class="field"><span>Take-home income per month${state.incomes.length ? ' (leave blank to use your income list)' : ''}</span><input type="text" inputmode="decimal" value="${income ? income.toFixed(2) : ''}" placeholder="${state.incomes.length ? r2(sum(state.incomes, perMonth)).toFixed(2) : '0.00'}" data-change="income"></label>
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
  return `<div class="card"><h2>Budget</h2><p class="small muted" style="margin-top:0">Monthly spending limits per category, and the day your month starts.</p><button class="btn block" data-act="tab" data-tab="budget">Edit budget</button></div>
  <div class="card"><h2>Statements</h2><p class="small muted" style="margin-top:0">Import PDF or CSV statements from your banks and cards, several at once. It recognises each account, skips anything already imported and sorts everything into categories.</p>
    <button class="btn primary block" data-act="go-import">Import statements (PDF or CSV)</button>
    <button class="btn block" style="margin-top:8px" data-act="tab" data-tab="rules">Category rules (${state.rules.length})</button></div>
  <div class="card"><h2>Privacy lock</h2><p class="small muted" style="margin-top:0">${cryptoKey ? '🔒 On. Your data is encrypted and needs your passcode to open.' : 'Off. Anyone who can open your phone can open the app.'}</p>
    <button class="btn block ${cryptoKey ? '' : 'primary'}" data-act="security">${cryptoKey ? 'Passcode settings' : 'Set a passcode'}</button></div>
  <div class="card"><h2>Backup</h2><p class="small muted" style="margin-top:0">Your data lives only on this phone. If you clear Chrome's data or lose the phone, it's gone — so save a backup now and then (e.g. to Google Drive).</p>
    <div class="btn-row"><button class="btn" data-act="export">Save backup</button><button class="btn" data-act="restore">Restore backup</button></div>
    <p class="tiny muted">${state.settings.lastBackup ? 'Last backup: ' + fmtDay(state.settings.lastBackup) : 'No backup yet.'} · ${state.txns.length} transactions, ${state.accounts.length} accounts, ${state.bills.length} bills, ${state.debts.length} debts</p>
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
    <div class="field-row"><label class="field"><span>Date</span><input type="date" id="tDate" value="${t ? t.date : todayISO()}" max="${todayISO()}"></label>
    <label class="field"><span>${t && t.toAccount ? 'From' : 'Account'}</span><select id="tAcc">${accountOptions(t ? t.account : defaultAccountId(), { cards: true })}</select></label></div>
    ${t && t.toAccount ? `<p class="small muted" style="margin-top:-4px">Moved to ${esc(accountName(t.toAccount))}</p>` : ''}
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
    Object.assign(t, { amount: t.toAccount ? amt : signed, catId: s.catId, note: $('#tNote').value.trim(), date, account: $('#tAcc').value });
    if ($('#tRule') && $('#tRule').checked) {
      const mk = merchantKey(t.desc);
      state.rules = state.rules.filter(r => r.match !== mk); state.rules.unshift({ id: uid(), match: mk, catId: s.catId });
      let n = 0; for (const x of state.txns) if (x.desc && merchantKey(x.desc) === mk && x.catId !== s.catId) { x.catId = s.catId; n++; }
      toast(`Rule saved${n ? ` · ${n} other${n > 1 ? 's' : ''} updated` : ''}`);
    } else toast('Saved');
  } else {
    state.txns.push({ id: uid(), date, amount: signed, catId: s.catId, note: $('#tNote').value.trim(), account: $('#tAcc').value, source: 'manual', created: Date.now() });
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
    <div class="field-row"><label class="field"><span>Paid from</span><select id="dAcc">${accountOptions(d.accountId, { none: '— not set —' })}</select></label>
    <label class="field"><span>Payment day of month</span><input type="text" inputmode="numeric" id="dDay" value="${d.payDay || ''}" placeholder="e.g. 15"></label></div>
    <details ${d.promoEnd ? 'open' : ''}><summary class="small muted" style="margin-bottom:10px">0% / promo rate (optional)</summary>
    <div class="field-row"><label class="field"><span>Promo rate (%)</span><input type="text" inputmode="decimal" id="dPApr" value="${d.promoApr != null ? d.promoApr : '0'}"></label>
    <label class="field"><span>Promo ends</span><input type="date" id="dPEnd" value="${d.promoEnd || ''}"></label></div></details>
    <button class="btn primary block" data-act="save-debt" data-id="${id || ''}">Save</button>
    ${id ? `<button class="btn danger block" data-act="del-debt" data-id="${id}">Delete or merge</button>` : ''}`);
}
function saveDebt(id) {
  const name = $('#dName').value.trim(), bal = r2(parseMoney($('#dBal').value)), apr = parseMoney($('#dApr').value);
  const min = r2(parseMoney($('#dMin').value)) || 0, payRaw = $('#dPay').value.trim();
  if (!name) return toast('Give it a name');
  if (!(bal >= 0)) return toast('Enter the balance');
  if (!(apr >= 0)) return toast('Enter the APR (0 if interest-free)');
  const fields = { name, type: $('#dType').value, balance: bal, apr, minPayment: min, payment: payRaw ? r2(parseMoney(payRaw)) : null, promoApr: parseMoney($('#dPApr').value) || 0, promoEnd: $('#dPEnd').value || '', accountId: $('#dAcc').value, payDay: Math.min(31, Math.max(0, parseInt($('#dDay').value, 10) || 0)) || null };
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
    <label class="field"><span>Paid from</span><select id="pAcc">${accountOptions(d.accountId || defaultAccountId())}</select></label>
    <label class="check"><input type="checkbox" id="pTxn" checked><span>Also add it to my spending log as a debt repayment (untick if you'll import it from a bank statement)</span></label>
    <button class="btn primary block" data-act="save-pay" data-id="${id}">Save payment</button>`, p => setTimeout(() => $('#pAmt', p).select(), 60));
}
function savePay(id) {
  const d = state.debts.find(x => x.id === id), amt = r2(parseMoney($('#pAmt').value)), date = $('#pDate').value || todayISO();
  if (!(amt > 0)) return toast('Enter an amount');
  d.balance = r2(Math.max(0, d.balance - amt));
  d.log.push({ id: uid(), date, kind: 'payment', amount: amt, balance: d.balance });
  if ($('#pTxn').checked) state.txns.push({ id: uid(), date, amount: amt, catId: 'debtpay', note: `Payment to ${d.name}`, account: $('#pAcc').value, source: 'manual', created: Date.now() });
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
  const balance = find([/^balance$/, /running balance/, /balance/], /available|previous|opening/);
  const amount = find([/^amount$/, /^amount ?\(gbp\)$/, /^value$/, /amount/, /value/], /local|balance|currency|debit|credit|paid|money|out|in\b/);
  const debit = amount >= 0 ? -1 : find([/debit/, /paid out/, /money out/, /withdraw/, /^out$/]);
  const credit = amount >= 0 ? -1 : find([/credit/, /paid in/, /money in/, /deposit/, /^in$/]);
  let desc = find([/^name$/, /^description$/, /transaction description/, /description/, /narrative/, /details/, /merchant/, /payee/, /memo/, /reference/, /counter ?party/]);
  if (desc < 0) desc = header.findIndex((_, j) => !used.has(j) && rows.slice(0, 5).some(r => r[j] && parseAmount(r[j]) === null && !parseDate(r[j])));
  return { date, desc, amount, debit, credit, balance };
}
/* ---------- deleting or merging an account / card ---------- */
const placeName = id => (acct(id) || state.debts.find(d => d.id === id) || {}).name || 'this';
function removeSheet(id) {
  const isDebt = !acct(id), name = placeName(id);
  const n = state.txns.filter(t => t.account === id || t.toAccount === id).length;
  if (!isDebt && state.accounts.length < 2) return toast('You need at least one bank account');
  const others = state.accounts.filter(a => a.id !== id).map(a => `<option value="${a.id}">${ACC_EMOJI[a.type] || '🏦'} ${esc(a.name)}</option>`).join('');
  const cards = state.debts.filter(d => d.id !== id).map(d => `<option value="${d.id}">💳 ${esc(d.name)}</option>`).join('');
  openSheet(`<h2>Delete ${esc(name)}</h2>
    ${n ? `<p class="small">It has <b>${n}</b> transaction${n === 1 ? '' : 's'}. If it's really one of your other accounts (e.g. it was named wrongly), move them there. Otherwise delete them.</p>
    <label class="field"><span>Its transactions</span><select id="rmTo"><option value="">Choose…</option><optgroup label="Move them to">${others}${cards}</optgroup><option value="__del">Delete them too</option></select></label>
    <p class="tiny muted" style="margin-top:-6px">Moving them also teaches the app that this statement belongs to that account next time.</p>`
    : `<p class="small muted">It has no transactions.</p>`}
    ${isDebt ? `<p class="tiny muted">Its logged statements and payoff plan are removed.</p>` : ''}
    <button class="btn danger block" data-act="rm-go" data-id="${id}">Delete ${esc(name)}</button>`);
}
function removePlace(id, to) {
  const isDebt = !acct(id);
  if (to === '__del') {
    state.txns = state.txns.filter(t => {
      if (t.account === id && t.toAccount && t.toAccount !== id) { t.account = t.toAccount; t.amount = -t.amount; delete t.toAccount; return true; } // keep the other side
      if (t.account === id) return false;
      if (t.toAccount === id) delete t.toAccount; // money that left another account stays as money out
      return true;
    });
  } else if (to) {
    state.txns = state.txns.filter(t => {
      if (t.account === id) t.account = to;
      if (t.toAccount === id) t.toAccount = to;
      return t.account !== t.toAccount; // a move between the two merged accounts no longer means anything
    });
    const target = acct(to) || state.debts.find(d => d.id === to), src = acct(id) || state.debts.find(d => d.id === id);
    if (target && src && src.ids) target.ids = [...new Set([...(target.ids || []), ...src.ids])];
  }
  const fallback = to && to !== '__del' && acct(to) ? to : (state.accounts.find(a => a.id !== id) || {}).id;
  for (const b of state.bills) if (b.accountId === id) b.accountId = fallback;
  for (const inc of state.incomes) { if (inc.accountId === id) inc.accountId = fallback; inc.alloc = (inc.alloc || []).filter(a => a.to !== id); }
  for (const d of state.debts) if (d.accountId === id) d.accountId = fallback;
  if (isDebt) state.debts = state.debts.filter(d => d.id !== id);
  else state.accounts = state.accounts.filter(a => a.id !== id);
  if (state.settings.defaultAccount === id) state.settings.defaultAccount = state.accounts[0].id;
  if (ui.filterAcc === id) ui.filterAcc = '';
}

/* ---------- PDF statements (read on the phone with pdf.js) ---------- */
let pdfjsLib = null;
async function loadPdfJs() {
  if (!pdfjsLib) { pdfjsLib = await import('./pdf.min.mjs'); pdfjsLib.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs'; }
  return pdfjsLib;
}
const MONEY_RE = /^[-−]?\s?£?\s?[-−]?\d{1,3}(?:,?\d{3})*\.\d{2}\s?(?:CR|DR|C|D|-)?$/i;
const MON3 = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12 };
function moneyVal(s) {
  const t = String(s).replace(/−/g, '-');
  const neg = /^\s*-|-\s*$|\(.*\)/.test(t) || /DR?$/i.test(t.trim());
  const cr = /CR?$/i.test(t.trim()) && !/DR?$/i.test(t.trim());
  const v = parseFloat(t.replace(/[^0-9.]/g, ''));
  return { v, neg, cr };
}
async function pdfLines(file) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const items = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str.replace(/\s+/g, ' ').trim(), x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || 8 }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows = [];
    for (const it of items) {
      const r = rows[rows.length - 1];
      if (r && Math.abs(r.y - it.y) <= Math.max(2, it.h * 0.4)) r.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      // merge pieces that touch into cells ("£" + "12.50", split words)
      const cells = [];
      for (const it of r.items) {
        const c = cells[cells.length - 1];
        const gap = c ? it.x - (c.x + c.w) : 99;
        if (c && gap < Math.max(2.5, it.h * 0.45)) { c.s += (gap > it.h * 0.15 ? ' ' : '') + it.s; c.w = it.x + it.w - c.x; }
        else cells.push({ ...it });
      }
      r.cells = cells; r.text = cells.map(c => c.s).join(' ');
    }
    pages.push(rows);
  }
  return pages;
}
function matchDatePrefix(text) {
  const t = text.trim(); let m;
  if ((m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?=\s|$)\s*(.*)$/))) return { d: +m[1], mo: +m[2], y: +m[3], rest: m[4] };
  if ((m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]?([A-Za-z]{3,9})\.?(?:[\s-](\d{4}|\d{2}))?(?=\s|$)\s*(.*)$/))) {
    const w = m[2].toUpperCase(), mo = MON3[w.slice(0, 3)];
    if (mo && (w.length === 3 || w === 'SEPT' || MONTHS_LONG.some(n => n.toUpperCase() === w))) return { d: +m[1], mo, y: m[3] ? +m[3] : null, rest: m[4] };
  }
  if ((m = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?(?=\s|$)\s*(.*)$/)) && MON3[m[1].toUpperCase()]) return { d: +m[2], mo: MON3[m[1].toUpperCase()], y: m[3] ? +m[3] : null, rest: m[4] };
  return null;
}
const COLS = {
  out: /paid out|money out|withdrawn|withdrawals?|debits?|payments? out|^out\b|spent/i,
  in: /paid in|money in|deposits?|credits?|receipts|^in\b|received/i,
  bal: /balance/i,
  amt: /^amount|amount\s?\(|^value|^£$|transaction amount/i,
};
const BANKS = ['Barclaycard', 'Barclays', 'Lloyds', 'Halifax', 'Bank of Scotland', 'NatWest', 'Royal Bank of Scotland', 'Ulster Bank', 'HSBC', 'first direct', 'Santander', 'Nationwide', 'Monzo', 'Starling', 'TSB', 'Metro Bank', 'Co-operative Bank', 'Virgin Money', 'Chase', 'Revolut', 'American Express', 'Capital One', 'Vanquis', 'Aqua', 'MBNA', 'Tesco Bank', "Sainsbury's Bank", 'NewDay', 'Zopa', 'Marbles', 'Fluid', 'Jaja', 'Danske', 'Yorkshire Building Society', 'Coventry Building Society', 'Skipton', 'Kroo', 'Atom Bank', 'Trading 212', 'Vanguard', 'Hargreaves Lansdown'];
async function parsePdfStatement(file) {
  const pages = await pdfLines(file);
  const lines = pages.flat();
  const full = lines.map(r => r.text).join('\n');
  const money = re => { const m = full.match(re); return m ? r2(parseFloat(m[1].replace(/,/g, ''))) : null; };
  const meta = {};
  const p0 = pages[0] || [];
  const isHdr = r => /\bdate\b/i.test(r.text) && /balance|amount|money|paid|debit|credit/i.test(r.text);
  const hdr = p0.findIndex(isHdr);
  const top = p0.slice(0, hdr > 0 ? Math.min(hdr, 30) : 18).map(r => r.text).join('\n');
  // Text that isn't part of the transaction list: the top of each page (above the table) and legal small print.
  // Bank names and numbers inside transactions (e.g. "CARD PURCHASE", "NATIONWIDE BS", payment references) are ignored.
  const heads = pages.map(pg => { const h = pg.findIndex(isHdr); return pg.slice(0, h > 0 ? Math.min(h, 30) : 12).map(r => r.text).join('\n'); }).join('\n');
  const legal = lines.filter(r => /\bplc\b|\blimited\b|\bltd\b|building society|registered (in|office|number)|authorised by|regulated by|financial conduct|prudential regulation|financial services compensation/i.test(r.text) && !matchDatePrefix(r.text)).map(r => r.text).join('\n');
  const findBank = txt => BANKS.map(b => ({ b, i: txt.search(new RegExp('(?<![A-Za-z])' + b.replace(/'/g, "['’]?").replace(/ /g, '\\s*') + '(?![A-Za-z])', 'i')) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
  meta.bank = (findBank(top) || findBank(heads) || findBank(legal) || {}).b || '';
  const idText = heads + '\n' + legal;
  const sc = idText.match(/sort\s*code[:\s]*(\d{2}[-\s]?\d{2}[-\s]?\d{2})/i) || full.match(/sort\s*code[:\s]*(\d{2}[-\s]?\d{2}[-\s]?\d{2})/i) || heads.match(/\b(\d{2}-\d{2}-\d{2})\b(?!-)/);
  meta.sortCode = sc ? sc[1].replace(/\D/g, '') : '';
  const an = full.match(/account\s*(?:number|no\.?)[:\s]*(\d{8})\b/i) || (meta.sortCode ? heads.match(/\d{2}[-\s]?\d{2}[-\s]?\d{2}\D{1,20}(\d{8})\b/) : null);
  meta.accNo = an ? an[1] : '';
  const cd = heads.match(/(?:[\dX*•]{4}[\s-]?){3}(\d{4})\b/) || full.match(/card[^\n]{0,30}?(?:ending|ends)\s*(?:in\s*)?[:\s]*(\d{4})\b/i) || heads.match(/(?:\*{3,}|X{4}|•{3,})\s?(\d{4})\b/);
  meta.card = cd ? cd[1] : '';
  const nonTx = lines.filter(r => !matchDatePrefix(r.text)).map(r => r.text).join('\n'); // ignore transaction lines like "BARCLAYCARD CREDIT CARD"
  const isCard = /credit limit|minimum (payment|amount)|available credit|card number|credit card|statement balance/i.test(nonTx);
  meta.kind = isCard ? 'card' : /\bISA\b|savings|saver/i.test(heads) ? 'savings' : 'current';
  meta.joint = /joint/i.test(top) || /\b(MR|MRS|MS|MISS|DR|MX)\b\.?\s+[A-Z][A-Za-z .'-]{1,40}\s(?:&|AND)\s+(MR|MRS|MS|MISS|DR|MX)\b/i.test(top);
  if (isCard) {
    meta.newBalance = money(/(?:new|statement|closing)\s+balance[^\d\n%]{0,25}(-?[\d,]+\.\d{2})(?!\s*%)/i);
    meta.interest = money(/interest(?:\s+charged)?(?:\s+this\s+(?:month|statement))?[^\d\n%]{0,25}([\d,]+\.\d{2})(?!\s*%)/i);
    meta.minPayment = money(/minimum\s+(?:payment|amount)(?:\s+due)?[^\d\n%]{0,25}([\d,]+\.\d{2})/i);
    const apr = full.match(/(\d{1,2}\.\d{1,2})\s?%\s*(?:p\.?a\.?\s*)?(?:\(?variable\)?\s*)?(?:APR|purchase)/i) || full.match(/purchases?[^\n%]{0,40}?(\d{1,2}\.\d{1,2})\s?%/i);
    meta.apr = apr ? parseFloat(apr[1]) : null;
  }
  meta.closing = money(/(?:closing|end|ending)\s+balance[^\d\n%-]{0,25}(-?[\d,]+\.\d{2})/i) ?? money(/balance\s+carried\s+forward[^\d\n-]{0,25}(-?[\d,]+\.\d{2})/i);
  const per = full.match(/(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?\s+20\d{2})\s*(?:to|-|–|until|and)\s*(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?\s+20\d{2})/i)
    || full.match(/(\d{1,2}\/\d{1,2}\/20\d{2})\s*(?:to|-|–)\s*(\d{1,2}\/\d{1,2}\/20\d{2})/i);
  const toISO = s => { const m = matchDatePrefix(s.replace(/(st|nd|rd|th)\b/, '')); if (!m || !m.y) return null; return iso(new Date(m.y < 100 ? 2000 + m.y : m.y, m.mo - 1, m.d)); };
  meta.periodEnd = per ? toISO(per[2]) : null;
  const sd = full.match(/statement\s+date[:\s]*(\d{1,2}\s+[A-Za-z]{3,9}\s+20\d{2}|\d{1,2}\/\d{1,2}\/20\d{2})/i);
  meta.statementDate = sd ? toISO(sd[1]) : meta.periodEnd;
  const years = [...full.matchAll(/\b(20\d{2})\b/g)].map(m => +m[1]).filter(y => y <= new Date().getFullYear() + 1);
  const refEnd = meta.periodEnd || meta.statementDate || (years.length ? `${Math.max(...years)}-12-31` : todayISO());
  const fixYear = (d, mo, y) => {
    if (y) return iso(new Date(y < 100 ? 2000 + y : y, mo - 1, d));
    const ry = +refEnd.slice(0, 4);
    let x = iso(new Date(ry, mo - 1, d));
    if (x > addDaysISO(refEnd, 10)) x = iso(new Date(ry - 1, mo - 1, d));
    return x;
  };

  // walk the lines, page by page, inside transaction tables
  const out = [];
  let cols = null, curDate = null, prevBal = null, pending = null, last = null, lastIdx = -9, sawHeader = false;
  for (const rows of pages) {
    pending = null; last = null;
    rows.forEach((r, idx) => {
      const T = r.text;
      if (/\bdate\b/i.test(T) && r.cells.some(c => COLS.bal.test(c.s) || COLS.out.test(c.s) || COLS.amt.test(c.s) || COLS.in.test(c.s)) && r.cells.length >= 3) {
        cols = {};
        for (const c of r.cells) for (const k of ['out', 'in', 'bal', 'amt']) if (!cols[k] && COLS[k].test(c.s)) cols[k] = { l: c.x, r: c.x + c.w };
        sawHeader = true; return;
      }
      const moneyCells = r.cells.filter(c => MONEY_RE.test(c.s.trim()));
      const left = r.cells.filter(c => !moneyCells.includes(c)).map(c => c.s).join(' ');
      if (/brought forward|opening balance|start(?:ing)? balance|previous (?:statement )?balance|balance from previous/i.test(T)) { if (moneyCells.length) { const m = moneyVal(moneyCells[moneyCells.length - 1].s); prevBal = m.neg ? -m.v : m.v; } return; }
      if (/carried forward|closing balance|end(?:ing)? balance|\btotals?\b|total (?:paid|money|payments|credits|debits)|new balance|minimum payment|credit limit|available/i.test(T)) return;
      const dm = matchDatePrefix(left);
      if (dm) curDate = fixYear(dm.d, dm.mo, dm.y);
      const desc = (dm ? dm.rest : left).replace(/\s+/g, ' ').trim();
      if (!moneyCells.length) {
        if (sawHeader && !cols) return; // outside a table on this page
        if (dm && desc) pending = desc;
        else if (last && idx - lastIdx === 1 && desc && desc.length < 60 && !/page \d|continued|statement|sort code|account/i.test(desc)) last.desc = (last.desc + ' ' + desc).trim();
        else if (curDate && desc && desc.length < 60 && (cols || !sawHeader) && !/page \d|continued|statement|sort code|account/i.test(desc)) pending = desc;
        return;
      }
      if (!curDate || (sawHeader && !cols)) return;
      // classify money cells by column
      let outAmt = null, inAmt = null, amt = null, bal = null;
      for (const c of moneyCells) {
        const m = moneyVal(c.s), right = c.x + c.w;
        let k = null;
        if (cols) { let best = 1e9; for (const [kk, col] of Object.entries(cols)) { const d = Math.min(Math.abs(right - col.r), Math.abs((c.x + right) / 2 - (col.l + col.r) / 2)); if (d < best) { best = d; k = kk; } } if (best > 80) k = null; }
        if (!k) k = moneyCells.length >= 2 && c === moneyCells[moneyCells.length - 1] ? 'bal' : 'amt';
        const signed = m.neg ? -m.v : m.v;
        if (k === 'out') outAmt = m.v; else if (k === 'in') inAmt = m.v; else if (k === 'bal') bal = signed; else amt = m;
      }
      let value = null; // positive = money out
      if (outAmt != null || inAmt != null) value = (outAmt || 0) - (inAmt || 0);
      else if (amt) {
        if (bal != null && prevBal != null && Math.abs(Math.abs(bal - prevBal) - amt.v) < 0.015) value = r2(prevBal - bal) * (isCard ? -1 : 1);
        else if (amt.cr) value = -amt.v;
        else if (amt.neg) value = isCard ? -amt.v : amt.v;
        else if (isCard) value = amt.v;
        else value = /\b(BGC|CREDIT|SALARY|WAGES|REFUND|FROM|FPI|TRANSFER IN|PAYMENT RECEIVED|DEPOSIT|INTEREST PAID|HMRC|DWP)\b/i.test(desc || pending || '') ? -amt.v : amt.v;
      } else if (bal != null && prevBal != null) value = r2(prevBal - bal) * (isCard ? -1 : 1);
      if (bal != null) prevBal = bal;
      if (value == null || !r2(value)) { pending = null; return; }
      const clean = (desc || pending || '').replace(/\s+(DD|DEB|FPI|FPO|BGC|SO|CPT|BP|TFR|CHQ|POS|ATM|DEP|BACS|COR|D\/D|S\/O|VIS|DR|CR|PAY)$/i, '').trim();
      last = { date: curDate, desc: clean || 'Transaction', amount: r2(value), balance: bal };
      out.push(last); lastIdx = idx; pending = null;
    });
  }
  if (meta.closing == null) { const wb = out.filter(t => t.balance != null); if (wb.length) meta.closing = wb[wb.length - 1].balance; }
  meta.lastDate = out.reduce((m, t) => t.date > m ? t.date : m, '');
  const fp = meta.card ? `card:${meta.card}` : meta.accNo ? `acc:${meta.sortCode}${meta.accNo.slice(-4)}` : '';
  return { rows: out, meta, fp };
}

async function readFileText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
function parseCsvFile(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return null;
  let hi = -1;
  for (let i = 0; i < Math.min(25, rows.length - 1); i++) {
    const di = rows[i].findIndex(c => /date/i.test(c));
    if (di >= 0 && rows.slice(i + 1, i + 4).some(r => parseDate(r[di]))) { hi = i; break; }
  }
  let header, data;
  if (hi >= 0) { header = rows[hi]; data = rows.slice(hi + 1); }
  else { const n = Math.max(...rows.map(r => r.length)); header = Array.from({ length: n }, (_, i) => `Column ${i + 1}`); data = rows.filter(r => r.some(c => parseDate(c))); }
  data = data.filter(r => r.length > 1);
  return { header, data, map: guessMapping(header, data) };
}
async function handleImportFiles(files) {
  ui.imp = { step: 'loading', queue: [...files], total: files.length, results: [] };
  render();
  nextImportFile();
}
async function nextImportFile() {
  const imp = ui.imp; if (!imp) return;
  const file = imp.queue.shift();
  if (!file) return finishImports();
  Object.assign(imp, { n: imp.total - imp.queue.length, step: 'loading', fileName: file.name, src: null, header: null, data: null, map: null, pdf: null, rows: null, account: null, detected: false });
  render();
  try {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      const res = await parsePdfStatement(file);
      if (!res.rows.length) { imp.results.push({ name: file.name, n: 0, failed: true }); toast(`Couldn’t find any transactions in ${file.name}`); return nextImportFile(); }
      imp.src = 'pdf'; imp.pdf = res;
    } else {
      const res = parseCsvFile(await readFileText(file));
      if (!res) { imp.results.push({ name: file.name, n: 0, failed: true }); toast(`${file.name} looks empty`); return nextImportFile(); }
      Object.assign(imp, { src: 'csv' }, res);
    }
  } catch (e) {
    imp.results.push({ name: file.name, n: 0, failed: true }); toast(`Couldn’t read ${file.name}`); return nextImportFile();
  }
  const fp = imp.pdf && imp.pdf.fp;
  const known = fp && [...state.accounts, ...state.debts].find(x => (x.ids || []).includes(fp));
  if (known) useImportAccount(known.id, true);
  else { imp.step = 'assign'; imp.guess = guessAccount(imp.pdf ? imp.pdf.meta : null); }
  render(); window.scrollTo(0, 0);
}
function useImportAccount(id, detected) {
  const imp = ui.imp;
  imp.account = id; imp.detected = !!detected; imp.outPositive = isDebtId(id);
  imp.step = imp.src === 'pdf' ? 'review' : 'map';
  if (imp.step === 'review') imp.rows = importRows();
}
function guessAccount(meta) {
  if (!meta) return defaultAccountId();
  const bankWord = (meta.bank || '').toLowerCase().split(' ')[0];
  if (meta.kind === 'card') { const d = state.debts.find(d => bankWord && d.name.toLowerCase().includes(bankWord) && !(d.ids || []).length); return d ? d.id : 'new-card'; }
  const free = a => !(a.ids || []).length;
  if (meta.joint) { const a = state.accounts.find(a => a.type === 'joint' && free(a)); return a ? a.id : 'new-account'; }
  if (meta.kind === 'savings') { const a = state.accounts.find(a => a.type === 'savings' && free(a)); return a ? a.id : 'new-account'; }
  const a = state.accounts.find(a => a.type === 'current' && free(a));
  return a ? a.id : 'new-account';
}
function rawImportRows() {
  const imp = ui.imp;
  if (imp.src === 'pdf') return imp.pdf.rows.map(r => ({ date: r.date, amount: r.amount, desc: r.desc }));
  const { data, map, outPositive } = imp, out = [];
  for (const r of data) {
    const date = parseDate(r[map.date]); if (!date) continue;
    let amt;
    if (map.amount >= 0) { const v = parseAmount(r[map.amount]); if (v === null) continue; amt = outPositive ? v : -v; }
    else { const d = parseAmount(r[map.debit]) || 0, c = parseAmount(r[map.credit]) || 0; if (!d && !c) continue; amt = Math.abs(d) - Math.abs(c); }
    amt = r2(amt); if (!amt) continue;
    const desc = (map.desc >= 0 ? r[map.desc] : '') || r.filter((c, j) => j !== map.date && j !== map.amount && j !== map.debit && j !== map.credit && j !== map.balance && c).join(' ');
    out.push({ date, amount: amt, desc });
  }
  return out;
}
function importRows() {
  const { account } = ui.imp;
  const isCard = isDebtId(account);
  const existing = new Set(state.txns.map(t => t.key).filter(Boolean));
  const manual = state.txns.filter(t => t.source === 'manual' && (t.account === account || t.toAccount === account));
  const usedManual = new Set();
  const imported = {};
  for (const t of state.txns) if (t.source === 'import' && t.account === account) { const k = `${t.date}|${t.amount.toFixed(2)}`; imported[k] = (imported[k] || 0) + 1; }
  const seen = {}, out = [];
  for (const { date, amount: amt, desc } of rawImportRows()) {
    const base = `${account}|${date}|${amt.toFixed(2)}|${desc.toUpperCase().replace(/\s+/g, ' ').slice(0, 40)}`;
    seen[base] = (seen[base] || 0) + 1;
    const key = `${base}#${seen[base]}`;
    const da = `${date}|${amt.toFixed(2)}`;
    const dup = existing.has(key);
    let likely = false;
    if (imported[da] > 0) { imported[da]--; likely = !dup; }
    const m = dup || likely ? null : manual.find(t => !usedManual.has(t.id) && Math.abs(flowFor(t, account) + amt) < 0.005 && Math.abs(daysBetween(t.date, date)) <= 4);
    if (m) usedManual.add(m.id);
    out.push({ key, date, amount: amt, desc, catId: categorise(desc, amt < 0, isCard), include: !dup && !m && !likely, dup, likely, manual: !!m });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
function describeMeta(meta) {
  const bits = [];
  if (meta.bank) bits.push(esc(meta.bank));
  if (meta.card) bits.push(`card ending ${meta.card}`);
  else if (meta.accNo) bits.push(`account ending ${meta.accNo.slice(-4)}`);
  bits.push(meta.kind === 'card' ? 'credit card' : meta.joint ? 'looks like a joint account' : meta.kind === 'savings' ? 'savings' : 'current account');
  return bits.join(' · ');
}
function viewImport() {
  const imp = ui.imp || (ui.imp = { step: 'pick' });
  const fileHead = imp.total > 1 ? `<p class="small muted" style="margin:0 0 8px">File ${imp.n} of ${imp.total}</p>` : '';
  if (imp.step === 'pick') {
    return `<div class="card"><h2>Choose your statements</h2>
      <p class="small muted" style="margin-top:0">PDF or CSV, and as many as you like in one go (your account, the joint account, cards…). They're read on this phone and never uploaded anywhere.</p>
      <label class="btn primary block" for="impFile">Choose statement files</label><input type="file" id="impFile" accept=".pdf,.csv,application/pdf,text/csv,text/comma-separated-values,application/vnd.ms-excel,text/plain" multiple hidden>
      <p class="tiny muted">The first time, it asks which account each statement belongs to. After that it recognises them by the sort code, account number or card number.</p>
      <details><summary class="small muted">Tips</summary><div class="small muted">
      <p>PDF statements from your banking app or website work. Scanned paper statements (photos) don't.</p>
      <p>CSV downloads (from the bank's website) are the most reliable if a PDF doesn't read properly.</p></div></details></div>
      <button class="btn block" data-act="tab" data-tab="more">Cancel</button>`;
  }
  if (imp.step === 'loading') return `<div class="card">${fileHead}<h2>Reading ${esc(imp.fileName || 'statement')}…</h2><p class="small muted">This takes a few seconds for long PDFs.</p></div>`;
  if (imp.step === 'assign') {
    const meta = imp.pdf ? imp.pdf.meta : null, g = imp.guess;
    const rows = imp.pdf ? imp.pdf.rows : [];
    const range = rows.length ? `${fmtDay(rows.reduce((m, r) => r.date < m ? r.date : m, rows[0].date))} – ${fmtDay(rows.reduce((m, r) => r.date > m ? r.date : m, ''))}` : '';
    const last4 = meta ? (meta.card || (meta.accNo || '').slice(-4)) : '';
    const newName = meta ? `${meta.bank || (meta.kind === 'card' ? 'Credit card' : 'Bank')}${meta.joint ? ' joint' : ''}${last4 ? ' ·' + last4 : ''}` : '';
    const newType = meta ? (meta.joint ? 'joint' : meta.kind === 'savings' ? 'savings' : 'current') : 'current';
    return `<div class="card">${fileHead}<h2>Which account is this?</h2>
      <p class="small" style="margin-top:0">📄 ${esc(imp.fileName)}</p>
      ${meta ? `<p class="small muted">${describeMeta(meta)}${rows.length ? ` · ${rows.length} transactions (${range})` : ''}</p>` : ''}
      <select id="impAcc" data-change="imp-acc-sel">
        ${state.accounts.map(a => `<option value="${a.id}" ${g === a.id ? 'selected' : ''}>${ACC_EMOJI[a.type] || '🏦'} ${esc(a.name)}</option>`).join('')}
        ${state.debts.map(d => `<option value="${d.id}" ${g === d.id ? 'selected' : ''}>💳 ${esc(d.name)}</option>`).join('')}
        <option value="new-account" ${g === 'new-account' ? 'selected' : ''}>➕ New bank account…</option>
        <option value="new-card" ${g === 'new-card' ? 'selected' : ''}>➕ New credit card…</option>
      </select>
      <div id="newAccFields" class="${g === 'new-account' ? '' : 'hidden'}" style="margin-top:12px">
        <div class="field-row"><label class="field"><span>Name</span><input type="text" id="naName" value="${esc(newName)}"></label>
        <label class="field"><span>Type</span><select id="naType">${Object.entries(ACC_TYPES).map(([k, l]) => `<option value="${k}" ${k === newType ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></div>
      <div id="newCardFields" class="${g === 'new-card' ? '' : 'hidden'}" style="margin-top:12px">
        <div class="field-row"><label class="field"><span>Name</span><input type="text" id="ncName" value="${esc(newName)}"></label>
        <label class="field"><span>APR %</span><input type="text" inputmode="decimal" id="ncApr" value="${meta && meta.apr != null ? meta.apr : ''}" placeholder="from statement"></label></div>
        ${meta && meta.newBalance != null ? `<p class="tiny muted" style="margin-top:-6px">Balance ${money(meta.newBalance)}${meta.minPayment ? `, minimum payment ${money(meta.minPayment)}` : ''} will be taken from the statement.</p>` : ''}</div>
      ${imp.pdf && imp.pdf.fp ? `<label class="check"><input type="checkbox" id="impRemember" checked><span>Recognise this account automatically next time</span></label>` : ''}
      <div class="btn-row" style="margin-top:8px"><button class="btn" data-act="imp-skip">Skip file</button><button class="btn primary" data-act="imp-assign">Continue</button></div></div>`;
  }
  if (imp.step === 'map') {
    const opt = (sel) => `<option value="-1">— none —</option>` + imp.header.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('');
    const rows = importRows();
    return `<div class="card">${fileHead}<h2>Check the columns</h2><p class="small muted" style="margin-top:0">${esc(imp.fileName)} → ${esc(accountName(imp.account))} · ${imp.data.length} rows. I've guessed these; fix any that look wrong.</p>
      <label class="field"><span>Date</span><select data-change="imp-map" data-k="date">${opt(imp.map.date)}</select></label>
      <label class="field"><span>Description</span><select data-change="imp-map" data-k="desc">${opt(imp.map.desc)}</select></label>
      <label class="field"><span>Amount (one column)</span><select data-change="imp-map" data-k="amount">${opt(imp.map.amount)}</select></label>
      ${acct(imp.account) ? `<label class="field"><span>Balance (optional, keeps the account balance right)</span><select data-change="imp-map" data-k="balance">${opt(imp.map.balance)}</select></label>` : ''}
      ${imp.map.amount < 0 ? `<div class="field-row"><label class="field"><span>Money out column</span><select data-change="imp-map" data-k="debit">${opt(imp.map.debit)}</select></label><label class="field"><span>Money in column</span><select data-change="imp-map" data-k="credit">${opt(imp.map.credit)}</select></label></div>`
        : `<label class="field"><span>In this file, spending shows as…</span><select data-change="imp-sign"><option value="0" ${!imp.outPositive ? 'selected' : ''}>Negative, e.g. -12.50 (most bank accounts)</option><option value="1" ${imp.outPositive ? 'selected' : ''}>Positive, e.g. 12.50 (most credit cards)</option></select></label>`}
      <h3>Preview</h3>
      ${rows.length ? `<div class="preview"><table class="data"><tr><th>Date</th><th>Description</th><th class="n">Out / In</th></tr>${rows.slice(0, 6).map(r => `<tr><td>${fmtDay(r.date)}</td><td>${esc(r.desc.slice(0, 40))}</td><td class="n ${r.amount < 0 ? 'good' : ''}">${r.amount < 0 ? '+' + money(-r.amount) : money(r.amount)}</td></tr>`).join('')}</table></div>
        <p class="tiny muted">Check that spending shows as a plain amount and money in shows as a green “+”.</p>` : '<p class="bad small">No rows could be read with these columns.</p>'}
      <div class="btn-row"><button class="btn" data-act="imp-to-assign">Back</button><button class="btn primary" data-act="imp-review" ${rows.length ? '' : 'disabled'}>Next</button></div></div>`;
  }
  if (imp.step === 'review') {
    const rows = imp.rows, fresh = rows.filter(r => !r.dup), dups = rows.length - fresh.length, man = rows.filter(r => r.manual).length, lik = rows.filter(r => r.likely).length;
    const inc = rows.filter(r => r.include);
    const spendT = r2(sum(inc.filter(r => cat(r.catId).kind === 'spend'), r => r.amount));
    const intT = r2(sum(inc.filter(r => r.catId === 'interest'), r => r.amount));
    const shown = rows.slice(0, 400), meta = imp.pdf ? imp.pdf.meta : null, debt = state.debts.find(d => d.id === imp.account), account = acct(imp.account);
    let summary = '';
    const stmtDate = meta && (meta.statementDate || meta.lastDate);
    if (meta && debt && meta.newBalance != null && debt.log.some(l => l.kind === 'statement' && l.date === stmtDate)) summary = `<p class="small muted">✓ This statement is already logged to ${esc(debt.name)}.</p>`;
    else if (meta && debt && meta.newBalance != null) summary = `<label class="check"><input type="checkbox" id="impLogStmt" checked><span>Log this statement to <b>${esc(debt.name)}</b>: balance ${money(meta.newBalance)}${meta.interest != null ? `, interest ${money(meta.interest)}` : ''}${meta.minPayment ? `, minimum ${money(meta.minPayment)}` : ''}</span></label>`;
    if (meta && account && meta.closing != null) summary = `<label class="check"><input type="checkbox" id="impSetBal" checked><span>Set <b>${esc(account.name)}</b>'s balance to ${money(meta.closing)} (closing balance on ${fmtDay(meta.periodEnd || meta.lastDate)})</span></label>`;
    return `<div class="card">${fileHead}<h2>Review</h2>
      <p class="small" style="margin-top:0">📄 ${esc(imp.fileName)} → <b>${esc(accountName(imp.account))}</b>${imp.detected ? ' <span class="muted">(recognised)</span>' : ''} <button class="link small" data-act="imp-to-assign">Change</button></p>
      <p class="small"><b>${fresh.length - lik}</b> new transaction${fresh.length - lik === 1 ? '' : 's'}${dups + lik ? `, <span class="muted">${dups + lik} already imported (skipped)</span>` : ''}.</p>
      ${man ? `<p class="small muted">${man} look like things you already added by hand, so they're unticked. Tick them if they're different.</p>` : ''}
      <p class="small muted">Spending: ${money(spendT)} · Interest & fees: <span class="${intT ? 'bad' : ''}">${money(intT)}</span> · In “Other”: ${inc.filter(r => r.catId === 'other').length}</p>
      ${summary}
      <p class="tiny muted">Change a category and similar ones change too, and it'll remember for next time.</p>
      <button class="btn primary block" data-act="imp-commit">Import ${inc.length}</button></div>
      <div class="card">${shown.map((r, i) => `<div class="imp-row ${r.dup || r.likely ? 'dup' : ''}"><input type="checkbox" data-change="imp-inc" data-i="${i}" ${r.include ? 'checked' : ''} ${r.dup ? 'disabled' : ''} aria-label="Include"><div>
        <div class="row between"><span class="small grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.desc)}</span><b class="num small ${r.amount < 0 ? 'good' : ''}">${r.amount < 0 ? '+' + money(-r.amount) : money(r.amount)}</b></div>
        <div class="tiny muted">${fmtDay(r.date)}${r.dup || r.likely ? ' · already imported' : r.manual ? ' · probably added by hand already' : ''}</div>
        <select data-change="imp-cat" data-i="${i}">${catOptions(r.catId)}</select></div></div>`).join('')}
        ${rows.length > shown.length ? `<p class="small muted">…and ${rows.length - shown.length} more (they'll be imported with their auto categories).</p>` : ''}</div>
      <div class="btn-row"><button class="btn" data-act="imp-skip">Skip file</button><button class="btn primary" data-act="imp-commit">Import ${inc.length}</button></div>`;
  }
  return '';
}
function assignImportAccount() {
  const imp = ui.imp, meta = imp.pdf ? imp.pdf.meta : {};
  let id = $('#impAcc').value;
  if (id === 'new-account') {
    const name = $('#naName').value.trim() || 'New account', type = $('#naType').value;
    const a = { id: 'a' + uid(), name, type, low: ['current', 'joint'].includes(type) ? 100 : 0, weekly: 0 };
    state.accounts.push(a); id = a.id;
  } else if (id === 'new-card') {
    const name = $('#ncName').value.trim() || 'Credit card', apr = parseMoney($('#ncApr').value);
    const bal = meta.newBalance != null ? meta.newBalance : 0;
    const d = { id: uid(), name, type: 'Credit card', balance: bal, apr: apr >= 0 ? apr : 0, minPayment: meta.minPayment || 0, payment: null, promoApr: 0, promoEnd: '', startBalance: bal, created: todayISO(), log: [{ id: uid(), date: todayISO(), kind: 'start', balance: bal }] };
    state.debts.push(d); id = d.id;
    if (!(apr >= 0)) toast(`Add ${name}'s interest rate on the Debts tab`);
  }
  if (imp.pdf && imp.pdf.fp && $('#impRemember') && $('#impRemember').checked) {
    for (const x of [...state.accounts, ...state.debts]) if (x.ids) x.ids = x.ids.filter(f => f !== imp.pdf.fp);
    const ent = acct(id) || state.debts.find(d => d.id === id);
    ent.ids = [...(ent.ids || []), imp.pdf.fp];
  }
  save();
  useImportAccount(id, false);
  render(); window.scrollTo(0, 0);
}
function commitImport() {
  const imp = ui.imp, inc = imp.rows.filter(r => r.include && !state.txns.some(t => t.key === r.key));
  const debt = state.debts.find(d => d.id === imp.account), account = acct(imp.account), meta = imp.pdf ? imp.pdf.meta : null;
  const now = Date.now();
  for (const r of inc) state.txns.push({ id: uid(), date: r.date, amount: r.amount, catId: r.catId, desc: r.desc, note: '', source: 'import', account: imp.account, key: r.key, created: now });
  const intT = r2(sum(inc.filter(r => r.catId === 'interest'), r => r.amount));
  if (account) {
    if (imp.src === 'csv' && imp.map.balance >= 0) {
      const rows = imp.data.map(r => ({ date: parseDate(r[imp.map.date]), bal: parseAmount(r[imp.map.balance]) })).filter(x => x.date && x.bal !== null);
      if (rows.length) {
        const newestFirst = rows[0].date >= rows[rows.length - 1].date;
        const maxDate = rows.reduce((m, x) => x.date > m ? x.date : m, '');
        const atMax = rows.filter(x => x.date === maxDate);
        const pick = newestFirst ? atMax[0] : atMax[atMax.length - 1];
        if (!account.anchor || maxDate >= account.anchor.date) account.anchor = { amount: r2(pick.bal), date: maxDate, at: now };
      }
    }
    if (meta && meta.closing != null && $('#impSetBal') && $('#impSetBal').checked) {
      const d = meta.periodEnd && meta.periodEnd >= meta.lastDate ? meta.periodEnd : meta.lastDate;
      if (!account.anchor || d >= account.anchor.date) account.anchor = { amount: r2(meta.closing), date: d, at: now };
    }
  }
  let logged = false;
  if (debt && meta && meta.newBalance != null && $('#impLogStmt') && $('#impLogStmt').checked) {
    debt.balance = r2(meta.newBalance); debt.startBalance = Math.max(debt.startBalance || 0, debt.balance);
    if (meta.minPayment) debt.minPayment = meta.minPayment;
    if (meta.apr != null && !debt.apr) debt.apr = meta.apr;
    debt.log.push({ id: uid(), date: meta.statementDate || meta.lastDate || todayISO(), kind: 'statement', balance: debt.balance, interest: (meta.interest != null ? meta.interest : intT) || undefined });
    logged = true;
  }
  if (debt && !logged) for (const r of inc.filter(r => r.catId === 'interest' && r.amount > 0)) debt.log.push({ id: uid(), date: r.date, kind: 'interest', interest: r.amount });
  save();
  imp.results.push({ name: imp.fileName, n: inc.length, accountId: imp.account, interest: intT });
  nextImportFile();
}
function finishImports() {
  const res = ui.imp.results.filter(r => !r.failed);
  ui.imp = null; ui.tab = 'spending'; ui.offset = 0; render();
  const n = sum(res, r => r.n || 0), intT = r2(sum(res, r => r.interest || 0));
  toast(res.length ? `Imported ${n} transaction${n === 1 ? '' : 's'}${res.length > 1 ? ` from ${res.length} statements` : ''}${intT ? ` · ${money(intT)} interest & fees` : ''}` : 'Nothing imported');
  const noBal = state.accounts.find(a => !a.anchor && res.some(r => r.accountId === a.id && r.n));
  if (noBal) setTimeout(() => { if (confirm(`What's ${noBal.name}'s balance right now? Setting it keeps the balance and forecast right.`)) balanceSheet(noBal.id); }, 400);
}

/* ---------- accounts, bills, income & forecast ---------- */
const ACC_TYPES = { current: 'Current account', joint: 'Joint account', savings: 'Savings', investment: 'Investments', cash: 'Cash' };
const ACC_EMOJI = { current: '🏦', joint: '👫', savings: '🐷', investment: '📈', cash: '💷' };
const FREQ = {
  weekly: { label: 'Weekly', days: 7, perMonth: 52 / 12 },
  fortnightly: { label: 'Every 2 weeks', days: 14, perMonth: 26 / 12 },
  '4weekly': { label: 'Every 4 weeks', days: 28, perMonth: 13 / 12 },
  monthly: { label: 'Monthly', months: 1, perMonth: 1 },
  quarterly: { label: 'Every 3 months', months: 3, perMonth: 1 / 3 },
  yearly: { label: 'Yearly', months: 12, perMonth: 1 / 12 },
};
const freqOptions = sel => Object.entries(FREQ).map(([k, f]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${f.label}</option>`).join('');
const addDaysISO = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
function occurrences(item, from, to) {
  const f = FREQ[item.freq] || FREQ.monthly, out = [];
  if (!item.start) return out;
  const s = parseISO(item.start);
  for (let k = 0; k < 5000; k++) {
    let d;
    if (f.days) { d = new Date(s); d.setDate(s.getDate() + k * f.days); }
    else { d = new Date(s.getFullYear(), s.getMonth() + k * f.months, 1); d.setDate(Math.min(s.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    const x = iso(d);
    if (x > to) break;
    if (x >= from) out.push(x);
  }
  return out;
}
const nextDue = item => occurrences(item, todayISO(), addDaysISO(todayISO(), 800))[0] || null;
const perMonth = item => (Number(item.amount) || 0) * (FREQ[item.freq] || FREQ.monthly).perMonth;
const dueText = d => { const n = daysBetween(todayISO(), d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 0 ? `${-n} day${n < -1 ? 's' : ''} ago` : `in ${n} days`; };

const acct = id => state.accounts.find(a => a.id === id);
const isDebtId = id => state.debts.some(d => d.id === id);
const accountName = id => (acct(id) || state.debts.find(d => d.id === id) || { name: '—' }).name;
const defaultAccountId = () => acct(state.settings.defaultAccount) ? state.settings.defaultAccount : (state.accounts[0] || {}).id;
const cardDebts = () => state.debts.filter(d => /card|later|store/i.test(d.type || ''));
function accountOptions(sel, { cards = false, none = '' } = {}) {
  return (none ? `<option value="">${esc(none)}</option>` : '') +
    state.accounts.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${ACC_EMOJI[a.type] || '🏦'} ${esc(a.name)}</option>`).join('') +
    (cards ? cardDebts().map(d => `<option value="${d.id}" ${d.id === sel ? 'selected' : ''}>💳 ${esc(d.name)}</option>`).join('') : '');
}
// Money flowing in (+) or out (−) of an account for one transaction
const flowFor = (t, id) => (t.account === id ? -t.amount : 0) + (t.toAccount === id ? t.amount : 0);
function afterAnchor(t, a) {
  const an = a.anchor || { date: '0000-00-00', at: 0 };
  return t.date > an.date || (t.date === an.date && (t.created || 0) > (an.at || 0));
}
function balanceOf(a) {
  const base = a.anchor ? Number(a.anchor.amount) || 0 : 0;
  return r2(base + sum(state.txns.filter(t => (t.account === a.id || t.toAccount === a.id) && afterAnchor(t, a)), t => flowFor(t, a.id)));
}
function weeklySpendGuess(a) {
  const since = addDaysISO(todayISO(), -56);
  const tx = state.txns.filter(t => t.account === a.id && t.date >= since && kindOf(t) === 'spend' && !state.bills.some(b => billMatch(b, t)));
  if (!tx.length) return 0;
  const first = tx.reduce((m, t) => t.date < m ? t.date : m, todayISO());
  const weeks = Math.max(1, Math.min(8, daysBetween(first, todayISO()) / 7));
  return r2(sum(tx, t => t.amount) / weeks);
}

/* income allocation */
function allocPlan(inc, received) {
  let left = r2(received);
  return (inc.alloc || []).map(a => { const amt = r2(Number(a.amount) > 0 ? Math.min(Number(a.amount), left) : left); left = r2(left - amt); return { to: a.to, amount: amt }; })
    .filter(x => x.amount > 0 && acct(x.to));
}
function pendingAllocs() {
  const since = addDaysISO(todayISO(), -60);
  const out = [];
  for (const t of state.txns) {
    if (t.amount >= 0 || t.allocated || t.date < since) continue;
    const inc = state.incomes.find(i => i.catId === t.catId && (i.alloc || []).some(a => acct(a.to)));
    if (inc && (!inc.created || t.date >= addDaysISO(inc.created, -7))) out.push({ t, inc });
  }
  return out.sort((a, b) => b.t.date.localeCompare(a.t.date));
}
function pendingAllocCards() {
  return pendingAllocs().map(({ t, inc }) => {
    const plan = allocPlan(inc, -t.amount);
    return `<div class="banner warn"><div class="row between"><div><b>${esc(inc.emoji || '💰')} ${esc(inc.name)}</b> · <span class="good num">+${money(-t.amount)}</span> arrived ${fmtDay(t.date)}</div></div>
      <div class="small muted" style="margin:4px 0 8px">Plan: ${plan.map(p => `${money(p.amount)} → ${esc(accountName(p.to))}`).join(', ')}</div>
      <button class="btn small primary" data-act="alloc" data-id="${t.id}">Mark as moved</button></div>`;
  }).join('');
}

/* bills */
const BILL_PRESETS = [
  ['Water', '💧', 'monthly'], ['Gas & electricity', '🔥', 'monthly'], ['Electricity', '⚡', 'monthly'], ['Gas', '🔥', 'monthly'],
  ['Council tax', '🏛️', 'monthly'], ['Home insurance', '🏠', 'yearly'], ['Car insurance', '🚗', 'yearly'], ['Broadband', '🌐', 'monthly'],
  ['Mobile phone', '📱', 'monthly'], ['TV licence', '📺', 'monthly'], ['Mortgage / rent', '🏡', 'monthly'], ['Life insurance', '❤️', 'monthly'],
  ['Pet insurance', '🐾', 'monthly'], ['Childcare', '🧸', 'monthly'], ['Car tax', '🚙', 'monthly'], ['Breakdown cover', '🛠️', 'yearly'],
];
function billMatch(b, t) {
  if (!(t.amount > 0)) return false;
  if (b.match) return `${t.desc || ''} ${t.note || ''}`.toUpperCase().includes(b.match.toUpperCase());
  return t.catId === b.catId && Math.abs(t.amount - b.amount) <= Math.max(1, b.amount * 0.1) && (!b.accountId || t.account === b.accountId);
}
const billPaidNear = (b, d) => state.txns.find(t => t.date >= addDaysISO(d, -6) && t.date <= addDaysISO(d, 6) && billMatch(b, t));
function upcomingBills(days) {
  const today = todayISO(), out = [];
  for (const b of state.bills) for (const d of occurrences(b, addDaysISO(today, -3), addDaysISO(today, days))) {
    const paid = billPaidNear(b, d);
    if (d < today && paid) continue;
    out.push({ b, date: d, paid });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
function renewalsSoon(days = 45) {
  const today = todayISO(), lim = addDaysISO(today, days);
  return state.bills.filter(b => b.renewal && b.renewal >= today && b.renewal <= lim).sort((a, b) => a.renewal.localeCompare(b.renewal));
}
const BILLISH = ['bills', 'housing', 'subs', 'health', 'other'];
function detectRecurring() {
  const since = addDaysISO(todayISO(), -130), dismissed = new Set(state.settings.dismissed || []);
  const groups = {};
  for (const t of state.txns) {
    if (t.source !== 'import' || !(t.amount > 0) || !t.desc || t.date < since || t.toAccount) continue;
    if (!(BILLISH.includes(t.catId) || !DEFAULT_CATS.some(c => c.id === t.catId)) || kindOf(t) !== 'spend') continue;
    if (state.bills.some(b => billMatch(b, t))) continue;
    const k = merchantKey(t.desc); if (!k || dismissed.has(k)) continue;
    (groups[k] = groups[k] || []).push(t);
  }
  const out = [];
  for (const [k, tx] of Object.entries(groups)) {
    if (tx.length < 2) continue;
    tx.sort((a, b) => a.date.localeCompare(b.date));
    const months = new Set(tx.map(t => t.date.slice(0, 7)));
    if (months.size < 2) continue;
    const gaps = tx.slice(1).map((t, i) => daysBetween(tx[i].date, t.date)).filter(g => g > 3);
    const avgGap = sum(gaps) / (gaps.length || 1);
    let freq = null;
    if (avgGap >= 24 && avgGap <= 38) freq = 'monthly';
    else if (avgGap >= 26 && avgGap <= 30) freq = '4weekly';
    else if (avgGap >= 6 && avgGap <= 8) freq = 'weekly';
    else if (avgGap >= 85 && avgGap <= 97) freq = 'quarterly';
    if (!freq) continue;
    const amts = tx.map(t => t.amount).sort((a, b) => a - b), med = amts[Math.floor(amts.length / 2)];
    if (amts[amts.length - 1] > med * 1.6) continue; // too variable to be a bill
    const last = tx[tx.length - 1];
    const name = k.split(' ').map(w => w[0] + w.slice(1).toLowerCase()).join(' ');
    out.push({ key: k, name, amount: r2(sum(tx.slice(-3), t => t.amount) / Math.min(3, tx.length)), freq, start: last.date, accountId: acct(last.account) ? last.account : defaultAccountId(), catId: last.catId, count: tx.length });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/* forecast: day-by-day balance for an account */
function forecast(a, days = 60) {
  const today = todayISO(), end = addDaysISO(today, days), from = addDaysISO(today, -3), ev = [];
  const push = (d, amount, label, kind) => ev.push({ date: d < today ? today : d, amount: r2(amount), label, kind });
  for (const b of state.bills) if (b.accountId === a.id) for (const d of occurrences(b, from, end)) {
    if (d <= today && billPaidNear(b, d)) continue;
    push(d, -b.amount, b.name, 'bill');
  }
  for (const inc of state.incomes) for (const d of occurrences(inc, from, end)) {
    if (d <= today && state.txns.some(t => t.catId === inc.catId && t.date >= addDaysISO(d, -4))) continue;
    if (inc.accountId === a.id) push(d, inc.amount, `${inc.name} (expected)`, 'income');
    for (const p of allocPlan(inc, inc.amount)) {
      if (inc.accountId === a.id) push(d, -p.amount, `${inc.name} → ${accountName(p.to)}`, 'move');
      if (p.to === a.id) push(d, p.amount, `${inc.name} moved in`, 'move');
    }
  }
  for (const db of activeDebts()) if (db.accountId === a.id && db.payDay) {
    const now = new Date();
    const start = iso(new Date(now.getFullYear(), now.getMonth(), Math.min(28, db.payDay)));
    for (const d of occurrences({ freq: 'monthly', start }, from, end)) {
      if (d <= today && state.txns.some(t => t.catId === 'debtpay' && t.account === a.id && t.date >= addDaysISO(d, -4))) continue;
      push(d, -Math.min(plannedPayment(db), db.balance), `${db.name} payment`, 'debt');
    }
  }
  ev.sort((x, y) => x.date.localeCompare(y.date));
  const daily = (Number(a.weekly) || 0) / 7, startBal = balanceOf(a);
  let bal = startBal, i = 0, low = null;
  const series = [];
  for (let k = 0; k <= days; k++) {
    const d = addDaysISO(today, k);
    if (k > 0) bal -= daily;
    while (i < ev.length && ev[i].date === d) bal += ev[i++].amount;
    bal = r2(bal);
    series.push({ date: d, bal });
    if (!low || bal < low.bal) low = { date: d, bal };
  }
  return { series, low, events: ev, start: startBal, warn: low.bal < (Number(a.low) || 0) };
}
const forecastable = a => ['current', 'joint', 'cash'].includes(a.type);

/* ---------- money (accounts & income) view ---------- */
function viewMoney() {
  let out = pendingAllocCards();
  const assets = r2(sum(state.accounts, balanceOf)), owed = r2(sum(activeDebts(), d => d.balance));
  out += `<div class="card"><div class="muted small">Net worth</div><div class="hero-num num ${assets - owed < 0 ? 'bad' : ''}">${money(assets - owed, true)}</div>
    <div class="row between small" style="margin-top:6px"><span class="muted">In accounts <b class="num" style="color:var(--text)">${money(assets, true)}</b></span><span class="muted">Owed <b class="num bad">${money(owed, true)}</b></span></div></div>`;
  out += state.accounts.map(accountCard).join('');
  out += `<button class="btn block" data-act="acc-form" style="margin-bottom:14px">+ Add an account</button>`;
  out += `<div class="card"><h2>Income & where it goes</h2>` +
    (state.incomes.length ? state.incomes.map(incomeRow).join('') : `<p class="small muted" style="margin-top:0">Add your regular income: salary, Child Benefit and so on. Say where each one should go (e.g. Child Benefit → Kids savings) and the app reminds you to move it, then records it so every pound is accounted for.</p>`) +
    `<button class="btn block" data-act="inc-form" style="margin-top:10px">+ Add income</button></div>`;
  const pm = r2(sum(state.incomes, perMonth));
  if (pm) {
    const moved = r2(sum(state.incomes, inc => sum(allocPlan(inc, inc.amount), p => p.amount) * (FREQ[inc.freq] || FREQ.monthly).perMonth));
    out += `<div class="card"><h2>Each month, on average</h2><table class="data"><tr><td>Income coming in</td><td class="n good">${money(pm)}</td></tr><tr><td>Planned moves to savings / investments</td><td class="n">${money(moved)}</td></tr><tr><td>Bills</td><td class="n">${money(sum(state.bills, perMonth))}</td></tr><tr><td>Debt payments</td><td class="n">${money(activeDebts().length ? planBudget() : 0)}</td></tr>
      <tr><td><b>Left for everyday spending</b></td><td class="n"><b>${money(pm - moved - sum(state.bills, perMonth) - (activeDebts().length ? planBudget() : 0))}</b></td></tr></table></div>`;
  }
  return out;
}
function accountCard(a) {
  const bal = balanceOf(a);
  let fc = '';
  if (forecastable(a)) {
    const f = forecast(a, 60);
    fc = `<div class="small" style="margin-top:8px">${f.warn
      ? `<span class="flag over">⚠ Could drop to ${money(f.low.bal, true)} on ${fmtDay(f.low.date)}</span>`
      : `<span class="muted">✓ Lowest in the next 60 days: <b class="num" style="color:var(--text)">${money(f.low.bal, true)}</b> on ${fmtDay(f.low.date)}</span>`}</div>`;
  }
  const upd = a.anchor ? `checked ${fmtDay(a.anchor.date)}` : 'balance not set';
  return `<div class="card debt-card" data-act="acc-detail" data-id="${a.id}"><div class="row between"><div class="row" style="min-width:0"><span class="emoji">${ACC_EMOJI[a.type] || '🏦'}</span><div style="min-width:0"><b>${esc(a.name)}</b><div class="muted tiny">${ACC_TYPES[a.type]} · ${upd}</div></div></div><div class="big-num num ${bal < 0 ? 'bad' : ''}">${money(bal, true)}</div></div>${fc}</div>`;
}
function incomeRow(inc) {
  const nd = nextDue(inc), plan = allocPlan(inc, inc.amount);
  return `<div class="cat-row" data-act="inc-form" data-id="${inc.id}" style="cursor:pointer"><div class="row between"><b>${esc(inc.emoji || '💰')} ${esc(inc.name)}</b><span class="num good">+${money(inc.amount)}</span></div>
    <div class="muted tiny">${FREQ[inc.freq].label}${nd ? ` · next ${fmtDay(nd)}` : ''} · into ${esc(accountName(inc.accountId))}</div>
    ${plan.map(p => `<div class="small">→ ${money(p.amount)} to ${esc(accountName(p.to))}</div>`).join('')}</div>`;
}
function accountDetail(id) {
  const a = acct(id); if (!a) return;
  const bal = balanceOf(a);
  let fc = '';
  if (forecastable(a)) {
    const f = forecast(a, 60);
    const pts = f.series.filter((_, i) => i % 2 === 0 || i === f.series.length - 1).map(s => ({ x: fmtDay(s.date), label: fmtDay(s.date), y: s.bal }));
    const ev30 = f.events.filter(e => e.date <= addDaysISO(todayISO(), 30));
    fc = `<h3>Next 60 days</h3>${f.warn ? `<div class="banner warn">⚠ Could drop to <b>${money(f.low.bal)}</b> on ${fmtDay(f.low.date)}, below your ${money(Number(a.low) || 0, true)} safety level.</div>` : `<p class="small muted" style="margin:0">✓ Lowest point: <b class="num" style="color:var(--text)">${money(f.low.bal)}</b> on ${fmtDay(f.low.date)}</p>`}
      ${lineChart('accfc', pts, 'Forecast balance for the next 60 days')}
      <p class="tiny muted">Includes bills, expected income, planned moves and debt payments linked to this account${a.weekly ? `, plus about ${money(a.weekly, true)}/week everyday spending` : ''}.</p>
      ${ev30.length ? `<table class="data"><tr><th>Next 30 days</th><th></th><th class="n">£</th></tr>${ev30.slice(0, 20).map(e => `<tr><td>${fmtDay(e.date)}</td><td>${esc(e.label)}</td><td class="n ${e.amount > 0 ? 'good' : ''}">${e.amount > 0 ? '+' : ''}${money(e.amount)}</td></tr>`).join('')}</table>` : ''}`;
  }
  const recent = state.txns.filter(t => t.account === id || t.toAccount === id).sort((x, y) => y.date.localeCompare(x.date) || (y.created || 0) - (x.created || 0)).slice(0, 8);
  openSheet(`<h2>${ACC_EMOJI[a.type] || ''} ${esc(a.name)}</h2>
    <div class="muted small">Balance</div><div class="hero-num num ${bal < 0 ? 'bad' : ''}">${money(bal)}</div>
    <p class="tiny muted" style="margin-top:2px">${a.anchor ? `Last checked against the bank ${fmtDay(a.anchor.date)}; updated since from transactions you've added or imported.` : 'Set the balance so the app can keep it up to date.'}</p>
    <div class="btn-row"><button class="btn primary" data-act="acc-balance" data-id="${id}">Update balance</button><button class="btn" data-act="transfer" data-id="${id}">Move money</button></div>
    ${fc}
    <h3>Recent activity</h3>${recent.length ? `<ul class="list">${recent.map(txnItem).join('')}</ul>` : '<p class="muted small">Nothing yet. Import a statement for this account or add transactions with +.</p>'}
    <button class="btn block" style="margin-top:12px" data-act="acc-form" data-id="${id}">Edit account</button>`);
  setTimeout(bindCharts, 0);
}
function accountForm(id) {
  const a = id ? acct(id) : { name: '', type: 'joint', low: 100, weekly: 0 };
  const guess = id ? weeklySpendGuess(a) : 0;
  openSheet(`<h2>${id ? 'Edit' : 'Add'} account</h2>
    <label class="field"><span>Name</span><input type="text" id="aName" value="${esc(a.name)}" placeholder="e.g. Joint account, Kids savings, Stocks ISA"></label>
    <label class="field"><span>Type</span><select id="aType">${Object.entries(ACC_TYPES).map(([k, l]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${ACC_EMOJI[k]} ${l}</option>`).join('')}</select></label>
    <label class="field"><span>Balance right now (£) — from the banking app</span><input type="text" inputmode="decimal" id="aBal" value="${id ? balanceOf(a).toFixed(2) : ''}" placeholder="0.00"></label>
    <div class="field-row"><label class="field"><span>Warn me if it could drop below (£)</span><input type="text" inputmode="decimal" id="aLow" value="${a.low != null ? a.low : ''}"></label>
    <label class="field"><span>Everyday spending from it (£/week)</span><input type="text" inputmode="decimal" id="aWeekly" value="${a.weekly || ''}" placeholder="${guess ? guess.toFixed(0) : '0'}"></label></div>
    <p class="tiny muted" style="margin-top:-6px">Weekly spending is for things that aren't bills (food shop, fuel…) so the forecast is realistic.${guess ? ` Recent average from this account: about ${money(guess, true)}/week.` : ''}</p>
    <label class="check"><input type="checkbox" id="aDef" ${defaultAccountId() === id ? 'checked' : ''}><span>Use this account by default when I tap +</span></label>
    <button class="btn primary block" data-act="save-acc" data-id="${id || ''}">Save</button>
    ${id && state.accounts.length > 1 ? `<button class="btn danger block" data-act="del-acc" data-id="${id}">Delete or merge account</button>` : ''}`);
}
function saveAccount(id) {
  const name = $('#aName').value.trim(); if (!name) return toast('Give it a name');
  const balRaw = $('#aBal').value.trim(), bal = r2(parseMoney(balRaw));
  const fields = { name, type: $('#aType').value, low: r2(parseMoney($('#aLow').value)) || 0, weekly: r2(parseMoney($('#aWeekly').value)) || 0 };
  let a = id && acct(id);
  if (a) Object.assign(a, fields); else { a = { id: 'a' + uid(), ...fields }; state.accounts.push(a); }
  if (balRaw && isFinite(bal) && (!a.anchor || Math.abs(bal - balanceOf(a)) > 0.004)) a.anchor = { amount: bal, date: todayISO(), at: Date.now() };
  if ($('#aDef').checked) state.settings.defaultAccount = a.id;
  save(); closeSheet(); render(); toast('Saved');
}
function balanceSheet(id) {
  const a = acct(id);
  openSheet(`<h2>Update balance · ${esc(a.name)}</h2><p class="small muted" style="margin-top:0">What does your banking app say right now?</p>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="bBal" type="text" inputmode="decimal" value="${balanceOf(a).toFixed(2)}" aria-label="Balance"></div>
    <button class="btn primary block" data-act="save-balance" data-id="${id}">Save</button>`, p => setTimeout(() => $('#bBal', p).select(), 60));
}
function transferSheet(fromId) {
  openSheet(`<h2>Move money</h2>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="mAmt" type="text" inputmode="decimal" placeholder="0.00" aria-label="Amount"></div>
    <div class="field-row"><label class="field"><span>From</span><select id="mFrom">${accountOptions(fromId)}</select></label><label class="field"><span>To</span><select id="mTo">${accountOptions(state.accounts.find(a => a.id !== fromId)?.id)}</select></label></div>
    <label class="field"><span>Note</span><input type="text" id="mNote" placeholder="optional"></label>
    <label class="field"><span>Date</span><input type="date" id="mDate" value="${todayISO()}"></label>
    <button class="btn primary block" data-act="save-transfer">Save</button>`, p => setTimeout(() => $('#mAmt', p).focus(), 60));
}
function addTransfer(from, to, amount, date, note) {
  const target = acct(to);
  state.txns.push({ id: uid(), date, amount: r2(amount), catId: target && ['savings', 'investment'].includes(target.type) ? 'savings' : 'transfer', account: from, toAccount: to, note, source: 'manual', created: Date.now() });
}

/* income sheets */
const INCOME_PRESETS = [['Salary', '💼', 'monthly', ''], ['Partner’s salary', '💼', 'monthly', ''], ['Child Benefit', '👶', '4weekly', 'CHILD BENEFIT'], ['Universal Credit', '🏛️', 'monthly', 'UNIVERSAL CREDIT'], ['Other income', '💰', 'monthly', '']];
function incomeForm(id) {
  const inc = id ? state.incomes.find(x => x.id === id) : { name: '', emoji: '💰', amount: '', freq: 'monthly', start: todayISO(), accountId: defaultAccountId(), match: '', alloc: [] };
  const al = [...(inc.alloc || []), {}, {}, {}].slice(0, 3);
  openSheet(`<h2>${id ? 'Edit' : 'Add'} income</h2>
    ${id ? '' : `<div class="chips">${INCOME_PRESETS.map((p, i) => `<button type="button" class="chip" data-act="inc-preset" data-i="${i}">${p[1]} ${esc(p[0])}</button>`).join('')}</div>`}
    <div class="field-row" style="grid-template-columns:70px 1fr"><label class="field"><span>Emoji</span><input type="text" id="iEmoji" value="${esc(inc.emoji || '💰')}" maxlength="4" style="text-align:center"></label><label class="field"><span>Name</span><input type="text" id="iName" value="${esc(inc.name)}"></label></div>
    <div class="field-row"><label class="field"><span>Usual amount (£)</span><input type="text" inputmode="decimal" id="iAmt" value="${inc.amount ? Number(inc.amount).toFixed(2) : ''}"></label><label class="field"><span>How often</span><select id="iFreq">${freqOptions(inc.freq)}</select></label></div>
    <div class="field-row"><label class="field"><span>Next payment date</span><input type="date" id="iStart" value="${nextDue(inc) || inc.start}"></label><label class="field"><span>Paid into</span><select id="iAcc">${accountOptions(inc.accountId)}</select></label></div>
    <label class="field"><span>Shows on statements as (optional)</span><input type="text" id="iMatch" value="${esc(inc.match || '')}" placeholder="e.g. CHILD BENEFIT, ACME LTD" autocapitalize="characters"></label>
    <h3>Where should it go when it arrives?</h3>
    <p class="tiny muted" style="margin-top:-4px">Leave an amount blank to move whatever's left. Leave the account empty if it stays put.</p>
    ${al.map((a, i) => `<div class="field-row"><label class="field"><span>Move (£)</span><input type="text" inputmode="decimal" id="iAA${i}" value="${a.amount ? Number(a.amount).toFixed(2) : ''}" placeholder="${a.to ? 'the rest' : ''}"></label><label class="field"><span>To</span><select id="iAT${i}">${accountOptions(a.to, { none: '— nowhere —' })}</select></label></div>`).join('')}
    <button class="btn primary block" data-act="save-inc" data-id="${id || ''}">Save</button>
    ${id ? `<button class="btn danger block" data-act="del-inc" data-id="${id}">Delete</button>` : ''}`);
}
function saveIncome(id) {
  const name = $('#iName').value.trim(), amount = r2(parseMoney($('#iAmt').value));
  if (!name) return toast('Give it a name');
  if (!(amount > 0)) return toast('Enter the usual amount');
  const alloc = [0, 1, 2].map(i => ({ amount: r2(parseMoney($(`#iAA${i}`).value)) || 0, to: $(`#iAT${i}`).value })).filter(a => a.to);
  const fields = { name, emoji: $('#iEmoji').value.trim() || '💰', amount, freq: $('#iFreq').value, start: $('#iStart').value || todayISO(), accountId: $('#iAcc').value, match: $('#iMatch').value.trim().toUpperCase(), alloc };
  let inc = id && state.incomes.find(x => x.id === id);
  if (inc) Object.assign(inc, fields); else { inc = { id: uid(), created: todayISO(), ...fields }; inc.catId = 'inc_' + inc.id; state.incomes.push(inc); }
  let c = state.categories.find(x => x.id === inc.catId);
  if (!c) { c = { id: inc.catId, kind: 'income', budget: 0 }; state.categories.push(c); }
  Object.assign(c, { name: inc.name, emoji: inc.emoji });
  state.rules = state.rules.filter(r => r.catId !== inc.catId);
  if (inc.match) {
    state.rules.unshift({ id: uid(), match: inc.match, catId: inc.catId });
    for (const t of state.txns) if (t.amount < 0 && (t.catId === 'income' || t.catId === inc.catId) && `${t.desc || ''} ${t.note || ''}`.toUpperCase().includes(inc.match)) { if (t.catId !== inc.catId) t.allocated = true; t.catId = inc.catId; }
  }
  save(); closeSheet(); render(); toast('Saved');
}
function allocSheet(txnId) {
  const t = state.txns.find(x => x.id === txnId); if (!t) return;
  const inc = state.incomes.find(i => i.catId === t.catId);
  const plan = allocPlan(inc, -t.amount);
  const from = acct(t.account) ? t.account : inc.accountId;
  openSheet(`<h2>${esc(inc.emoji || '💰')} ${esc(inc.name)} arrived</h2>
    <p class="small" style="margin-top:0"><b class="good">+${money(-t.amount)}</b> into ${esc(accountName(from))} on ${fmtDay(t.date)}.</p>
    <p class="small muted">Once you've moved it in your banking app, confirm the amounts here:</p>
    ${plan.map((p, i) => `<label class="field"><span>Moved to ${esc(accountName(p.to))} (£)</span><input type="text" inputmode="decimal" id="alA${i}" data-to="${p.to}" value="${p.amount.toFixed(2)}"></label>`).join('')}
    <label class="field"><span>Date moved</span><input type="date" id="alDate" value="${todayISO()}"></label>
    <button class="btn primary block" data-act="save-alloc" data-id="${t.id}">Mark as moved</button>
    <button class="btn block" style="margin-top:8px" data-act="skip-alloc" data-id="${t.id}">Leave it this time</button>`);
}

/* ---------- bills view ---------- */
function viewBills() {
  const bills = state.bills;
  let out = '';
  for (const b of renewalsSoon()) out += `<div class="banner warn">🔔 <b>${esc(b.name)}</b> renews ${dueText(b.renewal)} (${fmtDay(b.renewal)}). Worth comparing quotes before it auto-renews.</div>`;
  const pm = r2(sum(bills, perMonth)), up = upcomingBills(30), dueSum = r2(sum(up.filter(u => !u.paid), u => u.b.amount));
  if (bills.length) {
    out += `<div class="card"><div class="row between"><div><div class="muted small">Bills cost you about</div><div class="hero-num num">${money(pm, true)}</div><div class="muted small">a month · ${money(pm * 12, true)} a year</div></div>
      <div class="right"><div class="muted small">Due next 30 days</div><div class="big-num num">${money(dueSum, true)}</div></div></div></div>`;
  } else {
    out += `<div class="card"><h2>Your household bills</h2><p class="small muted" style="margin-top:0">Add each bill once: water, energy, council tax, insurance… The app then shows what's coming up, warns if an account could run low, and reminds you before insurance renews. Tap one to start:</p>
      <div class="chips" style="max-height:none">${BILL_PRESETS.map((p, i) => `<button type="button" class="chip" data-act="bill-form" data-preset="${i}">${p[1]} ${esc(p[0])}</button>`).join('')}</div>
      <p class="tiny muted" style="margin:0">Tip: import a bank statement and the app will spot your regular payments for you.</p></div>`;
  }
  const sug = detectRecurring();
  if (sug.length) {
    out += `<div class="card"><h2>Found in your statements</h2><p class="small muted" style="margin-top:0">These look like regular payments. Add them as bills?</p>` +
      sug.slice(0, 8).map((s, i) => `<div class="cat-row"><div class="row between"><b>${esc(s.name)}</b><span class="num">${money(s.amount)}</span></div><div class="muted tiny">${FREQ[s.freq].label} · seen ${s.count} times · ${esc(accountName(s.accountId))}</div>
        <div class="btn-row" style="margin-top:6px"><button class="btn small primary" data-act="sug-add" data-i="${i}">Add as bill</button><button class="btn small" data-act="sug-dismiss" data-key="${esc(s.key)}">Not a bill</button></div></div>`).join('') + `</div>`;
  }
  if (up.length) {
    out += `<div class="card"><h2>Coming up</h2><ul class="list">${up.map(u => `<li data-act="bill-form" data-id="${u.b.id}"><span class="emoji">${esc(u.b.emoji || '🧾')}</span><div class="grow"><div class="title">${esc(u.b.name)}</div><div class="muted tiny">${fmtDay(u.date)} · ${u.paid ? '<span class="good">✓ paid</span>' : dueText(u.date)}${u.b.accountId ? ` · ${esc(accountName(u.b.accountId))}` : ''}</div></div><span class="num ${u.paid ? 'muted' : ''}">${money(u.b.amount)}</span></li>`).join('')}</ul></div>`;
  }
  if (bills.length) {
    const groups = {};
    for (const b of bills) (groups[b.accountId || ''] = groups[b.accountId || ''] || []).push(b);
    out += Object.entries(groups).map(([accId, list]) => `<div class="card"><div class="card-head"><h2>${accId ? esc(accountName(accId)) : 'No account set'}</h2><span class="muted small">${money(sum(list, perMonth), true)}/mo</span></div><ul class="list">${list.sort((a, b) => perMonth(b) - perMonth(a)).map(b => {
      const nd = nextDue(b);
      return `<li data-act="bill-form" data-id="${b.id}"><span class="emoji">${esc(b.emoji || '🧾')}</span><div class="grow"><div class="title">${esc(b.name)}</div><div class="muted tiny">${FREQ[b.freq].label}${nd ? ` · next ${fmtDay(nd)}` : ''}${b.renewal ? ` · renews ${fmtDay(b.renewal)}` : ''}</div></div><div class="right"><div class="num">${money(b.amount)}</div>${b.freq !== 'monthly' ? `<div class="muted tiny">${money(perMonth(b))}/mo</div>` : ''}</div></li>`;
    }).join('')}</ul></div>`).join('');
  }
  out += `<button class="btn block" data-act="bill-form">+ Add a bill</button>`;
  return out;
}
function billForm(id, preset, sug) {
  let b = id ? state.bills.find(x => x.id === id) : { name: '', emoji: '🧾', amount: '', freq: 'monthly', start: '', accountId: defaultAccountId(), catId: 'bills', match: '', renewal: '' };
  if (preset != null) { const p = BILL_PRESETS[preset]; b = { ...b, name: p[0], emoji: p[1], freq: p[2], catId: /mortgage/i.test(p[0]) ? 'housing' : 'bills' }; }
  if (sug) b = { ...b, ...sug, match: sug.key, emoji: '🧾' };
  const yearly = ['yearly', 'quarterly'].includes(b.freq) || /insurance|breakdown/i.test(b.name);
  openSheet(`<h2>${id ? 'Edit' : 'Add'} bill</h2>
    ${!id && preset == null && !sug ? `<div class="chips" style="max-height:130px">${BILL_PRESETS.map((p, i) => `<button type="button" class="chip" data-act="bill-preset" data-i="${i}">${p[1]} ${esc(p[0])}</button>`).join('')}</div>` : ''}
    <div class="field-row" style="grid-template-columns:70px 1fr"><label class="field"><span>Emoji</span><input type="text" id="bEmoji" value="${esc(b.emoji || '🧾')}" maxlength="4" style="text-align:center"></label><label class="field"><span>Name</span><input type="text" id="bName" value="${esc(b.name)}" placeholder="e.g. Water"></label></div>
    <div class="field-row"><label class="field"><span>Amount (£)</span><input type="text" inputmode="decimal" id="bAmt" value="${b.amount ? Number(b.amount).toFixed(2) : ''}"></label><label class="field"><span>How often</span><select id="bFreq">${freqOptions(b.freq)}</select></label></div>
    <div class="field-row"><label class="field"><span>Next due date</span><input type="date" id="bStart" value="${b.start ? (nextDue(b) || b.start) : ''}"></label><label class="field"><span>Paid from</span><select id="bAcc">${accountOptions(b.accountId, { cards: true, none: '— not set —' })}</select></label></div>
    <div class="field-row"><label class="field"><span>Category</span><select id="bCat">${state.categories.filter(c => c.kind === 'spend').map(c => `<option value="${c.id}" ${c.id === b.catId ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Renewal / contract end ${yearly ? '' : '(optional)'}</span><input type="date" id="bRenew" value="${b.renewal || ''}"></label></div>
    <label class="field"><span>Shows on statements as (optional)</span><input type="text" id="bMatch" value="${esc(b.match || '')}" placeholder="e.g. UNITED UTILITIES" autocapitalize="characters"></label>
    <p class="tiny muted" style="margin-top:-6px">Lets the app tick the bill off as paid when it appears in an imported statement.</p>
    <button class="btn primary block" data-act="save-bill" data-id="${id || ''}">Save</button>
    ${id ? `<button class="btn danger block" data-act="del-bill" data-id="${id}">Delete bill</button>` : ''}`);
}
function saveBill(id) {
  const name = $('#bName').value.trim(), amount = r2(parseMoney($('#bAmt').value)), start = $('#bStart').value;
  if (!name) return toast('Give it a name');
  if (!(amount > 0)) return toast('Enter the amount');
  if (!start) return toast('Enter the next due date');
  const fields = { name, emoji: $('#bEmoji').value.trim() || '🧾', amount, freq: $('#bFreq').value, start, accountId: $('#bAcc').value, catId: $('#bCat').value, renewal: $('#bRenew').value, match: $('#bMatch').value.trim().toUpperCase() };
  const b = id && state.bills.find(x => x.id === id);
  if (b) Object.assign(b, fields); else state.bills.push({ id: uid(), ...fields });
  save(); closeSheet(); render(); toast('Saved');
}

/* ---------- home extras ---------- */
function homeAlerts() {
  let out = pendingAllocCards();
  for (const a of state.accounts) if (forecastable(a) && a.anchor) {
    const f = forecast(a, 45);
    if (f.warn) out += `<div class="banner warn" data-act="acc-detail" data-id="${a.id}" style="cursor:pointer">⚠ <b>${esc(a.name)}</b> could drop to <b>${money(f.low.bal)}</b> on ${fmtDay(f.low.date)}. Tap to see what's coming out.</div>`;
  }
  for (const b of renewalsSoon(30)) out += `<div class="banner warn" data-act="tab" data-tab="bills" style="cursor:pointer">🔔 <b>${esc(b.name)}</b> renews ${dueText(b.renewal)}. Compare quotes first.</div>`;
  return out;
}
function homeMoneyCards() {
  let out = '';
  const set = state.accounts.filter(a => a.anchor);
  if (set.length) {
    out += `<div class="card" data-act="tab" data-tab="money" style="cursor:pointer"><div class="card-head"><h2>Accounts</h2><span class="muted small">Details ›</span></div>` +
      state.accounts.map(a => `<div class="row between" style="padding:4px 0"><span>${ACC_EMOJI[a.type] || '🏦'} ${esc(a.name)}</span><b class="num ${balanceOf(a) < 0 ? 'bad' : ''}">${money(balanceOf(a))}</b></div>`).join('') + `</div>`;
  }
  const up = upcomingBills(10).filter(u => !u.paid);
  if (up.length) {
    out += `<div class="card"><div class="card-head"><h2>Bills due soon</h2><button class="link small" data-act="tab" data-tab="bills">All ›</button></div><ul class="list">${up.slice(0, 5).map(u => `<li data-act="bill-form" data-id="${u.b.id}"><span class="emoji">${esc(u.b.emoji || '🧾')}</span><div class="grow"><div class="title">${esc(u.b.name)}</div><div class="muted tiny">${dueText(u.date)}${u.b.accountId ? ` · ${esc(accountName(u.b.accountId))}` : ''}</div></div><span class="num">${money(u.b.amount)}</span></li>`).join('')}</ul></div>`;
  }
  return out;
}

/* ---------- backup ---------- */
async function exportData() {
  const content = cryptoKey ? JSON.stringify(await encryptText(JSON.stringify(state), cryptoKey, encSalt)) : JSON.stringify(state, null, 1);
  const blob = new Blob([content], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `finance-tracker-backup-${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  state.settings.lastBackup = todayISO(); save(); render(); toast(cryptoKey ? 'Encrypted backup saved to Downloads (needs your passcode to restore)' : 'Backup saved to Downloads');
}
async function restoreData(file) {
  try {
    const s = JSON.parse(await file.text());
    if (s && s.ct && s.salt) {
      ui.restoreBlob = s;
      openSheet(`<h2>Encrypted backup</h2><p class="small muted" style="margin-top:0">Enter the passcode that was set when this backup was made.</p>
        <label class="field"><span>Passcode</span><input type="password" inputmode="numeric" id="rsPass"></label>
        <button class="btn primary block" data-act="restore-pass-save">Restore</button>`);
      return;
    }
    applyRestore(s);
  } catch (e) { toast('That isn’t a Finance Tracker backup file'); }
}
function applyRestore(s) {
  if (!s || !s.version || !Array.isArray(s.txns)) return toast('That isn’t a Finance Tracker backup file');
  if (!confirm(`Replace everything on this phone with the backup (${s.txns.length} transactions, ${(s.debts || []).length} debts)?`)) return;
  state = migrate(s); save(); setTab('home'); toast('Backup restored');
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
  'del-debt': el => removeSheet(el.dataset.id),
  'rm-go': el => { const id = el.dataset.id, sel = $('#rmTo'), to = sel ? sel.value : '__del', name = placeName(id); if (sel && !to) return toast('Choose what happens to its transactions'); removePlace(id, to); save(); closeSheet(); render(); toast(to && to !== '__del' ? `Merged into ${placeName(to)} ✓` : `${name} deleted`); },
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
  'go-import': () => { ui.imp = { step: 'pick' }; setTab('import'); },
  'imp-assign': assignImportAccount,
  'imp-skip': () => { ui.imp.results.push({ name: ui.imp.fileName, n: 0, skipped: true }); nextImportFile(); },
  'imp-to-assign': () => { ui.imp.step = 'assign'; ui.imp.guess = ui.imp.account; render(); window.scrollTo(0, 0); },
  'imp-review': () => { ui.imp.rows = importRows(); ui.imp.step = 'review'; render(); window.scrollTo(0, 0); },
  'imp-back': () => { ui.imp.step = 'map'; render(); },
  'imp-commit': commitImport,
  'acc-detail': el => accountDetail(el.dataset.id),
  'acc-form': el => accountForm(el.dataset.id),
  'save-acc': el => saveAccount(el.dataset.id),
  'del-acc': el => removeSheet(el.dataset.id),
  'acc-balance': el => balanceSheet(el.dataset.id),
  'save-balance': el => { const v = r2(parseMoney($('#bBal').value)); if (!isFinite(v)) return toast('Enter the balance'); const a = acct(el.dataset.id); const diff = r2(v - balanceOf(a)); a.anchor = { amount: v, date: todayISO(), at: Date.now() }; save(); closeSheet(); render(); toast(Math.abs(diff) > 0.004 ? `Balance updated (${diff > 0 ? '+' : ''}${money(diff)})` : 'Balance confirmed ✓'); },
  transfer: el => transferSheet(el.dataset.id),
  'save-transfer': () => { const amt = r2(parseMoney($('#mAmt').value)), from = $('#mFrom').value, to = $('#mTo').value; if (!(amt > 0)) return toast('Enter an amount'); if (from === to) return toast('Pick two different accounts'); addTransfer(from, to, amt, $('#mDate').value || todayISO(), $('#mNote').value.trim() || 'Moved money'); save(); closeSheet(); render(); toast(`Moved ${money(amt)} to ${accountName(to)}`); },
  'inc-form': el => incomeForm(el.dataset.id),
  'inc-preset': el => { const p = INCOME_PRESETS[+el.dataset.i]; $('#iName').value = p[0]; $('#iEmoji').value = p[1]; $('#iFreq').value = p[2]; $('#iMatch').value = p[3]; $$('.chips .chip', $('#sheet')).forEach(c => c.classList.toggle('on', c === el)); $('#iAmt').focus(); },
  'save-inc': el => saveIncome(el.dataset.id),
  'del-inc': el => { const inc = state.incomes.find(x => x.id === el.dataset.id); if (!confirm(`Delete ${inc.name}? Past payments stay, filed under Income.`)) return; state.txns.forEach(t => { if (t.catId === inc.catId) t.catId = 'income'; }); state.rules = state.rules.filter(r => r.catId !== inc.catId); state.categories = state.categories.filter(c => c.id !== inc.catId); state.incomes = state.incomes.filter(x => x !== inc); save(); closeSheet(); render(); },
  alloc: el => allocSheet(el.dataset.id),
  'save-alloc': el => { const t = state.txns.find(x => x.id === el.dataset.id), inc = state.incomes.find(i => i.catId === t.catId), from = acct(t.account) ? t.account : inc.accountId, date = $('#alDate').value || todayISO(); let n = 0; $$('[id^=alA]', $('#sheet')).forEach(inp => { const v = r2(parseMoney(inp.value)); if (v > 0) { addTransfer(from, inp.dataset.to, v, date, `${inc.name} → ${accountName(inp.dataset.to)}`); n += v; } }); t.allocated = true; save(); closeSheet(); render(); toast(`${money(n)} recorded as moved ✓`); },
  'skip-alloc': el => { const t = state.txns.find(x => x.id === el.dataset.id); t.allocated = true; save(); closeSheet(); render(); },
  'bill-form': el => billForm(el.dataset.id, el.dataset.preset != null ? +el.dataset.preset : null),
  'save-bill': el => saveBill(el.dataset.id),
  'bill-preset': el => { const p = BILL_PRESETS[+el.dataset.i]; $('#bName').value = p[0]; $('#bEmoji').value = p[1]; $('#bFreq').value = p[2]; $('#bCat').value = /mortgage/i.test(p[0]) ? 'housing' : 'bills'; $$('.chips .chip', $('#sheet')).forEach(c => c.classList.toggle('on', c === el)); $('#bAmt').focus(); },
  'del-bill': el => { if (!confirm('Delete this bill?')) return; state.bills = state.bills.filter(b => b.id !== el.dataset.id); save(); closeSheet(); render(); },
  'sug-add': el => billForm(null, null, detectRecurring()[+el.dataset.i]),
  'sug-dismiss': el => { state.settings.dismissed = [...(state.settings.dismissed || []), el.dataset.key]; save(); rerenderKeepScroll(); },
  export: exportData,
  restore: () => $('#restoreFile').click(),
  install: async () => { if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; render(); } },
  reset: () => { if (confirm('Erase ALL data on this phone? This cannot be undone.') && confirm('Really erase everything? Have you saved a backup?')) { state = defaultState(); save(); setTab('home'); } },
  'add-rule': () => { const m = $('#ruleText').value.trim().toUpperCase(); if (!m) return toast('Type some text to match'); state.rules.unshift({ id: uid(), match: m, catId: $('#ruleCat').value }); save(); render(); toast('Rule added'); },
  'del-rule': el => { state.rules = state.rules.filter(r => r.id !== el.dataset.id); save(); render(); },
  'reapply-rules': () => { let n = 0; for (const t of state.txns) if (t.catId === 'other' && t.desc) { const c = categorise(t.desc, t.amount < 0, isDebtId(t.account)); if (c !== 'other') { t.catId = c; n++; } } save(); toast(`${n} re-sorted`); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
});
const changes = {
  'filter-cat': el => { ui.filterCat = el.value; render(); },
  'filter-acc': el => { ui.filterAcc = el.value; render(); },
  'plan-budget': el => { const v = parseMoney(el.value); state.settings.planBudget = v >= 0 ? r2(v) : null; save(); render(); },
  income: el => { state.settings.income = r2(parseMoney(el.value)) || 0; save(); $('#budgetSummary').innerHTML = budgetSummary(); },
  'cat-budget': el => { const v = r2(parseMoney(el.value)) || 0; cat(el.dataset.id).budget = v; el.value = v ? v.toFixed(2) : ''; save(); $('#budgetSummary').innerHTML = budgetSummary(); },
  'start-day': el => { state.settings.monthStartDay = Number(el.value); save(); render(); },
  'imp-acc-sel': el => { $('#newAccFields').classList.toggle('hidden', el.value !== 'new-account'); $('#newCardFields').classList.toggle('hidden', el.value !== 'new-card'); },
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
  if (el.id === 'impFile' && el.files.length) return handleImportFiles([...el.files]);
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

/* ---------- passcode lock & encryption (AES-GCM, key derived from the passcode) ---------- */
const ENC = 'ledger.enc';
let cryptoKey = null, encSalt = null, pinLen = 0, saveChain = Promise.resolve(), hiddenAt = 0;
const isLocked = () => !!localStorage.getItem(ENC) && !cryptoKey;
const toB64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptText(text, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { app: 'finance-tracker', v: 1, salt: toB64(salt), iv: toB64(iv), ct: toB64(ct) };
}
async function decryptText(blob, key) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(blob.iv) }, key, fromB64(blob.ct));
  return new TextDecoder().decode(pt);
}
function writeEncrypted() {
  const key = cryptoKey, salt = encSalt, len = pinLen, text = JSON.stringify(state);
  saveChain = saveChain.then(async () => { localStorage.setItem(ENC, JSON.stringify({ ...(await encryptText(text, key, salt)), len })); })
    .catch(() => toast('Could not save — storage may be full. Export a backup.'));
  return saveChain;
}
async function setPasscode(pin) {
  encSalt = crypto.getRandomValues(new Uint8Array(16));
  cryptoKey = await deriveKey(pin, encSalt); pinLen = pin.length;
  await writeEncrypted();
  localStorage.removeItem(KEY);
}
async function removePasscode() {
  await saveChain;
  localStorage.setItem(KEY, JSON.stringify(state));
  localStorage.removeItem(ENC);
  cryptoKey = null; encSalt = null; pinLen = 0;
}
async function checkPasscode(pin) {
  const blob = JSON.parse(localStorage.getItem(ENC));
  try { await decryptText(blob, await deriveKey(pin, fromB64(blob.salt))); return true; } catch (e) { return false; }
}

/* lock screen */
let lockEntry = '', lockFails = 0, lockUntil = 0;
function showLock() {
  closeSheet();
  state = defaultState();
  $('#view').innerHTML = '';
  const blob = JSON.parse(localStorage.getItem(ENC) || '{}');
  pinLen = blob.len || 6; lockEntry = '';
  let el = $('#lock');
  if (!el) { el = document.createElement('div'); el.id = 'lock'; document.body.appendChild(el); }
  el.innerHTML = `<div class="lock-inner"><img src="icon-192.png" alt="" width="64" height="64" style="border-radius:16px"><h2>Finance Tracker</h2><p class="muted small" id="lockMsg">Enter your passcode</p>
    <div class="dots" id="lockDots">${'<span></span>'.repeat(pinLen)}</div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(k => k === '' ? '<span></span>' : `<button type="button" data-key="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`).join('')}</div></div>`;
  el.hidden = false;
}
function updateDots() { $$('#lockDots span').forEach((s, i) => s.classList.toggle('on', i < lockEntry.length)); }
async function tryUnlock() {
  const pin = lockEntry, blob = JSON.parse(localStorage.getItem(ENC));
  $('#lockMsg').textContent = 'Unlocking…';
  try {
    const salt = fromB64(blob.salt), key = await deriveKey(pin, salt);
    const data = JSON.parse(await decryptText(blob, key));
    cryptoKey = key; encSalt = salt; pinLen = pin.length; lockFails = 0;
    state = migrate(data);
    $('#lock').hidden = true; lockEntry = '';
    render();
    if (pendingAdd) { pendingAdd = false; txnSheet(null); }
  } catch (e) {
    lockFails++; lockEntry = ''; updateDots();
    const dots = $('#lockDots'); dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
    if (lockFails >= 5) { lockUntil = Date.now() + 30000; $('#lockMsg').textContent = 'Too many tries. Wait 30 seconds.'; }
    else $('#lockMsg').textContent = 'Wrong passcode, try again';
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest('#lock [data-key]'); if (!b) return;
  if (Date.now() < lockUntil) return;
  const k = b.dataset.key;
  if (k === '⌫') lockEntry = lockEntry.slice(0, -1);
  else if (lockEntry.length < pinLen) lockEntry += k;
  updateDots();
  if (lockEntry.length === pinLen) setTimeout(tryUnlock, 80);
});
document.addEventListener('keydown', e => {
  if (!$('#lock') || $('#lock').hidden) return;
  if (/^\d$/.test(e.key)) { const b = $(`#lock [data-key="${e.key}"]`); if (b) b.click(); }
  if (e.key === 'Backspace') { const b = $('#lock [data-key="⌫"]'); if (b) b.click(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  const mins = state.settings && state.settings.lockAfter != null ? Number(state.settings.lockAfter) : 5;
  if (cryptoKey && hiddenAt && Date.now() - hiddenAt >= mins * 60000) lockNow();
});
async function lockNow() { await saveChain; cryptoKey = null; showLock(); }

/* security settings sheet */
function securitySheet() {
  const on = !!cryptoKey;
  openSheet(`<h2>🔒 Passcode lock</h2>
    ${on ? `<p class="small" style="margin-top:0">On. Your data is encrypted on this phone and needs the passcode to open.</p>
      <label class="field"><span>Lock automatically when the app has been in the background for</span><select id="secAfter">${[[0, 'Straight away'], [1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [60, '1 hour']].map(([v, l]) => `<option value="${v}" ${Number(state.settings.lockAfter ?? 5) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="btn-row"><button class="btn" data-act="sec-lock">Lock now</button><button class="btn" data-act="sec-change">Change passcode</button></div>
      <button class="btn danger block" style="margin-top:8px" data-act="sec-off">Turn off passcode</button>`
    : `<p class="small" style="margin-top:0">Choose a 4–8 digit passcode. Your data is then encrypted on this phone, and the app asks for the passcode when you open it.</p>
      <label class="field"><span>New passcode</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secNew" autocomplete="new-password" maxlength="8"></label>
      <label class="field"><span>Type it again</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secNew2" autocomplete="new-password" maxlength="8"></label>
      <div class="banner warn small">If you forget the passcode, the data can't be recovered, not even by me. Save a backup first.</div>
      <button class="btn primary block" data-act="sec-set">Turn on passcode</button>`}`);
}
function changePasscodeSheet() {
  openSheet(`<h2>Change passcode</h2>
    <label class="field"><span>Current passcode</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secOld" maxlength="8"></label>
    <label class="field"><span>New passcode (4–8 digits)</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secNew" maxlength="8"></label>
    <label class="field"><span>Type it again</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secNew2" maxlength="8"></label>
    <button class="btn primary block" data-act="sec-change-save">Change passcode</button>`);
}
function newPinValid() {
  const a = $('#secNew').value, b = $('#secNew2').value;
  if (!/^\d{4,8}$/.test(a)) { toast('Use 4 to 8 digits'); return null; }
  if (a !== b) { toast('The two passcodes don’t match'); return null; }
  return a;
}
Object.assign(actions, {
  security: securitySheet,
  'sec-set': async () => { const pin = newPinValid(); if (!pin) return; await setPasscode(pin); closeSheet(); render(); toast('Passcode on 🔒'); },
  'sec-lock': () => lockNow(),
  'sec-change': changePasscodeSheet,
  'sec-change-save': async () => { if (!(await checkPasscode($('#secOld').value))) return toast('Current passcode is wrong'); const pin = newPinValid(); if (!pin) return; await setPasscode(pin); closeSheet(); toast('Passcode changed'); },
  'sec-off': () => openSheet(`<h2>Turn off passcode</h2><p class="small muted" style="margin-top:0">Your data will be stored without encryption on this phone.</p>
    <label class="field"><span>Current passcode</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secOld" maxlength="8"></label>
    <button class="btn danger block" data-act="sec-off-save">Turn off passcode</button>`),
  'sec-off-save': async () => { if (!(await checkPasscode($('#secOld').value))) return toast('Wrong passcode'); await removePasscode(); closeSheet(); render(); toast('Passcode turned off'); },
  'restore-pass-save': async () => {
    try {
      const blob = ui.restoreBlob, key = await deriveKey($('#rsPass').value, fromB64(blob.salt));
      const s = JSON.parse(await decryptText(blob, key));
      ui.restoreBlob = null; closeSheet(); applyRestore(s);
    } catch (e) { toast('Wrong passcode for that backup'); }
  },
});
document.addEventListener('change', e => { if (e.target.id !== 'rmTo') return; const b = $('[data-act="rm-go"]'), v = e.target.value; b.textContent = v && v !== '__del' ? `Merge into ${placeName(v)}` : `Delete ${placeName(b.dataset.id)}`; b.classList.toggle('primary', !!v && v !== '__del'); b.classList.toggle('danger', !(v && v !== '__del')); });
document.addEventListener('change', e => { if (e.target.id === 'secAfter') { state.settings.lockAfter = Number(e.target.value); save(); } });

/* ---------- PWA ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (ui.tab === 'more') render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

let pendingAdd = !!new URLSearchParams(location.search).get('add');
if (pendingAdd) history.replaceState(null, '', location.pathname);
if (localStorage.getItem(ENC)) showLock();
else { render(); if (pendingAdd) { pendingAdd = false; txnSheet(null); } }
