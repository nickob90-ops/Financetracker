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
// true inside the Finances Android app, which adds phone features (notifications, saving files)
const NATIVE = !!window.FT_native;
const APP_VERSION = 33;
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
const fmtDayOr = s => s ? fmtDay(s) : '—';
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
  { id: 'transfer', name: 'Moving money', emoji: '🔁', kind: 'transfer' },
  { id: 'income', name: 'Income', emoji: '💰', kind: 'income' },
  { id: 'refund', name: 'Refunds & expenses', emoji: '↩️', kind: 'income' },
];
const SYSTEM_CATS = ['interest', 'other', 'debtpay', 'transfer', 'income', 'refund'];
const KIND_LABEL = { spend: 'Spending', debt: 'Debt repayment', transfer: 'Moving money (not spending)', income: 'Income' };

// Built-in keyword rules for UK merchants. Order matters: first match wins.
const BUILTIN_RULES = [
  [/\b(SALARY|WAGES|PAYROLL|HMRC|DWP|UNIVERSAL CREDIT|CHILD BENEFIT|PENSION)\b/, 'income'],
  [/\bINTEREST\b|LATE (PAYMENT )?FEE|OVER ?LIMIT|OVERDRAFT (FEE|CHARGE|INTEREST)|\bDEBIT INT|ARRANGED OD|\bCASH FEE\b|NON-STERLING|FOREIGN (TRANS|USAGE) FEE/, 'interest'],
  [/BARCLAYCARD|CAPITAL ?ONE|VANQUIS|\bAQUA\b|NEWDAY|\bMBNA\b|AMERICAN EXPRESS|\bAMEX\b|KLARNA|CLEARPAY|PAYPAL CREDIT|PAYPAL PAY IN 3|ZILCH|\bLOANS?\b|VIRGIN MONEY|ADMIRAL (?:LOANS?|FINANCIAL|FIN SERV)|TESCO BANK|JAJA|MARBLES|\bFLUID\b|ZOPA|CREDIT CARD|HALIFAX CC|LLOYDS CC|NATWEST CC|SANTANDER CC|\bVERY\b|STUDIO RETAIL|JD WILLIAMS|LITTLEWOODS/, 'debtpay'],
  [/TESCO|SAINSBURY|ASDA|ALDI|LIDL|MORRISON|\bCO-?OP\b|WAITROSE|ICELAND|M ?& ?S SIMPLY|M ?& ?S FOOD|OCADO|\bSPAR\b|FARMFOODS|HOME BARGAINS|\bB ?& ?M\b|ONE STOP|NISA|COSTCUTTER|BUDGENS/, 'groceries'],
  [/UBER ?\*?EATS|DELIVEROO|JUST ?EAT|MCDONALD|GREGGS|COSTA|STARBUCKS|\bPRET\b|\bKFC\b|NANDO|BURGER KING|SUBWAY|DOMINO|PIZZA|WETHERSPOON|\bCAFE\b|COFFEE|RESTAURANT|\bLEON\b|TACO BELL|FIVE GUYS|WAGAMAMA|TOOGOODTOGO|CHIPPY|KEBAB/, 'eating'],
  [/NETFLIX|SPOTIFY|DISNEY|AMAZON PRIME|PRIME VIDEO|APPLE\.COM|ITUNES|YOUTUBE|GOOGLE ?(PLAY|ONE|STORAGE)|NOW ?TV|PLAYSTATION|XBOX|AUDIBLE|PATREON|OPENAI|CHATGPT|ANTHROPIC|CLAUDE\.AI|PUREGYM|THE GYM|GYM ?GROUP|DAZN|PARAMOUNT|CRUNCHYROLL/, 'subs'],
  [/\bTFL\b|TRAINLINE|NATIONAL RAIL|\bLNER\b|AVANTI|NORTHERN TRAINS|\bGWR\b|STAGECOACH|ARRIVA|FIRST BUS|\bUBER\b|\bBOLT\b|ADDISON LEE|PARKING|RINGGO|PAYBYPHONE|JUSTPARK|MERSEYRAIL|SCOTRAIL|TRANSPORT FOR/, 'transport'],
  [/\bSHELL\b|\bBP\b(?!\s*$)|^BP\b|\bESSO\b|TEXACO|\bGULF\b|JET PETROL|PETROL|\bFUEL\b|FILLING STATION|SERVICE STATION|\bMFG\b|\bEG ON THE MOVE\b|HALFORDS|KWIK ?FIT|\bDVLA\b|\bMOT\b|CAR WASH|EV CHARG|PODPOINT|INSTAVOLT/, 'fuel'],
  [/MORTGAGE|\bRENT\b|LETTINGS?\b|ESTATE AGENT|HOUSING\b|BUILDING SOC(IETY)?\b|\bBLDG SOC\b/, 'housing'],
  [/BRITISH GAS|OCTOPUS|\bEDF\b|E\.ON|\bEON\b|\bOVO\b|SCOTTISH ?POWER|\bBULB\b|WATER|COUNCIL TAX|COUNCIL|\bC ?TAX\b|VODAFONE|\bEE\b|\bO2\b|\bTHREE\b|GIFFGAFF|\bSKY\b|VIRGIN MEDIA|\bBT\b|TALKTALK|PLUSNET|TV LICEN|INSURANCE|\bINSURE\b|BIKESURE|ADRIAN FLUX|BENNETTS|CARROLE NASH|DEVITT|SWINTON|\bESURE\b|MORE ?TH>?AN|\bAXA\b|ZURICH|\bSAGA\b|PARISH C|AVIVA|ADMIRAL|DIRECT LINE|HASTINGS|LV=|\bLV LIFE\b|LIFE (?:INSURANCE|ASSURANCE|COVER)|LEGAL (?:&|AND) GENERAL|\b[A-Z]{1,4}DC\b|\bMBC\b|CHURCHILL|VOXI|LEBARA|LYCA|\bID MOBILE\b|COMMUNITY FIBRE|HYPEROPTIC/, 'bills'],
  [/PETPLAN|PET INSURANCE|HEALTHY PET CLUB|PET HEALTH (CLUB|PLAN)/, 'bills'],
  [/\bCAR ?PARK|\bTOLL\b|DART ?CHARGE|CONGESTION CHARGE|\bULEZ\b|NCP\b/, 'transport'],
  [/NATIONAL TRUST|ENGLISH HERITAGE|\bZOO\b|SAFARI PARK|THEME PARK|MERLIN|LEGOLAND|ALTON TOWERS|SOFT ?PLAY|SENSORY|NATIONAL LOTTERY|\bLOTTO\b|EUROMILLIONS|TRAMPOLINE|\bMUSEUM\b|AQUARIUM/, 'fun'],
  [/MARKS ?& ?SPENCER|\bM ?& ?S\b|FARM SHOP|BUTCHER|BAKERY|GREENGROCER/, 'groceries'],
  [/BOOTS|SUPERDRUG|PHARMACY|VETS?\b|VETERINARY|DENTAL|DENTIST|OPTICIAN|SPECSAVERS|BARBER|HAIRDRESS|SALON|\bNHS\b/, 'health'],
  [/AMAZON|AMZN|EBAY|ARGOS|CHARLOTTE TILBURY|\bBTY\b|BEAUTY|COSMETIC|SEPHORA|LOOKFANTASTIC|CULT BEAUTY|PRIMARK|\bNEXT\b|ASOS|SHEIN|JD SPORTS|IKEA|CURRYS|TK ?MAXX|\bH ?& ?M\b|ZARA|MATALAN|TEMU|VINTED|DUNELM|SPORTS DIRECT|SCREWFIX|B&Q|\bBQ\b|TOOLSTATION|WICKES|THE RANGE|POUNDLAND|SAVERS|PETS AT HOME|\bPETS HOME\b|GARDEN CENT|ROYAL MINT|NEXTLTD|HOBBYCRAFT|THE WORKS|WILKO|WHSMITH|WATERSTONES|SMYTHS|THE ENTERTAINER|LIGHTS4FUN/, 'shopping'],
  [/CINEMA|ODEON|\bVUE\b|CINEWORLD|TICKETMASTER|SEETICKETS|BET365|SKY ?BET|PADDY ?POWER|WILLIAM HILL|LADBROKES|BETFAIR|CORAL|\bSTEAM\b|NINTENDO|\bPUB\b|BOWLING/, 'fun'],
  [/CASH (WITHDRAWAL|MACHINE)|\bATM\b|\bLNK\b|CASHPOINT/, 'cash'],
  [/\bPOT\b|SAVINGS|\bSAVER\b|\bISA\b|PREMIUM BONDS|NS ?& ?I/, 'savings'],
  [/TRANSFER|\bTFR\b|\bFROM A\/?C\b|\bTO A\/?C\b|INTERNAL/, 'transfer'],
];

function defaultState() {
  return {
    version: 1,
    settings: { monthStartDay: 1, income: 0, lastBackup: null, strategy: 'avalanche', planBudget: null, lastCat: 'groceries', defaultAccount: 'main', dismissed: [], est2: true },
    categories: DEFAULT_CATS.map(c => ({ ...c, budget: 0 })),
    accounts: [{ id: 'main', name: 'My current account', type: 'current', low: 100, weekly: 0 }],
    txns: [],
    debts: [],
    rules: [],
    bills: [],
    incomes: [],
    imports: [],
    pots: [],
  };
}
function migrate(s) {
  const d = defaultState();
  const hadEst2 = !!(s.settings && s.settings.est2); // read before the defaults (which have it) are merged in
  s.settings = { ...d.settings, ...(s.settings || {}) };
  s.categories = Array.isArray(s.categories) && s.categories.length ? s.categories : d.categories;
  for (const c of d.categories) if (SYSTEM_CATS.includes(c.id) && !s.categories.find(x => x.id === c.id)) s.categories.push(c);
  s.txns = s.txns || []; s.debts = s.debts || []; s.rules = s.rules || []; s.skips = Array.isArray(s.skips) ? s.skips : []; s.paydays = s.paydays && typeof s.paydays === 'object' ? s.paydays : {};
  s.bills = s.bills || []; s.incomes = s.incomes || []; s.inbox = s.inbox || []; s.imports = s.imports || []; s.pots = s.pots || [];
  const tr = s.categories.find(c => c.id === 'transfer'); if (tr && tr.name === 'Transfers (ignored)') tr.name = 'Moving money';
  if (!Array.isArray(s.accounts) || !s.accounts.length) s.accounts = d.accounts;
  // data saved before interest was estimated this way: leave the balances exactly as they are (payments already recorded get no estimate)
  if (!hadEst2) { for (const db of s.debts || []) { db.log = (db.log || []).filter(l => !(l.kind === 'interest' && l.est)); for (const l of db.log) if (l.kind === 'payment') l.noEst = true; delete db.accruedTo; } s.settings.est2 = true; }
  for (const db of s.debts) { db.log = db.log || []; if (!db.balanceAsOf) db.balanceAsOf = db.log.filter(l => l.kind === 'statement' || l.kind === 'start').map(l => l.date).sort().pop() || db.created || iso(new Date()); }
  // emoji fields go straight onto the page: keep them short and free of markup
  const cleanEmoji = (x, dflt) => { const v = String(x == null ? '' : x).replace(/[<>&"'`\\]/g, '').trim(); return [...v].slice(0, 4).join('') || dflt; };
  for (const list of [s.categories, s.bills, s.incomes, s.pots, s.accounts, s.debts]) for (const o of list || []) if (o && o.emoji != null) o.emoji = cleanEmoji(o.emoji, '•');
  // frequencies from older versions or other apps
  const FREQ_ALIAS = { 'four-weekly': '4weekly', '4-weekly': '4weekly', fourweekly: '4weekly', 'every-4-weeks': '4weekly', '2weekly': 'fortnightly', biweekly: 'fortnightly', annual: 'yearly', annually: 'yearly', month: 'monthly', week: 'weekly', quarter: 'quarterly', 'every-month': 'monthly', 'every-week': 'weekly', fortnight: 'fortnightly', 'every-2-weeks': 'fortnightly', year: 'yearly', 'every-year': 'yearly', '3-monthly': 'quarterly', '4-weeks': '4weekly' };
  const num = v => typeof v === 'number' ? v : Number(String(v == null ? '' : v).replace(/[£,%\s]/g, ''));
  for (const t of s.txns) { if (typeof t.amount !== 'number') t.amount = num(t.amount) || 0; }
  for (const d of s.debts || []) for (const k of ['balance', 'apr', 'minPayment', 'payment', 'startBalance']) if (typeof d[k] === 'string') d[k] = num(d[k]) || 0;
  for (const b of s.bills || []) if (typeof b.amount === 'string') b.amount = num(b.amount) || 0;
  for (const i of s.incomes || []) if (typeof i.amount === 'string') i.amount = num(i.amount) || 0;
  const tIds = new Set(); for (const t of s.txns) { if (!t.id || tIds.has(t.id)) t.id = 'r' + Math.random().toString(36).slice(2, 10) + tIds.size; tIds.add(t.id); }
  for (const a of s.accounts || []) if (a.anchor && typeof a.anchor.amount !== 'number') { const v = num(a.anchor.amount); if (isFinite(v)) a.anchor.amount = v; else delete a.anchor; }
  for (const o of [...s.bills, ...s.incomes]) { if (typeof o.amount !== 'number') o.amount = num(o.amount) || 0; o.freq = String(o.freq || '').trim().toLowerCase().replace(/\s+/g, '-'); const f = FREQ_ALIAS[o.freq] || o.freq; o.freq = ['weekly', 'fortnightly', '4weekly', 'monthly', 'quarterly', 'yearly'].includes(f) ? f : 'monthly'; }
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
  try { if (state && state.debts) recomputeAllEst(); } catch (e) { console.warn(e); }
  if (cryptoKey) return writeEncrypted();
  if (localStorage.getItem(ENC)) return; // locked: never write plain text over encrypted data
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('Could not save — storage is full. Export a backup.'); }
}

const ui = { tab: 'home', from: 'home', offset: 0, filterCat: '', filterAcc: '', search: '', imp: null, sheet: null, allNeeds: false, allCats: false };
const charts = {};

const cat = id => state.categories.find(c => c.id === id) || state.categories.find(c => c.id === 'other');
// money back from a shop takes it off what you spent
const kindOf = t => t.catId === 'refund' && t.amount < 0 ? 'spend' : cat(t.catId).kind;

/* ---------- periods (budget months, optionally starting on payday) ---------- */
// "payday to payday": each month starts on the day your pay really lands (the 28th, or the working day before)
function payDates() {
  const inc = state.settings.payMonth && mainIncome(); if (!inc || inc.freq !== 'monthly' || !inc.start) return null;
  const today = todayISO(), key = [today, inc.id, inc.day, inc.start, inc.workday].join('|');
  if (payDates.k === key) return payDates.v;
  const s0 = parseISO(inc.start), back = new Date(s0.getFullYear(), s0.getMonth() - 40, 1);
  const shadow = { ...inc, day: inc.day || s0.getDate(), start: iso(new Date(back.getFullYear(), back.getMonth(), Math.min(inc.day || s0.getDate(), 28))) };
  const ds = incomeDates(shadow, addDaysISO(today, -1200), addDaysISO(today, 800));
  payDates.k = key; payDates.v = ds.length > 24 ? ds : null; return payDates.v;
}
function periodFor(offset = 0) {
  const pds = payDates();
  if (pds) {
    const today = todayISO(); let i = pds.filter(d => d <= today).length - 1 + offset;
    i = Math.max(0, Math.min(pds.length - 2, i));
    const start = parseISO(pds[i]), end = parseISO(addDaysISO(pds[i + 1], -1));
    const label = `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
    return { start: pds[i], end: iso(end), startD: start, label, short: fmtMonthShort(start.getDate() > 15 ? end : start) };
  }
  const sd = Math.min(28, Math.max(1, state.settings.monthStartDay || 1));
  const now = new Date();
  let m = now.getMonth() + offset;
  if (now.getDate() < sd) m -= 1;
  const start = new Date(now.getFullYear(), m, sd);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, sd - 1);
  const label = sd === 1 ? fmtMonth(start) : `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  return { start: iso(start), end: iso(end), startD: start, label, short: fmtMonthShort(sd === 1 ? start : end) };
}
const txnsIn = (p, scope = 'mine') => state.txns.filter(t => t.date >= p.start && t.date <= p.end && inScope(t, scope));
// shared accounts (e.g. a joint account) aren't "my money": kept out of your totals, budgets and safe-to-spend
const isShared = a => !!a && (a.shared != null ? !!a.shared : a.type === 'joint');
const inScope = (t, scope) => scope === 'all' || (isShared(state.accounts.find(a => a.id === t.account)) ? scope === 'shared' : scope === 'mine');
const sumKind = (tx, kind) => r2(sum(tx.filter(t => kindOf(t) === kind), t => t.amount));
const spendCats = () => state.categories.filter(c => c.kind === 'spend');
const totalBudget = () => r2(sum(spendCats(), c => c.budget));

/* ---------- debts ---------- */
// A card can hold several balances (e.g. 0% deals ending on different dates). d.parts lists them;
// whatever is left of d.balance is at the card's standard rate (d.apr).
const hasParts = d => Array.isArray(d.parts) && d.parts.length > 0;
// Some lenders keep a deal going until the first statement on or after its end date
function promoUntil(d, until) {
  const sd = Number(d.stmtDay); if (!until || !sd) return until || '';
  const u = new Date(until + 'T00:00:00');
  for (let k = 0; k < 2; k++) { const dim = new Date(u.getFullYear(), u.getMonth() + k + 1, 0).getDate(), c = iso(new Date(u.getFullYear(), u.getMonth() + k, Math.min(sd, dim))); if (c >= until) return c; }
  return until;
}
function subsOf(d) {
  const apr = Number(d.apr) || 0;
  if (!hasParts(d)) return [{ id: 'all', bal: Number(d.balance) || 0, promo: Number(d.promoApr) || 0, until: promoUntil(d, d.promoEnd), set: d.promoEnd || '', after: apr }];
  const out = d.parts.map(p => ({ id: p.id, bal: Number(p.balance) || 0, promo: Number(p.rate) || 0, until: promoUntil(d, p.until), set: p.until || '', after: Number(p.after) >= 0 && p.after !== '' && p.after != null ? Number(p.after) : apr }));
  const rest = r2((Number(d.balance) || 0) - sum(out, x => x.bal));
  if (rest > 0.005) out.push({ id: 'rest', bal: rest, promo: apr, until: '', set: '', after: apr, rest: true });
  return out;
}
const subRate = (x, dISO) => x.until && dISO <= x.until ? x.promo : x.after;
// how UK lenders use a payment: highest-rate balance first, then the deal that ends soonest
const payOrder = (subs, dISO) => [...subs].sort((a, b) => subRate(b, dISO) - subRate(a, dISO) || (a.until || '9999').localeCompare(b.until || '9999'));
function payIntoSubs(subs, amount, dISO) { let left = amount; for (const x of payOrder(subs, dISO)) { if (left <= 0) break; const p = Math.min(left, x.bal); x.bal -= p; left -= p; } return amount - left; }
const subsRate = (subs, dISO, fallback) => { const live = subs.filter(x => x.bal > 0.005); return live.length ? Math.max(...live.map(x => subRate(x, dISO))) : fallback; };
// the rate on the most expensive balance still owed (what the next pound you pay saves)
function rateOn(d, dateISO) { const ss = subsOf(d); return hasParts(d) ? subsRate(ss, dateISO, Number(d.apr) || 0) : subRate(ss[0], dateISO); }
const monthlyInterest = d => r2(sum(subsOf(d), x => x.bal * subRate(x, todayISO()) / 100 / 12));
// change a debt's balance, keeping its separate balances in step (a payment comes off them in the lender's order)
// a payment seen in a bank statement: take it off the debt, unless the card's statement already covers it or it's logged
function applyDebtPayment(d, amount, date, batch, key) {
  if (!d || !(amount > 0)) return false;
  if (d.zeroOk && date > d.zeroOk) delete d.zeroOk;
  const lastStmt = [...(d.log || []).filter(l => (l.kind === 'statement' && l.applied !== false) || l.kind === 'start').map(l => l.date), d.balanceAsOf || ''].sort().pop() || todayISO();
  if (date <= lastStmt) return false;
  // the same statement line seen again; or a payment you logged by hand (no line behind it) a few days either side
  const acc = k => String(k || '').split('|')[0];
  if ((d.log || []).some(l => l.kind === 'payment' && key && (l.key === key || l.twin === key))) return false;
  // a line that's the same payment you logged by hand is that payment, not the guess
  { const hand = (d.log || []).find(l => l.kind === 'payment' && !l.twin && !l.key && Math.abs(l.amount - amount) < 0.01 && Math.abs(daysBetween(l.date, date)) <= 5);
    if (hand && key) { hand.twin = key; return false; } }
  if (key && acc(key) !== 'typed') {
    const from = l => String(l.key || '').split('|')[1];
    // near the due date any payment to the card is the one that was due; further out only a similar amount, and only from a statement that reaches the due date
    const reach = (() => { const ds = state.txns.filter(t => t.batch === batch).map(t => t.date); if (ui.imp && ui.imp.rows) for (const r of ui.imp.rows) ds.push(r.date); return ds.sort().pop() || date; })();
    const guesses = (d.log || []).filter(l => l.kind === 'payment' && acc(l.key) === 'typed' && !l.twin);
    const nearestGuess = l => guesses.every(g => g === l || Math.abs(daysBetween(g.date, date)) > Math.abs(daysBetween(l.date, date)));
    const guess = (d.log || []).filter(l => l.kind === 'payment' && acc(l.key) === 'typed' && !l.twin && ((Math.abs(daysBetween(l.date, date)) <= 5 && (reach >= weekdayAfter(l.date) || amount >= 0.9 * l.amount)) || (amount >= 0.4 * l.amount && l.from && date >= l.from && date <= addDaysISO(l.to || l.date, 3) && nearestGuess(l))) && (from(l) === acc(key) || from(l) === 'd' || acc(key) === d.id))
      .sort((x, y) => Math.abs(x.amount - amount) - Math.abs(y.amount - amount))[0];
    // kept, set aside: undoing the statement brings it back
    if (guess) { setDebtBalance(d, r2(rawBal(d) + guess.amount)); guess.kind = 'replaced'; guess.replacedBy = key; }
  }
  const twin = (d.log || []).find(l => l.kind === 'payment' && !l.twin && (!l.key || !key || acc(l.key) !== acc(key)) && Math.abs(l.amount - amount) < 0.01 && Math.abs(daysBetween(l.date, date)) <= 5);
  if (twin) { if (key) twin.twin = key; return false; }
  setDebtBalance(d, r2(rawBal(d) - amount));
  d.log.push({ id: uid(), date, kind: 'payment', amount: r2(amount), balance: d.balance, auto: true, batch, key });
  if (!d.payDay) d.payDay = parseISO(date).getDate();
  return true;
}
// when a debt's balance was last known for sure: its lender's statement, or a balance you typed in
const lastKnownDate = d => [...(d.log || []).filter(l => (l.kind === 'statement' && l.applied !== false) || l.kind === 'start').map(l => l.date), d.balanceAsOf || ''].sort().pop() || '';
// interest that has built up between the payments seen only on bank statements, worked out again from scratch
// each time (so the order statements arrive in, undo, move and replace can't change the answer).
// Not needed when the card's own lines are in the app: its statement says what was charged.
function recomputeEst(d) {
  if (!d || !d.log) return;
  const ls = lastKnownDate(d);
  let back = 0;
  d.log = d.log.filter(l => { if (l.kind === 'interest' && l.est) { if (!ls || l.date > ls) back += Number(l.interest) || 0; return false; } return true; });
  const bal = r2(rawBal(d) - back);
  const cardLines = state.txns.some(t => t.account === d.id && t.source === 'import' && (!ls || t.date > ls)) || d.log.some(l => (l.kind === 'charge' || l.kind === 'interest') && !l.est && (!ls || l.date > ls));
  const pays = d.log.filter(l => l.kind === 'payment' && l.amount > 0 && l.applied !== false && (!ls || l.date > ls)).sort((a, b) => a.date.localeCompare(b.date));
  delete d.accruedTo;
  if (cardLines || !pays.some(l => !l.noEst) || !ls) { if (back) setDebtBalance(d, bal); return; }
  // what was owed when the balance was last known, then day by day through the payments
  let b = r2(bal + sum(pays, l => l.amount)), prev = ls, total = 0;
  const subs = subsOf(d), owed = sum(subs, x => x.bal) || 1;
  for (const l of pays) {
    const days = Math.max(0, daysBetween(prev, l.date));
    // day by day, so a 0% deal ending part-way through only charges from the day after it ends
    let rd = 0; for (let k = 1; k <= days; k++) { const dd = addDaysISO(prev, k); rd += sum(subs, x => x.bal * subRate(x, dd)) / owed; }
    const i = r2(Math.max(0, b) * rd / 100 / 365);
    if (i > 0.004 && !l.noEst) { d.log.push({ id: uid(), date: l.date, kind: 'interest', interest: i, auto: true, batch: l.batch, est: true }); total += i; }
    b = r2(b + (l.noEst ? 0 : i) - l.amount); prev = l.date;
  }
  d.accruedTo = prev;
  setDebtBalance(d, r2(bal + total));
}
const recomputeAllEst = () => state.debts.forEach(recomputeEst);
// how much of a month's interest is still to be added to the balance this month:
// none if this month's statement is already in it; the days still to go if interest is estimated up to a payment; all if it's from last month
function firstMonthShare(d, m0, paid, min, bal) {
  const stmt = [...(d.log || []).filter(l => (l.kind === 'statement' && l.applied !== false) || l.kind === 'start').map(l => l.date)].sort().pop() || '';
  const typed = d.balanceAsOf && d.balanceAsOf > stmt ? d.balanceAsOf : '', ka = d.accruedTo || '';
  const y = +m0.slice(0, 4), mo = +m0.slice(5, 7), sd = Number(d.stmtDay) || (stmt ? +stmt.slice(8, 10) : 0);
  const stmtThisMonth = sd ? `${m0}-${String(Math.min(sd, new Date(y, mo, 0).getDate())).padStart(2, '0')}` : '';
  const known = [stmt, typed, ka].sort().pop();
  const byPayment = () => paid > 0 && paid >= Math.min(min || 0, bal) - 0.5 ? 0 : 1;
  if (!known || known.slice(0, 7) !== m0) return known ? 1 : byPayment();
  // interest estimated up to a payment this month: the days left until this month's statement
  if (ka && ka === known) return stmtThisMonth && stmtThisMonth > ka ? Math.min(1, daysBetween(ka, stmtThisMonth) / 30.4) : 0;
  // this month's statement is already in the balance
  if (stmt === known) return 0;
  // a balance you typed in this month: this month's interest is still to come if its statement is later this month
  return sd ? (stmtThisMonth > typed ? 1 : 0) : byPayment();
}
const rawBal = d => r2((Number(d.balance) || 0) - (Number(d.credit) || 0));
function setDebtBalance(d, newBal) {
  const raw = r2(Number(newBal) || 0);
  if (raw < -0.004) d.credit = r2(-raw); else delete d.credit;
  newBal = r2(Math.max(0, raw));
  if (hasParts(d)) {
    const subs = subsOf(d), cut = r2((Number(d.balance) || 0) - newBal);
    if (cut > 0) payIntoSubs(subs, cut, todayISO());
    for (const p of d.parts) { const x = subs.find(y => y.id === p.id); if (x) p.balance = r2(x.bal); }
    d.parts = d.parts.filter(p => p.balance > 0.005);
    const ps = sum(d.parts, p => p.balance); if (ps > newBal + 0.005) { const f = newBal / ps; d.parts.forEach(p => p.balance = r2(p.balance * f)); }
  }
  d.balance = newBal;
}
// 0% (or low-rate) deals ending within `days`, one entry per balance
function dealsEnding(days) {
  const today = todayISO(), to = addDaysISO(today, days), out = [];
  for (const d of activeDebts()) for (const x of subsOf(d)) if (x.until && x.bal > 0.5 && x.until >= today && x.until <= to && x.after > x.promo) out.push({ d, x });
  return out.sort((a, b) => a.x.until.localeCompare(b.x.until));
}
const dealEndText = (d, x) => `${x.set && x.until !== x.set ? `${fmtDay(x.set)} (it runs to your statement on ${fmtDay(x.until)})` : fmtDay(x.until)}`;
// debts that are really one card entered as several (e.g. "Virgin ••1234 · 0% until Mar")
const debtLast4 = d => d.last4 || (String(d.name || '').match(/(?:••|\*{2,}|·\s?|x{2,}|ending\s+)(\d{4})\b/i) || [])[1] || '';
const splitBase = d => String(d.name || '').split(' · ')[0].trim();
function splitGroups() {
  const g = {};
  for (const d of state.debts) {
    if (!(d.balance > 0) || /loan|finance|mortgage/i.test(d.type || '')) continue;
    const l4 = debtLast4(d), key = l4 ? `${lenderWord(d)}#${l4}` : / · /.test(d.name || '') ? splitBase(d).toLowerCase() : '';
    if (key) (g[key] = g[key] || []).push(d);
  }
  return Object.values(g).filter(x => x.length > 1);
}
function mergeDebts(ids) {
  const ds = ids.map(id => state.debts.find(d => d.id === id)).filter(Boolean); if (ds.length < 2) return null;
  const t = ds[0], parts = [];
  for (const d of ds) {
    if (hasParts(d)) for (const x of subsOf(d)) { if (!x.rest) parts.push({ id: uid(), balance: r2(x.bal), rate: x.promo, until: x.set }); }
    else if (d.promoEnd && Number(d.promoApr) < Number(d.apr)) parts.push({ id: uid(), balance: r2(d.balance), rate: Number(d.promoApr) || 0, until: d.promoEnd });
  }
  const total = r2(sum(ds, d => d.balance)), first = ds.map(d => d.log.find(l => l.kind === 'start')).filter(Boolean).map(l => l.date).sort()[0] || todayISO();
  const others = ds.slice(1).map(d => d.id);
  const log = [{ id: uid(), date: first, kind: 'start', balance: r2(sum(ds, d => d.startBalance || d.balance)) }];
  for (const d of ds) for (const l of d.log) if (l.kind !== 'start') log.push(l.kind === 'statement' ? { ...l, balance: undefined, kind: 'interest' } : { ...l, balance: undefined });
  Object.assign(t, {
    name: splitBase(t), balance: total, parts: parts.filter(p => p.balance > 0.005).sort((a, b) => (a.until || '9999').localeCompare(b.until || '9999')),
    apr: Math.max(...ds.map(d => Number(d.apr) || 0)), minPayment: r2(sum(ds, d => Number(d.minPayment) || 0)),
    payment: ds.some(d => Number(d.payment) > 0) ? r2(sum(ds, plannedPayment)) : null, promoApr: 0, promoEnd: '',
    startBalance: r2(sum(ds, d => d.startBalance || d.balance)), last4: debtLast4(t) || undefined,
    stmtDay: ds.map(d => d.stmtDay).find(Boolean) || null, payDay: ds.map(d => d.payDay).find(Boolean) || null,
    accountId: ds.map(d => d.accountId).find(Boolean) || '', ids: [...new Set(ds.flatMap(d => d.ids || []))], log,
  });
  const swap = v => others.includes(v) ? t.id : v;
  for (const x of state.txns) { x.account = swap(x.account); if (x.toAccount) x.toAccount = swap(x.toAccount); }
  for (const x of [...state.bills, ...state.incomes, ...state.imports, ...state.pots]) { if (x.accountId) x.accountId = swap(x.accountId); if (x.toAccount) x.toAccount = swap(x.toAccount); }
  for (const inc of state.incomes) for (const a of inc.alloc || []) for (const k of ['to', 'accountId']) if (a[k]) a[k] = swap(a[k]);
  state.debts = state.debts.filter(d => !others.includes(d.id));
  return t;
}
const plannedPayment = d => Number(d.payment) || Number(d.minPayment) || 0;
// the account your own payments come from when one isn't chosen: your first own current account
const mainAccount = () => state.accounts.find(a => a.type === 'current' && !isShared(a)) || state.accounts.find(a => ['current', 'cash'].includes(a.type) && !isShared(a)) || state.accounts.find(a => ['current', 'joint', 'cash'].includes(a.type)) || null;
const payAccOf = db => db.accountId || (mainAccount() || {}).id || '';
// the dates a monthly debt payment is due, on its real day (29th–31st go to the month's last day)
function debtDates(db, from, to) {
  if (!db.payDay) return [];
  const f = parseISO(from); return occurrences({ freq: 'monthly', start: iso(new Date(f.getFullYear(), f.getMonth() - 1, Math.min(28, db.payDay))), day: db.payDay }, from, to);
}
// a payment to this debt seen on (or a few days around) a due date
function debtPaidNear(db, d, a) {
  const lo = addDaysISO(d, -7), hi = addDaysISO(d, 7);
  const fromBank = state.txns.some(t => t.amount > 0 && !t.extra && t.date >= lo && t.date <= hi && (t.debtId === db.id || (t.catId === 'debtpay' && !t.debtId && debtTxnMatch(db, t))) && (!a || t.account === a.id));
  if (fromBank) return true;
  // only the card's statement shows it: for a bank account's forecast it's paid only if that account's balance was set after it
  const seen = (db.log || []).filter(l => l.kind === 'payment' && !l.extra && l.date >= lo && l.date <= hi);
  if (!seen.length) return !a && state.txns.some(t => t.amount > 0 && !t.extra && t.date >= lo && t.date <= hi && (t.debtId === db.id || (t.catId === 'debtpay' && !t.debtId && debtTxnMatch(db, t))));
  return !a || !!(a.anchor && seen.some(l => l.date <= a.anchor.date));
}
const LENDER_ALIAS = { NATIONWIDE: ['NBS'], NBS: ['NATIONWIDE'], BARCLAYCARD: ['BARCLAYS', 'BARCLAYCARD'], BARCLAYS: ['BARCLAYCARD'], 'M&S': ['MARKS', 'M AND S', 'M & S', 'MANDS'], MARKS: ['M&S', 'M AND S'], AMEX: ['AMERICAN EXP', 'AMERICAN EXPRESS'], AMERICAN: ['AMEX'], SAINSBURY: ['SAINSBURYS BANK', 'SAINSBURY S BANK'], SAINSBURYS: ['SAINSBURYS BANK'], TESCO: ['TESCO BANK'], JOHN: ['JOHN LEWIS'], VANQUIS: ['VANQUIS BANK'], CAPITAL: ['CAPITAL ONE'] };
const LENDER_NEEDS = { PAYPAL: /\bCREDIT\b|\bPPC\b/, AMAZON: /\bCARD\b|NEWDAY|BARCLAYCARD|CREDIT/, KLARNA: /\bREPAY|INSTALMENT|\bCREDIT\b/, CLEARPAY: /INSTALMENT|REPAY/, ARGOS: /CARD|CREDIT|FINANCE/, VERY: /CREDIT|PAYMENT/, NEXT: /CREDIT|NEXTPAY|ACCOUNT/ };
const lenderHit = (D, w) => !!w && (!LENDER_NEEDS[w] || LENDER_NEEDS[w].test(D)) && (hasWord1(D, w) || hasWord1(D, w + 'S') || (LENDER_ALIAS[w] || []).some(a => hasWord1(D, a)));
const debtTxnMatch = (db, t) => { const D = `${t.desc || ''} ${t.note || ''}`.toUpperCase(), w = lenderWord(db); return (w && lenderHit(D, w)) || hasWord1(D, db.name) || (db.last4 && D.includes(String(db.last4))); };
// payments in your accounts that went to this debt (when two debts share a lender, the amount decides)
function paymentsTo(db) {
  return state.txns.filter(t => t.amount > 0 && !isDebtId(t.account) && (t.debtId === db.id || (t.catId === 'debtpay' && !t.debtId && debtTxnMatch(db, t) && (() => {
    const rivals = activeDebts().filter(o => o.id !== db.id && debtTxnMatch(o, t)); if (!rivals.length) return true;
    const gap = d => Math.min(...[d.minPayment, d.payment].map(Number).filter(v => v > 0).map(v => Math.abs(v - t.amount)), 1e9);
    return rivals.every(o => gap(db) <= gap(o));
  })())));
}
// the least you must pay: the minimum, or for a fixed loan payment, that payment
const minOf = d => Number(d.minPayment) || (/loan|finance|mortgage/i.test(d.type || '') ? Number(d.payment) || 0 : 0);
const activeDebts = () => state.debts.filter(d => (Number(d.balance) || 0) > 0.005);

function simulate(debts, budget, strategy, opts = {}) {
  const ds = debts.filter(d => d.balance > 0.005).map(d => ({ id: d.id, bal: Number(d.balance), min: minOf(d), src: d, subs: subsOf(d).map(x => ({ ...x })), interest: 0, month: null, paid1: 0 }));
  const xRate = (x, dISO) => subsRate(x.subs, dISO, Number(x.src.apr) || 0);
  // among equal rates (e.g. two 0% deals), clear the one whose deal ends first
  const nextEnd = (x, dISO) => x.subs.filter(y => y.bal > 0.005 && y.until && y.until >= dISO).map(y => y.until).sort()[0] || '9999';
  const ahead = dISO => { const d = parseISO(dISO); d.setMonth(d.getMonth() + 6); return iso(d); };
  const rankRate = (x, dISO) => Math.max(xRate(x, dISO), xRate(x, ahead(dISO)));
  const cmp = dISO => strategy === 'snowball' ? (a, b) => a.bal - b.bal : (a, b) => rankRate(b, dISO) - rankRate(a, dISO) || nextEnd(a, dISO).localeCompare(nextEnd(b, dISO)) || a.bal - b.bal;
  const pay = (x, amt, dISO) => { const p = payIntoSubs(x.subs, Math.min(amt, x.bal), dISO); x.bal = sum(x.subs, y => y.bal); return p; };
  if (opts.lump > 0) { let l = opts.lump; for (const x of [...ds].sort(cmp(todayISO()))) { l -= pay(x, l, todayISO()); if (x.bal <= 0.005) { x.bal = 0; x.month = 0; } } }
  // month 1 is this month; "start" is the month before, so monthDate(start, m) is the month a debt clears
  const now0 = new Date(), start = new Date(now0.getFullYear(), now0.getMonth() - 1, 1), m0 = todayISO().slice(0, 7);
  const paidNow = opts.noPaidNow ? {} : Object.fromEntries(ds.map(x => [x.id, paidThisMonth(x.src, m0)]));
  const series = [{ date: new Date(now0.getFullYear(), now0.getMonth(), 1), total: r2(sum(ds, x => x.bal)) }];
  let totalInterest = 0, m = 0, rise = null;
  const MAX = opts.maxMonths || 600;
  const cardish = x => !/loan|finance|mortgage/i.test(x.src.type || '');
  while (ds.some(x => x.bal > 0.005) && m < MAX) {
    m++;
    const date = new Date(start.getFullYear(), start.getMonth() + m, 1);
    const dISO = iso(date);
    for (const x of ds) if (x.bal > 0.005) { const f1 = m === 1 ? firstMonthShare(x.src, m0, paidNow[x.id] || 0, x.min, x.bal) : 1; if (f1 <= 0) { x.lastI = 0; continue; } let i = 0; for (const y of x.subs) { const k = y.bal * subRate(y, dISO) / 100 / 12 * f1; y.bal += k; i += k; } x.bal += i; x.interest += i; totalInterest += i; x.lastI = i; }
    // minimums only: card minimums shrink with the balance (typically interest + 1%, at least £25), loans stay fixed
    if (opts.minsOnly) for (const x of ds) if (x.bal > 0.005 && cardish(x)) x.min = Math.max(Math.min(25, x.bal), x.lastI + (x.bal - x.lastI) * 0.01);
    // a card's minimum can't be less than its interest plus about 1% of the balance, so when a 0% deal ends the lender asks for more
    let need = 0;
    if (!opts.minsOnly) for (const x of ds) if (x.bal > 0.005) { if (cardish(x)) x.min = Math.max(minOf(x.src), x.lastI + (x.bal - x.lastI) * 0.01); need += Math.min(x.min, x.bal); if (m === 1) x.min1 = Math.min(x.min, x.bal); }
    if (!opts.minsOnly && need > budget + 0.5) { if (!rise) rise = { month: m, date, need }; else if (need > rise.need) rise.need = need; }
    // this month: what you've already paid counts towards it
    const done1 = m === 1 ? sum(ds, x => paidNow[x.id] || 0) : 0;
    const needLeft = m === 1 ? sum(ds.filter(x => x.bal > 0.005), x => Math.max(0, Math.min(x.min, x.bal) - (paidNow[x.id] || 0))) : need;
    let avail = opts.minsOnly ? Infinity : m === 1 ? Math.max(budget - done1, needLeft) : Math.max(budget, need); const avail0 = avail;
    for (const x of ds) if (x.bal > 0.005) { const due = m === 1 ? Math.max(0, x.min - (paidNow[x.id] || 0)) : x.min; const p = pay(x, Math.min(due, Math.max(0, avail)), dISO); avail -= p; if (m === 1) x.paid1 += p + (paidNow[x.id] || 0); }
    const order = ds.filter(x => x.bal > 0.005).sort(cmp(dISO));
    if (!opts.minsOnly) for (const x of order) { if (avail <= 0) break; const p = pay(x, avail, dISO); avail -= p; if (m === 1) x.paid1 += p; }
    for (const x of ds) if (x.bal <= 0.005 && x.month === null) { x.bal = 0; x.month = m; }
    series.push({ date, total: r2(sum(ds, x => x.bal)), paid: opts.minsOnly ? undefined : r2(avail0 - Math.max(0, avail)), ...(opts.trackSub ? { sub: r2(((ds.find(x => x.id === opts.trackSub[0]) || { subs: [] }).subs.find(y => y.id === opts.trackSub[1]) || { bal: 0 }).bal) } : {}) });
    // Stop early if it is clearly never going to clear (balance growing after a year)
    if (m > 24 && series[m].total >= series[m - 12].total) { m = MAX; break; }
  }
  const never = m >= MAX;
  if (rise) rise.need = r2(rise.need);
  return { months: m, never, rise, series, totalInterest: r2(totalInterest), per: Object.fromEntries(ds.map(x => [x.id, { month: x.month, interest: r2(x.interest), first: r2(x.paid1), min1: r2(x.min1 || 0) }])), start };
}
const defaultPlanBudget = () => r2(sum(activeDebts(), plannedPayment));
const planBudget = () => state.settings.planBudget != null ? Number(state.settings.planBudget) : defaultPlanBudget();
const plan = (extra = 0) => simulate(activeDebts(), planBudget() + extra, state.settings.strategy);
// the monthly amount that clears everything within `months` (for "what would it take?")
function neededPayment(months) {
  const ad = activeDebts(); if (!ad.length) return 0;
  let lo = Math.max(1, r2(sum(ad, monthlyInterest))), hi = r2(sum(ad, d => d.balance)) + 1;
  for (let i = 0; i < 30 && hi - lo > 1; i++) { const mid = (lo + hi) / 2, sm = simulate(ad, mid, state.settings.strategy); if (!sm.never && sm.months <= months) hi = mid; else lo = mid; }
  return Math.ceil(hi / 5) * 5;
}
const debtsWithoutPayment = () => activeDebts().filter(d => !plannedPayment(d));
// plain-English summary when the plan doesn't clear: what's missing and what it would take
function neverText(budget) {
  const mi = r2(sum(activeDebts(), monthlyInterest)), missing = debtsWithoutPayment(), n3 = neededPayment(36), n5 = neededPayment(60);
  const parts = [];
  if (missing.length) parts.push(`No monthly payment is set for <b>${missing.map(d => esc(d.name)).join(', ')}</b>, so the app thinks nothing is being paid off ${missing.length > 1 ? 'them' : 'it'}. Add what you pay and this will update.`);
  const later = r2(sum(activeDebts(), d => sum(subsOf(d), x => x.bal * x.after / 100 / 12)));
  if (budget > mi + 1 && later > mi + 1) parts.push(`Right now ${money(budget, true)} a month covers the ${money(mi, true)} of interest, but as the 0% deals end the interest goes up to about <b>${money(later, true)} a month</b>. Paying only that much, the total would stop coming down.`);
  else parts.push(`${budget > 0 ? `The plan has ${money(budget, true)} a month going to debts, but interest adds about ${money(mi, true)} a month` : `No payments are set yet, and interest adds about ${money(mi, true)} a month`}, so the total isn't coming down.`);
  parts.push(`Paying about <b>${money(n5, true)} a month</b> would clear it all in 5 years${n3 > n5 ? `, or ${money(n3, true)} a month in 3 years` : ''}.`);
  return parts.join(' ');
}
const monthDate = (start, m) => new Date(start.getFullYear(), start.getMonth() + Math.max(1, m), 1);

/* ---------- categorisation ---------- */
const NOISE = new Set(['FPS', 'BACS', 'TFR', 'GIRO', 'STO', 'CARD', 'PAYMENT', 'TO', 'FROM', 'POS', 'VIS', 'VISA', 'DD', 'SO', 'BGC', 'FPO', 'FPI', 'CPT', 'DEB', 'BP', 'CONTACTLESS', 'PURCHASE', 'ON', 'GB', 'GBR', 'UK', 'LTD', 'LIMITED', 'THE', 'AT', 'DEBIT', 'CREDIT', 'DIRECT', 'FASTER', 'PAYMENTS', 'APPLEPAY', 'APPLE', 'PAY', 'GOOGLE', 'CLEARED', 'REF', 'WWW', 'COM', 'CO', 'SQ', 'SP', 'SUMUP', 'ZETTLE', 'IZETTLE', 'IZ', 'SMP', 'CRV', 'LSP', 'TST']);
function merchantKey(desc) {
  const words = String(desc || '').toUpperCase().replace(/[^A-Z0-9&' ]+/g, ' ').split(/\s+/).filter(w => w.length > 1 && !/\d/.test(w) && !NOISE.has(w));
  return words.slice(0, 2).join(' ');
}
// Friendly names for statement descriptions ("ALDI 54 BOLTON" -> "Aldi")
const MERCHANTS = [[/TESCO BANK/, 'Tesco Bank'], [/TESCO/, 'Tesco'], [/SAINSBURY/, "Sainsbury's"], [/\bASDA\b/, 'Asda'], [/\bALDI\b/, 'Aldi'], [/\bLIDL\b/, 'Lidl'], [/MORRISON/, 'Morrisons'], [/\bCO-?OP\b/, 'Co-op'], [/WAITROSE/, 'Waitrose'], [/ICELAND/, 'Iceland'], [/MARKS ?(&|AND) ?SPENCER|\bM ?& ?S\b/, 'M&S'], [/OCADO/, 'Ocado'], [/FARMFOODS/, 'Farmfoods'], [/HOME BARGAINS/, 'Home Bargains'], [/\bB ?& ?M\b/, 'B&M'],
  [/GREGGS/, 'Greggs'], [/COSTA/, 'Costa'], [/STARBUCKS/, 'Starbucks'], [/MCDONALD/, "McDonald's"], [/\bKFC\b/, 'KFC'], [/NANDO/, "Nando's"], [/DELIVEROO/, 'Deliveroo'], [/JUST ?EAT/, 'Just Eat'], [/UBER ?\*?EATS/, 'Uber Eats'], [/\bUBER\b/, 'Uber'], [/DOMINO/, "Domino's"], [/WETHERSPOON/, 'Wetherspoons'], [/\bPRET\b/, 'Pret'], [/SUBWAY/, 'Subway'], [/BURGER KING/, 'Burger King'],
  [/AMAZON PRIME|PRIME VIDEO/, 'Amazon Prime'], [/AMAZON|AMZN/, 'Amazon'], [/NETFLIX/, 'Netflix'], [/SPOTIFY/, 'Spotify'], [/DISNEY/, 'Disney+'], [/APPLE\.COM|ITUNES/, 'Apple'], [/GOOGLE/, 'Google'], [/PAYPAL/, 'PayPal'], [/AUDIBLE/, 'Audible'], [/NOW ?TV/, 'NOW'], [/PUREGYM/, 'PureGym'],
  [/TRAINLINE/, 'Trainline'], [/\bTFL\b|TRANSPORT FOR LONDON/, 'TfL'], [/\bSHELL\b/, 'Shell'], [/\bBP\b/, 'BP'], [/\bESSO\b/, 'Esso'], [/TEXACO/, 'Texaco'], [/\bDVLA\b/, 'DVLA'], [/HALFORDS/, 'Halfords'],
  [/OCTOPUS/, 'Octopus Energy'], [/BRITISH GAS/, 'British Gas'], [/\bEDF\b/, 'EDF'], [/E\.ON|\bEON\b/, 'E.ON'], [/\bOVO\b/, 'OVO'], [/SCOTTISH ?POWER/, 'ScottishPower'], [/UNITED UTILITIES/, 'United Utilities'], [/THAMES WATER/, 'Thames Water'], [/SEVERN TRENT/, 'Severn Trent'], [/YORKSHIRE WATER/, 'Yorkshire Water'], [/ANGLIAN WATER/, 'Anglian Water'], [/WELSH WATER|DWR CYMRU/, 'Welsh Water'], [/SOUTH WEST WATER/, 'South West Water'], [/NORTHUMBRIAN WATER/, 'Northumbrian Water'],
  [/COUNCIL TAX|\bCOUNCIL\b|^[A-Z]{1,4}DC\b|\bMBC\b/, 'Council tax'], [/\bLV LIFE\b/, 'LV Life insurance'], [/TV LICEN/, 'TV Licence'], [/\bSKY\b/, 'Sky'], [/VIRGIN MEDIA/, 'Virgin Media'], [/\bBT\b/, 'BT'], [/\bEE\b/, 'EE'], [/VODAFONE/, 'Vodafone'], [/\bO2\b/, 'O2'], [/GIFFGAFF/, 'giffgaff'], [/TALKTALK/, 'TalkTalk'], [/PLUSNET/, 'Plusnet'],
  [/AVIVA/, 'Aviva'], [/ADMIRAL/, 'Admiral'], [/DIRECT LINE/, 'Direct Line'], [/HASTINGS/, 'Hastings Direct'], [/CHURCHILL/, 'Churchill'], [/LEGAL (&|AND) GENERAL/, 'Legal & General'],
  [/BOOTS/, 'Boots'], [/SUPERDRUG/, 'Superdrug'], [/SPECSAVERS/, 'Specsavers'], [/ARGOS/, 'Argos'], [/PRIMARK/, 'Primark'], [/\bIKEA\b/, 'IKEA'], [/EBAY/, 'eBay'], [/TK ?MAXX/, 'TK Maxx'], [/SCREWFIX/, 'Screwfix'], [/\bB ?& ?Q\b/, 'B&Q'], [/CURRYS/, 'Currys'], [/SHEIN/, 'Shein'], [/TEMU/, 'Temu'], [/VINTED/, 'Vinted'],
  [/CHILD BENEFIT/, 'Child Benefit'], [/UNIVERSAL CREDIT/, 'Universal Credit'], [/\bHMRC\b/, 'HMRC'], [/\bDWP\b/, 'DWP'], [/BARCLAYCARD/, 'Barclaycard'], [/AMERICAN EXPRESS|\bAMEX\b/, 'Amex'], [/CAPITAL ?ONE/, 'Capital One'], [/KLARNA/, 'Klarna'], [/CLEARPAY/, 'Clearpay'],
  [/INTEREST/, 'Interest'], [/CASH (WITHDRAWAL|MACHINE)|\bATM\b|\bLNK\b|CASHPOINT/, 'Cash withdrawal']];
const PRETTY_NOISE = new Set([...NOISE].filter(w => !['TO', 'FROM'].includes(w)));
const SMALL_WORDS = new Set(['to', 'from', 'and', 'of', 'for', 'the', 'a']);
function prettyDesc(desc) {
  let D = String(desc || '').toUpperCase();
  if (!D.trim()) return '';
  // "(Google Pay)", "(Apple Pay In App)", "(Contactless)" say how you paid, not where
  const bare = D.replace(/\(?\b(GOOGLE|APPLE|SAMSUNG) ?PAY\b( IN APP)?\)?|\(CONTACTLESS\)|\(ONLINE\)/g, ' ').trim();
  if (/[A-Z]{3}/.test(bare)) D = bare;
  for (const [re, n] of MERCHANTS) if (re.test(D)) return n;
  // bank shorthand into plain words: "A/C" isn't a name, CTAX is council tax, BLDG SOC is a building society
  D = D.replace(/\bA\/C\b|\bACC\b|\bACCT\b/g, ' ').replace(/\bC\s?TAX\b/g, 'COUNCIL TAX').replace(/\bBLDG\s+SOC\b|\bBLD\s+SOC\b|\bB\/S\b/g, 'BUILDING SOCIETY').replace(/\b(DC|BC|MBC|CC|DISTRICT COUNCIL|BOROUGH COUNCIL|COUNCIL)\s+(?=COUNCIL TAX)/g, '');
  const words = D.replace(/[^A-Z0-9&' ]+/g, ' ').split(/\s+/).filter(w => w && !(/^\d+$/.test(w) || (w.match(/\d/g) || []).length > 2 || (/\d/.test(w) && !/[A-Z]{2}|^[A-Z]\d$/.test(w))) && !PRETTY_NOISE.has(w));
  const out = words.slice(0, 4).map((w, i) => { const l = w.toLowerCase(); return w.length <= 1 ? w : i && SMALL_WORDS.has(l) ? l : w[0] + l.slice(1); }).join(' ');
  return out || String(desc).trim();
}
const txnTitle = t => t.note || prettyDesc(t.desc) || cat(t.catId).name;

// Does the text contain this word or phrase on its own (so "EE" doesn't match "COFFEE")?
const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWords = (text, match) => !!match && String(match).split('|').some(m => m.trim() && hasWord1(text, m));
const hasWord1 = (text, match) => new RegExp(`(^|[^A-Z0-9])${reEsc(String(match).toUpperCase().trim()).replace(/\s+/g, '\\s+')}(?![A-Z0-9])`).test(String(text || '').toUpperCase());

const isRefundDesc = D => /\bEXPENSES?\b|\bEXPS\b|\bREFUND|REIMBURSE/.test(D);
// the lender's name in a debt's name, e.g. "PayPal Credit" → PAYPAL, "Virgin ••1234" → VIRGIN
const lenderWord = d => { const w = String(d.name || '').toUpperCase().match(/[A-Z][A-Z&]{2,}/g) || []; return w.find(x => !/^(THE|MY|OUR|CAR|CARD|CREDIT|LOAN|LOANS|BANK|BALANCE|UNTIL|JOINT|NEW|OLD|STORE|FINANCE|OVERDRAFT)$/.test(x)) || ''; };
// an outgoing payment to a lender you owe, for about the amount you pay them (so an ordinary PayPal purchase isn't counted)
function debtPaymentMatch(D, amount) {
  if (!(amount > 0)) return null;
  const near = d => [d.minPayment, d.payment, minOf(d)].some(v => Number(v) > 0 && Math.abs(Number(v) - amount) <= Math.max(1, Number(v) * 0.01));
  // the lender's name and about the usual amount; or the debt's whole name or card ending, any amount
  // a supermarket's bank isn't the supermarket: "SAINSBURYS BANK" pays a card, "SAINSBURYS S/MKT" is food
  const shopToo = w => /^(SAINSBURY|SAINSBURYS|TESCO|JOHN|MARKS|M&S|POST)$/.test(w);
  return state.debts.find(d => { const w = lenderWord(d); return w && lenderHit(D, w) && (!shopToo(w) || /BANK|CARD|\bCC\b|CREDIT|LOAN|FINANCE|\bDD\b|DIRECT DEBIT|PAYMENT/.test(D)) && near(d); })
    || state.debts.find(d => (String(d.name || '').trim().length >= 4 && hasWord1(D, d.name) && /PAYMENT|PAYMT|PMT|DD|DIRECT DEBIT|STO|STANDING|CARD|LOAN|REPAY/.test(D)) || (d.last4 && new RegExp(`\\b${d.last4}\\b`).test(D) && !new RegExp(`\\*{2,}\\s*${d.last4}`).test(D))) || null;
}
// the bill a statement line pays: by the "shows on statements as" words, or the bill's own name at about its amount
const BILL_GENERIC = /^(NEXT|LIFE|PLAN|DIRECT|GROUP|PLUS|ONE|BILL|BILLS|PAYMENT|MONTHLY|YEARLY|INSURANCE|COVER|MY|THE|OUR|AND|FOR|HOME|HOUSE|CAR|BIKE|PHONE|MOBILE|WATER|GAS|ELECTRIC|ELECTRICITY|ENERGY|TAX|COUNCIL|RENT|LOAN|CARD|SAVINGS|SAVING|POT|MONEY)$/;
function billForLine(desc, amount, account) {
  if (!(amount > 0)) return null;
  const D = String(desc || '').toUpperCase(), ok = b => !b.accountId || !account || b.accountId === account;
  const byMatch = state.bills.find(b => ok(b) && b.match && hasWords(D, b.match));
  if (byMatch) return byMatch;
  return state.bills.find(b => {
    if (!ok(b) || !(b.amount > 0) || amount < b.amount * 0.5 || amount > b.amount * 2) return false;
    const words = String(b.name || '').toUpperCase().replace(/\([^)]*\)/g, ' ').match(/[A-Z][A-Z&.]{2,}/g) || [];
    const inner = (String(b.name || '').match(/\(([^)]+)\)/) || [])[1];
    return (inner && hasWord1(D, inner)) || words.some(w => !BILL_GENERIC.test(w) && w.length >= 4 && hasWord1(D, w)) || (b.toAccount && /\bJOINT\b/.test(D) && /JOINT/i.test(accountName(b.toAccount)));
  }) || null;
}
function categorise(desc, isIn, accountIsCard, amount) {
  const D = String(desc || '').toUpperCase();
  if (isIn && !accountIsCard && isRefundDesc(D)) return 'refund';
  for (const r of state.rules) if (r.match && hasWords(D, r.match)) { const k = (cat(r.catId) || {}).kind; if (isIn ? k === 'spend' : k === 'income') continue; return r.catId; }
  if (!isIn && !accountIsCard && debtPaymentMatch(D, Math.abs(Number(amount) || 0))) return 'debtpay';
  if (!isIn && !accountIsCard) { const b = billForLine(D, Math.abs(Number(amount) || 0)); if (b) return b.toAccount ? 'transfer' : (b.catId && b.catId !== 'other' ? b.catId : 'bills'); }
  for (const [re, id] of BUILTIN_RULES) if (re.test(D)) {
    if (!isIn && id === 'income') { if (/\b(HMRC|DWP|H ?M ?REVENUE)\b/.test(D)) return 'bills'; continue; }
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
const PARENT = { debts: 'money', budget: 'plan', import: 'spending', rules: 'more' };
function setTab(tab) {
  if (tab === 'more' && ui.tab !== 'more' && !PARENT[ui.tab]) ui.from = ui.tab;
  ui.tab = tab; if (tab !== 'spending') ui.offset = 0; render(); window.scrollTo(0, 0);
}
function goBack() { setTab(ui.tab === 'more' ? ui.from || 'home' : PARENT[ui.tab] || 'home'); }

function render() {
  if (state.bills.some(b => !b.accountId && !b.toAccount)) fillBillAccounts();
  const views = { home: viewHome, spending: viewSpending, plan: viewPlan, money: viewMoney, debts: viewDebts, budget: viewBudget, more: viewMore, import: viewImport, rules: viewRules };
  const titles = { home: 'Finance Tracker', spending: 'Activity', plan: 'Plan', money: 'Money', debts: 'Paying off debts', budget: 'Spending limits', more: 'Settings', import: 'Add statements', rules: 'Category rules' };
  if (!views[ui.tab]) ui.tab = 'home';
  for (const k in charts) delete charts[k];
  $('#view').innerHTML = views[ui.tab]();
  $('#title').textContent = titles[ui.tab];
  const sub = !!PARENT[ui.tab] || ui.tab === 'more';
  $('#backBtn').hidden = !sub;
  $('#subtitle').textContent = ui.tab === 'home' ? periodFor(0).label : '';
  const main = sub ? (ui.tab === 'more' ? '' : PARENT[ui.tab]) : ui.tab;
  $$('.tabs button[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === main));
  $('#menuBtn').classList.toggle('hidden', ui.tab === 'more' || ui.tab === 'rules');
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
function settleTyped(only) {
  for (const a of state.accounts) if (a.anchor && a.anchor.ask && (only ? a.id === only : !(ui.askTyped || []).includes(a.id))) { delete a.anchor.ask; finishTyped(a); save(); }
}
function closeSheet(fromPop) {
  if ($('#sheet').hidden) return;
  if (ui.askSheet) { const id = ui.askSheet; ui.askSheet = null; setTimeout(() => { settleTyped(id); render(); }, 0); }
  $('#sheet').hidden = true; document.body.style.overflow = ''; ui.sheet = null;
  if (!fromPop && history.state && history.state.sheet) history.back();
}
function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }

/* ---------- charts ---------- */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 6 ? 6 : n <= 8 ? 8 : 10) * p;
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
  const title = txnTitle(t);
  const where = t.toAccount ? `${esc(accountName(t.account))} → ${esc(accountName(t.toAccount))}` : `${esc(c.name)}${state.accounts.length > 1 || isDebtId(t.account) ? ` · ${esc(accountName(t.account))}` : ''}`;
  return `<li data-act="edit-txn" data-id="${t.id}"><span class="emoji">${c.emoji}</span><div class="grow"><div class="title">${esc(title)}</div><div class="muted tiny">${where}${k === 'transfer' && !t.toAccount ? ' · not spending' : ''}${t.pot && state.pots.find(p => p.id === t.pot) ? ` · ${esc(state.pots.find(p => p.id === t.pot).emoji || '🫙')} ${esc(state.pots.find(p => p.id === t.pot).name)}` : ''}</div></div><div class="right">${t.toAccount ? `<span class="num">${money(t.amount)}</span>` : amt}</div></li>`;
}

/* ---------- views ---------- */
function viewHome() {
  const p = periodFor(0), tx = txnsIn(p);
  const spent = sumKind(tx, 'spend'), budget = totalBudget();
  let out = '';
  const empty = !state.txns.length && !state.debts.length && !state.bills.length && !state.incomes.length && !state.accounts.some(a => a.anchor);
  if (empty) {
    const nat = needsYou().filter(n => n.act === 'inbox' || n.act === 'native-access');
    const natHTML = nat.length ? `<div class="card"><h2>Needs you</h2><ul class="list needs">${nat.map(n => `<li data-act="${n.act}"><span class="emoji">${n.icon}</span><div class="grow small">${n.html}</div><span class="muted">›</span></li>`).join('')}</ul></div>` : '';
    return natHTML + setupCard(true) + `<div class="card"><h2>Then, day to day</h2><p class="small muted" style="margin:0">Tap the <b>+</b> at the bottom whenever you spend something, or share new statements to the app every week or month.</p></div>`;
  }

  // 1. The one number that matters
  const sts = safeToSpend();
  out += `<div class="card hero-card">`;
  if (sts) {
    const short = sts.safe < 0;
    out += `<div class="muted small">Safe to spend until ${sts.pay.name ? 'payday' : 'your new month'}<span class="tiny"> · ${esc(spendingAccounts().map(a => a.name).join(' + '))} only</span></div>
      <div class="hero-num num ${short ? 'bad' : ''}">${short ? '−' : ''}${money(Math.abs(sts.safe), true)}</div>
      ${short || sts.pay.today ? '' : allowanceHTML(dayAllowance())}
      <div class="small">${short ? `<b class="bad">You're short before ${esc(fmtDay(sts.pay.date))}.</b> Bills and payments due are more than you have.` : `${sts.pay.today ? `<b>Payday today 🎉</b> Waiting for ${esc(sts.pay.name)} to land; until then this is what's free after today's payments.` : `${sts.pay.landing ? `<b>Payday today 🎉</b> Once ${esc(sts.pay.name)} lands, this is what's free until ` : `${sts.days} day${sts.days > 1 ? 's' : ''} to go · `}`}${sts.pay.today ? '' : sts.pay.landing ? `${esc(fmtDay(sts.pay.date))}.` : `${sts.pay.name ? esc(sts.pay.name) + ' due ' : 'new month '}${esc(fmtDay(sts.pay.date))}`}`}</div>
      <div class="row between" style="margin-top:8px"><button class="link small" data-act="safe-why">How is this worked out?</button><button class="btn small" data-act="afford">🤔 Can I afford it?</button></div>`;
  } else {
    out += `<div class="muted small">Safe to spend until payday</div><div class="hero-num muted">£—</div>
      <p class="small" style="margin:4px 0 10px">Tell the app your current account balance and it'll show what you can safely spend after bills.</p>
      <button class="btn primary small" data-act="acc-balance" data-id="${defaultAccountId()}">Set my balance</button>`;
  }
  out += `<div class="divider"></div>`;
  if (budget > 0) {
    // compare spending in the categories you've set limits for with those limits (not your bills against them)
    const limited = spendCats().filter(c => c.budget > 0), lSpent = r2(sum(limited, c => catSpent(c.id, p.start, p.end)));
    const left = r2(budget - lSpent), warn = flexLimits().map(c => ({ c, sp: catSpent(c.id, p.start, p.end) })).filter(x => x.sp >= x.c.budget * 0.9);
    out += `<div class="row between small"><span>Spent <b class="num">${money(lSpent, true)}</b> of your ${money(budget, true)} limits</span><span class="${left < 0 ? 'bad' : 'muted'}">${left < 0 ? `${money(-left, true)} over` : `${money(left, true)} left`}</span></div>${budgetBar(lSpent, budget)}
      ${warn.length ? `<div class="tiny" style="margin-top:4px">${warn.map(x => `<span class="${x.sp > x.c.budget ? 'bad' : ''}">${x.c.emoji} ${esc(x.c.name)} ${x.sp > x.c.budget ? `${money(x.sp - x.c.budget, true)} over` : `${Math.round(x.sp / x.c.budget * 100)}%`}</span>`).join(' · ')}</div>` : ''}`;
  } else {
    out += `<div class="row between small"><span>Spent this month <b class="num">${money(spent, true)}</b></span><button class="link small" data-act="tab" data-tab="budget">Set limits</button></div>`;
  }
  out += `</div>`;

  if (paydayDue()) out += `<div class="card tap" data-act="payday"><div class="row between"><div class="grow"><b>💷 Payday: give every pound a job</b><div class="small muted">Bills, debts and everyday spending sorted before it drifts. About 2 minutes.</div></div><span class="chev">›</span></div></div>`;
  if (reviewDue()) out += `<div class="card tap" data-act="review"><div class="row between"><div class="grow"><b>📊 How last month went</b><div class="small muted">Spending against your limits, interest paid, and what to do with anything left over.</div></div><span class="chev">›</span></div></div>`;
  out += setupCard(false);
  // 2. Things that need you
  const needs = needsYou();
  if (needs.length) {
    const shown = ui.allNeeds ? needs : needs.slice(0, 3);
    out += `<div class="card"><h2>Needs you</h2><ul class="list needs">${shown.map(n => `<li data-act="${n.act}" ${n.id ? `data-id="${esc(n.id)}"` : ''} ${n.tab ? `data-tab="${n.tab}"` : ''}><span class="emoji">${n.icon}</span><div class="grow small">${n.html}</div><span class="chev">›</span></li>`).join('')}</ul>
      ${needs.length > 3 ? `<button class="link small" data-act="all-needs">${ui.allNeeds ? 'Show fewer' : `Show ${needs.length - 3} more`}</button>` : ''}</div>`;
  }

  const ins = insights();
  if (ins.length) out += `<div class="card"><div class="card-head"><h2>How you're doing</h2>${ins.length > 3 ? `<button class="link small" data-act="tab" data-tab="spending">More ›</button>` : ''}</div>${insightsHTML(ins, 3)}</div>`;

  // 3. Accounts at a glance
  const owed = r2(sum(activeDebts(), d => d.balance));
  out += `<div class="acc-strip">${state.accounts.map(a => `<button class="acc-chip" data-act="acc-detail" data-id="${a.id}"><span class="tiny muted">${ACC_EMOJI[a.type] || '🏦'} ${esc(a.name)}</span><b class="num ${balanceOf(a) < 0 ? 'bad' : ''}">${a.anchor ? money(balanceOf(a), true) : '—'}</b></button>`).join('')}
    ${owed ? `<button class="acc-chip" data-act="tab" data-tab="money"><span class="tiny muted">💳 Cards & loans</span><b class="num bad">−${money(owed, true)}</b></button>` : ''}</div>`;

  // 4. Coming up this week
  // Home is about your money: the joint account's payments get one line, not a place in your list
  const all7 = comingUp(7), jointIds = new Set(state.accounts.filter(isShared).map(a => a.id));
  const soon = all7.filter(e => !jointIds.has(e.accId)), jsoon = all7.filter(e => jointIds.has(e.accId));
  const jointLine = jsoon.length ? `<li data-act="tab" data-tab="money"><span class="emoji">👫</span><div class="grow"><div class="title small">Joint account</div><div class="muted tiny">${jsoon.filter(e => e.amount < 0).length} payment${jsoon.filter(e => e.amount < 0).length === 1 ? '' : 's'} out${jsoon.some(e => e.amount > 0) ? `, ${money(sum(jsoon.filter(e => e.amount > 0), e => e.amount), true)} in` : ''} this week · not in your safe to spend</div></div><b class="num">${money(sum(jsoon.filter(e => e.amount < 0), e => -e.amount), true)}</b></li>` : '';
  if (soon.length || jointLine) out += `<div class="card"><div class="card-head"><h2>Next 7 days</h2><button class="link small" data-act="tab" data-tab="plan">Plan ›</button></div><ul class="list">${soon.map(e => `<li data-act="${e.act}" data-id="${e.id}"><span class="emoji">${e.emoji}</span><div class="grow"><div class="title">${esc(e.name)}</div><div class="muted tiny">${esc(dueText(e.date))} · ${esc(e.account)}</div></div><span class="num ${e.amount > 0 ? 'good' : ''}">${e.amount > 0 ? '+' : ''}${money(Math.abs(e.amount))}</span></li>`).join('')}${jointLine}</ul></div>`;

  const big = bigCosts(90).filter(x => x.date > addDaysISO(todayISO(), 7));
  if (big.length) out += `<div class="card"><div class="card-head"><h2>Big things coming up</h2><button class="link small" data-act="tab" data-tab="plan">Year ahead ›</button></div><ul class="list">${big.slice(0, 3).map(bigCostRow).join('')}</ul></div>`;

  // 5. Debts in one line
  const ad = activeDebts();
  if (ad.length) {
    const pl = plan(), mi = r2(sum(ad, monthlyInterest));
    const st = r2(sum(state.debts, d => Math.max(Number(d.startBalance) || 0, Number(d.balance) || 0))), po = r2(sum(state.debts, d => Math.max(0, (Number(d.startBalance) || 0) - (Number(d.balance) || 0))));
    const bar = po > 0.5 && st > 0 ? `<div class="bar" style="margin-top:10px"><span style="width:${Math.min(100, po / st * 100).toFixed(1)}%;background:var(--good)"></span></div><div class="tiny muted">${money(po, true)} paid off so far · ${Math.round(po / st * 100)}%</div>` : '';
    out += `<div class="card tap" data-act="tab" data-tab="debts"><div class="row between"><div><div class="muted small">You owe</div><div class="big-num num">${money(owed, true)}</div></div><div class="right"><div class="muted small">Debt-free</div><div class="big-num">${pl.never ? (debtsWithoutPayment().length ? '<span class="muted">Payments missing</span>' : '<span class="bad">Not at this rate</span>') : fmtMonthYr(monthDate(pl.start, pl.months))}</div></div></div>
      <p class="small" style="margin:8px 0 0">${pl.never ? (debtsWithoutPayment().length ? `Add what you pay each month on ${debtsWithoutPayment().map(d => esc(d.name)).join(', ')} to see your debt-free date. ` : `Interest is about <b class="bad num">${money(mi)}</b> a month. About <b>${money(neededPayment(60), true)} a month</b> would clear it in 5 years. `) : mi > 0 ? `Interest costs you about <b class="bad num">${money(mi)}</b> a month. ` : ''}<span class="link">See your plan ›</span></p>${bar}</div>`;
  }

  // 6. Recent
  const recent = [...state.txns].sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, 5);
  if (recent.length) out += `<div class="card"><div class="card-head"><h2>Recent</h2><button class="link small" data-act="tab" data-tab="spending">See all ›</button></div><ul class="list">${recent.map(txnItem).join('')}</ul></div>`;
  return out;
}

/* ---------- the budgeter: a daily allowance, what a spend does before you add it, and how you're doing ---------- */
// bills, rent, subscriptions and interest are planned for; "everyday" spending is everything else
const FIXED_CATS = new Set(['housing', 'bills', 'subs', 'interest']);
const flexCat = id => { const c = cat(id); return c.kind === 'spend' && !FIXED_CATS.has(c.id); };
const everydayTx = (from, to) => state.txns.filter(t => t.date >= from && t.date <= to && inScope(t, 'mine') && ((t.amount > 0 && flexCat(t.catId) && !t.billId) || (t.amount < 0 && (t.catId === 'refund' || (flexCat(t.catId) && !t.toAccount)))));
const flexLimits = () => spendCats().filter(c => flexCat(c.id) && c.budget > 0);
function ownCover(from, to) {
  const end = to < todayISO() ? to : todayISO();
  const own = state.txns.filter(t => inScope(t, 'mine') && !isDebtId(t.account) && t.source === 'import');
  if (own.filter(t => t.date >= from && t.date <= end).length < 3) return false;
  // every account you spend from (not savings) that has statements around then must be covered on its own
  const spendAcc = id => { const a = state.accounts.find(x => x.id === id); return !a || !['savings', 'investment'].includes(a.type); };
  // an account you've stopped using (nothing in the month and nothing left in it) isn't needed
  const inUse = id => { const a = state.accounts.find(x => x.id === id); if (!a) return true; if (own.some(t => t.account === id && t.date >= from && t.date <= end)) return true; return Math.abs(balanceOf(a)) > 5; };
  const accs = [...new Set(own.filter(t => t.date >= addDaysISO(from, -40) && t.date <= end && spendAcc(t.account)).map(t => t.account))].filter(inUse);
  if (!accs.length) return false;
  const imp = {}; for (const m of state.imports || []) imp[m.id] = m;
  return accs.every(acc => acctCover(acc, own.filter(t => t.account === acc), from, end).ok);
}
// how far one account's statements cover a month: { ok, hole (first missing stretch), reach }
// how much of a typed balance's change nothing explains (unlogged spending, or money nobody accounted for)
function typedLeft(an) {
  if (!an || an.batch) return 0; if (an.left != null) return an.left; if (an.jump == null) return 0;
  const I = sum((an.incs || []).map(k => { const inc = state.incomes.find(x => x.id === String(k).split('|')[0]); return inc ? Number(inc.amount) || 0 : 0; }), v => v);
  return r2(an.jump - I + sum(an.paid || [], x => x.amount));
}
function acctCover(acc, mine, from, end) {
  const imp = {}; for (const m of state.imports || []) imp[m.id] = m;
  const spans = {};
  for (const t of mine) { if (!t.batch) continue; const x = spans[t.batch] || (spans[t.batch] = { a: t.date, b: t.date }); if (t.date < x.a) x.a = t.date; if (t.date > x.b) x.b = t.date; }
  for (const [id, x] of Object.entries(spans)) { const m = imp[id]; if (m && m.from && m.to) { if (m.from < x.a) x.a = m.from; if (m.to > x.b) x.b = m.to; } }
  // lines with no statement record (older data): a run of dates with no gap over about two weeks
  let cur = null, n = 0; for (const d of [...new Set(mine.filter(t => !t.batch).map(t => t.date))].sort()) { if (!cur || daysBetween(cur.b, d) > 16) { cur = { a: d, b: d }; spans[`loose${n++}`] = cur; } else cur.b = d; }
  const list = Object.values(spans).filter(x => x.b >= addDaysISO(from, -40) && x.a <= end).sort((x, y) => x.a.localeCompare(y.a));
  if (!list.length) return { ok: false, hole: { a: from, b: end }, reach: '' };
  // a quiet account (a few bills a month, a card you hardly use) has days with no lines: allow for its usual gap
  const ds = [...new Set(mine.map(t => t.date))].sort(), gaps = ds.slice(1).map((d, k) => daysBetween(ds[k], d)).sort((x, y) => x - y);
  const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0, slack = Math.min(20, Math.max(7, Math.round(usual * 1.5))), between = Math.min(16, Math.max(4, Math.round(usual * 1.5)));
  let reach = null;
  for (const x of list) { if (reach == null) { if (x.a > addDaysISO(from, 7)) return { ok: false, hole: { a: from, b: x.a }, reach: x.b }; reach = x.b; continue; } if (x.a > addDaysISO(reach, between) && x.a <= end) return { ok: false, hole: { a: reach, b: x.a }, reach }; if (x.b > reach) reach = x.b; }
  const a = state.accounts.find(x => x.id === acc), an = a && a.anchor;
  const ok = reach >= addDaysISO(end, -slack) || !!(an && an.date >= addDaysISO(end, -7) && an.date >= reach && Math.abs(typedLeft(an)) <= 25);
  return { ok, hole: ok ? null : { a: reach, b: end }, reach };
}
// cards you spend on whose statements don't yet reach the end of the month (the next statement isn't out yet)
function cardGaps(from, to) {
  const out = [], end = to < todayISO() ? to : todayISO();
  for (const d of state.debts) {
    const lines = state.txns.filter(t => t.account === d.id && t.source === 'import');
    if (!lines.some(t => t.amount > 0 && t.catId !== 'interest' && t.catId !== 'fees' && t.date >= addDaysISO(from, -40) && t.date < from)) continue; // not a card you spend on lately
    const c = acctCover(d.id, lines, from, end);
    if (!c.ok) out.push({ name: d.name, from: c.hole.a, to: c.hole.b, end: c.hole.b >= end });
  }
  return out;
}
const catSpent = (id, from, to) => r2(sum(state.txns.filter(t => t.catId === id && t.date >= from && t.date <= to && inScope(t, 'mine') && !(t.billId && flexCat(id))), t => t.amount));
function dayAllowance() {
  const sts = safeToSpend(); if (!sts) return null;
  const today = todayISO(), p = periodFor(0), days = Math.max(1, sts.days);
  const spentToday = r2(sum(everydayTx(today, today), t => t.amount));
  // safe to spend already has today's bank spending taken off (not card spending): add that back for what the day started with
  let pool = r2(sts.safe + sum(everydayTx(today, today).filter(t => !isDebtId(t.account)), t => t.amount)), capped = false;
  const lim = flexLimits();
  if (lim.length) {
    const limPool = limitsFor(days, true);
    if (limPool < pool) { pool = limPool; capped = true; }
  }
  const per = r2(Math.max(0, pool) / days), left = r2(per - spentToday);
  const tomorrow = days > 1 ? r2(Math.max(0, pool - spentToday) / (days - 1)) : null;
  return { per, left, spentToday, tomorrow, capped, days, pool, sts };
}
function allowanceHTML(al) {
  if (!al) return '';
  const pct = al.per > 0 ? Math.min(100, al.spentToday / al.per * 100) : (al.spentToday > 0 ? 100 : 0);
  const head = al.per <= 0 ? `<b class="bad">Nothing spare today</b>` : al.left >= 0 ? `<b class="num">${money(al.left, true)}</b> left of ${money(al.per, true)}` : `<b class="bad num">${money(-al.left, -al.left >= 10)} over</b> today's ${money(al.per, true)}`;
  const sub = al.left < 0 && al.tomorrow != null ? `Spend nothing more today and you'll have <b>${money(al.tomorrow, true)} a day</b> after.` : al.spentToday > 0 ? `Spent ${money(al.spentToday)} today.` : 'Nothing spent today yet.';
  return `<div class="today-box"><div class="row between small"><span>Today</span><span>${head}</span></div>
    <div class="bar"><span style="width:${pct.toFixed(0)}%;${al.left < 0 ? 'background:var(--bad)' : ''}"></span></div>
    <div class="tiny muted">${sub}${al.capped && al.sts && al.days ? ` ${money(al.per, true)} a day keeps you within your spending limits (up to ${money(Math.max(0, al.sts.safe) / al.days, true)} a day would still be safe).` : al.capped ? ' Kept within your spending limits.' : ''}</div></div>`;
}
// what adding this spend would do, shown before you tap Add
function spendImpact(amount, catId, when) {
  if (!(amount > 0) || !catId) return '';
  const c = cat(catId), out = [], p = periodFor(0);
  if (c.budget > 0 && c.kind === 'spend') {
    const after = r2(c.budget - catSpent(catId, p.start, p.end) - amount);
    out.push(after >= 0 ? `${c.emoji} Leaves <b>${money(after, true)}</b> of your ${money(c.budget, true)} ${esc(c.name)} limit` : `<span class="bad">${c.emoji} Puts ${esc(c.name)} <b>${money(-after, true)} over</b> its limit</span>`);
  }
  if (ui.sheet && ui.sheet.check) { const st = safeToSpend(); if (st) { const after = r2(st.safe - amount); out.push(after >= 0 ? `🛟 You'd still have <b>${money(after, true)}</b> safe to spend until payday` : `<span class="bad">🛟 That's <b>${money(-after, true)} more</b> than you can safely spend before payday</span>`); } }
  if (flexCat(catId) && (!when || when === todayISO())) {
    const al = dayAllowance();
    if (al && al.per > 0) { const l = r2(al.left - amount); out.push(l >= 0 ? `📅 ${money(l, true)} left for today after this` : `<span class="bad">📅 ${money(-l, -l >= 10)} over today's ${money(al.per, true)}</span>${al.tomorrow != null ? ` · then ${money(Math.max(0, r2((al.pool - al.spentToday - amount) / Math.max(1, al.days - 1))), true)} a day` : ''}`); }
  }
  return out.join('<br>');
}
// putting the money on your debts instead: how much interest that saves
function debtInstead(amount) {
  if (!(amount >= 5) || !activeDebts().length) return '';
  const base = plan(), alt = simulate(activeDebts(), planBudget(), state.settings.strategy, { lump: amount });
  if (base.never || alt.never) return '';
  const saved = r2(base.totalInterest - alt.totalInterest), sooner = base.months - alt.months;
  return saved >= 1 ? `💳 Put on your debts instead, it would save about <b>${money(saved, true)}</b> interest${sooner > 0 ? ` and clear them ${sooner} month${sooner > 1 ? 's' : ''} sooner` : ''}.` : '';
}
// "you spent £30 (42%) less on takeaways than at this point last month"
function insights() {
  const out = [], today = todayISO(), p = periodFor(0), prev = periodFor(-1), prev2 = periodFor(-2);
  const upto = state.txns.filter(t => inScope(t, 'mine') && !isDebtId(t.account) && t.date <= today).map(t => t.date).sort().pop() || '';
  const hasNow = !!upto && upto >= p.start;
  const dayN = hasNow ? daysBetween(p.start, upto) : 0, now = hasNow ? upto : p.start;
  const spentIn = (from, to) => everydayTx(from, to);
  // a month only counts for comparing if your own statements cover it from (near) its start
  const ownDates = state.txns.filter(t => inScope(t, 'mine') && !isDebtId(t.account) && t.amount > 0 && kindOf(t) === 'spend').map(t => t.date).sort();
  const anyIn = (per, upTo) => { const to = upTo == null ? per.end : (addDaysISO(per.start, upTo) < per.end ? addDaysISO(per.start, upTo) : per.end); return ownDates.length > 0 && ownCover(per.start, to) && !cardGaps(per.start, to).length; };
  const line = (c, a, b, when) => {
    const d = r2(a - b), pct = b > 0 ? Math.round(Math.abs(d) / b * 100) : null, less = d < 0;
    const amt = `${money(Math.abs(d), true)}${pct != null && pct <= 400 ? ` (${pct}%)` : ''}`;
    return { good: less, score: Math.abs(d), icon: c ? c.emoji : (less ? '🎉' : '👀'),
      text: `${c ? `<b>${esc(c.name)}</b>: ` : '<b>Everyday spending</b>: '}${a < 0.5 ? `nothing ${when === 'so far' ? 'so far' : when}, against ${money(b, true)} ${when === 'so far' ? 'by this point last month' : 'the month before'} 👏` : `${money(a, true)} ${when}, <span class="${less ? 'good' : 'bad'}">${amt} ${less ? 'less' : 'more'}</span> than ${when === 'last month' ? 'the month before' : 'at this point last month'}`}` };
  };
  const cats = spendCats().filter(c => flexCat(c.id));
  const big = (a, b) => Math.max(a, b) >= 15 && Math.abs(a - b) >= 10 && (b === 0 || Math.abs(a - b) / b >= 0.15);
  if (hasNow && anyIn(prev, dayN) && dayN >= 3) {
    const prevTo = addDaysISO(prev.start, dayN) < prev.end ? addDaysISO(prev.start, dayN) : prev.end;
    const a = r2(sum(spentIn(p.start, now), t => t.amount)), b = r2(sum(spentIn(prev.start, prevTo), t => t.amount));
    if (b > 20 && Math.abs(a - b) >= 15) out.push({ ...line(null, a, b, 'so far'), score: 1e6 });
    for (const c of cats) {
      const x = catSpent(c.id, p.start, now), y = catSpent(c.id, prev.start, prevTo);
      if (big(x, y)) out.push(line(c, x, y, 'so far'));
    }
  }
  // early in a new month: how last month went against the one before
  if (daysBetween(p.start, today) <= 6 && anyIn(prev) && anyIn(prev2)) for (const c of cats) {
    const x = catSpent(c.id, prev.start, prev.end), y = catSpent(c.id, prev2.start, prev2.end);
    if (big(x, y)) out.push({ ...line(c, x, y, 'last month'), score: Math.abs(x - y) / 2 });
  }
  // limits close to running out
  for (const c of flexLimits()) {
    const sp = catSpent(c.id, p.start, p.end), left = r2(c.budget - sp), daysLeft = daysBetween(today, p.end) + 1;
    if (left < 0) out.push({ good: false, score: 5e5 - left, icon: c.emoji, text: `<b>${esc(c.name)}</b> is <span class="bad">${money(-left, true)} over</span> its ${money(c.budget, true)} limit with ${daysLeft} day${daysLeft > 1 ? 's' : ''} to go` });
    else if (sp >= c.budget * 0.85 && daysLeft > 3) out.push({ good: false, score: 4e5, icon: c.emoji, text: `<b>${esc(c.name)}</b>: only ${money(left, true)} left for ${daysLeft} days` });
  }
  // days with no everyday spending, among days the app has records for
  const lastData = state.txns.filter(t => inScope(t, 'mine') && !isDebtId(t.account)).map(t => t.date).filter(d => d <= today).sort().pop();
  if (hasNow && lastData && dayN >= 4) {
    let free = 0, streak = 0, counting = true;
    const spent = new Set(spentIn(p.start, today).filter(t => t.amount > 0).map(t => t.date));
    for (let k = 0; k <= daysBetween(p.start, lastData); k++) { const d = addDaysISO(lastData, -k); if (d < p.start) break; if (!spent.has(d)) { free++; if (counting) streak++; } else counting = false; }
    if (free >= 2) out.push({ good: true, score: 3e5, icon: '🌱', text: `<b>${free} no-spend day${free > 1 ? 's' : ''}</b> this month${streak >= 2 ? `, and ${streak} in a row right now` : ''}` });
  }
  out.push(...skipInsight(p));
  return out.sort((a, b) => (b.good - a.good) || b.score - a.score);
}
function skipInsight(p) {
  const sk = (state.skips || []).filter(x => x.date >= p.start);
  return sk.length ? [{ good: true, score: 6e5, icon: '💪', text: `You skipped <b>${sk.length} thing${sk.length > 1 ? 's' : ''}</b> this month and kept <b class="good">${money(sum(sk, x => x.amount), true)}</b>` }] : [];
}
function insightsHTML(list, max) {
  const shown = max ? list.slice(0, max) : list;
  return shown.length ? `<ul class="list insights">${shown.map(x => `<li><span class="emoji">${x.icon}</span><div class="grow small">${x.text}</div></li>`).join('')}</ul>` : '';
}

/* ---------- looking ahead: big costs, saving up for them, the year ahead, the next five years ---------- */
const OFTEN = ['weekly', 'fortnightly', '4weekly', 'monthly'];
// bills you don't pay every month: yearly insurance, car tax, quarterly water…
const lumpyBills = () => myBills().filter(b => !OFTEN.includes(b.freq) && b.amount >= 50);
function bigCosts(days = 90) {
  const today = todayISO(), to = addDaysISO(today, days), out = [];
  for (const b of lumpyBills()) for (const d of occurrences(b, today, to)) out.push({ date: d, name: b.name, emoji: b.emoji || '🧾', amount: b.amount, act: 'bill-form', id: b.id, note: b.renewal && Math.abs(daysBetween(b.renewal, d)) <= 31 ? 'renewal: get quotes before it' : '' });
  for (const b of myBills()) if (b.renewal && b.renewal >= today && b.renewal <= to && !out.some(x => x.id === b.id)) out.push({ date: b.renewal, name: `${b.name} renews`, emoji: '🔔', amount: null, act: 'bill-form', id: b.id, note: 'compare quotes before it does' });
  for (const { d, x } of dealsEnding(days)) out.push({ date: x.until, name: `${d.name}: ${x.promo}% deal ends`, emoji: '⏰', amount: null, act: 'debt-detail', id: d.id, note: `${money(x.bal, true)} goes up to ${x.after}%` });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
const bigCostRow = x => `<li data-act="${x.act}" data-id="${x.id}"><span class="emoji">${x.emoji}</span><div class="grow"><div class="title">${esc(x.name)}</div><div class="tiny muted">${fmtDay(x.date)} · ${dueText(x.date)}${x.note ? ` · ${esc(x.note)}` : ''}</div></div>${x.amount != null ? `<div class="amt">${money(x.amount)}</div>` : ''}</li>`;
// saving up a little each month so yearly bills don't land on a card
function savingUp() {
  const items = lumpyBills().map(b => { const due = nextDue(b); const months = due ? Math.max(1, Math.round(daysBetween(todayISO(), due) / 30.4)) : 12; return { b, due, months, now: r2(b.amount / months), steady: r2(perMonth(b)) }; }).filter(x => x.due);
  const already = state.bills.find(b => b.sinking);
  // the pot over the next year: what's in it now, what goes in each payday, what the bills take out
  let short = null;
  if (already) {
    const pot = acct(already.toAccount), today = todayISO(), end = addDaysISO(today, 365);
    let bal = pot && pot.anchor ? balanceOf(pot) : 0;
    const ev = [...occurrences(already, addDaysISO(today, 1), end).map(d => ({ d, amt: already.amount })),
      ...lumpyBills().flatMap(b => occurrences(b, today, end).filter(d => !billPaidNear(b, d)).map(d => ({ d, amt: -b.amount, b })))].sort((x, y) => x.d.localeCompare(y.d) || x.amt - y.amt);
    for (const e of ev) { bal = r2(bal + e.amt); if (bal < -5 && e.b) { if (!short) short = { by: bal, low: bal, name: e.b.name, date: e.d }; else if (bal < short.low) short.low = bal; } }
  }
  return { items, steady: r2(sum(items, x => x.steady)), already, short };
}
function savingUpHTML() {
  const su = savingUp(); if (!su.items.length) return '';
  return `<div class="card"><h2>🫙 Saving up for yearly bills</h2>
    <p class="small muted" style="margin-top:0">These don't come every month, so they're easy to forget until they land. Putting a bit aside each payday means the money's there when they do.</p>
    <ul class="list">${su.items.sort((a, b) => a.due.localeCompare(b.due)).map(x => `<li data-act="bill-form" data-id="${x.b.id}"><span class="emoji">${esc(x.b.emoji || '🧾')}</span><div class="grow"><div class="title">${esc(x.b.name)}</div><div class="tiny muted">${money(x.b.amount)} due ${fmtDay(x.due)} · ${money(x.now, true)} a month from now would cover it</div></div><div class="amt small">${money(x.steady, true)}/mo</div></li>`).join('')}</ul>
    ${su.already ? (su.already.amount >= su.steady - 1 && !su.short ? `<p class="small good" style="margin-bottom:0">✓ You're moving ${money(su.already.amount, true)} a month to ${esc(accountName(su.already.toAccount))} for these, from each payday. That's enough.</p>`
        : `<p class="small" style="margin-bottom:0">You're moving ${money(su.already.amount, true)} a month to ${esc(accountName(su.already.toAccount))}${su.already.amount < su.steady - 1 ? `, but these bills need about <b>${money(su.steady, true)} a month</b>` : ''}.</p>${su.short ? `<p class="small bad" style="margin:6px 0 0">⚠ The pot would be about <b>${money(-su.short.by, true)} short</b> when ${esc(su.short.name)} is due on ${fmtDay(su.short.date)}. Top it up before then, or move more each payday.</p>` : ''}`)
      : `<p class="small" style="margin-bottom:6px">About <b>${money(su.steady, true)} a month</b> covers them all, year after year.</p><button class="btn primary block" data-act="make-sinking">Put ${money(su.steady, true)} aside each payday</button>`}</div>`;
}
function makeSinking() {
  const su = savingUp(), sav = state.accounts.find(a => a.type === 'savings' && !isShared(a)) || state.accounts.find(a => a.type === 'savings');
  if (!sav) { toast('Add a savings account to put it in first'); accountForm(); setTimeout(() => { const t = $('#aType'); if (t) { t.value = 'savings'; t.dispatchEvent(new Event('change', { bubbles: true })); } const n = $('#aName'); if (n) n.value = 'Bills pot'; }, 50); return; }
  const pay = nextPayday(), from = mainAccount();
  if (!from) return toast('Add your current account first');
  state.bills.push({ id: uid(), name: 'Put aside for yearly bills', emoji: '🫙', amount: su.steady, freq: 'monthly', start: pay.date, accountId: from.id, toAccount: sav.id, catId: 'transfer', match: '', sinking: true, type: 'savings' });
  save(); render(); toast(`Done: ${money(su.steady, true)} to ${sav.name} each payday ✓`);
}
// month by month for the next year: what comes in, what goes out, what's left, and anything big
function yearAhead() {
  const pl = activeDebts().length ? plan() : null, now = new Date(), rows = [];
  const limits = r2(sum(flexLimits(), c => c.budget));
  const p1 = periodFor(-1), p3 = periodFor(-3);
  const avgEveryday = r2(sum(everydayTx(p3.start, p1.end), t => t.amount) / 3);
  const everyday = limits || avgEveryday;
  // months run payday to payday if that's how you count them; the first one starts from the money in your account now
  const pds = payDates(), withBal = spendingAccounts().filter(x => x.anchor), haveNow = withBal.length ? r2(sum(withBal, x => balanceOf(x))) : null;
  for (let i = 0; i < 12; i++) {
    const a = new Date(now.getFullYear(), now.getMonth() + i, 1), b = new Date(now.getFullYear(), now.getMonth() + i + 1, 0);
    const pp = pds ? periodFor(i) : null;
    const from = i === 0 ? todayISO() : pp ? pp.start : iso(a), to = pp ? pp.end : iso(b), notes = [];
    // pay that has already landed today is in your balance, not still to come
    const incDates = inc => incomeDates(inc, from, to).filter(d => !(i === 0 && d <= todayISO() && incomeArrived(inc, d)));
    const income = r2(sum(myIncomes(), inc => incDates(inc).length * inc.amount));
    let bills = 0;
    for (const bl of myBills()) { const n = occurrences(bl, from, to).filter(d => !(i === 0 && billPaidNear(bl, d))).length; bills += n * bl.amount; if (n && !OFTEN.includes(bl.freq) && bl.amount >= 50) notes.push(`${bl.emoji || '🧾'} ${esc(bl.name)} ${money(bl.amount, true)}`); }
    // money put aside for yearly bills isn't counted twice: the bills themselves are already in
    const moves = r2(sum(state.bills.filter(x => (x.toAccount || putAside(x)) && !x.sinking && !sharedAcc(x.accountId)), x => occurrences(x, from, to).filter(d => !(i === 0 && billPaidNear(x, d))).length * x.amount));
    const allocOut = r2(sum(myIncomes(), inc => incDates(inc).length * sum(allocPlan(inc, inc.amount), p => p.amount)));
    let debt = 0;
    if (pl && !pl.never) { const m = i + 1; debt = i === 0 ? r2(sum(activeDebts(), d => Math.max(0, ((pl.per[d.id] || {}).first || 0) - paidThisMonth(d, todayISO().slice(0, 7))))) : m <= pl.months ? ((pl.series[m] && pl.series[m].paid != null) ? pl.series[m].paid : planBudget()) : 0;
      for (const d of activeDebts()) if ((pl.per[d.id] || {}).month === m) notes.push(`✅ ${esc(d.name)} cleared`);
      if (pl.months === m) notes.push('🎉 Debt-free'); }
    for (const { d, x } of dealsEnding(400)) if (x.until >= from && x.until <= to) notes.push(`⏰ ${esc(d.name)} ${x.promo}% deal ends`);
    for (const bl of state.bills) if (bl.renewal && bl.renewal >= from && bl.renewal <= to && !notes.some(n => n.includes(esc(bl.name)))) notes.push(`🔔 ${esc(bl.name)} renews`);
    const part = i === 0 ? Math.max(0, daysBetween(todayISO(), to) + 1) / (pp ? daysBetween(pp.start, pp.end) + 1 : b.getDate()) : 1;
    const ev = r2(everyday * part), start = i === 0 && haveNow != null ? haveNow : 0;
    let left = r2(start + income - bills - moves - allocOut - debt - ev), inc0 = income, out0 = r2(bills + moves + allocOut + debt + ev);
    if (i === 0 && haveNow != null) {
      const n = Math.max(1, daysBetween(todayISO(), to) + 1), evs = withBal.flatMap(x => forecast(x, n, { noSpend: true }).events.filter(e => e.date <= to));
      inc0 = r2(sum(evs.filter(e => e.amount > 0), e => e.amount)); out0 = r2(-sum(evs.filter(e => e.amount < 0), e => e.amount) + ev);
      left = r2(haveNow + inc0 - out0);
    }
    if (i === 0 && haveNow != null) notes.unshift(`💷 Starts from the ${money(haveNow, true)} in your account`);
    const dm = x => { const d = parseISO(x); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
    const label = pp ? (i === 0 ? `Now to ${dm(to)}` : `${dm(pp.start)} – ${dm(pp.end)}`) : fmtMonthYr(a);
    rows.push({ label, income: inc0, out: out0, left, notes, i, pay: !!pp });
  }
  return { rows, everyday, fromLimits: !!limits };
}
function yearAheadHTML() {
  if (!myIncomes().length && !myBills().length) return '';
  const ya = yearAhead();
  return `<div class="card"><h2>📅 The year ahead</h2>
    <p class="tiny muted" style="margin-top:0">${ya.rows[0] && ya.rows[0].pay ? "Each row runs payday to payday. " : ""}Your income, minus bills, money moved, debt payments and about ${money(ya.everyday, true)} a month of everyday spending (${ya.fromLimits ? 'your limits' : 'what you usually spend'}).</p>
    <ul class="list year">${ya.rows.map(r => `<li style="cursor:default"><div class="grow"><div class="row between"><b>${r.label}${r.i === 0 && !r.pay ? ' <span class="tiny muted">(rest of)</span>' : ''}</b><span class="num ${r.left < 0 ? 'bad' : 'good'}">${r.left < 0 ? '−' : '+'}${money(Math.abs(r.left), true)}</span></div>${r.notes.length ? `<div class="tiny">${r.notes.join(' · ')}</div>` : ''}</div></li>`).join('')}</ul>
    ${ya.rows.some(r => r.left < 0) ? (() => { const sh = ya.rows.filter(r => r.left < 0), every = sh.length >= 6 && sh.every(r => r.notes.length || Math.abs(r.left - sh[sh.length - 1].left) < 1 || true); return `<p class="small bad" style="margin-bottom:0">⚠ ${sh.length >= 4 ? `${sh.length} of the next 12 months come up short, starting ${sh[0].label}.${ya.fromLimits ? ' Your limits are more than what\'s left after bills and debts: trim them a little in Budget.' : ' More goes out than comes in.'}` : `${sh.map(r => r.label).join(', ')} could come up short. Saving up a little before then would cover it.`}</p>`; })() : `<p class="small good" style="margin-bottom:0">Every month adds up. 👍</p>`}</div>`;
}
// the next five years: debts falling, then the same money building savings
function fiveYears() {
  const pl = activeDebts().length ? plan() : null, pay = activeDebts().length ? planBudget() : 0;
  const savedNow = r2(sum(state.accounts.filter(a => ['savings', 'investment'].includes(a.type) && !isShared(a) && a.anchor), a => balanceOf(a)));
  const movesPM = r2(movesMonthly() + toSavingsMonthly() - sum(state.bills.filter(b => b.sinking && b.toAccount && !sharedAcc(b.toAccount) && !sharedAcc(b.accountId)), perMonth));
  const everydayPM = sum(flexLimits(), c => c.budget) || r2(sum([1, 2, 3].map(i => periodFor(-i)), pp => sum(everydayTx(pp.start, pp.end), t => t.amount)) / 3);
  const essentials = r2(sum(myBills(), perMonth) + toSharedMonthly() + everydayPM);
  const at = m => { const owe = pl && !pl.never ? (pl.series[Math.min(m, pl.series.length - 1)] || { total: 0 }).total : pl ? null : 0;
    const freed = pl && !pl.never ? Math.max(0, m - pl.months) * pay : 0; const saved = r2(savedNow + movesPM * m + freed); return { owe, saved, net: owe == null ? null : r2(saved - owe) }; };
  return { pl, pay, at, essentials, savedNow, movesPM };
}
function fiveYearsHTML() {
  const f = fiveYears(); if (!f.pl && !f.savedNow && !f.movesPM) return '';
  if (f.pl && f.pl.never) return '';
  const rows = [['Now', 0], ['In 1 year', 12], ['In 3 years', 36], ['In 5 years', 60]].map(([l, m]) => ({ l, ...f.at(m), when: m ? fmtMonthYr(new Date(new Date().getFullYear(), new Date().getMonth() + m, 1)) : '' }));
  const freeDate = f.pl ? monthDate(f.pl.start, f.pl.months) : null, ef = r2(f.essentials * 3);
  const savedThen = f.pl && !f.pl.never ? f.at(f.pl.months).saved : f.savedNow, efMonths = f.pay > 0 && ef > 0 ? Math.ceil(Math.max(0, ef - savedThen) / f.pay) : null;
  return `<div class="card"><h2>🔭 The next five years</h2>
    <table class="data"><tr><th></th><th class="n">You owe</th><th class="n">Saved</th><th class="n">Overall</th></tr>${rows.map(r => `<tr><td>${r.l}${r.when ? `<div class="tiny muted">${r.when}</div>` : ''}</td><td class="n ${r.owe > 0 ? 'bad' : ''}">${money(r.owe || 0, true)}</td><td class="n good">${money(r.saved, true)}</td><td class="n ${r.net < 0 ? 'bad' : 'good'}"><b>${r.net < 0 ? '−' : ''}${money(Math.abs(r.net), true)}</b></td></tr>`).join('')}</table>
    ${freeDate ? `<p class="small" style="margin-bottom:0">Once you're debt-free in <b>${fmtMonth(freeDate)}</b>, keep paying the ${money(f.pay, true)} a month, but to yourself.${ef > 0 && efMonths != null ? ` An emergency fund of about <b>${money(ef, true)}</b> (3 months of bills and everyday spending) ${efMonths > 0 ? `would take about ${monthsText(efMonths)} after that` : `you'd already have saved by then`}.` : ''}</p>` : ''}
    <p class="tiny muted" style="margin-bottom:0">Assumes your plan stays the same and doesn't count interest earned on savings. Update balances now and then to see if you're ahead.</p></div>`;
}

/* ---------- payday: give every pound a job, with a checklist that resets each payday ---------- */
const mainIncome = () => [...(myIncomes().length ? myIncomes() : state.incomes)].sort((a, b) => perMonth(b) - perMonth(a))[0] || null;
const paydayKey = () => { const inc = mainIncome(), t = todayISO(); const d = inc && incomeDates(inc, addDaysISO(t, -45), t).pop(); return d || periodFor(0).start; };
const paydayRec = () => { state.paydays = state.paydays || {}; return state.paydays[paydayKey()] || (state.paydays[paydayKey()] = { checks: {} }); };
// the debt your plan would put extra money on first
function nextDebtTarget() {
  const ad = activeDebts(); if (!ad.length) return null;
  if (state.settings.strategy === 'snowball') return [...ad].sort((a, b) => a.balance - b.balance)[0];
  const six = (() => { const d = new Date(); d.setMonth(d.getMonth() + 6); return iso(d); })();
  return [...ad].sort((a, b) => Math.max(rateOn(b, todayISO()), rateOn(b, six)) - Math.max(rateOn(a, todayISO()), rateOn(a, six)) || a.balance - b.balance)[0];
}
// everyday spending still to fund before payday: what's left of your limits, or what you usually spend
// what your spending limits allow over the next `days` days: what's left this budget month, shared over its days, plus next month's share
function limitsFor(days, uptoYesterday) {
  const lim = flexLimits(); if (!lim.length) return null;
  const p = periodFor(0), today = todayISO(), total = sum(lim, c => c.budget);
  const spent = sum(everydayTx(p.start, uptoYesterday ? addDaysISO(today, -1) : today).filter(t => lim.some(c => c.id === t.catId)), t => t.amount);
  const leftDays = Math.max(1, daysBetween(today, p.end) + 1), inPer = Math.min(days, leftDays), beyond = Math.max(0, days - leftDays);
  const p2 = periodFor(1), len2 = Math.max(28, daysBetween(p2.start, p2.end) + 1);
  return r2(Math.max(0, total - spent) * inPer / leftDays + total * Math.min(beyond, len2) / len2);
}
function everydayNeed(days) {
  const lim = flexLimits();
  if (lim.length) return { amount: limitsFor(days, false), from: 'limits' };
  const p1 = periodFor(-1), p3 = periodFor(-3), perDay = sum(everydayTx(p3.start, p1.end), t => t.amount) / Math.max(1, daysBetween(p3.start, p1.end) + 1);
  return { amount: r2(perDay * days), from: 'usual' };
}
function paydayPlan() {
  const sts = safeToSpend(); if (!sts) return null;
  const ev = everydayNeed(sts.days), spare = r2(sts.safe - ev.amount);
  const groups = { bill: 0, debt: 0, move: 0 };
  for (const e of sts.events) if (e.amount < 0) groups[e.kind === 'debt' ? 'debt' : e.kind === 'move' ? 'move' : 'bill'] += -e.amount;
  return { sts, ev, spare, groups, target: nextDebtTarget() };
}
function paydayDue() {
  const inc = mainIncome(), p = periodFor(0), today = todayISO(), rec = (state.paydays || {})[paydayKey()];
  if (rec && (rec.done || rec.dismissed)) return false;
  const arrived = inc && state.txns.some(t => incomeTxnMatch(inc, t) && t.date >= addDaysISO(today, -6) && t.date <= today);
  const dueNow = inc && incomeDates(inc, addDaysISO(today, -3), today).length > 0;
  return !!(arrived || dueNow || (!inc && daysBetween(p.start, today) <= 3)) && !!safeToSpend();
}
function paydaySheet(prefill) {
  const pp = paydayPlan(); if (!pp) return toast('Set your current account balance first');
  const rec = paydayRec(), { sts, ev, spare, groups, target } = pp;
  const amt = prefill != null ? prefill : rec.extra ? rec.extra.amount : Math.max(0, Math.floor(spare / 5) * 5);
  const debtOpts = activeDebts().map(d => `<option value="${d.id}" ${(rec.extra ? rec.extra.debtId : target && target.id) === d.id ? 'selected' : ''}>${esc(d.name)} (${rateOn(d, todayISO())}%)</option>`).join('');
  const row = (l, v, cls = '') => `<tr><td>${l}</td><td class="n ${cls}">${v}</td></tr>`;
  const checks = paydayChecks();
  openSheet(`<h2>💷 Payday plan</h2>
    <p class="small muted" style="margin-top:0">Every pound gets a job before it can drift away. Until ${esc(fmtDay(sts.pay.date))} (${sts.days} day${sts.days === 1 ? '' : 's'}).</p>
    <table class="data">
      ${row('In your account now', money(sts.have))}
      ${sts.inn ? row('+ Still to come in', '+' + money(sts.inn), 'good') : ''}
      ${groups.bill ? row('− Bills due before then', '−' + money(groups.bill)) : ''}
      ${groups.debt ? row('− Card and loan payments', '−' + money(groups.debt)) : ''}
      ${groups.move ? row('− Money you move (joint, savings)', '−' + money(groups.move)) : ''}
      ${sts.buffer ? row('− Safety buffer', '−' + money(sts.buffer)) : ''}
      ${sts.timing ? row('− Held back for timing', '−' + money(sts.timing)) : ''}
      <tr><td><b>Free until payday</b></td><td class="n"><b>${money(sts.safe)}</b></td></tr>
      ${row(`− Everyday spending (${ev.from === 'limits' ? "what's left of your limits" : 'what you usually spend'})`, '−' + money(ev.amount))}
      <tr><td><b>${spare >= 0 ? 'No job yet' : 'Short by'}</b></td><td class="n"><b class="${spare >= 0 ? 'good' : 'bad'}">${money(Math.abs(spare))}</b></td></tr></table>
    ${spare < 0 ? `<p class="small bad">Your everyday spending would leave you ${money(-spare, true)} short before payday. Lower a limit in Budget, or keep a close eye on “Today”.</p>` : ''}
    ${activeDebts().length ? `<h3>Put some on your debts</h3>
      <div class="field-row"><label class="field"><span>Extra payment (£)</span><input type="text" inputmode="decimal" id="pdAmt" value="${amt ? amt : ''}" placeholder="0" data-change="pd-amt"></label>
      <label class="field"><span>To</span><select id="pdDebt" data-change="pd-amt">${debtOpts}</select></label></div>
      <div id="pdImpact" class="small" style="margin:-4px 0 8px">${debtInstead(amt)}</div>
      <p class="tiny muted" style="margin-top:0">${target ? `Your plan puts extra money on <b>${esc(target.name)}</b> first${state.settings.strategy === 'snowball' ? ' (smallest balance)' : ' (dearest interest)'}.` : ''} Make the payment in your banking app, then tick it below.</p>` : ''}
    <h3>This payday's checklist</h3>
    <ul class="list checklist">${checks.map(c => `<li data-act="pd-check" data-k="${c.k}"><span class="emoji">${c.done ? '✅' : '⬜'}</span><div class="grow small">${c.html}</div></li>`).join('')}</ul>
    <button class="btn primary block" data-act="pd-done">Done for this payday</button>`);
}
function paydayChecks() {
  const rec = paydayRec(), out = [];
  const amt = rec.extra ? rec.extra.amount : 0, d = rec.extra && state.debts.find(x => x.id === rec.extra.debtId);
  if (activeDebts().length) out.push({ k: 'extra', done: !!(rec.extra && rec.extra.paid), html: rec.extra && rec.extra.amount ? `Pay <b>${money(amt)}</b> extra to <b>${esc(d ? d.name : 'your debt')}</b>${rec.extra.paid ? ' · taken off what you owe' : ''}` : 'Pay something extra off a debt (set the amount above)' });
  for (const { t, inc } of pendingAllocs()) out.push({ k: 'alloc:' + t.id, done: false, html: `Move ${allocPlan(inc, -t.amount).map(p => `${money(p.amount)} to ${esc(accountName(p.to))}`).join(' and ')} from ${esc(inc.name)}` });
  const checkedToday = spendingAccounts().every(a => a.checked === todayISO() || (a.anchor && a.anchor.date === todayISO()));
  out.push({ k: 'bal', done: checkedToday || !!rec.checks.bal, html: 'Check your balances match the banking app' });
  out.push({ k: 'limits', done: !!rec.checks.limits, html: 'Look over your spending limits for the month' });
  return out;
}
function paydayCheck(k) {
  const rec = paydayRec();
  if (k === 'extra') {
    const amt = r2(parseMoney(($('#pdAmt') || {}).value || '')), debtId = ($('#pdDebt') || {}).value;
    if (rec.extra && rec.extra.paid) return toast('Already ticked off');
    if (!(amt > 0) || !debtId) return toast('Put the extra amount in first');
    const d = state.debts.find(x => x.id === debtId), from = (d && d.accountId && acct(d.accountId)) || mainAccount();
    if (!d) return;
    // record the payment: it comes off the debt now, and a later statement won't count it again
    state.txns.push({ id: uid(), date: todayISO(), amount: amt, catId: 'debtpay', debtId, note: `Extra payment to ${d.name}`, desc: '', source: 'manual', extra: true, account: from ? from.id : defaultAccountId(), created: Date.now() });
    setDebtBalance(d, rawBal(d) - amt); d.log.push({ id: uid(), date: todayISO(), kind: 'payment', amount: amt, balance: d.balance, extra: true });
    rec.extra = { amount: amt, debtId, paid: true };
    save(); paydaySheet(); toast(`${money(amt, true)} off ${d.name} 🎉`); render(); return;
  }
  if (k.startsWith('alloc:')) { const id = k.slice(6), t = state.txns.find(x => x.id === id); if (t) { t.allocated = true; save(); } paydaySheet(); render(); return; }
  if (k === 'bal') { closeSheet(); balancesSheet(); return; }
  if (k === 'limits') { rec.checks.limits = true; save(); closeSheet(); setTab('budget'); return; }
}

/* ---------- how last month went ---------- */
function monthReview(offset = -1) {
  const pv = periodFor(offset), pv2 = periodFor(offset - 1);
  const cats = spendCats().filter(c => flexCat(c.id)).map(c => ({ c, sp: catSpent(c.id, pv.start, pv.end), was: catSpent(c.id, pv2.start, pv2.end) })).filter(x => x.sp > 0 || x.c.budget > 0);
  const everyday = r2(sum(everydayTx(pv.start, pv.end), t => t.amount)), everydayWas = r2(sum(everydayTx(pv2.start, pv2.end), t => t.amount));
  const limits = r2(sum(flexLimits(), c => c.budget)), limSpent = r2(sum(flexLimits(), c => catSpent(c.id, pv.start, pv.end)));
  const inP = x => x.date >= pv.start && x.date <= pv.end;
  let interest = 0;
  for (const d of state.debts) interest += Math.max(sum(state.txns.filter(t => t.account === d.id && t.catId === 'interest' && inP(t)), t => t.amount), sum((d.log || []).filter(l => l.interest && !l.est && inP(l)), l => l.interest));
  interest += sum(state.txns.filter(t => !isDebtId(t.account) && t.catId === 'interest' && inP(t) && inScope(t, 'mine')), t => t.amount);
  const paidTx = id => sum(state.txns.filter(t => t.amount > 0 && t.debtId === id && !isDebtId(t.account) && inP(t) && inScope(t, 'mine')), t => t.amount);
  const bankKeys = new Set(state.txns.filter(t => t.debtId && t.key && !isDebtId(t.account)).map(t => t.key));
  const paidLog = d => sum((d.log || []).filter(l => l.kind === 'payment' && l.applied !== false && l.amount > 0 && inP(l) && !(l.twin && bankKeys.has(l.twin))), l => l.amount);
  const paidDebts = r2(sum(state.debts, d => Math.max(paidTx(d.id), paidLog(d))) + sum(state.txns.filter(t => t.catId === 'debtpay' && t.amount > 0 && !t.debtId && !isDebtId(t.account) && inP(t) && inScope(t, 'mine')), t => t.amount));
  const skipped = r2(sum((state.skips || []).filter(inP), x => x.amount));
  const own = state.txns.filter(t => inP(t) && inScope(t, 'mine') && !isDebtId(t.account) && t.source === 'import').map(t => t.date).sort();
  const any = own.length >= 5 && ownCover(pv.start, pv.end);
  const own2 = state.txns.filter(t => t.date >= pv2.start && t.date <= pv2.end && inScope(t, 'mine') && !isDebtId(t.account) && t.source === 'import').map(t => t.date).sort();
  const any2 = own2.length >= 5 && ownCover(pv2.start, pv2.end);
  if (!any2) { for (const x of cats) x.was = 0; }
  // refunds come off everyday spending: show them as their own row so the rows add up to the total
  { const rf = t => t.catId === 'refund' && inScope(t, 'mine'); const now = r2(sum(state.txns.filter(t => rf(t) && t.date >= pv.start && t.date <= pv.end), t => t.amount)), was = any2 ? r2(sum(state.txns.filter(t => rf(t) && t.date >= pv2.start && t.date <= pv2.end), t => t.amount)) : 0;
    if (Math.abs(now) > 0.005) cats.push({ c: { id: 'refund', emoji: '↩️', name: 'Refunds', budget: 0 }, sp: now, was }); }
  // debts with no interest recorded this month: estimate it from the rate
  for (const d of activeDebts()) { const seen = state.txns.some(t => t.account === d.id && t.catId === 'interest' && inP(t)) || (d.log || []).some(l => l.interest && !l.est && inP(l)); if (!seen && Number(d.apr) > 0 && !subsOf(d).every(x => !x.after && x.promo === 0)) interest += sum(subsOf(d), x => x.bal * (x.promo != null && x.until && x.until >= pv.end ? x.promo : (x.after != null ? x.after : Number(d.apr))) / 1200); }
  const cardNew = r2(sum(state.txns.filter(t => isDebtId(t.account) && t.amount > 0 && inP(t) && !['interest', 'fees'].includes(t.catId) && !(d => d && /loan/i.test(d.type || ''))(state.debts.find(x => x.id === t.account))), t => t.amount));
  const cardsMissing = cardGaps(pv.start, pv.end);
  return { pv, cats, everyday, everydayWas: any2 ? everydayWas : 0, any2: any2 && !cardsMissing.length, limits, limSpent, interest: r2(interest), paidDebts, skipped, any, under: r2(limits - limSpent), cardNew, oweLess: r2(paidDebts - interest - cardNew), cardsMissing };
}
function reviewDue() {
  const p = periodFor(0), r = monthReview(-1);
  return r.any && daysBetween(p.start, todayISO()) <= 10 && state.settings.reviewSeen !== r.pv.start;
}
function reviewSheet() {
  const r = monthReview(-1);
  if (!r.any) return openSheet(`<h2>📊 How ${esc(r.pv.label)} went</h2><p class="small">Add your statements for all of ${esc(r.pv.label)} first. Until the whole month is in, the totals would look lower than they really were.</p><button class="btn primary block" data-act="go-import">Add statements</button>`);
  const pct = (a, b) => b > 0 ? Math.round(Math.abs(a - b) / b * 100) : null;
  const line = (a, b) => { const d = r2(a - b); if (Math.abs(d) < 5 || !b || r.cardsMissing.length) return ''; return `<span class="${d < 0 ? 'good' : 'bad'}">${d < 0 ? '↓' : '↑'} ${money(Math.abs(d), true)}${pct(a, b) <= 400 ? ` (${pct(a, b)}%)` : ''}</span>`; };
  const target = nextDebtTarget();
  openSheet(`<h2>📊 How ${esc(r.pv.label)} went</h2>
    <div class="row between"><div><div class="muted small">Everyday spending</div><div class="big-num num">${money(r.everyday, true)}</div></div><div class="right small">${r.everydayWas ? `${line(r.everyday, r.everydayWas)}<div class="tiny muted">vs ${money(r.everydayWas, true)} the month before</div>` : ''}</div></div>
    ${r.cardsMissing.length ? `<div class="banner small">⏳ Not complete yet: ${r.cardsMissing.map(c => c.end ? `${esc(c.name)} only goes up to ${fmtDay(c.from)}` : `${esc(c.name)} is missing ${fmtDay(c.from)} to ${fmtDay(c.to)}`).join('; ')}. Add the next card statement when it comes and these totals will go up.</div>` : ''}
    ${r.limits && !r.cardsMissing.length ? `<p class="small" style="margin:8px 0">${r.under >= 0 ? `✅ You stayed <b class="good">${money(r.under, true)} under</b> your limits.` : `⚠️ You went <b class="bad">${money(-r.under, true)} over</b> your limits.`}</p>` : ''}
    <table class="data">${r.cats.sort((a, b) => b.sp - a.sp).map(x => `<tr><td>${x.c.emoji} ${esc(x.c.name)}${x.c.budget ? ` <span class="tiny muted">/ ${money(x.c.budget, true)}</span>` : ''}</td><td class="n ${x.c.budget && x.sp > x.c.budget ? 'bad' : ''}">${money(x.sp, true)}</td><td class="n tiny">${line(x.sp, x.was)}</td></tr>`).join('')}</table>
    ${activeDebts().length || r.paidDebts ? `<h3>Your debts</h3><p class="small" style="margin-top:0">You paid <b>${money(r.paidDebts, true)}</b> to cards and loans${r.interest ? `, and <b class="bad">${money(r.interest, true)}</b> went on interest` : ''}${r.oweLess > 5 ? `, so after interest${r.cardNew > 0.5 ? ` and ${money(r.cardNew, true)} of new card spending` : ''} you owe about <b class="good">${money(r.oweLess, true)} less</b>` : r.oweLess < -5 ? `. With interest${r.cardNew > 0.5 ? ` and ${money(r.cardNew, true)} of new card spending` : ''}, what you owe went <b class="bad">up about ${money(-r.oweLess, true)}</b>` : ''}.</p>` : ''}
    ${r.skipped ? `<p class="small">💪 You skipped <b class="good">${money(r.skipped, true)}</b> of buys.</p>` : ''}
    ${r.under > 10 && target && !r.cardsMissing.length ? `<div class="banner small">💡 The ${money(r.under, true)} you didn't spend could go on <b>${esc(target.name)}</b>. ${debtInstead(r.under)}</div><button class="btn primary block" data-act="review-to-debt" data-a="${Math.round(r.under)}">Put ${money(Math.round(r.under), true)} on ${esc(target.name)}</button>` : ''}
    <button class="btn block" style="margin-top:8px" data-act="review-done">Got it</button>`);
}

// already in a balance you typed (the app took it as gone out)
const inTyped = (accId, key) => { const a = acct(accId); return !!(a && a.anchor && (a.anchor.paid || []).some(x => x.key === key)); };
function comingUp(days) {
  const today = todayISO(), end = addDaysISO(today, days), out = [];
  const typedToday = (id, d) => { const a = acct(id); return !!(a && a.anchor && !a.anchor.batch && a.anchor.date === today && d === today); };
  for (const u of upcomingBills(days)) if (!u.paid && u.date >= today && !inTyped(u.b.accountId, `b|${u.b.id}|${u.date}`) && !typedToday(u.b.accountId, u.date)) out.push({ date: u.date, name: u.b.name, emoji: u.b.emoji || '🧾', amount: -u.b.amount, account: accountName(u.b.accountId), accId: u.b.accountId, act: 'bill-form', id: u.b.id });
  for (const inc of state.incomes) for (const d of incomeDates(inc, today, end)) if (!incomeArrived(inc, d)) out.push({ date: d, name: inc.name, emoji: inc.emoji || '💰', amount: inc.amount, account: accountName(inc.accountId), accId: inc.accountId, act: 'inc-form', id: inc.id });
  for (const db of activeDebts()) if (db.payDay) { for (const d of debtDates(db, today, end).filter(d => !debtPaidNear(db, d) && !inTyped(payAccOf(db), `d|${db.id}|${d}`) && !typedToday(payAccOf(db), d))) out.push({ date: d, name: `${db.name} payment`, emoji: '💳', amount: -Math.min(plannedPayment(db), db.balance), account: accountName(payAccOf(db)) || 'your account', act: 'debt-form', id: db.id }); }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------- getting set up: one checklist on Home that ticks itself off ---------- */
function setupSteps() {
  const skip = state.settings.setupSkip || {};
  const imported = id => state.txns.some(t => t.account === id && t.source === 'import');
  const own = state.accounts.filter(a => !isShared(a)), shared = state.accounts.filter(isShared);
  const noRate = activeDebts().find(d => (!Number(d.apr) && !(d.promoEnd && d.promoEnd >= todayISO())) || !plannedPayment(d)) || state.debts.find(d => !(Number(d.balance) > 0) && !d.closed && !d.zeroOk && !(d.log || []).some(l => Number(l.balance) > 0 || l.kind === 'payment' || l.kind === 'statement'));
  const steps = [
    { k: 'own', title: 'Add your bank statements', why: 'Download them from your banking app or website (PDF or CSV) and pick them all at once: your account, the joint account and any cards. Or share them to this app from the banking app.', done: own.some(a => imported(a.id)), act: 'go-import', btn: 'Add statements' },
    { k: 'joint', title: 'Add the joint account', why: "Its bills and warnings are tracked, but it isn't counted as your money.", done: shared.some(a => imported(a.id)), act: 'go-import', btn: 'Add its statement', skip: "I don't have one" },
    { k: 'cards', title: 'Add credit cards and loans', why: 'A card statement brings in the balance, interest and minimum payment. Loans can be typed in.', done: state.debts.length > 0, act: 'go-import', btn: 'Add a card statement', alt: ['debt-form', 'Type one in'], skip: "I don't have any" },
    { k: 'found', title: 'Check the bills and income it found', why: 'Untick anything that looks wrong. The rest goes into your plan.', done: state.bills.length > 0 && state.incomes.length > 0, act: 'setup-found', btn: 'Check them' },
    { k: 'bal', title: "Check today's balances", why: 'One screen with every account. Make each one match your banking app.', done: !!state.settings.balChecked && state.accounts.every(a => a.anchor), act: 'setup-balances', btn: 'Check balances' },
    { k: 'rates', title: 'Add interest rates and monthly payments', why: !state.debts.length ? 'Once your cards and loans are in.' : noRate ? `${esc(noRate.name)} needs its ${!plannedPayment(noRate) ? 'monthly payment' : 'interest rate (% APR, on the statement)'} so the app can work out when it'll be paid off.` : '', done: state.debts.length > 0 && !noRate, act: 'debt-form', id: noRate ? noRate.id : '', btn: noRate ? `Fill in ${esc(noRate.name)}` : '', skip: state.debts.length ? '' : "I don't have any" },
    { k: 'paper', title: "Add bills that aren't in statements", why: 'e.g. yearly insurance or a council tax bill. Upload the PDF or a photo.', done: state.bills.some(b => b.info), act: 'setup-paper', btn: 'Upload a bill', skip: 'Not now' },
    { k: 'pots', title: 'Set money aside (optional)', why: "e.g. a child's money kept in the joint account, topped up by Child Benefit.", done: (state.pots || []).length > 0, act: 'pot-form', btn: 'Set money aside', skip: 'Not needed' },
  ];
  return steps.map(x => ({ ...x, skipped: !x.done && (!!skip[x.k] || (x.k === 'rates' && !state.debts.length && !!skip.cards)) }));
}
function setupCard(intro) {
  const steps = setupSteps(), done = steps.filter(x => x.done || x.skipped).length;
  if (done === steps.length || state.settings.setupHidden) return '';
  const next = steps.find(x => !x.done && !x.skipped);
  // once you're well under way, keep it to one line so it doesn't push everything else down
  if (!intro && done >= steps.length / 2 && !ui.setupOpen) return `<div class="card setup compact"><div class="row between"><div class="grow small"><b>Next step:</b> ${next.title} <span class="muted">· ${done} of ${steps.length} done</span></div><button class="btn primary small" data-act="${next.act}" data-id="${next.id || ''}">${next.btn}</button></div><button class="link tiny" data-act="setup-open">See all steps</button></div>`;
  return `<div class="card setup"><div class="card-head"><h2>${intro ? "Let's get you set up 👋" : 'Finish setting up'}</h2><span class="muted small">${done} of ${steps.length}</span></div>
    ${intro ? '<p class="small muted" style="margin-top:0">About 10 minutes. Each step ticks itself off. Everything stays on this phone.</p>' : ''}
    <div class="bar"><span style="width:${Math.round(done / steps.length * 100)}%"></span></div>
    <ol class="steps">${steps.map((x, i) => x === next
      ? `<li class="now"><span class="step-n">${i + 1}</span><div class="grow"><b>${x.title}</b><p class="small muted" style="margin:2px 0 8px">${x.why}</p>
          <div class="btn-row"><button class="btn primary small" data-act="${x.act}" data-id="${x.id || ''}">${x.btn}</button>${x.alt ? `<button class="btn small" data-act="${x.alt[0]}">${x.alt[1]}</button>` : ''}</div>
          ${x.skip ? `<button class="link small" data-act="setup-skip" data-k="${x.k}">${x.skip}</button>` : ''}</div></li>`
      : `<li class="${x.done || x.skipped ? 'done' : ''}" data-act="${x.done || x.skipped ? '' : x.act}" data-id="${x.id || ''}"><span class="step-n">${x.done ? '✓' : x.skipped ? '–' : i + 1}</span><div class="grow">${x.title}${x.skipped ? ' <span class="tiny muted">(skipped)</span>' : ''}</div></li>`).join('')}</ol>
    ${intro ? '<button class="link small" data-act="tab" data-tab="money">I\'d rather type things in myself</button>' : '<button class="link small" data-act="setup-hide">Hide this list</button>'}</div>`;
}
function balancesSheet() {
  const list = [...state.accounts.filter(a => !isShared(a)), ...state.accounts.filter(isShared)];
  openSheet(`<h2>Today's balances</h2><p class="small muted" style="margin-top:0">Check each one against your banking app${state.debts.length ? ' (cards are updated from their statements)' : ''}.</p>
    ${list.map(a => `<label class="field"><span>${ACC_EMOJI[a.type] || '🏦'} ${esc(a.name)}${a.anchor ? ` <span class="tiny muted">· from ${a.anchor.date === todayISO() ? 'today' : fmtDay(a.anchor.date)}</span>` : ''}</span><input type="text" inputmode="decimal" data-bal="${a.id}" value="${a.anchor ? balanceOf(a).toFixed(2) : ''}" placeholder="0.00"></label>`).join('')}
    <button class="btn primary block" data-act="save-balances">These are right</button>`);
}
function needsYou() {
  const out = [];
  for (const { t, inc } of pendingAllocs()) {
    const pl = allocPlan(inc, -t.amount);
    out.push({ icon: esc(inc.emoji || '💰'), html: `<b>${esc(inc.name)}</b> arrived (<span class="good">+${money(-t.amount)}</span>). Move ${pl.map(p => `${money(p.amount)} to ${esc(accountName(p.to))}`).join(' and ')}, then tick it off.`, act: 'alloc', id: t.id });
  }
  for (const a of state.accounts) if (forecastable(a) && a.anchor) {
    const f = forecast(a, 45);
    if (f.warn) out.push({ icon: '⚠️', html: `<b>${esc(a.name)}</b> could go down to <b class="bad">${money(f.low.bal, true)}</b> on ${fmtDay(f.low.date)}. See why`, act: 'why-low', id: a.id });
  }
  const missed = missedPayments(), byAcc = {};
  for (const m of missed) (byAcc[m.account] = byAcc[m.account] || []).push(m);
  for (const [accId, ms] of Object.entries(byAcc)) {
    if (ms.length >= 3) out.push({ icon: '📄', html: `<b>${ms.length} payments</b> from ${esc(accountName(accId))} (${ms.slice(0, 3).map(m => esc(m.name)).join(', ')}${ms.length > 3 ? '…' : ''}) haven't shown up yet. Add its latest statement so the app can tick them off.`, act: 'go-import' });
    else for (const m of ms) out.push({ icon: '🤔', html: `<b>${esc(m.name)}</b> (${money(m.amount)}, due ${fmtDay(m.date)}) hasn't shown up yet. Did it go out?`, act: 'missed', id: m.key });
  }
  for (const a of spendingAccounts()) {
    const last = [a.anchor && a.anchor.date, a.checked, ...state.txns.filter(t => t.account === a.id && t.source === 'import').map(t => t.date)].filter(Boolean).sort().pop();
    const age = last ? daysBetween(last, todayISO()) : 0;
    if (age >= 10) out.push({ icon: '🕰️', html: `<b>${esc(a.name)}</b>'s balance was last updated ${age} days ago, so “safe to spend” may be out. Check it against your banking app, or add a statement.`, act: 'setup-balances' });
  }
  if (state.accounts.filter(a => forecastable(a) && !isShared(a)).length > 1) for (const d of activeDebts().filter(d => !d.accountId && d.payDay)) out.push({ icon: '💳', html: `Which account pays <b>${esc(d.name)}</b>? The app is assuming ${esc(accountName(payAccOf(d)))}.`, act: 'debt-form', id: d.id });
  for (const m of missingDebts()) out.push({ icon: '🧾', html: `You pay <b>${money(m.amount)}</b> a month to <b>${esc(m.name)}</b>, but it isn't in your debts. Add it, so your debt-free date and “safe to spend” include it.`, act: 'add-missing-debt', id: m.key });
  for (const d of activeDebts().filter(d => !d.payDay)) out.push({ icon: '📅', html: `Which day of the month is <b>${esc(d.name)}</b> paid? Until it's set, its payment isn't taken off “safe to spend”.`, act: 'debt-form', id: d.id });
  const dbl = doubleImports();
  if (dbl.length) out.push({ icon: '♊', html: `<b>${dbl.length} payment${dbl.length > 1 ? 's' : ''} added twice</b> from overlapping statements${(() => { const t = r2(sum(dbl.filter(x => x.t.amount > 0), x => x.t.amount)); return t ? `, adding ${money(t, true)} of spending` : ''; })()}. Remove the doubles?`, act: 'doubles' });
  const cross = crossDoubles();
  if (cross.length) out.push({ icon: '🔀', html: `<b>${cross.length} payment${cross.length > 1 ? 's are' : ' is'} in two accounts</b>: added by hand to one, and on another account's statement. Tidy up so each counts once.`, act: 'cross' });
  for (const d of activeDebts()) {
    const last = [d.balanceAsOf, ...(d.log || []).map(l => l.date), ...state.txns.filter(t => t.account === d.id).map(t => t.date)].filter(Boolean).sort().pop();
    if (last && daysBetween(last, todayISO()) > 45) out.push({ icon: '🧾', html: `<b>${esc(d.name)}</b>'s balance was last updated ${fmtDay(last)}. Add its latest statement, or type the balance in, so your debt-free date stays right.`, act: 'debt-detail', id: d.id });
  }
  for (const b of renewalsSoon(30)) out.push({ icon: '🔔', html: `<b>${esc(b.name)}</b> renews ${dueText(b.renewal)}. Compare quotes before it does.`, act: 'bill-form', id: b.id });
  const found = detectRecurring().length + detectIncome().length + detectTransfers().length;
  if (found) out.push({ icon: '🔎', html: `Found <b>${found}</b> regular payment${found > 1 ? 's' : ''} in your statements. Add ${found > 1 ? 'them' : 'it'} to your plan?`, act: 'found' });
  for (const a of state.accounts) if (!a.anchor && (forecastable(a) || state.txns.some(t => t.account === a.id))) out.push({ icon: ACC_EMOJI[a.type] || '🏦', html: `What's in <b>${esc(a.name)}</b> right now? Set the balance.`, act: 'acc-balance', id: a.id });
  const other = state.txns.filter(t => t.catId === 'other' && t.amount > 0 && t.date >= addDaysISO(todayISO(), -60)).length;
  if (other >= 3) out.push({ icon: '🏷️', html: `<b>${other}</b> transactions are in “Other”. Sort them so your spending makes sense.`, act: 'fix-other' });
  const dis = new Set(state.settings.dismissed || []);
  for (const b of state.bills) { const r = priceRise(b); if (r && !dis.has(riseKey(b, r))) out.push({ icon: '📈', html: `<b>${esc(b.name)}</b> went up to ${money(r.to)}, from ${money(r.from)} (+${r.pct}%). ${['water', 'council'].includes(billType(b)) ? 'Worth checking why.' : 'Worth shopping around.'}`, act: 'bill-form', id: b.id }); }
  if (state.inbox && state.inbox.length) out.unshift({ icon: '📲', html: `<b>${state.inbox.length}</b> payment${state.inbox.length > 1 ? 's' : ''} from Nationwide's notifications to check and add.`, act: 'inbox' });
  if (NATIVE && !nativeAccess() && !(state.settings.dismissed || []).includes('native-access')) out.unshift({ icon: '🔔', html: `Let Finances read <b>Nationwide's payment notifications</b>, so payments are logged for you.`, act: 'native-access' });
  for (const g of splitGroups()) out.push({ icon: '🧩', html: `<b>${esc(splitBase(g[0]))}</b> is entered as ${g.length} separate debts. Merge them into one card with ${g.length} balances?`, act: 'merge-split', id: g.map(d => d.id).join(',') });
  for (const { d, x } of dealsEnding(45)) out.push({ icon: '⏰', html: `<b>${money(x.bal, true)}</b> at ${x.promo}% on <b>${esc(d.name)}</b> ends ${dealEndText(d, x)}, then ${x.after}%. Clear it or move it before then.`, act: 'debt-detail', id: d.id });
  for (const d of state.debts) if (!(Number(d.balance) > 0) && !d.closed && !d.zeroOk && !(d.log || []).some(l => Number(l.balance) > 0 || l.kind === 'payment' || l.kind === 'statement')) out.push({ icon: '💳', html: `What do you owe on <b>${esc(d.name)}</b>? It's at £0, so it's left out of what you owe and your debt plan.`, act: 'debt-form', id: d.id });
  for (const d of debtsWithoutPayment()) out.push({ icon: '💳', html: `How much do you pay on <b>${esc(d.name)}</b> each month? Without it, the app can't work out when it'll be paid off.`, act: 'debt-form', id: d.id });
  for (const d of activeDebts()) if (!Number(d.apr) && !(d.promoEnd && d.promoEnd >= todayISO())) out.push({ icon: '💳', html: `What's the interest rate (APR) on <b>${esc(d.name)}</b>? It's on the statement.`, act: 'debt-form', id: d.id });
  // a name money went to (or came from) by transfer that the app can't place: you, or someone else?
  const whos = {}; for (const t of state.txns) if (t.askWho && !t.pairedWith && !t.toAccount && !t.movedTo && t.catId !== 'transfer') { const w = whos[t.askWho] || (whos[t.askWho] = { n: 0, out: 0, inn: 0, t }); w.n++; if (t.amount > 0) w.out += t.amount; else w.inn -= t.amount; }
  for (const [k, w] of Object.entries(whos).slice(0, 2)) out.push({ icon: '🧑', html: `Who is <b>${esc((lineTitle(w.t.desc) ? lineTitle(w.t.desc)[0] + lineTitle(w.t.desc).slice(1).toLowerCase() + ' ' : '') + (whoName(w.t.desc) || k))}</b>? ${w.out ? `${money(w.out, true)} went to them` : ''}${w.out && w.inn ? ' and ' : ''}${w.inn ? `${money(w.inn, true)} came from them` : ''} by transfer. Tap to say if it's you or someone else.`, act: 'who', id: k });
  { const inc = mainIncome(); if (inc && inc.freq === 'monthly' && (inc.day || parseISO(inc.start).getDate()) > 3 && !state.settings.payMonth && !state.settings.askedMonthStart && (state.settings.monthStartDay || 1) === 1) out.push({ icon: '📅', html: `Run your month <b>payday to payday</b>? “This month”, your limits and the month review would then match when your pay lands.`, act: 'ask-paymonth' }); }
  const lb = state.settings.lastBackup;
  if (state.txns.length > 15 && (!lb || daysBetween(lb, todayISO()) > 30)) out.push({ icon: '💾', html: `Save a backup. Your data only lives on this phone${lb ? ` (last backup ${fmtDay(lb)})` : ''}.`, act: 'export' });
  return out;
}

// bills and debt payments that were due a few days ago but haven't appeared in a statement or been logged
// payments that were overdue when you typed a new balance: still waiting for your answer, so still counted
function stillMissed(a) {
  const out = [];
  for (const k of (a.anchor && a.anchor.pending) || []) {
    const [kind, id, d] = k.split('|');
    if (kind === 'b') { const b = state.bills.find(x => x.id === id); if (b && b.accountId === a.id && !(b.settled || []).includes(d) && !billPaidNear(b, d)) out.push({ key: k, name: b.name, amount: b.amount, date: d, kind: b.toAccount || b.catId === 'savings' ? 'move' : 'bill', ref: { act: 'bill-form', id } }); }
    else { const db = state.debts.find(x => x.id === id); if (db && db.balance > 0 && !(db.settled || []).includes(d) && !debtPaidNear(db, d)) out.push({ key: k, name: `${db.name} payment`, amount: Math.min(plannedPayment(db), db.balance), date: d, kind: 'debt', ref: { act: 'debt-form', id } }); }
  }
  return out;
}
function recentUnseen(a) {
  const today = todayISO(), out = [], a1 = a.anchor ? (a.anchor.batch ? a.anchor.date : addDaysISO(a.anchor.date, 1)) : addDaysISO(today, -3);
  const from = a1 > addDaysISO(today, -3) ? a1 : addDaysISO(today, -3);
  if (from > today) return out;
  for (const b of state.bills.filter(b => b.accountId === a.id)) for (const d of occurrences(b, from, today)) if (!(b.settled || []).includes(d) && !billPaidNear(b, d)) out.push({ key: `b|${b.id}|${d}`, amount: b.amount });
  for (const db of activeDebts().filter(db => payAccOf(db) === a.id)) for (const d of debtDates(db, from, today)) if (!(db.settled || []).includes(d) && !debtPaidNear(db, d)) out.push({ key: `d|${db.id}|${d}`, amount: Math.min(plannedPayment(db), db.balance) });
  return out;
}
// a balance you type in: work out once which pay it already includes (one jump pays one income, the
// closest match), and which recent bills it doesn't include yet
function typedAnchor(a, bal, keep) {
  const prev = a.anchor, today = todayISO();
  const an = { amount: bal, date: today, at: Date.now() };
  if (!prev) {
    const ins = state.incomes.filter(i => i.accountId === a.id && Number(i.amount) > 0 && incomeDates(i, today, today).includes(today) && !incomeArrived(i, today)).map(i => ({ k: `${i.id}|${today}`, kind: 'in', name: i.name, amount: Number(i.amount), date: today, yes: true }));
    const late = new Date(an.at).getHours() >= 10 && weekdayAfter(today) === today;
    const outs0 = [...state.bills.filter(b => b.accountId === a.id && occurrences(b, today, today).length && !billPaidNear(b, today)).map(b => ({ k: `b|${b.id}|${today}`, kind: 'out', name: b.name, amount: b.amount, date: today, yes: late })),
      ...activeDebts().filter(db => payAccOf(db) === a.id && debtDates(db, today, today).length && !debtPaidNear(db, today)).map(db => ({ k: `d|${db.id}|${today}`, kind: 'out', name: `${db.name} payment`, amount: Math.min(plannedPayment(db), db.balance), date: today, yes: false }))];
    an.incs = ins.map(x => x.k); an.pending = outs0.filter(x => !x.yes).map(x => x.k); an.paid = outs0.filter(x => x.yes).map(x => ({ key: x.k, amount: x.amount, date: x.date }));
    an.first = true;
    if (ins.length || outs0.length) an.ask = [...ins, ...outs0];
    return an;
  }
  const before = balanceOf(a), jump = r2(bal - before);
  an.jump = jump;
  // pay due since the last balance and not seen yet: did this balance already get it?
  const due = [], kept = [];
  for (const inc of state.incomes.filter(i => i.accountId === a.id)) for (const d of incomeDates(inc, prev.date > addDaysISO(today, -62) ? prev.date : addDaysISO(today, -62), today)) {
    if (d < prev.date || d > today) continue;
    const k = `${inc.id}|${d}`;
    if (!prev.batch && Array.isArray(prev.incs) && prev.incs.includes(k)) { kept.push(k); continue; }
    if (prev.batch && d <= prev.date) continue;
    const lo = addDaysISO(d, inc.freq === 'weekly' ? -2 : -6), hi = addDaysISO(d, inc.freq === 'weekly' ? 3 : monthly(inc) ? 7 : 4);
    if (state.txns.some(t => t.date >= lo && t.date <= hi && t.date <= today && incomeTxnMatch(inc, t))) continue;
    if (Number(inc.amount) > 0) due.push({ k, amount: Number(inc.amount), date: d, name: inc.name });
  }
  // bills and card or loan payments due since the last balance and not seen yet, oldest first
  const prevPending = new Set(prev.pending || []), outs = [], seenK = new Set();
  const a1 = prev.batch ? prev.date : addDaysISO(prev.date, 1), from = a1 > addDaysISO(today, -62) ? a1 : addDaysISO(today, -62);
  const addOut = (key, amount, date, name) => { if (!seenK.has(key) && amount > 0) { seenK.add(key); outs.push({ key, amount, date, name }); } };
  for (const x of stillMissed(a)) addOut(x.key, x.amount, x.date, x.name);
  if (from <= today) {
    for (const b of state.bills.filter(b => b.accountId === a.id)) for (const d of occurrences(b, from, today)) if (!(b.settled || []).includes(d) && !billPaidNear(b, d)) addOut(`b|${b.id}|${d}`, b.amount, d, b.name);
    for (const db of activeDebts().filter(db => payAccOf(db) === a.id)) for (const d of debtDates(db, from, today)) if (!(db.settled || []).includes(d) && !debtPaidNear(db, d)) addOut(`d|${db.id}|${d}`, Math.min(plannedPayment(db), db.balance), d, `${db.name} payment`);
  }
  outs.sort((x, y) => x.date.localeCompare(y.date));
  // How much ordinary spending could go unlogged in this many days. Beyond that, a shortfall is as unlikely as money nobody can account for.
  const days = Math.max(1, daysBetween(prev.date, today));
  const hist = everydayTx(addDaysISO(today, -90), addDaysISO(today, -1)).filter(t => t.account === a.id);
  // averaged over the days your lines cover (not the recent days no statement reaches yet)
  const seenDs = state.txns.filter(t => t.account === a.id && t.date >= addDaysISO(today, -90) && t.date < today).map(t => t.date).sort();
  const span = seenDs.length ? Math.max(14, daysBetween(seenDs[0], seenDs[seenDs.length - 1]) + 1) : 90;
  const usual = hist.length ? Math.max(0, sum(hist, t => t.amount)) / span : (seenDs.length ? 0 : 20), allow = Math.max(250, usual * days * 2); // a big shop is ordinary
  // the everyday spending you'd expect in these days that isn't logged yet: a drop that size isn't a sign a payment went out
  const logged = Math.max(0, sum(everydayTx(addDaysISO(prev.date, 1), today).filter(t => t.account === a.id), t => t.amount));
  const E = Math.max(0, r2(usual * days - logged));
  // spending varies a lot: anywhere from none to twice the usual is ordinary, beyond that it gets less and less likely
  const spendCost = S => { const d = S - E; if (S < 0) return 0.1 * E - S; if (d <= 0) return -0.1 * d; if (d <= E) return 0.1 * d; return 0.1 * E + 0.25 * Math.min(d - E, allow) + Math.max(0, d - E - allow); };
  // which of the payments due went out: any combination (a bill can be late while a later one has gone),
  // a payment due before today that hasn't gone is a little unlikely, one due today may simply not have gone yet
  const cap = outs.length > 14 ? outs.length - 14 : 0;
  const pickOuts = I => {
    let best = null; const free = outs.slice(cap), forced = sum(outs.slice(0, cap), x => x.amount);
    for (let m = 0; m < (1 << free.length); m++) {
      if (keep && free.some((x, q) => x.key in keep && keep[x.key] !== !!(m & (1 << q)))) continue;
      let B = forced, miss = 0, n = 0;
      // a Direct Debit or standing order hardly ever fails to go out; a card payment you make yourself can be forgotten
      free.forEach((x, q) => { if (m & (1 << q)) { B += x.amount; n++; } else if (x.date < today) miss += x.key.startsWith('b|') ? 6 + 0.05 * x.amount : 0.1 * x.amount; });
      // a balance the payments explain to the penny (nothing unlogged) is far likelier than ordinary spending landing on exactly that sum
      const r = r2(jump - (I - B)), cost = spendCost(-r) + miss + 0.001 * n - (Math.abs(r) < 0.005 && free.length ? 0.1 * E + 5 : 0);
      if (!best || cost < best.cost - 0.0005) best = { cost, m, r };
    }
    return best || { cost: 0, m: 0, r: jump - I };
  };
  // pay due before today has come in (pay is hardly ever late). Pay due today may not have landed yet:
  // try it in and out together with the bills, since a bill due on payday often goes out the same day.
  const sure = due.filter(x => x.date < today && !(keep && keep[x.k] === false)), maybe = due.filter(x => x.date >= today).sort((p, q) => q.amount - p.amount).slice(0, 4);
  const I0 = sum(sure, x => x.amount);
  let bestSet = null;
  for (let m = 0; m < (1 << maybe.length); m++) {
    if (keep && maybe.some((x, q) => x.k in keep && keep[x.k] !== !!(m & (1 << q)))) continue;
    const inn = maybe.filter((_, q) => m & (1 << q)), I = I0 + sum(inn, x => x.amount), pk = pickOuts(I);
    const cost = pk.cost + sum(maybe.filter((_, q) => !(m & (1 << q))), x => 0.35 * x.amount);
    if (!bestSet || cost < bestSet.cost - 0.0005) bestSet = { cost, inn, pk, I };
  }
  let chosen = [...sure, ...(bestSet ? bestSet.inn : [])], I = bestSet ? bestSet.I : I0, pick = bestSet ? bestSet.pk : pickOuts(I0);
  // a small payment next to a lot of spending that can't be explained anyway: count it in (the safer mistake)
  for (const x of maybe) if (!chosen.includes(x) && pick.r < -allow && x.amount <= 0.25 * -pick.r) { chosen.push(x); I += x.amount; pick = pickOuts(I); }
  // what was guessed about everything due since the last balance, so you can be asked to check
  an.ask = [...maybe.map(x => ({ k: x.k, kind: 'in', name: x.name, amount: x.amount, date: x.date, yes: chosen.includes(x) })),
    ...outs.map((x, q) => ({ k: x.key, kind: 'out', name: x.name || 'Payment', amount: x.amount, date: x.date, yes: q < cap || !!(pick.m & (1 << (q - cap))) }))];
  an.from = prev.date; an.left = r2(pick.r);
  if (keep && Object.keys(keep).length) an.userAns = { ...keep };
  an.base = { ...prev }; delete an.base.base;
  an.incs = [...kept, ...chosen.map(x => x.k)];
  an.pending = [...outs.slice(cap).filter((_, q) => !(pick.m & (1 << q))).map(x => x.key)];
  an.paid = outs.filter(x => !an.pending.includes(x.key)).map(x => ({ key: x.key, amount: x.amount, date: x.date }));
  void prevPending;
  return an;
}
// a card or loan payment the new balance shows went out: take it off what you owe too
function finishTyped(a) {
  const an = a.anchor; if (!an || !an.paid) return;
  for (const x of an.paid) {
    if (!x.key.startsWith('d|')) continue; const db = state.debts.find(d => d.id === x.key.split('|')[1]); if (!db) continue;
    const key = `typed|${a.id}|${x.key}`;
    if (applyDebtPayment(db, x.amount, x.date, 'typed', key) !== false) { const l = (db.log || []).find(l => l.key === key); if (l) { l.at = an.at; if (an.from) l.from = an.from; l.to = an.date; } }
  }
}
function setTyped(a, bal) {
  // a balance typed again the same day that's higher than the first allows (a mistake put right): start again from the one before, taking back what the first one guessed
  const prev = a.anchor; let keep = null;
  if (prev && !prev.batch && prev.date === todayISO() && prev.base && prev.at && (bal > balanceOf(a) + 0.005 || Math.abs(Number(prev.left) || 0) > 250)) {
    unapplyDebtLines(l => String(l.key || '').startsWith(`typed|${a.id}|`) && l.at === prev.at);
    keep = prev.userAns || null; a.anchor = prev.base;
  }
  // a first balance ever, typed again the same day a long way off (15000 for 1500): start again as if it were the first
  else if (prev && prev.first && !prev.batch && prev.date === todayISO() && Math.abs(bal - prev.amount) > 250 && Math.max(Math.abs(bal), Math.abs(prev.amount)) >= 8 * Math.max(1, Math.min(Math.abs(bal), Math.abs(prev.amount)))) {
    unapplyDebtLines(l => String(l.key || '').startsWith(`typed|${a.id}|`) && l.at === prev.at);
    delete a.anchor;
  }
  a.anchor = typedAnchor(a, bal, keep);
  if (a.anchor.ask && a.anchor.ask.length) (ui.askTyped = ui.askTyped || []).push(a.id); else finishTyped(a);
}
// "Has your pay come in? Has the mortgage gone out?": check the guess for everything due since the last balance
function askTypedSheet() {
  const id = (ui.askTyped || []).shift(), a = id && acct(id); if (!a || !a.anchor || !a.anchor.ask) return;
  openSheet(`<h2>Quick check: ${esc(a.name)}</h2><p class="small" style="margin-top:0">So your numbers are right, tick what's already in the ${money(a.anchor.amount, true)} you typed.</p>
    ${a.anchor.ask.map((x, i) => `<label class="check"><input type="checkbox" class="askT" data-i="${i}" ${x.yes ? 'checked' : ''}><span>${x.kind === 'in' ? `<b class="good">+${money(x.amount, true)}</b> ${esc(x.name)} has come in` : `<b>${money(x.amount, true)}</b> ${esc(x.name)} has gone out`}<br><span class="small muted">Due ${fmtDay(x.date)}</span></span></label>`).join('')}
    <button class="btn primary block" data-act="ask-typed" data-id="${esc(a.id)}">That's right</button>`);
  ui.askSheet = a.id;
}
const pendingFor = (a, bal, left) => {
  const keys = missedPayments().filter(m => m.account === a.id).map(m => m.key), recent = recentUnseen(a);
  const jump = left != null ? left : bal == null || !a.anchor ? null : r2(bal - balanceOf(a)), tot = sum(recent, x => x.amount);
  if (recent.length && !(jump != null && jump <= -0.6 * tot)) keys.push(...recent.map(x => x.key));
  return [...new Set(keys)];
};
function missedPayments() {
  const today = todayISO(), out = [], to = addDaysISO(today, -4);
  for (const a of state.accounts.filter(a => forecastable(a) && a.anchor)) {
    const a1 = a.anchor.batch ? a.anchor.date : addDaysISO(a.anchor.date, 1), from = a1 > addDaysISO(today, -31) ? a1 : addDaysISO(today, -31);
    for (const x of stillMissed(a)) if (x.date <= to) out.push({ key: x.key, name: x.name, amount: x.amount, date: x.date, account: a.id });
    if (from > to) continue;
    for (const b of state.bills.filter(b => b.accountId === a.id)) for (const d of occurrences(b, from, to))
      if (!(b.settled || []).includes(d) && !billPaidNear(b, d)) out.push({ key: `b|${b.id}|${d}`, name: b.name, amount: b.amount, date: d, account: a.id });
    for (const db of activeDebts().filter(db => payAccOf(db) === a.id)) for (const d of debtDates(db, from, to))
      if (!(db.settled || []).includes(d) && !debtPaidNear(db, d)) out.push({ key: `d|${db.id}|${d}`, name: `${db.name} payment`, amount: Math.min(plannedPayment(db), db.balance), date: d, account: a.id });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
// a hand-added payment in one account that a statement for another account also shows
function crossDoubles() {
  const out = [], own = new Set(state.accounts.filter(a => !isDebtId(a.id)).map(a => a.id)), used = new Set();
  const imported = state.txns.filter(t => t.source === 'import' && own.has(t.account));
  for (const t of state.txns) {
    if (t.source !== 'manual' || !own.has(t.account) || t.toAccount || t.seenOn || !t.note) continue;
    const m = imported.find(x => !used.has(x.id) && x.account !== t.account && Math.abs(x.amount - t.amount) < 0.005 && Math.abs(daysBetween(x.date, t.date)) <= 4 && sameish(t, x.desc));
    if (!m) continue;
    // the hand-added one's own account has a statement covering that date and no such line: it's in the wrong place
    const ownCovers = state.txns.some(x => x.source === 'import' && x.account === t.account && x.date >= addDaysISO(t.date, 2)) && state.txns.some(x => x.source === 'import' && x.account === t.account && x.date <= addDaysISO(t.date, -2));
    const ownHas = state.txns.some(x => x.source === 'import' && x.account === t.account && Math.abs(x.amount - t.amount) < 0.005 && Math.abs(daysBetween(x.date, t.date)) <= 4);
    if (ownCovers && !ownHas) { used.add(m.id); out.push({ t, m }); }
  }
  // typed in by hand after the statement with it was added: the same payment twice in one account
  const own2 = imported.filter(x => !x.toAccount);
  for (const t of state.txns) {
    if (t.source !== 'manual' || !own.has(t.account) || t.toAccount || t.seenOn || used.has(t.id) || out.some(o => o.t === t)) continue;
    const m = own2.find(x => !used.has(x.id) && x.account === t.account && Math.abs(x.amount - t.amount) < 0.005 && Math.abs(daysBetween(x.date, t.date)) <= 3 && (t.note ? sameish(t, x.desc) : true) && (x.created || 0) < (t.created || 0));
    if (m) { used.add(m.id); out.push({ t, m, same: true }); }
  }
  return out;
}
// the other of your own accounts a statement line names: its account number, its name, "joint", "savings"…
function statementSaysNot(a, amount, date) {
  if (!date || !amount) return false;
  const lines = state.txns.filter(t => t.account === a.id && t.source === 'import');
  if (!lines.some(t => t.date <= addDaysISO(date, -1)) || !lines.some(t => t.date >= addDaysISO(date, 4))) return false;
  return !lines.some(t => Math.abs(Math.abs(t.amount) - Math.abs(amount)) < 0.005 && Math.abs(daysBetween(t.date, date)) <= 4);
}
const OWN_GENERIC = /^(CURRENT|ACCOUNT|ACCT|SAVINGS?|SAVER|JOINT|BANK|MAIN|EVERYDAY|PERSONAL|EASY|ACCESS|ONLINE|INSTANT|BONUS|REWARD|CLASSIC|PLUS|FLEX|DIRECT|BUILDING|SOCIETY|MONEY|POT|THE|OUR|MY)$/;
const TOPUP_PROVIDERS = ['REVOLUT', 'MONZO', 'STARLING', 'WISE', 'TRANSFERWISE', 'CURVE', 'CHIP', 'PLUM', 'MONEYBOX', 'KROO', 'ZOPA', 'OAKNORTH', 'TRADING', 'VANGUARD', 'FREETRADE', 'NUTMEG', 'PAYPAL', 'SKRILL', 'HYPE', 'VIRGIN'];
const TOPUP_GENERIC = /^(CARD|PAYMENT|PAYMENTS|PURCHASE|TO|BY|FROM|LTD|LIMITED|FINANCIAL|FINANCE|SERVICES|PLC|UK|GB|GBP|DUBLIN|LONDON|VILNIUS|TOP|UP|TOPUP|APPLE|GOOGLE|PAY|VISA|DEBIT|CONTACTLESS|ONLINE|MOBILE|POS|CPT|DEB|VIS|CR|DR|INTERNET|WWW|COM|IE|LT|EUR|ACCOUNT|WALLET)$/;
const CARD_BUY = /CARD PAYMENT|CARD PURCHASE|\bPOS\b|CONTACTLESS|\bVISA\b|\bVIS\b|DEBIT CARD|APPLE PAY|GOOGLE PAY|\bCPT\b|\bDEB\b/;
const OWN_BANKS = /\b(HALIFAX|MONZO|STARLING|NATIONWIDE|BARCLAYS|LLOYDS|NATWEST|SANTANDER|HSBC|TSB|REVOLUT|CHASE|MARCUS|VIRGIN|COVENTRY|SKIPTON|YORKSHIRE|FIRST DIRECT|METRO|CO-?OPERATIVE|TESCO|SAINSBURY|ZOPA|KROO|ATOM|MONEYBOX|PLUM|CHIP|TRADING 212|VANGUARD|HARGREAVES)\b/;
const STRONG_MOVE = /TRANSFER|\bTFR\b|\bS\/O\b|\bSO\b|\bSTO\b|\bFT\b|STANDING ORDER|\bSAVE\b|\bPOT\b|\bSPACE\b|\bMOVE\b|INTERNAL|\bA\/C\b|\bACCOUNT\b/;
// long numbers on lines that really moved money to or from this account (paired with its statement, or set by you)
function learnedNums(a) {
  const inA = new Set(state.txns.filter(t => t.account === a.id).map(t => t.id));
  return [...new Set(state.txns.filter(t => t.account !== a.id && ((t.pairedWith && inA.has(t.pairedWith)) || (t.userCat && (t.toAccount === a.id || t.movedTo === a.id))))
    .flatMap(t => String(t.desc || '').match(/\b\d{6,}\b/g) || []))];
}
function ownMoveTarget(desc, account, amount, date) {
  const D = String(desc || '').toUpperCase(), others = state.accounts.filter(a => a.id !== account && (amount == null || !statementSaysNot(a, amount, date)));
  if (!others.length || CARD_BUY.test(D)) return null;
  for (const a of others) {
    const l4 = (a.ids || []).map(f => (String(f).match(/^(?:acc:\d*|l4:)(\d{4})/) || [])[1]).filter(Boolean);
    if (l4.some(x => new RegExp(`(^|\\D)(\\d{4}${x}|\\*{2,}\\s*${x}|ENDING\\s*(IN\\s*)?${x})(\\D|$)`).test(D) && STRONG_MOVE.test(D) || new RegExp(`(^|\\D)\\d{2}-?\\d{2}-?\\d{2}\\s+\\d{4}${x}(\\D|$)`).test(D))) return a.id;
  }
  // the account's own name, and nothing else much on the line (so "HOLIDAY PARKS UK" isn't the Holiday fund)
  const named = others.filter(a => {
    const words = (String(a.name || '').toUpperCase().match(/[A-Z]{3,}/g) || []).filter(w => !OWN_GENERIC.test(w));
    if (!words.length || !words.every(w => hasWord1(D, w))) return false;
    const rest = (D.match(/[A-Z]{3,}/g) || []).filter(w => !words.includes(w) && !OWN_GENERIC.test(w) && !/^(FROM|TRANSFER|TFR|TRF|STANDING|ORDER|SAVE|MOVE|MOBILE|ONLINE|BANKING|APP|REF|FPS|FPI|FPO|BGC|STO|FASTER|PAYMENT|PAYMENTS|INTERNAL|FUND|FUNDS|CREDIT|SAVINGS|SPACE|SOC|SOCIETY|BLDG)$/.test(w));
    // a shop or bank with the same name as the account ("TESCO" for "Tesco Saver", "HALIFAX" for "Halifax saver") is not a move
    if (OWN_BANKS.test(words.join(' ')) && !STRONG_MOVE.test(D) && !/\b(SAVINGS?|SAVER|ISA)\b/.test(D) && !(/FASTER PAYMENT|\bFPS\b|\bFPO\b|\bFPI\b/.test(D) && rest.length === 0 && !/\bDD\b|DIRECT DEBIT|CARD/.test(D))) return false;
    if (BUILTIN_RULES.some(([re, id]) => !['savings', 'transfer'].includes(id) && re.test(words.join(' ')))) { if (!STRONG_MOVE.test(D)) return false; }
    // a long number on the line that isn't this account's own number: another account (a mortgage or loan with the same society)
    const learned = /\b\d{6,}\b/.test(D) ? learnedNums(a) : [];
    { const own4 = (a.ids || []).map(f => (String(f).match(/^(?:acc:\d*|l4:)(\d{4})/) || [])[1]).filter(Boolean), nums0 = D.match(/\b\d{6,}\b/g) || [], nums = nums0.some(n => n.length >= 8) ? nums0.filter(n => n.length !== 6) : nums0;
      if (nums.length && (own4.length || learned.length) && !nums.some(n => own4.some(x => n.endsWith(x)) || learned.includes(n))) return false;
      // "OAKMOOR BS 4471209": your savings account's own number. With no number known for it, a long number could be a mortgage or loan there
      // (even after "TFR"): it's a move only if that account shows the money (the matching line in its statement), or has had this same
      // amount come in on about this day of the month before (the same monthly move)
      const bsWords = /\b(BS|B\/S|BLDG SOC|BUILDING SOC(IETY)?)\b/.test(D);
      if (nums.length && (/\bMORTGAGE\b|\bLOAN\b/.test(D) || nums.filter(n => n.length !== 6).some(n => [...state.txns, ...((ui.imp && ui.imp.rows) || []), ...((ui.imp && ui.imp.step && typeof rawImportRows === 'function' && ui.imp.account === account) ? (() => { try { return rawImportRows(); } catch (e) { return []; } })() : [])].some(t => /\bMORTGAGE\b|\bLOAN\b/i.test(t.desc || '') && String(t.desc || '').includes(n))))) return false;
      if (nums.length && !own4.length && !learned.length && (!STRONG_MOVE.test(D) || bsWords) && !/\b(SAVINGS?|SAVER|ISA)\b/.test(D)) {
        const amt = Number(amount) || 0, dom = x => parseISO(x).getDate(), near = (x, y) => { const g = Math.abs(dom(x) - dom(y)); return Math.min(g, 31 - g) <= 2; };
        const fromElse = t => /\b(CASH|DEPOSIT|CHEQUE|CHQ|INTEREST|BONUS|COUNTER|BRANCH)\b/i.test(t.desc || '') || (() => { const ws = whoWords(t.desc); return /\bFROM\b/i.test(t.desc || '') && ws.some(w => w.length === 1) && !(state.settings.ownNames || []).some(k => ownNameHit(k, t.desc, ws)); })();
        const there = amt && date && state.txns.some(t => t.account === a.id && Math.abs(t.amount + amt) < 0.01 && Math.abs(daysBetween(t.date, date)) <= 4 && !fromElse(t));
        const before = amt > 0 && date && state.txns.some(t => t.date < date && ((t.account === a.id && t.amount < 0 && Math.abs(t.amount + amt) < 0.01 && !fromElse(t)) || (t.userCat && t.account !== a.id && (t.toAccount === a.id || t.movedTo === a.id) && Math.abs(t.amount - amt) < 0.01)) && near(t.date, date));
        if (!there && !before) return false;
      }
    }
    // a one-word name ("Car", "Holiday") needs the pot wording right next to it: "TO HOLIDAY", "CAR SPACE", "Space: Car"
    if (words.length === 1 && STRONG_MOVE.test(D)) {
      const w = reEsc(words[0]);
      if (!new RegExp(`\\b(TO|FROM|INTO|SPACE:?|POT)\\s+(THE\\s+|MY\\s+|YOUR\\s+)?${w}\\b|\\b${w}\\s+(POT|SPACE|FUND|SAVER|SAVINGS|INTERNAL\\s+TRANSFER|POT\\s+TRANSFER|SAVINGS\\s+TRANSFER)\\b|\\b${w}\\s+(BS|B\\/S|BLDG\\s+SOC|BUILDING\\s+SOC(IETY)?)\\s+\\d{5,}\\b`).test(D) || /\bDD\b|DIRECT DEBIT/.test(D)) return false;
      return rest.filter(x => !/^(TO|INTO|POT|SPACE|THE|MY|YOUR|MOVE|SAVE|INTERNAL|SAVING)$/.test(x)).length === 0;
    }
    // a pot or Space line is often just its name ("Holiday Fund"), but only for a pot with no statements of its own
    const potLike = !(a.ids || []).length && !state.txns.some(t => t.account === a.id && t.source === 'import');
    const own4 = (a.ids || []).map(f => (String(f).match(/^(?:acc:\d*|l4:)(\d{4})/) || [])[1]).filter(Boolean), nums = D.match(/\b\d{6,}\b/g) || [];
    if (nums.length && (own4.length || learned.length) && !nums.some(n => own4.some(x => n.endsWith(x)) || learned.includes(n))) return false;
    const societyLine = /\b(BS|B\/S|BLDG SOC|BUILDING SOC(IETY)?)\b/.test(D) || /\b\d{6,}\b/.test(D);
    return STRONG_MOVE.test(D) ? rest.length <= 2 : (potLike || societyLine) && rest.length === 0 && !/\bBP\b|\bDD\b|DIRECT DEBIT|\bCARD\b/.test(D);
  });
  if (named.length === 1) return named[0].id;
  const pick = list => list.length === 1 ? list[0].id : null;
  if (/\bJOINT\b/.test(D) && (STRONG_MOVE.test(D) || /\b(TO|FROM)\s+(THE\s+|OUR\s+)?JOINT\b|JOINT\s+(A\/C|AC|ACC|ACCOUNT)\b/.test(D))) { const j = pick(others.filter(isShared)); if (j) return j; }
  if ((/\b(TO|FROM)\s+(MY\s+|THE\s+|OUR\s+|YOUR\s+)?(SAVINGS?|SAVER|ISA)\b/.test(D) || (/\b(SAVINGS?|SAVER|ISA)\b/.test(D) && /TRANSFER|\bTFR\b|\bS\/?O\b|STANDING/.test(D))) && !/BUILDING SOCIETY|\bBS\b|MORTGAGE|LOAN/.test(D)) { const sv = pick(others.filter(a => a.type === 'savings')); if (sv) return sv; }
  if (/CURRENT (A\/C|ACC)/.test(D) && /\bTO\b|\bFROM\b|TRANSFER|\bTFR\b/.test(D)) { const c = pick(others.filter(a => a.type === 'current' && !isShared(a))); if (c) return c; }
  return null;
}
const MOVE_WORDS = /STANDING ORDER|\bS\/?O\b|\bFPS\b|\bFPI\b|\bFPO\b|FASTER PAYMENT|TRANSFER|\bTFR\b|\bTO\b|\bFROM\b|\bBGC\b|BANK CREDIT|MOBILE|ONLINE|\bBILL PAYMENT\b|\bBP\b/i;
const WHO_SKIP = /^(MR|MRS|MS|MISS|DR|MX|THE|AND|FOR|REF|TRANSFER|TFR|TRF|ONLINE|MOBILE|BANK|FPS|FPO|FPI|FROM|TO|SO|STO|BGC|BACS|DD|BP|FT|PAYMENT|PAYMENTS|STANDING|ORDER|FASTER|CREDIT|DEBIT|REFERENCE|VIA|BILL|BILLS|MANDATE|NO|RENT|MONEY|FOOD|CASH|LOAN|GIFT|XMAS|CHRISTMAS|BIRTHDAY|BDAY|HOLIDAY|HOLS|THANKS|THANK|YOU|PAYBACK|BACK|SHARE|HALF|HOUSE|HOUSEKEEPING|PETROL|FUEL|DINNER|LUNCH|TICKET|TICKETS|POCKET|SAVE|OWED|OWE|PAY|PAID|INV|INVOICE|MUM|DAD|FOR|ACC|ACCT|SENT|TFR)$/;
const whoWords = D => (String(D || '').toUpperCase().match(/[A-Z]+/g) || []).filter(w => (w.length === 1 || w.length >= 3) && !WHO_SKIP.test(w));
// the same person: the name words on the line are exactly the ones you answered about ("D PENHALLOW" or "PENHALLOW LETTINGS" isn't "PENHALLOW")
const whoHas = (key, words) => { const ks = String(key || '').split(' ').filter(Boolean); if (!ks.length) return false; const ws = new Set(words.filter(w => w.length === 1 || /^[A-Z]{3,}$/.test(w))); return ks.every(w => ws.has(w)) && [...ws].every(w => ks.includes(w)); };
// a name you said is you (or someone else) on a line worded differently: "S PENHALLOW FPO", "TRANSFER TO S PENHALLOW RENT"
// "MR A SMITH" and "MRS A SMITH" are two people: once you've said which one is you, the other title isn't you
const lineTitle = d => (String(d || '').toUpperCase().match(/\b(MRS|MR|MS|MISS|DR|MX)\b/) || [])[1] || '';
const yourRule = desc => { const r = typeof ruleFor === 'function' ? ruleFor(desc) : null; return !!r && !['other', 'transfer', 'income'].includes(r.catId); };
const TITLE_WORD = /^(MRS|MR|MS|MISS|DR|MX)$/;
const splitWho = k => { const ws = String(k || '').split(' ').filter(Boolean); return { t: ws.find(w => TITLE_WORD.test(w)) || '', n: ws.filter(w => !TITLE_WORD.test(w)).join(' ') }; };
// the question's key: the name, with the title in front when the line has one ("MRS A SMITH")
const askKey = (who, desc) => { const t = lineTitle(desc); return t ? `${t} ${who}` : who; };
// which titles an answer covers ('' is a line with no title). Answers from before titles were kept cover every line.
const titleFits = (which, k, desc) => { const t = lineTitle(desc), L2 = (state.settings[which + 'TitleSet'] || {})[k]; if (L2) return L2.includes(t);
  if (which !== 'own') return true; const L = (state.settings.ownTitles || {})[k]; return !t || !L || !L.length || L.includes(t); };
const ownNameHit = (k, desc, ws) => whoHas(k, ws || whoWords(desc)) && titleFits('own', k, desc);
const otherNameHit = (k, desc, ws) => whoHas(k, ws || whoWords(desc)) && titleFits('other', k, desc);
function rememberWho(which, k) {
  const { t, n } = splitWho(k), S = state.settings, list = which + 'Names', sets = which + 'TitleSet';
  const legacy = (S[list] || []).includes(n) && !(S[sets] || {})[n] && !(which === 'own' && (S.ownTitles || {})[n]);
  S[list] = [...new Set([...(S[list] || []), n])];
  if (!legacy) S[sets] = { ...(S[sets] || {}), [n]: [...new Set([...((S[sets] || {})[n] || []), t])] };
  return n;
}
function applyOwnNames() {
  const mine = state.settings.ownNames || []; if (!mine.length) return 0;
  const own = new Set(state.accounts.map(a => a.id)); let n = 0;
  for (const t of state.txns) {
    if (t.source !== 'import' || t.userCat || t.catId === 'transfer' || t.toAccount || t.pairedWith || !own.has(t.account) || ['debtpay', 'refund', 'interest', 'fees'].includes(t.catId)) continue;
    if (!/\b(?:TO|FROM|FPO|FPI|FPS|SO|STO|TFR|TRF|TRANSFER|FASTER|BGC|BACS|BP)\b/i.test(t.desc || '') || yourRule(t.desc)) continue;
    const ws = whoWords(t.desc); if (!mine.some(k => ownNameHit(k, t.desc, ws))) continue;
    t.catId = 'transfer'; delete t.askWho; n++;
  }
  return n;
}
const whoName = desc => whoWords(desc).map(w => w.length === 1 ? w : w[0] + w.slice(1).toLowerCase()).join(' ');
function pairOwnTransfers() {
  applyOwnNames();
  const own = new Set(state.accounts.filter(a => !isDebtId(a.id)).map(a => a.id)); if (own.size < 2) return 0;
  // a card top-up: "Apple Pay Top-Up" coming in, "CARD PAYMENT TO REVOLUT" going out. Only ever paired as a top-up.
  const ownNameWords = id => state.accounts.filter(y => y.id !== id && !isDebtId(y.id)).flatMap(y => (String(y.name || '').toUpperCase().match(/[A-Z]{4,}/g) || []).filter(w => !OWN_GENERIC.test(w)));
  const topUpish = t => /TOP.?UP/i.test(t.desc || '') || [...ownNameWords(t.account), ...TOPUP_PROVIDERS].some(w => hasWord1(String(t.desc || '').toUpperCase(), w));
  const used = new Set(state.txns.filter(t => t.pairedWith).map(t => t.id)); let n = 0;
  const cand = state.txns.filter(t => own.has(t.account) && !used.has(t.id) && Math.abs(t.amount) >= 1 && !['debtpay', 'refund'].includes(t.catId) && (!t.billId || !!ownMoveTarget(t.desc, t.account, t.amount, t.date) || /STANDING ORDER|\bS\/O\b|TRANSFER|\bTFR\b/i.test(t.desc || '')) && !t.debtId && (!CARD_BUY.test(String(t.desc || '').toUpperCase()) || topUpish(t)) && !/DIRECT DEBIT|\bDD\b|\bD\/D\b/i.test(t.desc || ''));
  const STOP = /^(MR|MRS|MS|MISS|DR|FPS|FPI|FPO|FROM|PAYMENT|PAYMENTS|TRANSFER|MOBILE|ONLINE|BANK|BANKING|FASTER|REF|REFERENCE|STANDING|ORDER|CREDIT|DEBIT|INTERNAL|FUNDS|ACCOUNT|SAVINGS?|SAVER|JOINT|CURRENT|INTO|WITH|THANK|YOU|LTD|LIMITED|GBP|UK)$/;
  const toks = t => new Set((String(t.desc || '').toUpperCase().match(/[A-Z]{4,}/g) || []).filter(w => !STOP.test(w) && !OWN_GENERIC.test(w)));
  // ordinary payment words (FPS, FPO, "PAYMENT TO", MOBILE) are on every payment to anyone: only transfer words count
  const moveish = t => STRONG_MOVE.test(String(t.desc || '').toUpperCase().replace(/\b(FPS|FPI|FPO|BGC|BP)\b/g, ' ')) || /^(SO|STO|TFR|FT|TRF)$/i.test(t.ttype || '') || /transfer|standing order|pot|space/i.test(t.ttype || '');
  const plain = t => ['other', 'transfer', 'savings', 'income'].includes(t.catId) || (t.amount < 0 && (cat(t.catId) || {}).kind === 'income');
  const a0 = t => toks(t).size > 0;
  const nameWords = id => { const a = state.accounts.find(y => y.id === id); return (String(a && a.name || '').toUpperCase().match(/[A-Z]{3,}/g) || []).filter(w => !OWN_GENERIC.test(w)); };
  // "REVOLUT**1234* DUBLIN", "CARD PAYMENT TO REVOLUT LTD", "CHIP FINANCIAL LTD": nothing on the line but the provider or the account's name
  // ("THE CHIP SHOP", "HOLIDAY INN EXPRESS" and "O2 TOP UP" are shops)
  const topUp = (o, x) => !(x.amount < 0 && o.amount > 0) || !/TOP.?UP/i.test(x.desc || '') ? false : (() => {
    const nw = nameWords(x.account), own = TOPUP_PROVIDERS.filter(p => nw.includes(p) || String((state.accounts.find(y => y.id === x.account) || {}).bank || '').toUpperCase().includes(p));
    const mine = new Set([...nw, ...(own.length ? own : TOPUP_PROVIDERS.filter(p => p !== 'PAYPAL'))]);
    const ws = (String(o.desc || '').toUpperCase().replace(/\d+/g, ' ').match(/[A-Z]{2,}/g) || []).filter(w => !TOPUP_GENERIC.test(w));
    return ws.length > 0 && ws.every(w => mine.has(w)) && ws.some(w => mine.has(w));
  })();
  const score = (out, x) => {
    if (topUp(out, x)) return 10.5;
    if (CARD_BUY.test(String(out.desc || '').toUpperCase()) || CARD_BUY.test(String(x.desc || '').toUpperCase())) return 0;
    if (ownMoveTarget(out.desc, out.account, out.amount, out.date) === x.account || ownMoveTarget(x.desc, x.account, x.amount, x.date) === out.account) return 10 + (moveish(out) ? 0.5 : 0) + (moveish(x) ? 0.5 : 0) - (toks(x).size && toks(out).size && ![...toks(out)].some(w => toks(x).has(w)) ? 0.25 : 0);
    if (!plain(out) || !plain(x)) return 0;
    const a = toks(out), b = toks(x), shared = [...a].some(w => b.has(w));
    // two different people's names on the two lines: a payment to one and a payment from another, not a move
    const differ = !shared && a.size && b.size ? 3 : 0; // (a household account in someone else's name: the "Who is …?" question sorts it)
    // "PAYMENT TO A SMITH" out and "FROM A SMITH" in: your own name on both sides
    const mirror = shared && /\bTO\b/i.test(out.desc || '') && /\bFROM\b/i.test(x.desc || '') ? 1 : 0;
    const saverOut = (() => { const a = state.accounts.find(y => y.id === out.account); return a && ['savings', 'investment'].includes(a.type) && !isShared(a) && moveish(out) && !a0(out) ? 1 : 0; })();
    return (moveish(out) ? 1 : 0) + (moveish(x) ? 1 : 0) + (shared ? 2 : 0) + mirror + saverOut + (out.date === x.date ? 1 : 0) + (moveish(out) && moveish(x) ? 1 : 0) - differ;
  };
  for (const out of cand) {
    if (!(out.amount > 0) || used.has(out.id) || out.toAccount) continue;
    const opts = cand.filter(x => !used.has(x.id) && !x.toAccount && x.account !== out.account && Math.abs(x.amount + out.amount) < 0.005 && Math.abs(daysBetween(x.date, out.date)) <= 3).map(x => ({ x, sc: score(out, x) })).filter(o => o.sc >= 3).sort((p, q) => q.sc - p.sc);
    // two equally good matches (two people paying the same into the joint account): don't guess
    if (opts.length > 1 && opts[0].sc === opts[1].sc && opts[0].sc < 10) continue;
    const inn = opts.length ? opts[0].x : null;
    if (!inn) continue;
    // the line in the other account already brings the money in there: the out line mustn't add it again
    out.catId = 'transfer'; inn.catId = 'transfer'; if (out.toAccount === inn.account) delete out.toAccount; out.movedTo = inn.account;
    out.pairedWith = inn.id; inn.pairedWith = out.id; used.add(out.id); used.add(inn.id); n++;
    // the regular payment behind it is a move to that account, not a bill
    const b = out.billId && state.bills.find(x => x.id === out.billId);
    if (b && !b.toAccount && b.accountId === out.account) { b.toAccount = inn.account; b.catId = 'transfer'; }
  }
  for (const out of state.txns.filter(t => isDebtId(t.account) && t.amount > 0 && !t.pairedWith && !used.has(t.id) && !['debtpay', 'refund', 'interest', 'fees'].includes(t.catId))) {
    const inn = cand.find(x => !used.has(x.id) && x.amount < 0 && Math.abs(x.amount + out.amount) < 0.005 && Math.abs(daysBetween(x.date, out.date)) <= 3 && topUp(out, x));
    if (!inn) continue;
    out.catId = 'transfer'; inn.catId = 'transfer'; out.movedTo = inn.account; out.pairedWith = inn.id; inn.pairedWith = out.id; used.add(out.id); used.add(inn.id); n++;
  }
  // a line taken as a move to an account whose statements now cover that day without it (and nothing unpaired there matches): not a move
  for (const t of state.txns) {
    if (t.source !== 'import' || t.catId !== 'transfer' || t.pairedWith || t.userCat || t.seenOn || !own.has(t.account)) continue;
    const to = t.toAccount || t.movedTo, a = to && state.accounts.find(x => x.id === to); if (!a || isDebtId(a.id)) continue;
    const b = t.billId && state.bills.find(x => x.id === t.billId); if (b && b.toAccount === a.id) continue; // your plan says it goes there
    const lines = state.txns.filter(y => y.account === a.id && y.source === 'import');
    if (!lines.some(y => y.date <= addDaysISO(t.date, -1)) || !lines.some(y => y.date >= addDaysISO(t.date, 4))) continue;
    if (lines.some(y => !y.pairedWith && Math.abs(y.amount + t.amount) < 0.01 && Math.abs(daysBetween(y.date, t.date)) <= 4)) continue;
    delete t.toAccount; delete t.movedTo; t.catId = categorise(t.desc || '', t.amount < 0, false, Math.abs(t.amount));
  }
  // a firm or public body, not a person: "T K PLUMBING LTD", "H M REVENUE & CUSTOMS", "M AND S BANK"
  const FIRM = /\b(LTD|LIMITED|PLC|LLP|INC|BANK|BUILDING SOC(IETY)?|REVENUE|CUSTOMS|HMRC|DVLA|COUNCIL|DENTAL|DENTISTS?|SURGERY|PHARMACY|LETTINGS|ESTATES|AGENTS|SOLICITORS|PLUMBING|ELECTRICAL|BUILDERS|ROOFING|GARAGE|MOTORS|FUNERAL\w*|INSURANCE|SERVICES|WETHERSPOON|SMITHS?\s+NEWS|W\s*H\s*SMITH|CO\s*-?\s*OP(ERATIVE)?)\b/;
  // what the rest of the line says it's for, without the person's name ("J BLOGGS RENT" is rent whoever J Bloggs is)
  const purposeOf = t => { const rest = String(t.desc || '').toUpperCase().replace(/\b(?:MRS|MR|MS|MISS|DR|MX)\b\.?/g, ' ').replace(/\b(?:[A-Z]\s+)+[A-Z]{3,}\b/g, ' '); const c = categorise(rest, t.amount < 0, false, Math.abs(t.amount)); return c && !['other', 'transfer', 'income', 'gifts', 'refund'].includes(c) ? c : null; };
  // "TRANSFER TO A COSTA", "S BOOTS FPO": an initial and a name with transfer wording is a person, even when the name is a shop's
  for (const t of state.txns) {
    if (t.source !== 'import' || t.userCat || t.pairedWith || t.toAccount || t.movedTo || t.billId || t.debtId || t.askWho || !own.has(t.account) || ['transfer', 'income', 'debtpay', 'refund', 'interest', 'fees', 'savings'].includes(t.catId)) continue;
    const D = String(t.desc || '').toUpperCase();
    if (yourRule(t.desc)) continue;
    if (CARD_BUY.test(D) || !/\b(?:TRANSFER|TFR|TRF|FPO|FPI|FPS|FASTER PAYMENT|STO|STANDING ORDER)\b|^\s*(?:SO\s+|S\/O\s+)?(?:TO|FROM)\s/.test(D) || !/(?:^|\s)(?:TO|FROM|FPO|FPI|FPS|TFR|TRF)?\s*\b[A-Z]\s+[A-Z]{3,}\b/.test(D.replace(/\b(?:TO|FROM|FPO|FPI|FPS|TFR|TRF|TRANSFER|FASTER|PAYMENT|STANDING|ORDER|STO|MOBILE|ONLINE)\b/g, ' '))) continue;
    const names = whoWords(D); if (!names.some(w => w.length === 1)) continue;
    if (FIRM.test(D)) continue;
    const who = [...new Set(names)].sort().join(' ');
    if ((state.settings.ownNames || []).some(k => ownNameHit(k, t.desc, names))) { t.catId = 'transfer'; continue; }
    t.catId = t.amount > 0 ? (purposeOf(t) || 'other') : 'income';
    if (!(state.settings.otherNames || []).some(k => otherNameHit(k, t.desc, names))) t.askWho = askKey(who, t.desc);
  }
  // "TRANSFER TO D JONES" that nothing pairs with and that names a person, not one of your accounts: money paid to (or from) someone
  const ownWords = new Set(state.accounts.flatMap(a => String(a.name || '').toUpperCase().match(/[A-Z]{3,}/g) || []));
  for (const t of state.txns) {
    if (t.source !== 'import' || t.catId !== 'transfer' || t.toAccount || t.pairedWith || t.movedTo || !own.has(t.account)) continue;
    const a = state.accounts.find(x => x.id === t.account); if (!a || ['savings', 'investment'].includes(a.type)) continue;
    const D = String(t.desc || '').toUpperCase();
    const soc = state.accounts.find(o => o.id !== t.account && !isDebtId(o.id) && (String(o.name || '').toUpperCase().match(/[A-Z]{3,}/g) || []).filter(w => !OWN_GENERIC.test(w)).some(w => hasWord1(D, w)));
    if (soc && /\b(BS|B\/S|BLDG SOC|BUILDING SOC(IETY)?)\b/.test(D) && /\b\d{6,}\b/.test(D) && t.amount > 0 && !t.userCat && !ownMoveTarget(t.desc, t.account, t.amount, t.date)) { t.catId = 'other'; continue; }
    if (t.userCat || /\bSAVINGS?\b|\bSAVER\b|\bISA\b|\bJOINT\b|\bPOT\b|\bSPACES?\b|OWN ACCOUNT|\bINTERNAL\b|\bA\/C\b|\b\d{6,}\b|MONEYBOX|VANGUARD|TRADING ?212|\bT212\b|FREETRADE|NUTMEG|\bPLUM\b|\bCHIP\b|HARGREAVES|A ?J BELL|WEALTHIFY|MONEYFARM|WEALTHSIMPLE|\bMOOLA\b|EVESTOR|INTERACTIVE INVESTOR|FIDELITY|\bETORO\b|LIGHTYEAR|\bINVEST(?:MENTS?|ING)?\b|PREMIUM BONDS?|NS ?& ?I|NSANDI|MARCUS BY GOLDMAN|GOLDMAN SACHS|\bMARCUS\b(?!\s+(?!BANK\b|SAVINGS?\b|BY\b|ONLINE\b)[A-Z]{2,})|\bRAISIN\b|(?<!\b[A-Z] )\bCHASE\b(?!\s+(?!UK\b|BANK\b|SAVER\b|SAVINGS?\b|ACCOUNT\b)[A-Z]{2,})|\bKROO\b|\bZOPA\b|REVOLUT|TRANSFERWISE|(?<!\b[A-Z] )\bWISE\b(?!\s+(?!PAYMENTS?\b|EUROPE\b|ACCOUNT\b)[A-Z]{2,})|PAYPAL|COINBASE|\bLHV\b|CHILD TRUST|\bCTF\b|JUNIOR ISA|\bJISA\b|\bLISA\b/.test(D) || ownMoveTarget(t.desc, t.account)) continue;
    if (!/\b(?:TO|FROM)\b/.test(D)) continue;
    const long = (D.match(/[A-Z]{3,}/g) || []).filter(w => !STOP.test(w) && !OWN_GENERIC.test(w) && !ownWords.has(w) && !/^(THE|AND|FOR|REF|TRANSFER|TFR|TRF|ONLINE|MOBILE|BANK|FPS|FPO|FPI)$/.test(w));
    if (!long.length) continue;
    const names = whoWords(D).filter(w => w.length === 1 || long.includes(w));
    const who = [...new Set(names)].sort().join(' ');
    if ((state.settings.ownNames || []).some(k => ownNameHit(k, t.desc, names))) continue; // you said it's you: your own account the app doesn't track
    if (FIRM.test(D)) { t.catId = t.amount > 0 ? (purposeOf(t) || 'other') : 'income'; continue; }
    t.catId = t.amount > 0 ? (purposeOf(t) || 'other') : 'income';
    if (!(state.settings.otherNames || []).some(k => otherNameHit(k, t.desc, names))) t.askWho = askKey(who, t.desc);
  }
  return n;
}
function repairData4() {
  if ((state.settings.repaired || 0) >= 4) return false;
  state.settings.repaired = 4;
  for (const inc of state.incomes) {
    if (!monthly(inc) || inc.day || !inc.start) continue;
    const seen = state.txns.filter(t => incomeTxnMatch(inc, t)).map(t => t.date).sort().slice(-8);
    if (seen.length < 2) continue;
    const at = (D, x) => { const y = +x.slice(0, 4), m = +x.slice(5, 7); return weekdayBefore(`${x.slice(0, 8)}${String(Math.min(D, new Date(y, m, 0).getDate())).padStart(2, '0')}`); };
    const fits = D => seen.filter(x => at(D, x) === x || at(D, iso(new Date(+x.slice(0, 4), +x.slice(5, 7), 1))) === x).length;
    const cur = parseISO(inc.start).getDate();
    let best = cur;
    for (let D = 1; D <= 31; D++) if (fits(D) > fits(best)) best = D;
    if (fits(best) >= 2) { inc.day = best; inc.workday = inc.workday === false ? 'none' : (inc.workday || 'before'); const y = +inc.start.slice(0, 4), m = +inc.start.slice(5, 7); inc.start = `${inc.start.slice(0, 8)}${String(Math.min(best, new Date(y, m, 0).getDate())).padStart(2, '0')}`; }
  }
  return true;
}
function repairData3() {
  if ((state.settings.repaired || 0) >= 3) return false;
  for (const t of state.txns) {
    if (t.source !== 'import' || !t.toAccount) continue;
    const x = state.txns.find(y => y !== t && y.source === 'import' && y.account === t.toAccount && Math.abs(y.amount + t.amount) < 0.005 && Math.abs(daysBetween(y.date, t.date)) <= 3);
    if (x) { t.movedTo = t.toAccount; delete t.toAccount; }
  }
  for (const t of state.txns) {
    if (t.source !== 'import' || isDebtId(t.account) || !acct(t.account) || t.toAccount || t.catId === 'transfer') continue;
    if (t.catId === 'debtpay' || t.debtId || t.billId) continue;
    const to = ownMoveTarget(t.desc, t.account, t.amount, t.date); if (!to) continue;
    const there = state.txns.some(y => y.account === to && y.source === 'import' && Math.abs(y.amount + t.amount) < 0.005 && Math.abs(daysBetween(y.date, t.date)) <= 3);
    t.catId = 'transfer'; t.movedTo = to; if (t.amount > 0 && !there) t.toAccount = to;
  }
  pairOwnTransfers(); relinkDebtPayments();
  state.settings.repaired = 3; return true;
}
// a statement just added can show that an earlier line elsewhere was a move into this account
// ("SKIPTON BS … TFR" £100 on your current account, then the saver's statement shows the same £100 last month)
function relinkMovesInto(accId) {
  if (!acct(accId) || isDebtId(accId)) return;
  for (const t of state.txns) {
    if (t.source !== 'import' || t.account === accId || isDebtId(t.account) || !acct(t.account) || t.userCat || t.catId !== 'other' || !(t.amount > 0)) continue;
    if (t.toAccount || t.movedTo || t.pairedWith || t.debtId || t.billId || yourRule(t.desc)) continue;
    if (ownMoveTarget(t.desc, t.account, t.amount, t.date) !== accId) continue;
    const there = state.txns.some(y => y.account === accId && y.source === 'import' && Math.abs(y.amount + t.amount) < 0.005 && Math.abs(daysBetween(y.date, t.date)) <= 3);
    t.catId = 'transfer'; t.movedTo = accId; if (!there) t.toAccount = accId;
  }
}
// one-off repairs for data added with older versions of the statement reader
function repairData() {
  const v = state.settings.repaired || 0; if (v >= 1) return false;
  const impDate = {}; for (const m of state.imports || []) impDate[m.id] = m.date;
  state.txns = state.txns.filter(t => {
    if (t.source !== 'import') return true;
    if (isDebtId(t.account) && cardSummaryLine(t.desc)) return false;              // card summary boxes read as payments
    const when = impDate[t.batch] || todayISO();
    if (t.date > addDaysISO(when, 60)) return false;                              // a balance line read as a date decades away
    return true;
  });
  for (const t of state.txns) {
    if (t.source !== 'import') continue;
    const when = impDate[t.batch] || todayISO(), y = +when.slice(0, 4);
    // "07 Dec 07 Dec" read as 7 Dec 2007
    if (+t.date.slice(0, 4) < y - 5) { let d = `${y}${t.date.slice(4)}`; if (d > addDaysISO(when, 7)) d = `${y - 1}${t.date.slice(4)}`; t.date = d; if (t.key) t.key = t.key.replace(/\|\d{4}-\d{2}-\d{2}\|/, `|${d}|`); }
    if (isDebtId(t.account) && t.amount < 0 && kindOf(t) === 'income') t.catId = 'transfer';
  }
  // a copy of a statement read the wrong way round (money in as money out): keep the newer import's version
  const wrongWay = new Set(doubleImports().filter(x => Math.abs(x.t.amount + x.m.amount) < 0.005).map(x => x.t.id));
  if (wrongWay.size) state.txns = state.txns.filter(t => !wrongWay.has(t.id));
  for (const m of state.imports || []) m.n = state.txns.filter(t => t.batch === m.id).length;
  pairOwnTransfers();
  state.settings.repaired = 1;
  repairData2();
  return true;
}
function repairData2() {
  if ((state.settings.repaired || 0) >= 2) return false;
  // cards and loans with no payment day weren't in "safe to spend": take it from the payments seen
  for (const d of activeDebts()) {
    if (d.payDay) continue;
    // best evidence: the card's own statement showing the direct debit arriving
    const own = state.txns.filter(t => t.account === d.id && t.amount < 0 && /DIRECT DEBIT|\bDD\b/i.test(t.desc || '')).sort((a, b) => b.date.localeCompare(a.date))[0];
    const pays = paymentsTo(d).sort((a, b) => b.date.localeCompare(a.date));
    const dd = own || pays.find(t => /DIRECT DEBIT|\bDD\b/i.test(t.desc || '')) || pays[0];
    if (dd) { d.payDay = parseISO(dd.date).getDate(); if (!d.accountId) d.accountId = (pays[0] || {}).account || mainAccount() && mainAccount().id; }
    // a direct debit set above the minimum: that's what you actually pay
    const dds = state.txns.filter(t => t.account === d.id && t.amount < 0 && /DIRECT DEBIT|\bDD\b/i.test(t.desc || '')).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2).map(t => -t.amount);
    if (!Number(d.payment) && dds.length === 2 && Math.abs(dds[0] - dds[1]) <= dds[0] * 0.03 && dds[0] > (Number(d.minPayment) || 0) * 1.1) d.payment = r2(dds[0]);
  }
  // a bill paid once a month but set to weekly or fortnightly
  for (const b of state.bills) {
    if (!['weekly', 'fortnightly'].includes(b.freq)) continue;
    const ds = state.txns.filter(t => t.billId === b.id).map(t => t.date).sort();
    if (ds.length < 2) continue;
    const gaps = ds.slice(1).map((d, i) => daysBetween(ds[i], d)).sort((a, c) => a - c), mid = gaps[Math.floor(gaps.length / 2)];
    if (mid >= 26 && mid <= 33) { b.freq = 'monthly'; b.start = ds[ds.length - 1]; b.day = parseISO(ds[ds.length - 1]).getDate(); }
  }
  // money you move into an account isn't also income there
  // (a matching income is left alone: it may be someone else paying in the same amount; the totals already skip duplicates)
  state.settings.repaired = 2;
  return true;
}
// a regular payment to a lender that isn't one of your debts yet (e.g. a loan you haven't added)
function missingDebts() {
  if ((state.settings.dismissed || []).includes('missing-debts')) return [];
  const groups = {};
  for (const t of state.txns) {
    if (t.catId !== 'debtpay' || t.debtId || !(t.amount > 0) || isDebtId(t.account) || t.date < addDaysISO(todayISO(), -75)) continue;
    // a payment to a lender you have a debt with counts as that debt's only if it's about that debt's payment (a lender's loan isn't its credit card)
    const loanWord = /\bLOANS?\b/i.test(t.desc || ''), fits = d => !(loanWord && !/loan/i.test(d.type || d.name || ''));
    if (state.debts.some(d => debtTxnMatch(d, t) && fits(d))) continue;
    const k = merchantKey(t.desc || t.note || ''); if (!k) continue;
    (groups[k] = groups[k] || []).push(t);
  }
  return Object.entries(groups).filter(([k, tx]) => tx.length >= 2 && Math.abs(tx[0].amount - tx[tx.length - 1].amount) <= Math.max(1, tx[0].amount * 0.05) && !(state.settings.dismissed || []).includes('md:' + k))
    .map(([k, tx]) => { tx.sort((a, b) => b.date.localeCompare(a.date)); return { key: k, name: prettyDesc(tx[0].desc) || tx[0].desc, amount: tx[0].amount, day: parseISO(tx[0].date).getDate(), account: tx[0].account }; });
}
function moveImportSheet(id) {
  const m = state.imports.find(x => x.id === id); if (!m) return;
  openSheet(`<h2>Move this statement</h2><p class="small muted" style="margin-top:0">${esc(m.file)}: ${m.n} transaction${m.n === 1 ? '' : 's'}, now in <b>${esc(accountName(m.accountId))}</b>. Which account is it really for? Future statements for that account will go there too.</p>
    <label class="field"><span>Move to</span><select id="mvAcc">${accountOptions(m.accountId, { cards: true })}</select></label>
    <button class="btn primary block" data-act="move-import-go" data-id="${m.id}">Move it</button>`);
}
// the balance before, kept whole (what had come in, what was still to go, your answers) so undoing puts it back as it was
const anchorPrev = a => { if (!a) return undefined; const o = { amount: a.amount, date: a.date, at: a.at, batch: a.batch };
  for (const k of ['incs', 'pending', 'paid', 'userAns', 'first', 'left', 'from', 'jump']) if (a[k] != null) o[k] = a[k];
  if (a.base) o.base = { amount: a.base.amount, date: a.base.date, at: a.base.at, incs: a.base.incs, pending: a.base.pending };
  o.prev = a.prev && a.prev.prev ? { amount: a.prev.amount, date: a.prev.date, at: a.prev.at } : a.prev; return o; };
// bills and card payments due inside a statement's dates that it doesn't show: late, so still to come out of its closing balance
function statementUnseen(a, from, to) {
  if (!a || !from || !to || from > to) return [];
  const out = [];
  for (const b of state.bills.filter(b => b.accountId === a.id)) for (const d of occurrences(b, from, to)) if (!(b.settled || []).includes(d) && !billPaidNear(b, d)) out.push(`b|${b.id}|${d}`);
  for (const db of activeDebts().filter(db => payAccOf(db) === a.id)) for (const d of debtDates(db, from, to)) if (!(db.settled || []).includes(d) && !debtPaidNear(db, d)) out.push(`d|${db.id}|${d}`);
  return out;
}
const isNewestStatement = (d, date) => !(d.log || []).some(l => l.kind === 'statement' && l.applied !== false && l.date > date) && !(d.balanceAsOf && d.balanceAsOf > date && !(d.log || []).some(l => l.kind === 'statement' && l.date === d.balanceAsOf));
// take a statement's effects off: its balance goes back to the one before, and its card payments are undone
// a card statement with no closing balance: its lines after your last balance move what you owe
function applyCardLines(debt, rows, batch) {
  const lastStmt = [...(debt.log || []).filter(l => (l.kind === 'statement' && l.applied !== false) || l.kind === 'start').map(l => l.date), debt.balanceAsOf || ''].sort().pop() || '';
  for (const r of rows) {
    if (!(r.date > lastStmt)) continue;
    const refund = r.catId === 'refund' || /REFUND|RETURN|REVERSAL/i.test(r.desc || '');
    if (r.amount < 0 && !refund) { applyDebtPayment(debt, -r.amount, r.date, batch, r.key); continue; }
    if (r.key && (debt.log || []).some(l => (l.kind === 'charge') && l.key === r.key)) continue;
    setDebtBalance(debt, r2((rawBal(debt) + r.amount)));
    debt.log.push({ id: uid(), date: r.date, kind: 'charge', amount: r2(r.amount), balance: debt.balance, batch, key: r.key });
  }
}
// take back what some statement lines did to a card or loan (charges, payments, estimated interest)
// a statement's closing balance, less the payments you've already recorded since its date
// (estimates are dropped and worked out again from the new statement on save)
function balanceAfterStatement(d, sd, closing) {
  d.log = (d.log || []).filter(l => !(l.kind === 'interest' && l.est)); delete d.accruedTo;
  for (const l of d.log) if (l.kind === 'payment' && l.date > sd) delete l.noEst;
  const later = sum(d.log.filter(l => l.kind === 'payment' && l.applied !== false && l.amount > 0 && l.date > sd), l => l.amount);
  const charges = sum(d.log.filter(l => l.kind === 'charge' && l.date > sd), l => l.amount);
  // keep only the purchases after the statement in the log's running total; earlier ones are in the closing balance
  return r2(Math.max(0, closing - later + charges));
}
const estIn = d => r2(sum((d.log || []).filter(l => l.kind === 'interest' && l.est), l => Number(l.interest) || 0));
function bumpStmtPrev(d, date, delta) {
  const st = (d.log || []).filter(x => x.kind === 'statement' && x.applied && x.prevBalance != null && x.date >= date).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (st && delta) st.prevBalance = r2(st.prevBalance + delta);
}
function unapplyDebtLines(pred) {
  for (const d of state.debts) {
    const mine = (d.log || []).filter(pred); if (!mine.length) continue;
    const keepLs = [...(d.log || []).filter(l => !pred(l) && ((l.kind === 'statement' && l.applied !== false) || l.kind === 'start')).map(l => l.date), !mine.some(l => l.kind === 'statement' && l.date === d.balanceAsOf) ? d.balanceAsOf || '' : ''].sort().pop() || '';
    for (const l of [...mine].reverse()) {
      if (l.kind === 'payment' && l.auto) { if (!(keepLs && l.date <= keepLs)) setDebtBalance(d, r2(rawBal(d) + l.amount)); else bumpStmtPrev(d, l.date, l.amount); }
      if (l.kind === 'charge') { if (!(keepLs && l.date <= keepLs)) setDebtBalance(d, r2(rawBal(d) - l.amount)); else bumpStmtPrev(d, l.date, -l.amount); }
      if (l.kind === 'interest' && l.auto && l.est) setDebtBalance(d, r2((rawBal(d) - l.interest)));
      if (l.kind === 'statement' && l.applied && l.prevBalance != null) { d.log = d.log.filter(x => !(x.kind === 'interest' && x.est && !pred(x))); delete d.accruedTo; setDebtBalance(d, l.prevBalance); if ('prevMin' in l && l.min != null) { if (l.prevMin != null) d.minPayment = l.prevMin; else delete d.minPayment; } }
    }
    d.log = d.log.filter(l => !pred(l));
    // a typed-balance guess this line had replaced comes back
    for (const g of d.log) if (g.kind === 'replaced' && mine.some(l => l.key && l.key === g.replacedBy)) { g.kind = 'payment'; delete g.replacedBy; if (!(keepLs && g.date <= keepLs)) setDebtBalance(d, r2(rawBal(d) - g.amount)); else bumpStmtPrev(d, g.date, -g.amount); }
  }
}
function unapplyBatch(id) {
  for (const a of state.accounts) {
    if (a.anchor && a.anchor.batch === id) { if (a.anchor.prev) a.anchor = a.anchor.prev; else delete a.anchor; }
    else if (a.anchor && a.anchor.prev && a.anchor.prev.batch === id) a.anchor.prev = a.anchor.prev.prev;
    if (a.anchor && a.anchor.base && a.anchor.base.batch === id) { if (a.anchor.base.prev) a.anchor.base = a.anchor.base.prev; else delete a.anchor.base; }
  }
  for (const d of state.debts) for (const l of d.log || []) if (l.twin && (!state.txns.some(t => t.key === l.twin) || state.txns.some(t => t.batch === id && t.key === l.twin))) delete l.twin;
  unapplyDebtLines(l => l.batch === id);
  // moves between your own accounts: the other account's side has to stay right without this statement
  const gone = state.txns.filter(t => t.batch === id), goneIds = new Set(gone.map(t => t.id));
  for (const t of state.txns) {
    if (goneIds.has(t.id) || !t.pairedWith || !goneIds.has(t.pairedWith)) continue;
    const other = gone.find(g => g.id === t.pairedWith);
    delete t.pairedWith; delete t.movedTo;
    // money that left here still arrived there: carry it across again
    if (t.amount > 0 && other && other.account !== t.account && !isDebtId(other.account)) t.toAccount = other.account;
  }
  for (const t of gone) {
    if (!t.toAccount || !(t.amount > 0) || isDebtId(t.toAccount)) continue;
    // the other account's statement showed this money arriving, but it wasn't added because this line already carried it
    const m = (state.imports || []).find(x => x.id !== id && x.accountId === t.toAccount && (x.seen || []).some(k => { const [d, v] = k.split('|'); return Math.abs(Number(v) + t.amount) < 0.005 && Math.abs(daysBetween(d, t.date)) <= 3; }));
    if (m) state.txns.push({ id: uid(), source: 'import', batch: m.id, created: Date.now(), date: t.date, amount: -t.amount, account: t.toAccount, catId: 'transfer', desc: `From ${accountName(t.account)}`, key: `${t.toAccount}|${t.date}|${(-t.amount).toFixed(2)}|UNDO#${t.id}` });
  }
}
function moveImport(id, to) {
  const m = state.imports.find(x => x.id === id); if (!m || !to || to === m.accountId) return closeSheet();
  const from = m.accountId;
  // what this statement did to a card or loan comes off it, and is done again on the right one
  const stmtLog = state.debts.flatMap(d => (d.log || []).filter(l => l.kind === 'statement' && l.batch === id))[0] || m.stmt;
  if (stmtLog) m.stmt = { date: stmtLog.date, balance: stmtLog.balance, interest: stmtLog.interest, min: stmtLog.min };
  unapplyDebtLines(l => l.batch === id);
  const oldKeys = new Set(state.txns.filter(t => t.batch === id && t.key).map(t => t.key));
  for (const d of state.debts) for (const l of d.log || []) if (l.twin && oldKeys.has(l.twin)) delete l.twin;
  for (const t of state.txns) if (t.batch === id) { t.account = to; if (t.key) t.key = t.key.replace(/^[^|]*\|/, to + '|'); if (t.toAccount === to) delete t.toAccount; }
  m.accountId = to;
  // the statement's account number now points at the right account
  const src = [...state.accounts, ...state.debts].find(x => x.id === from), dst = [...state.accounts, ...state.debts].find(x => x.id === to);
  const fps = m.fp ? [m.fp] : (src && src.ids || []).filter(() => !state.imports.some(x => x.id !== id && x.accountId === from));
  if (src && src.ids) src.ids = src.ids.filter(f => !fps.includes(f));
  if (dst) dst.ids = [...new Set([...(dst.ids || []), ...fps])];
  // a balance set from this statement belongs to the other account too
  if (src && src.anchor && src.anchor.batch === id) {
    const mv = src.anchor;
    if (mv.prev) src.anchor = mv.prev; else delete src.anchor;
    if (dst && !isDebtId(to) && (!dst.anchor || dst.anchor.date <= mv.date)) dst.anchor = { amount: mv.amount, date: mv.date, at: mv.at, batch: id, prev: anchorPrev(dst.anchor) };
  }
  if (isDebtId(to) !== isDebtId(from)) {
    const lines = state.txns.filter(t => t.batch === id);
    // read as a card statement now: purchases add to what you owe, payments come off it
    const payLines = lines.filter(t => /PAYMENT RECEIVED|THANK YOU|PAYMENT\s*-?\s*THANK|DIRECT DEBIT PAYMENT/i.test(t.desc || ''));
    const flip = isDebtId(to) ? (payLines.length ? payLines.every(t => t.amount > 0) : lines.filter(t => t.amount < 0).length > lines.length / 2) : false;
    if (flip) for (const t of lines) t.amount = -t.amount;
    for (const t of lines) {
      if (isDebtId(to)) { t.catId = t.amount < 0 ? (/REFUND|RETURN/i.test(t.desc || '') ? 'refund' : 'transfer') : categorise(t.desc || '', false, true, t.amount); delete t.toAccount; delete t.debtId; delete t.billId; }
      else t.catId = categorise(t.desc || '', t.amount < 0, false, Math.abs(t.amount));
    }
  }
  const dd = isDebtId(to) && state.debts.find(d => d.id === to);
  if (dd) applyCardLines(dd, state.txns.filter(t => t.batch === id).sort((a, b) => a.date.localeCompare(b.date)), id);
  if (dd && stmtLog) {
    const newest = isNewestStatement(dd, stmtLog.date), before = r2(rawBal(dd) - estIn(dd));
    const prevMin = dd.minPayment;
    if (newest) { setDebtBalance(dd, balanceAfterStatement(dd, stmtLog.date, stmtLog.balance)); dd.startBalance = Math.max(dd.startBalance || 0, stmtLog.balance); if (stmtLog.min != null) dd.minPayment = stmtLog.min; }
    dd.log.push({ id: uid(), date: stmtLog.date, kind: 'statement', balance: stmtLog.balance, interest: stmtLog.interest, batch: id, applied: newest, prevBalance: before, min: stmtLog.min, prevMin });
  }
  if (!isDebtId(to)) for (const t of state.txns.filter(t => t.batch === id && t.debtId && t.catId === 'debtpay' && t.amount > 0)) applyDebtPayment(state.debts.find(d => d.id === t.debtId), t.amount, t.date, id, t.key);
  if (isDebtId(from) || isDebtId(to)) relinkDebtPayments();
  save(); closeSheet(); render(); toast(`Moved to ${accountName(to)} ✓`);
}
// the same payment imported twice from overlapping statements (e.g. a 6-month view and a monthly statement)
function doubleImports() {
  const out = [], seen = [], range = {};
  const imp = state.txns.filter(t => t.source === 'import' && t.batch).sort((a, b) => a.date.localeCompare(b.date));
  for (const t of imp) { const r = range[t.batch] || (range[t.batch] = { lo: t.date, hi: t.date }); if (t.date < r.lo) r.lo = t.date; if (t.date > r.hi) r.hi = t.date; }
  // only where two statements cover the same days: a repeat payment either side of two statements is real
  const inBoth = (x, t) => { const a = range[x.batch], b = range[t.batch]; return t.date >= a.lo && t.date <= a.hi && x.date >= b.lo && x.date <= b.hi; };
  const skipped = {}; for (const m of state.imports || []) skipped[m.id] = new Set(m.seen || []);
  const byKey = {}; const kOf = t => `${t.account}|${Math.abs(t.amount).toFixed(2)}`;
  for (const t of imp) {
    const bucket = byKey[kOf(t)] || (byKey[kOf(t)] = []);
    const m = bucket.find(x => !(skipped[t.batch] && skipped[t.batch].has(`${x.date}|${x.amount.toFixed(2)}`)) && x.account === t.account && x.batch !== t.batch && inBoth(x, t) && Math.abs(Math.abs(x.amount) - Math.abs(t.amount)) < 0.005 && (Math.abs(x.amount - t.amount) < 0.005 ? Math.abs(daysBetween(x.date, t.date)) <= 2 : x.date === t.date) && sameish({ note: prettyDesc(x.desc) || x.desc }, t.desc) && !out.some(o => o.m === x || o.t === x));
    if (!m) { seen.push(t); bucket.push(t); continue; }
    const order = id => (state.imports || []).findIndex(z => z.id === id);
    // same sign: drop the second; opposite signs: one copy was read wrongly, keep the newer import
    if (Math.abs(m.amount - t.amount) < 0.005 || order(t.batch) > order(m.batch)) out.push(Math.abs(m.amount - t.amount) < 0.005 ? { t, m } : { t: m, m: t });
    else out.push({ t, m });
  }
  return out;
}
function doublesSheet() {
  const list = doubleImports(); if (!list.length) { closeSheet(); return toast('No doubles found'); }
  const tot = r2(sum(list.filter(x => x.t.amount > 0), x => x.t.amount));
  openSheet(`<h2>Added twice</h2><p class="small muted" style="margin-top:0">These are on two statements you added for the same account, probably because the statements overlap. ${tot ? `They add ${money(tot, true)} of spending that didn't happen twice.` : ''}</p>
    <div class="card" style="padding:4px 12px;max-height:45vh;overflow:auto">${list.slice(0, 60).map(({ t }) => `<div class="row between small" style="padding:6px 0;border-bottom:1px solid var(--line)"><span class="grow">${esc(prettyDesc(t.desc) || t.desc)}<span class="tiny muted"> · ${fmtDay(t.date)} · ${esc(accountName(t.account))}</span></span><b class="num">${money(Math.abs(t.amount))}</b></div>`).join('')}${list.length > 60 ? `<p class="tiny muted">…and ${list.length - 60} more</p>` : ''}</div>
    <button class="btn primary block" data-act="doubles-fix">Remove the ${list.length} second cop${list.length > 1 ? 'ies' : 'y'}</button><button class="btn block" style="margin-top:8px" data-act="close-sheet">Leave them</button>`);
}
// the biggest payments this month, so anything that isn't really spending can be marked as moving money
function bigSpendSheet() {
  const p = periodFor(ui.offset || 0), scope = state.accounts.some(isShared) ? (ui.scope || 'mine') : 'mine';
  // exactly what the month's "spent" total adds up
  const list = txnsIn(p, scope).filter(t => kindOf(t) === 'spend' && t.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 15);
  if (!list.length) return toast('No spending this month yet');
  openSheet(`<h2>Biggest payments · ${esc(p.label)}</h2><p class="small muted" style="margin-top:0">If one of these is money moving between your own accounts, a card or loan payment, or a statement in the wrong account, fix it here and the total will drop.</p>
    ${list.map(t => `<div class="card" style="margin:0 0 8px;padding:10px 12px"><div class="row between"><div class="grow small"><b>${esc(t.note || prettyDesc(t.desc) || t.desc || 'Payment')}</b><div class="tiny muted">${fmtDay(t.date)} · ${esc(accountName(t.account))}</div></div><b class="num">${money(t.amount)}</b></div>
      <select class="bigCat" data-id="${t.id}" style="margin-top:6px">${catOptions(t.catId)}</select></div>`).join('')}
    <p class="tiny muted">Pick <b>Moving money</b> for transfers between your own accounts, or <b>Debt payment</b> for cards and loans.</p>
    <button class="btn primary block" data-act="big-save">Save</button>`);
}
function crossSheet() {
  const list = crossDoubles(); if (!list.length) { closeSheet(); return toast('Nothing doubled up'); }
  openSheet(`<h2>In two accounts at once</h2><p class="small muted" style="margin-top:0">You added these by hand to one account, but a statement shows they came out of another. Remove the hand-added copies so each is only counted once, in the right account.</p>
    <div class="card" style="padding:4px 12px">${list.map(({ t, m }) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="grow small"><b>${esc(t.note || prettyDesc(m.desc) || 'Payment')}</b> ${money(Math.abs(t.amount))}<div class="tiny muted">${fmtDay(t.date)} · added to ${esc(accountName(t.account))}, statement shows ${esc(accountName(m.account))}</div></div></div>`).join('')}</div>
    <button class="btn primary block" data-act="cross-fix">Remove the ${list.length} hand-added cop${list.length > 1 ? 'ies' : 'y'}</button><button class="btn block" style="margin-top:8px" data-act="close-sheet">Leave them</button>`);
}
function missedSheet(key) {
  const m = missedPayments().find(x => x.key === key); if (!m) return;
  const a = acct(m.account), covered = state.txns.some(t => t.account === m.account && t.source === 'import' && t.date >= m.date);
  openSheet(`<h2>Did ${esc(m.name)} go out?</h2>
    <p class="small muted" style="margin-top:0">${money(m.amount)} was due from ${esc(a ? a.name : 'your account')} on ${fmtDay(m.date)}, but the app hasn't seen it. Until you say, it keeps it off “safe to spend” to be careful.</p>
    ${covered ? `<p class="small">Your statement for after that date doesn't show it, so it may have gone under a different name, or been skipped.</p>` : ''}
    <button class="btn primary block" data-act="missed-yes" data-id="${esc(key)}">Yes, it went out${covered ? ' (it\'s in the statement under another name)' : ''}</button>
    <button class="btn block" style="margin-top:8px" data-act="missed-no" data-id="${esc(key)}">No, not this time</button>
    <p class="tiny muted">${covered ? '“Yes” just stops it being counted twice.' : '“Yes” adds it as a payment, so the balance is right.'}</p>`);
}
function settleMissed(key, wentOut) {
  const m = missedPayments().find(x => x.key === key); if (!m) return closeSheet();
  const [kind, id, d] = key.split('|'), obj = kind === 'b' ? state.bills.find(b => b.id === id) : state.debts.find(x => x.id === id); if (!obj) return closeSheet();
  obj.settled = [...(obj.settled || []).filter(x => x >= addDaysISO(todayISO(), -120)), d];
  const an = (acct(m.account) || {}).anchor;
  const covered = state.txns.some(t => t.account === m.account && t.source === 'import' && t.date >= m.date) || (an && !an.batch && an.date >= m.date);
  if (wentOut && !covered) {
    const t = { id: uid(), date: d, amount: r2(m.amount), catId: kind === 'b' ? (obj.toAccount ? 'transfer' : obj.catId || 'bills') : 'debtpay', note: kind === 'b' ? obj.name : `${obj.name} payment`, desc: '', source: 'manual', account: m.account, created: Date.now() };
    if (kind === 'b') { t.billId = obj.id; if (obj.toAccount) t.toAccount = obj.toAccount; } else t.debtId = obj.id;
    state.txns.push(t);
    if (kind === 'd') applyDebtPayment(obj, m.amount, d);
  } else if (wentOut && kind === 'd') applyDebtPayment(obj, m.amount, d);
  save(); closeSheet(); render(); toast(wentOut ? 'Noted ✓' : 'Skipped this time ✓');
}

function safeWhySheet() {
  const s = safeToSpend(); if (!s) return;
  const evs = s.events;
  openSheet(`<h2>How “safe to spend” works</h2>
    <p class="small muted" style="margin-top:0">It's what's left in your everyday account${s.accs.length > 1 ? 's' : ''} once everything due before ${s.pay.name ? `${esc(s.pay.name)} on ` : ''}${fmtDay(s.pay.date)} has gone out.</p>
    <table class="data">
      ${s.accs.map(a => `<tr><td>${ACC_EMOJI[a.type] || '🏦'} In ${esc(a.name)} now</td><td class="n">${money(balanceOf(a))}</td></tr>`).join('')}
      ${evs.map(e => `<tr class="tap" data-act="${e.ref ? e.ref.act : ''}" data-id="${e.ref ? e.ref.id : ''}"><td>${e.amount < 0 ? '−' : '+'} ${esc(e.label)} <span class="muted tiny">${fmtDay(e.date)}${s.accs.length > 1 ? ' · ' + esc(e.account) : ''}</span></td><td class="n ${e.amount > 0 ? 'good' : ''}">${e.amount > 0 ? '+' : '−'}${money(Math.abs(e.amount))}</td></tr>`).join('')}
      ${s.buffer ? `<tr><td>− Kept back as a safety buffer <span class="muted tiny">(change it in each account)</span></td><td class="n">−${money(s.buffer)}</td></tr>` : ''}
      ${s.dips.map(d => `<tr><td>− ${esc(d.name)} dips before money comes in, so this much isn't free yet</td><td class="n">−${money(d.amount)}</td></tr>`).join('')}
      <tr><td><b>Safe to spend</b></td><td class="n"><b class="${s.safe < 0 ? 'bad' : 'good'}">${s.safe < 0 ? '−' : ''}${money(Math.abs(s.safe))}</b></td></tr></table>
    ${evs.length ? '<p class="tiny muted">Tap anything above to change it.</p>' : '<p class="small muted">Nothing is due before then. Add your bills in Plan so they are taken into account.</p>'}
    <p class="tiny muted">Only counts bills, income, savings moves and debt payments you've told the app about, and your own accounts you spend from (current and cash). Savings, money set aside in pots and shared accounts (like a joint account) aren't included.</p>
    <button class="btn block" data-act="close-sheet">Got it</button>`);
}

function whyLowSheet(id) {
  const a = acct(id); if (!a) return;
  const f = forecast(a, 45), safety = floorOf(a), potAmt = potsTotal(a.id);
  const evs = f.events.filter(e => e.date <= f.low.date);
  const firstBelow = f.series.find(x => x.bal < safety);
  const need = r2(safety - f.low.bal), days = daysBetween(todayISO(), f.low.date);
  const everyday = r2((Number(a.weekly) || 0) / 7 * days);
  openSheet(`<h2>Why ${esc(a.name)} could run low</h2>
    <p class="small" style="margin-top:0">It has <b>${money(balanceOf(a))}</b> now. Here's what the app expects up to ${fmtDay(f.low.date)}, when it's lowest:</p>
    <table class="data">${evs.map(e => `<tr class="tap" data-act="${e.ref ? e.ref.act : ''}" data-id="${e.ref ? e.ref.id : ''}"><td>${fmtDay(e.date)}</td><td>${esc(e.label)}</td><td class="n ${e.amount > 0 ? 'good' : ''}">${e.amount > 0 ? '+' : '−'}${money(Math.abs(e.amount))}</td></tr>`).join('')}
      ${everyday ? `<tr><td></td><td>Everyday spending (about ${money(a.weekly, true)}/week)</td><td class="n">−${money(everyday)}</td></tr>` : ''}
      <tr><td></td><td><b>Lowest point</b></td><td class="n"><b class="bad">${money(f.low.bal)}</b></td></tr></table>
    <div class="banner warn" style="margin-top:12px">To stay above your ${money(safety, true)} safety level${potAmt ? ` (including ${money(potAmt, true)} set aside in ${potsOf(a.id).map(p => esc(p.name)).join(' and ')})` : ''}, put about <b>${money(Math.ceil(need), true)}</b> into ${esc(a.name)} before ${fmtDay(firstBelow ? firstBelow.date : f.low.date)}.</div>
    <p class="tiny muted">If something's wrong, e.g. a bill that's really paid from another account or money in that's missing, tap it to fix it.${state.incomes.some(i => i.accountId === a.id || (i.alloc || []).some(x => x.to === a.id)) ? '' : ` No income is set up to go into ${esc(a.name)} yet; add it in Plan.`}</p>
    <div class="btn-row"><button class="btn primary" data-act="transfer-to" data-id="${a.id}">Move money in</button><button class="btn" data-act="acc-detail" data-id="${a.id}">Open account</button></div>`);
}

function foundSheet() {
  const bills = detectRecurring(), incs = detectIncome(), moves = detectTransfers();
  if (!bills.length && !incs.length && !moves.length) return toast('Nothing new found');
  ui.found = { bills, incs, moves };
  const row = (x, kind, i) => `<label class="check found-row"><input type="checkbox" id="f${kind}${i}" checked><span class="grow"><b>${esc(x.name)}</b> <span class="num ${kind === 'i' ? 'good' : ''}">${kind === 'i' ? '+' : ''}${money(x.amount)}</span><br><span class="tiny muted">${FREQ[x.freq].label} · seen ${x.count} times · ${esc(accountName(x.accountId))}</span></span></label>`;
  openSheet(`<h2>Found in your statements</h2>
    <p class="small muted" style="margin-top:0">Untick anything that's wrong. The rest goes into your plan, so the app knows what's coming in and out each month.</p>
    ${incs.length ? `<h3>Money coming in</h3>${incs.map((x, i) => row(x, 'i', i)).join('')}` : ''}
    ${bills.length ? `<h3>Regular bills & payments</h3>${bills.map((x, i) => row(x, 'b', i)).join('')}` : ''}
    ${moves.length ? `<h3>Regular moves between your accounts</h3>${moves.map((x, i) => row(x, 'm', i)).join('')}` : ''}
    <button class="btn primary block" data-act="found-save">Add ticked ones</button>
    <p class="tiny muted">Unticked ones won't be suggested again. You can change amounts and dates later in Plan.</p>`);
}
function saveFound() {
  if (!ui.found) return closeSheet();
  const { bills, incs, moves } = ui.found; let n = 0; ui.found = null;
  const have = x => state.bills.some(b => b.match && b.match === x.match && b.accountId === x.accountId && Math.abs(b.amount - x.amount) <= Math.max(1, x.amount * 0.15));
  const dis = new Set(state.settings.dismissed || []);
  moves.forEach((x, i) => {
    if ($(`#fm${i}`).checked && !have(x)) { state.bills.push({ id: uid(), name: x.name, emoji: '🔁', amount: x.amount, freq: x.freq, start: x.start, accountId: x.accountId, toAccount: x.toAccount, catId: 'transfer', renewal: '', match: x.match }); n++; }
    dis.add(x.key);
  });
  bills.forEach((x, i) => {
    if ($(`#fb${i}`).checked && !have(x)) { state.bills.push({ id: uid(), name: x.name, emoji: billEmoji(x.name, x.catId), amount: x.amount, freq: x.freq, start: x.start, accountId: x.accountId, catId: x.catId, renewal: '', match: x.match }); n++; }
    dis.add(x.key);
  });
  incs.forEach((x, i) => {
    if ($(`#fi${i}`).checked && !state.incomes.some(o => o.match && o.match === x.match && o.accountId === x.accountId)) { upsertIncome(null, { name: x.name, emoji: /CHILD BENEFIT/i.test(x.match) ? '👶' : /salary/i.test(x.name) ? '💼' : '💰', amount: x.amount, freq: x.freq, start: x.start, accountId: x.accountId, match: x.match, alloc: [], ...(x.day ? { day: x.day, workday: x.workday || 'before' } : {}) }); n++; }
    dis.add('inc:' + x.key);
  });
  state.settings.dismissed = [...dis];
  save(); closeSheet(); render(); toast(n ? `Added ${n} to your plan ✓` : 'Done');
}

// what's inside a category this month (e.g. Bills: council tax, energy, life cover…), with last month alongside
function insideCategory(catId, all, prevPs) {
  const c = cat(catId); if (!c || c.kind !== 'spend') return '';
  const label = t => { const b = state.bills.find(b => !b.toAccount && billMatch(b, t)); return b ? b.name : txnTitle(t); };
  const groups = {};
  for (const t of all.filter(t => t.catId === catId)) { const k = label(t); groups[k] = r2((groups[k] || 0) + t.amount); }
  const before = {};
  if (prevPs[0]) for (const t of prevPs[0].filter(t => t.catId === catId)) { const k = label(t); before[k] = r2((before[k] || 0) + t.amount); }
  const rows = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '';
  return `<div class="card"><div class="card-head"><h2>${c.emoji} Inside ${esc(c.name)}</h2><button class="link small" data-act="filter-clear">Close</button></div>
    <table class="data"><tr><th></th><th class="n">This month</th><th class="n">Before</th></tr>${rows.slice(0, 15).map(([k, v]) => { const pv = before[k]; const up = pv != null && v - pv >= 1; return `<tr><td>${esc(k)}</td><td class="n">${money(v)}</td><td class="n muted">${pv != null ? money(pv) : '—'}${up ? ' <span class="bad">↑</span>' : ''}</td></tr>`; }).join('')}</table></div>`;
}
function viewSpending() {
  const p = periodFor(ui.offset), shared = state.accounts.filter(isShared);
  const scope = shared.length ? (ui.scope || 'mine') : 'mine';
  let tx = txnsIn(p, scope);
  const spent = sumKind(tx, 'spend');
  // 6-month trend ending at this period
  const bars = [];
  for (let i = 5; i >= 0; i--) { const q = periodFor(ui.offset - i); bars.push({ x: q.startD.getDate() > 1 ? `${q.startD.getDate()} ${MONTHS[q.startD.getMonth()]}` : MONTHS[q.startD.getMonth()], label: q.label, y: sumKind(txnsIn(q, scope), 'spend') }); }
  if (ui.filterCat) tx = tx.filter(t => t.catId === ui.filterCat);
  if (ui.filterAcc) tx = tx.filter(t => t.account === ui.filterAcc || t.toAccount === ui.filterAcc);
  if (ui.search) { const q = ui.search.toUpperCase(); tx = tx.filter(t => `${t.note} ${t.desc}`.toUpperCase().includes(q)); }
  tx.sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const groups = {};
  for (const t of tx) (groups[t.date] = groups[t.date] || []).push(t);
  const filteredTotal = r2(sum(tx.filter(t => kindOf(t) === 'spend'), t => t.amount));

  const all = txnsIn(p, scope);
  const cats = spendCats().map(c => ({ c, spent: r2(sum(all.filter(t => t.catId === c.id && !(t.billId && flexCat(c.id) && t.amount > 0)), t => t.amount)), bills: r2(sum(all.filter(t => t.catId === c.id && t.billId && flexCat(c.id) && t.amount > 0), t => t.amount)) })).filter(r => Math.abs(r.spent) > 0.004 || r.bills > 0 || r.c.budget > 0).sort((a, b) => b.spent - a.spent);
  const shownCats = ui.allCats ? cats : cats.slice(0, 5), refundsBack = r2(sum(all.filter(t => t.catId === 'refund' && t.amount < 0), t => t.amount));
  // compare with the previous 3 months that have anything in them
  const prevPs = [1, 2, 3].filter(i => scope !== 'mine' || ownCover(periodFor(ui.offset - i).start, periodFor(ui.offset - i).end)).map(i => txnsIn(periodFor(ui.offset - i), scope)).filter(t => t.length);
  const usual = id => prevPs.length >= 2 ? r2(sum(prevPs, tx => sum(tx.filter(t => t.catId === id), t => t.amount)) / prevPs.length) : null;
  const lastData = state.txns.filter(t => inScope(t, 'mine') && !isDebtId(t.account) && t.date >= p.start && t.date <= todayISO()).map(t => t.date).sort().pop();
  const pvOwn = state.txns.filter(t => inScope(t, 'mine') && !isDebtId(t.account) && t.date >= periodFor(-1).start && t.date <= periodFor(-1).end).map(t => t.date).sort();
  const sameP = ui.offset === 0 && lastData && pvOwn.length >= 3 && ownCover(periodFor(-1).start, addDaysISO(periodFor(-1).start, daysBetween(p.start, lastData)) < periodFor(-1).end ? addDaysISO(periodFor(-1).start, daysBetween(p.start, lastData)) : periodFor(-1).end) ? (() => { const pv = periodFor(-1), dn = daysBetween(p.start, lastData); return { from: pv.start, to: addDaysISO(pv.start, dn) < pv.end ? addDaysISO(pv.start, dn) : pv.end }; })() : null;

  const trend = (id, sp) => { if (sameP && scope === 'mine') { const u = r2(catSpent(id, sameP.from, sameP.to)); const d = r2(sp - u); if (Math.abs(d) < 10 || (u > 0 && Math.abs(d) / u < 0.15)) return ''; return `<div class="tiny ${d > 0 ? 'bad' : 'good'}">${d > 0 ? '↑' : '↓'} ${money(Math.abs(d), true)} ${d > 0 ? 'more' : 'less'} than this point last month (${money(u, true)})</div>`; } const u = usual(id); if (u == null || (ui.offset === 0 && daysBetween(p.start, todayISO()) < daysBetween(p.start, p.end) - 3)) return ''; const d = r2(sp - u); if (Math.abs(d) < Math.max(15, u * 0.2)) return ''; return `<div class="tiny ${d > 0 ? 'bad' : 'good'}">${d > 0 ? '↑' : '↓'} ${money(Math.abs(d), true)} ${d > 0 ? 'more' : 'less'} than usual (${money(u, true)})${ui.offset === 0 && d > 0 ? ' so far' : ''}</div>`; };
  const where = cats.length ? `<div class="card"><div class="card-head"><h2>Where it went</h2><button class="link small" data-act="tab" data-tab="budget">Limits</button></div>` + shownCats.map(({ c, spent: sp }) => `
      <div class="cat-row tap" data-act="filter-cat" data-id="${c.id}"><div class="row"><span class="emoji">${c.emoji}</span><div class="grow"><div class="row between"><span>${esc(c.name)}</span><span class="num">${money(sp)}${c.budget > 0 && scope === 'mine' ? `<span class="muted small"> / ${money(c.budget, true)}</span>` : ''}</span></div>
      ${scope === 'mine' ? budgetBar(sp, c.budget) : ''}${trend(c.id, sp)}</div></div></div>`).join('') + (refundsBack < -0.004 ? `<div class="cat-row tap" data-act="filter-cat" data-id="refund"><div class="row"><span class="emoji">↩️</span><div class="grow"><div class="row between"><span>Refunds</span><span class="num good">${money(refundsBack)}</span></div></div></div></div>` : '') + (cats.length > 5 ? `<button class="link small" data-act="all-cats">${ui.allCats ? 'Show fewer' : `Show all ${cats.length}`}</button>` : '') + `</div>` : '';
  const sharedName = shared.length === 1 ? `${ACC_EMOJI[shared[0].type] || '👫'} ${esc(shared[0].name)}` : '👫 Shared';
  const scopeBar = shared.length ? `<div class="seg" style="margin-bottom:6px"><button class="${scope === 'mine' ? 'on' : ''}" data-act="scope" data-s="mine">My money</button><button class="${scope === 'shared' ? 'on' : ''}" data-act="scope" data-s="shared">${sharedName}</button><button class="${scope === 'all' ? 'on' : ''}" data-act="scope" data-s="all">Both</button></div>
    <p class="tiny muted" style="margin:0 0 12px">${scope === 'mine' ? 'Your own accounts and cards. Shared accounts are kept separate.' : scope === 'shared' ? 'Only what goes in and out of shared accounts.' : 'Everything together.'}</p>` : '';
  const insAll = ui.offset === 0 && scope === 'mine' ? insights() : [];
  return `<button class="btn primary block" style="margin-bottom:14px" data-act="go-import">＋ Add statements (PDF or CSV)</button>
  ${scopeBar}${insAll.length ? `<div class="card"><h2>How you're doing</h2>${insightsHTML(insAll)}</div>` : ''}
  ${ui.filterCat ? insideCategory(ui.filterCat, all, prevPs) : ''}
  <div class="period-nav"><button data-act="period" data-d="-1" aria-label="Previous month">‹</button><div style="text-align:center"><b>${esc(p.label)}</b><button class="link small" data-act="big-spend">${money(spent)} spent ›</button></div><button data-act="period" data-d="1" aria-label="Next month" ${ui.offset >= 0 ? 'disabled' : ''}>›</button></div>
  ${where}
  <div class="card"><h2>Last 6 months</h2>${barChart('trend', bars, 'Spending per month for the last six months', 5)}</div>
  <div class="card" id="txList"><h2>Transactions</h2>
    <div class="field-row"><select data-change="filter-cat" aria-label="Filter by category"><option value="">All categories</option>${state.categories.map(c => `<option value="${c.id}" ${ui.filterCat === c.id ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('')}</select>
    <input type="search" placeholder="Search…" value="${esc(ui.search)}" data-input="search" aria-label="Search"></div>
    ${state.accounts.length > 1 || cardDebts().length ? `<select style="margin-top:10px" data-change="filter-acc" aria-label="Filter by account">${accountOptions(ui.filterAcc, { cards: true, none: 'All accounts & cards' })}</select>` : ''}
    ${ui.filterCat || ui.search || ui.filterAcc ? `<p class="small muted">${tx.length} matching · ${money(filteredTotal)} spent</p>` : ''}
    ${ui.filterCat === 'other' && tx.length ? '<button class="btn primary block" style="margin-bottom:8px" data-act="fix-other">Sort these in one go</button>' : ''}
    ${tx.length ? Object.keys(groups).map(d => `<div class="day-head">${fmtDay(d)}</div><ul class="list">${groups[d].map(txnItem).join('')}</ul>`).join('') : '<p class="muted">Nothing here yet.</p>'}
  </div>`;
}

function viewDebts() {
  const ad = activeDebts(), all = state.debts;
  let out = '';
  if (!all.length) {
    return `<div class="card hero-card"><h2 style="font-size:1.2rem">Your way out of debt</h2><p class="small muted" style="margin-top:0">Add every credit card, loan, overdraft, car finance and Buy Now Pay Later. The app builds you a plan: what to pay on each one every month, the order to clear them, your debt-free date, and how to get there faster.</p>
      <button class="btn primary block" data-act="go-import">Add a card statement</button><button class="btn block" style="margin-top:8px" data-act="debt-form">Type a debt in</button></div>` + debtHelpCard();
  }
  const total = r2(sum(ad, d => d.balance)), mi = r2(sum(ad, monthlyInterest));
  const budget = planBudget(), mins = r2(sum(ad, minOf));
  const pl = plan(), strat = state.settings.strategy;
  const startTotal = r2(sum(all, d => Math.max(Number(d.startBalance) || 0, Number(d.balance) || 0)));
  const paidOff = r2(sum(all, d => Math.max(0, (Number(d.startBalance) || 0) - (Number(d.balance) || 0))));
  const pct = startTotal > 0 ? paidOff / startTotal : 0;

  // 1. where you are and where you're heading
  out += `<div class="card hero-card">`;
  if (!ad.length) out += `<h2 style="font-size:1.4rem">🎉 You're debt-free!</h2><p class="small">You paid off ${money(paidOff, true)}. Keep the cards at £0 and point those payments at savings instead.</p>`;
  else if (pl.never) out += `<div class="muted small">Total owed</div><div class="hero-num num">${money(total, true)}</div><div class="banner warn" style="margin:10px 0 0">${neverText(budget)}</div>`;
  else out += `<div class="muted small">Debt-free by</div><div class="hero-num">${fmtMonth(monthDate(pl.start, pl.months))}</div>
      <div class="small">${monthsText(pl.months)} to go · ${money(total, true)} left · interest now ${money(mi, true)} a month</div>`;
  if (ad.length && !pl.never && pl.rise) {
    const promos = ad.some(d => subsOf(d).some(x => x.until && x.until >= todayISO() && x.bal > 0.5 && x.after > x.promo));
    out += `<div class="banner warn small" style="margin:10px 0 0">⚠ ${pl.rise.month <= 1
      ? `Your lenders' minimum payments come to about <b>${money(pl.rise.need, true)} a month</b> at most, more than the ${money(budget, true)} in your plan. The dates here assume you pay at least the minimums; missing them means fees and marks on your credit file.`
      : `${promos ? 'As the 0% deals end, your' : 'Your'} lenders' minimum payments go up. From <b>${fmtMonth(pl.rise.date)}</b> they rise above the ${money(budget, true)} in your plan, to as much as about <b>${money(pl.rise.need, true)} a month</b>. These dates assume you pay that.${promos ? ' To keep it lower, clear or move the 0% balances before their deals end.' : ''}`}</div>`;
  }
  if (paidOff > 0.5) out += `<div class="bar" style="margin-top:12px"><span style="width:${Math.min(100, pct * 100).toFixed(1)}%;background:var(--good)"></span></div><div class="tiny muted">${money(paidOff, true)} paid off since you started (${Math.round(pct * 100)}%)</div>`;
  if (ad.length && !pl.never && pl.series.length > 1) {
    const step = Math.max(1, Math.ceil(pl.series.length / 60));
    out += lineChart('payoff', pl.series.filter((_, k) => k % step === 0 || k === pl.series.length - 1).map(x => ({ x: fmtMonthShort(x.date), label: fmtMonth(x.date), y: x.total })), 'Projected total debt over time');
  }
  out += `</div>`;
  if (!ad.length) return out + debtCardsHTML(pl) + debtHelpCard();

  for (const g of splitGroups()) out += `<div class="banner"><div class="small">🧩 <b>${esc(splitBase(g[0]))}</b> is entered as ${g.length} separate debts (${g.map(d => money(d.balance, true)).join(', ')}). As one card, payments are planned the way the lender applies them: highest rate first, then the deal that ends soonest.</div><button class="btn primary block" style="margin-top:8px" data-act="merge-split" data-id="${g.map(d => d.id).join(',')}">Merge into one card</button></div>`;
  // 2. this month: exactly what to pay
  const m0 = todayISO().slice(0, 7);
  const rowsTotal = r2(sum(ad, d => (pl.per[d.id] || {}).first || 0));
  out += `<div class="card"><div class="card-head"><h2>This month's payments</h2><span class="muted small">${money(rowsTotal || budget, true)} in total</span></div>
    <p class="tiny muted" style="margin-top:-6px">${strat === 'snowball' ? 'Minimums on everything, and the rest to the smallest balance.' : 'Minimums on everything, and the rest to the highest interest rate. That costs least overall.'}</p>
    <ul class="list">${ad.map(d => ({ d, pay: (pl.per[d.id] || {}).first || 0, paid: paidThisMonth(d, m0) })).sort((a, b) => b.pay - a.pay).map(({ d, pay, paid }) => {
      const min = Math.max(minOf(d), (pl.per[d.id] || {}).min1 || 0), extra = r2(pay - Math.min(min, pay));
      return `<li data-act="debt-detail" data-id="${d.id}"><span class="emoji">${paid >= pay - 0.5 && pay > 0 ? '✅' : /loan|finance/i.test(d.type || '') ? (/\bcar\b|vehicle/i.test(`${d.name} ${d.type}`) || /car finance/i.test(d.type || '') ? '🚗' : '🏦') : '💳'}</span><div class="grow"><div class="title">${esc(d.name)}</div><div class="muted tiny">${extra > 0.5 ? `${money(min)} ${/loan|finance/i.test(d.type || '') ? 'usual payment' : 'minimum'} + <b>${money(extra)} extra</b>` : /loan|finance/i.test(d.type || '') ? 'Usual payment' : 'Minimum payment'}${d.payDay ? ` · due around the ${ordinal(d.payDay)}` : ''}${paid ? ` · <span class="good">${money(paid)} paid so far</span>` : ''}</div></div><div class="num"><b>${money(pay)}</b></div></li>`;
    }).join('')}</ul>
    ${budget < mins - 0.005 ? `<div class="banner warn small">⚠ Your plan (${money(budget)}) is less than the minimum payments (${money(mins)}). Missing minimums means fees and damage to your credit file.</div>` : ''}
    <p class="tiny muted" style="margin-bottom:0">Ticks itself off when the payment shows up in a statement, or tap a debt to record it.</p></div>`;

  // 3. the order to clear them
  if (!pl.never) {
    const order = ad.map(d => ({ d, m: (pl.per[d.id] || {}).month })).sort((a, b) => (a.m ?? 1e9) - (b.m ?? 1e9));
    out += `<div class="card"><h2>The order to clear them</h2><ol class="steps road">${order.map((o, k) => {
      const nxt = order[k + 1];
      return `<li data-act="debt-detail" data-id="${o.d.id}"><span class="step-n">${k + 1}</span><div class="grow"><b>${esc(o.d.name)}</b> <span class="muted small">${money(o.d.balance, true)} at ${rateOn(o.d, todayISO())}%</span>
        <div class="small">Cleared <b>${o.m != null ? fmtMonthYr(monthDate(pl.start, o.m)) : '—'}</b>${o.m != null ? ` <span class="muted">(${monthsText(o.m)})</span>` : ''}</div>
        ${nxt ? `<div class="tiny muted">Then what you were paying on it goes to the next debt in line.</div>` : ''}</div></li>`;
    }).join('')}<li class="done"><span class="step-n">🎉</span><div class="grow"><b>Debt-free</b> · ${fmtMonth(monthDate(pl.start, pl.months))}<div class="tiny muted">${money(pl.totalInterest, true)} interest still to pay along the way</div></div></li></ol>
      <div class="seg" style="margin:10px 0 0"><button class="${strat !== 'snowball' ? 'on' : ''}" data-act="strategy" data-s="avalanche">Highest interest first</button><button class="${strat === 'snowball' ? 'on' : ''}" data-act="strategy" data-s="snowball">Smallest balance first</button></div>
      <p class="tiny muted" style="margin:6px 0 0">${(() => { const other = simulate(ad, budget, strat === 'snowball' ? 'avalanche' : 'snowball'); const d = r2(other.totalInterest - pl.totalInterest); return other.never ? '' : strat === 'snowball' ? `Highest interest first would cost ${money(Math.abs(d), true)} ${d < 0 ? 'less' : 'more'} in interest. Smallest first gives quicker wins, which some people find keeps them going.` : (() => { const firstA = Math.min(...Object.values(pl.per).map(x => x.month ?? 1e9)), firstS = Math.min(...Object.values(other.per).map(x => x.month ?? 1e9)); return Math.abs(d) < 5 ? 'Both ways cost about the same here.' : d > 0 ? `Smallest balance first would cost ${money(d, true)} more in interest${firstS < firstA ? `, but clears your first debt ${monthsText(firstA - firstS)} sooner` : ''}.` : `Smallest balance first would actually cost ${money(-d, true)} less here.`; })(); })()}</p></div>`;
  }

  // 4. speed it up
  const maxX = pl.never ? 1000 : Math.max(300, Math.ceil(Math.max(0, neededPayment(24) - budget) / 50) * 50);
  out += `<div class="card"><h2>🚀 Get there faster</h2>
    <label class="field"><span>Total I can pay towards debts each month (£)</span><input type="text" inputmode="decimal" value="${budget.toFixed(2)}" data-change="plan-budget"></label>
    <p class="tiny muted" style="margin-top:-6px">Minimums add up to ${money(mins)}${debtsWithoutPayment().length ? ` (some debts have no payment set)` : ''}.</p>
    <label class="field"><span>Try paying extra each month: <b id="xtraV">£0</b></span><input type="range" id="xtra" min="0" max="${Math.min(2000, Math.max(300, Math.round(maxX / 10) * 10))}" step="10" value="0"></label>
    <label class="field"><span>And a one-off payment now, e.g. a bonus or tax refund (£)</span><input type="text" inputmode="decimal" id="lump" placeholder="0"></label>
    <div id="boostOut" class="banner small">Move the slider to see how much sooner you'd be debt-free.</div>
    <button class="btn primary block" id="boostApply" data-act="boost-apply" hidden>Make this my plan</button>
    <h3>Pick a finish line</h3><table class="data"><tr><th>Debt-free in</th><th class="n">Pay each month</th></tr>${[24, 36, 60, 120].map(m => { const need = neededPayment(m); return need > budget + 4 || pl.never || pl.months > m ? `<tr class="tap" data-act="set-plan-budget" data-v="${need}"><td>${m / 12} years · ${fmtMonthYr(monthDate(pl.start, m))}</td><td class="n"><b>${money(need, true)}</b> <span class="link small">Use</span></td></tr>` : ''; }).join('') || `<tr><td colspan="2" class="muted small">You're already on course for under 2 years. Brilliant.</td></tr>`}</table>
    ${extraIdeasHTML(pl)}</div>`;

  // 5. cut the interest
  out += interestIdeasHTML(pl, budget);

  // 6. minimums only vs your plan
  if (mins > 0 && budget > mins + 1) {
    const mo = simulate(ad, mins, strat, { minsOnly: true });
    out += `<div class="card"><h2>Why paying more than the minimum matters</h2><table class="data"><tr><th></th><th class="n">Debt-free</th><th class="n">Interest</th></tr>
      <tr><td>Minimums only <span class="tiny muted">(${money(mins, true)} now, shrinking as balances fall)</span></td><td class="n">${mo.never ? '<span class="bad">Decades</span>' : `${fmtMonthYr(monthDate(mo.start, mo.months))}<div class="tiny muted">${monthsText(mo.months)}</div>`}</td><td class="n bad">${mo.never ? '—' : money(mo.totalInterest, true)}</td></tr>
      <tr><td><b>Your plan</b> (${money(budget, true)}/mo)</td><td class="n"><b>${pl.never ? '—' : fmtMonthYr(monthDate(pl.start, pl.months))}</b>${pl.never ? '' : `<div class="tiny muted">${monthsText(pl.months)}</div>`}</td><td class="n">${pl.never ? '—' : money(pl.totalInterest, true)}</td></tr></table>
      ${!mo.never && !pl.never && mo.totalInterest > pl.totalInterest ? `<p class="small good" style="margin-bottom:0">Your plan saves <b>${money(mo.totalInterest - pl.totalInterest, true)}</b> in interest and gets you there ${monthsText(mo.months - pl.months)} sooner.</p>` : ''}</div>`;
  }

  // 7. milestones
  out += milestonesHTML(pl, startTotal, paidOff);
  out += fiveYearsHTML();
  out += `<h2 class="section">Your debts</h2>` + debtCardsHTML(pl) + debtHelpCard();
  return out;
}
function debtCardsHTML(pl) {
  const all = state.debts; let out = '';
  const sorted = [...all].sort((a, b) => (b.balance > 0) - (a.balance > 0) || rateOn(b, todayISO()) - rateOn(a, todayISO()));
  out += sorted.map(d => {
    const per = pl.per[d.id], rate = rateOn(d, todayISO());
    const paidPct = d.startBalance > 0 ? Math.max(0, Math.min(1, 1 - d.balance / d.startBalance)) : 0;
    const clears = d.balance <= 0.005 ? '<span class="good">Cleared ✓</span>' : per && per.month ? fmtMonthYr(monthDate(pl.start, per.month)) : '—';
    const promo = !hasParts(d) && d.promoEnd && todayISO() <= promoUntil(d, d.promoEnd) ? `<span class="pill">${Number(d.promoApr) || 0}% until ${fmtDay(d.promoEnd)}</span>` : '';
    return `<div class="card debt-card" data-act="debt-detail" data-id="${d.id}">
      <div class="row between"><div><b>${esc(d.name)}</b> ${promo}</div><div class="big-num num">${money(d.balance, true)}</div></div>
      <div class="bar"><span style="width:${(paidPct * 100).toFixed(1)}%;background:var(--good)"></span></div>
      <div class="muted tiny">${Math.round(paidPct * 100)}% paid off since you started tracking</div>
      ${hasParts(d) ? subsHTML(d) : ''}
      <div class="debt-meta"><div><div class="label">${hasParts(d) ? 'Top rate' : 'APR'}</div><div class="value">${rate}%</div></div><div><div class="label">Interest / mo</div><div class="value ${monthlyInterest(d) > 0 ? 'bad' : ''}">${money(monthlyInterest(d))}</div></div><div><div class="label">Clears</div><div class="value">${clears}</div></div></div>
    </div>`;
  }).join('');
  out += `<button class="btn block" data-act="debt-form">+ Add a debt</button>`;
  return out;
}


function subsHTML(d) {
  const today = todayISO();
  return `<ul class="subs">${payOrder(subsOf(d), today).filter(x => x.bal > 0.005).map(x => `<li><span class="num">${money(x.bal)}</span><span class="muted">${x.rest ? `standard rate ${x.after}%` : x.until && today <= x.until ? `${x.promo}% until ${fmtDay(x.set || x.until)}${x.until !== x.set && x.set ? '*' : ''}` : `${subRate(x, today)}% (deal ended)`}</span></li>`).join('')}</ul>${subsOf(d).some(x => x.set && x.until !== x.set) ? `<div class="tiny muted">* runs to the next statement after that date</div>` : ''}`;
}
function paidThisMonth(d, m0) {
  const inMonth = x => x.date && x.date.slice(0, 7) === m0;
  const logged = sum((d.log || []).filter(l => l.kind === 'payment' && !l.extra && inMonth(l)), l => l.amount);
  const key = merchantKey(d.name);
  const fromBank = sum(state.txns.filter(t => t.catId === 'debtpay' && !t.extra && inMonth(t) && t.amount > 0 && (t.debtId ? t.debtId === d.id : hasWords(`${t.desc || ''} ${t.note || ''}`, d.name) || (key && hasWords(t.desc || '', key)))), t => t.amount);
  const onCard = sum(state.txns.filter(t => t.account === d.id && inMonth(t) && t.amount < 0 && !['interest', 'refund'].includes(t.catId) && !/REFUND|RETURN|REVERSAL|CASHBACK|REWARD/i.test(t.desc || '')), t => -t.amount);
  return r2(Math.max(logged, fromBank, onCard));
}
// ideas for finding extra money, from your own spending, each with what it would do for your debt-free date
function extraIdeasHTML(pl) {
  if (pl.never) return '';
  const ideas = [], prev = [1, 2, 3].map(i => txnsIn(periodFor(-i), 'mine')).filter(t => t.length);
  const avg = id => prev.length ? r2(sum(prev, tx => sum(tx.filter(t => t.catId === id), t => t.amount)) / prev.length) : 0;
  const CUT = { eating: 'Eat out or get takeaways a bit less', shopping: 'Trim shopping', fun: 'Go out a bit less', subs: 'Cancel a subscription or two', cash: 'Take out less cash', gifts: 'Set a gifts limit' };
  for (const [id, txt] of Object.entries(CUT)) { const a = avg(id); if (a >= 30) ideas.push({ icon: cat(id).emoji, text: `${txt}: you average ${money(a, true)} a month`, amount: Math.max(10, Math.round(a * 0.25 / 5) * 5), how: 'a quarter less' }); }
  for (const b of state.bills) { const r = priceRise(b); if (r && !sharedAcc(b.accountId)) ideas.push({ icon: '📈', text: `Shop around for ${esc(b.name)}: it went up ${money(r.diff)}`, amount: Math.max(5, Math.round(r.diff)), how: 'getting back to the old price' }); }
  const fees = prev.length ? r2(sum(prev, tx => sum(tx.filter(t => t.catId === 'interest' && !isDebtId(t.account)), t => t.amount)) / prev.length) : 0;
  if (fees >= 5) ideas.push({ icon: '💸', text: `Avoid bank charges and overdraft interest: about ${money(fees, true)} a month lately`, amount: Math.round(fees), how: 'no more charges' });
  if (!ideas.length) return prev.length ? '' : `<p class="tiny muted" style="margin-bottom:0">Add 2–3 months of bank statements and the app will suggest where extra money could come from.</p>`;
  const rows = ideas.map(x => ({ ...x, s: plan(x.amount) })).filter(x => !x.s.never).sort((a, b) => b.amount - a.amount).slice(0, 5);
  return `<h3>Where the extra could come from</h3><ul class="list">${rows.map(x => `<li data-act="boost-try" data-v="${x.amount}"><span class="emoji">${x.icon}</span><div class="grow"><div class="small">${x.text}</div><div class="tiny muted">${money(x.amount, true)} a month (${x.how}) → <b class="good">${monthsText(Math.max(0, pl.months - x.s.months))} sooner, ${money(pl.totalInterest - x.s.totalInterest, true)} less interest</b></div></div><span class="link small">Try</span></li>`).join('')}</ul>`;
}
// what's left of one deal's balance when it ends, paying `pay` a month on that card (the lender takes the highest rate first)
function subLeftAt(d, x, pay) {
  if (!x.id) return Math.max(0, r2(Number(d.balance) - pay * Math.max(1, Math.round(daysBetween(todayISO(), x.until) / 30.4))));
  const months = Math.max(1, Math.ceil(daysBetween(todayISO(), x.until) / 30.4));
  const sm = simulate([d], pay, 'avalanche', { maxMonths: months + 1, trackSub: [d.id, x.id], noPaidNow: false });
  const row = [...sm.series].reverse().find(r => r.sub != null && iso(r.date) <= x.until) || sm.series[sm.series.length - 1];
  return row && row.sub != null ? row.sub : 0;
}
function subNeed(d, x) {
  let lo = 1, hi = Number(d.balance) + 1;
  for (let i = 0; i < 25 && hi - lo > 1; i++) { const mid = (lo + hi) / 2; if (subLeftAt(d, x, mid) <= 1) hi = mid; else lo = mid; }
  return Math.ceil(hi / 5) * 5;
}
// cheaper ways to owe the same money: 0% balance transfers, promos ending, one consolidation loan
function interestIdeasHTML(pl, budget) {
  const ad = activeDebts(), today = todayISO(), out = [];
  for (const { d, x } of dealsEnding(150)) {
    const months = Math.max(1, Math.round(daysBetween(today, x.until) / 30.4));
    out.push(`<li data-act="debt-detail" data-id="${d.id}"><span class="emoji">⏰</span><div class="grow small"><b>${money(x.bal, true)}</b> on <b>${esc(d.name)}</b> at ${x.promo}% ends ${dealEndText(d, x)}, then it goes up to <b class="bad">${x.after}%</b>. ${(() => { const now = (pl.per[d.id] || {}).first || plannedPayment(d), left = subLeftAt(d, x, now), need = left > 1 ? subNeed(d, x) : now, more = left > 1 ? r2(need - now) : 0; return more > 1 ? `To clear that part in time you'd need about <b>${money(need, true)} a month</b> on ${esc(d.name)} (your plan puts ${money(now, true)} there now). If that's too much, move what's left to another 0% deal before it ends.` : `Your plan already clears it in time.`; })()}</div></li>`);
  }
  if (!pl.never) for (const d of ad) {
    const rate = rateOn(d, today);
    if (!/card|store|overdraft/i.test(d.type || 'card') || rate < 15 || d.balance < 300) continue;
    const moved = ad.map(x => x.id === d.id ? { ...x, parts: undefined, stmtDay: null, balance: r2(x.balance * 1.03), promoApr: 0, promoEnd: iso(new Date(new Date().getFullYear(), new Date().getMonth() + 24, new Date().getDate())) } : x);
    const s = simulate(moved, budget, state.settings.strategy), save = r2(pl.totalInterest - s.totalInterest);
    if (!s.never && save > 50) out.push(`<li><span class="emoji">🔄</span><div class="grow small">Moving <b>${esc(d.name)}</b> (${money(d.balance, true)} at ${rate}%) to a <b>0% balance transfer card</b> could save about <b class="good">${money(save, true)}</b> in interest${s.months < pl.months ? ` and clear everything ${monthsText(pl.months - s.months)} sooner` : ''}. <span class="tiny muted">Assumes 0% for 24 months and a 3% fee. Check you're likely to be accepted with an eligibility checker first; it won't affect your credit score.</span></div></li>`);
  }
  const avgRate = sum(ad, d => d.balance * rateOn(d, today)) / Math.max(1, sum(ad, d => d.balance));
  return `<div class="card"><h2>✂️ Cut the interest</h2>
    ${out.length ? `<ul class="list">${out.join('')}</ul>` : `<p class="small muted" style="margin-top:0">${avgRate >= 15 ? 'Add each card’s interest rate to see if a 0% balance transfer could save you money.' : 'Nothing obvious to switch right now.'}</p>`}
    <h3>Could one cheaper loan help?</h3>
    <p class="tiny muted" style="margin-top:-4px">Your debts average about ${avgRate.toFixed(1)}% interest. A consolidation loan only helps if its rate is lower, and only if the cards then stay at £0.</p>
    <div class="field-row"><label class="field"><span>Loan rate (APR %)</span><input type="text" inputmode="decimal" id="clRate" value="${avgRate > 12 ? '11.9' : Math.max(5, avgRate - 3).toFixed(1)}"></label><label class="field"><span>Over (years)</span><input type="text" inputmode="numeric" id="clYears" value="${pl.never ? 5 : Math.max(1, Math.min(7, Math.round(pl.months / 12)))}"></label></div>
    <div id="clOut" class="banner small">${consolidationText()}</div></div>`;
}
function consolidationText() {
  const rateBox = parseMoney(($('#clRate') || {}).value || '11.9') || 0;
  const ad = activeDebts().filter(d => rateOn(d, todayISO()) > rateBox || (d.parts || []).some(x => (x.after || d.apr) > rateBox)), P = r2(sum(ad, d => d.balance)); if (!P) return 'None of your debts cost more than that rate, so a loan at it wouldn\'t help.';
  const pl0 = plan(), defYears = pl0.never ? 5 : Math.max(1, Math.min(7, Math.round(pl0.months / 12)));
  const rate = parseMoney(($('#clRate') || {}).value || '11.9'), yrs = Math.max(1, Math.min(10, parseInt(($('#clYears') || {}).value || String(defYears), 10) || defYears)), n = yrs * 12;
  const rm = (rate || 0) / 100 / 12, pay = rm ? P * rm / (1 - Math.pow(1 + rm, -n)) : P / n, interest = r2(pay * n - P);
  const pl = pl0, theirs = r2(sum(ad, d => (pl.per[d.id] || {}).interest || 0)), all = ad.length === activeDebts().length;
  return `${all ? '' : `Only the debts dearer than ${rate}% (${ad.map(d => esc(d.name)).join(', ')}). `}One loan of ${money(P, true)} at ${rate}% over ${yrs} year${yrs > 1 ? 's' : ''}: <b>${money(pay, true)} a month</b>, ${money(interest, true)} interest in total.` +
    (pl.never ? '' : ` Left as they are, your plan pays about ${money(theirs, true)} interest on ${all ? 'them' : 'those'}. ${interest < theirs - 50 ? `<b class="good">The loan would cost about ${money(theirs - interest, true)} less</b>, if you can get that rate and the cards then stay at £0.` : 'The loan would not save you money at that rate.'}`);
}
function milestonesHTML(pl, startTotal, paidOff) {
  if (!startTotal) return '';
  const when = frac => { if (paidOff >= startTotal * frac - 0.5) return 'done'; if (pl.never) return null; const target = startTotal * (1 - frac); const k = pl.series.findIndex(x => x.total <= target + 0.5); return k >= 0 ? monthDate(pl.start, k) : null; };
  const firstClear = state.debts.some(d => d.startBalance > 0 && d.balance <= 0.005) ? 'done' : (() => { const ms = Object.values(pl.per).map(x => x.month).filter(x => x != null); return ms.length ? monthDate(pl.start, Math.min(...ms)) : null; })();
  const items = [['First debt cleared', firstClear], ['£1,000 paid off', paidOff >= 1000 ? 'done' : when(Math.min(1, 1000 / startTotal))], ['A quarter paid off', when(0.25)], ['Halfway there', when(0.5)], ['Three quarters', when(0.75)], ['Debt-free', when(1)]];
  return `<div class="card"><h2>🏁 Milestones</h2><ul class="list">${items.map(([t, w]) => `<li style="cursor:default"><span class="emoji">${w === 'done' ? '✅' : '⬜'}</span><div class="grow">${t}</div><div class="small ${w === 'done' ? 'good' : 'muted'}">${w === 'done' ? 'Done!' : w ? fmtMonthYr(w) : '—'}</div></li>`).join('')}</ul></div>`;
}
function debtHelpCard() {
  return `<div class="card"><h2>Free, confidential help</h2><p class="small muted" style="margin-top:0">If the payments feel like too much, these charities can help for free, e.g. by talking to lenders or arranging lower payments. Never pay a company for debt advice.</p>
    <ul class="small" style="margin:0;padding-left:18px"><li><a href="https://www.stepchange.org" target="_blank" rel="noopener">StepChange</a></li><li><a href="https://nationaldebtline.org" target="_blank" rel="noopener">National Debtline</a></li><li><a href="https://www.citizensadvice.org.uk/debt-and-money/" target="_blank" rel="noopener">Citizens Advice</a></li><li><a href="https://www.moneyhelper.org.uk/en/money-troubles" target="_blank" rel="noopener">MoneyHelper</a> (government-backed)</li></ul></div>`;
}
function updateBoost() {
  const x = Number(($('#xtra') || {}).value || 0), lump = r2(parseMoney(($('#lump') || {}).value || '')) || 0, out = $('#boostOut'); if (!out) return;
  $('#xtraV').textContent = money(x, true);
  const ad = activeDebts(), pl = plan(), s = simulate(ad, planBudget() + x, state.settings.strategy, { lump });
  $('#boostApply').hidden = !(x > 0);
  if (!x && !lump) { out.textContent = 'Move the slider to see how much sooner you’d be debt-free.'; return; }
  if (s.never) { out.innerHTML = `Still not enough to beat the interest. About <b>${money(neededPayment(60), true)} a month</b> in total would clear it in 5 years.`; return; }
  out.innerHTML = `Debt-free <b>${fmtMonth(monthDate(s.start, s.months))}</b>` + (pl.never ? '' : ` · <b class="good">${monthsText(Math.max(0, pl.months - s.months))} sooner</b>, <b class="good">${money(pl.totalInterest - s.totalInterest, true)} less interest</b>`) + (lump ? `<div class="tiny muted">Make the ${money(lump, true)} payment, then record it on that debt.</div>` : '');
}
// "mine" = paid into / out of your own accounts; shared accounts (joint) are summed separately
const sharedAcc = id => isShared(state.accounts.find(a => a.id === id));
const myIncomes = () => state.incomes.filter(i => !sharedAcc(i.accountId));
const putAside = b => !b.toAccount && b.catId === 'savings';
const myBills = () => state.bills.filter(b => !b.toAccount && !putAside(b) && !sharedAcc(b.accountId));
const incomeMonthly = () => Number(state.settings.income) || r2(sum(myIncomes(), perMonth));
const allocMonthly = shared => r2(sum(myIncomes(), inc => sum(allocPlan(inc, inc.amount).filter(p => !!sharedAcc(p.to) === shared), p => p.amount) * (FREQ[inc.freq] || FREQ.monthly).perMonth));
const movesMonthly = () => allocMonthly(false);
const toSharedMonthly = () => r2(sum(state.bills.filter(b => b.toAccount && sharedAcc(b.toAccount) && !sharedAcc(b.accountId)), perMonth) + allocMonthly(true));
const toSavingsMonthly = () => r2(sum(state.bills.filter(b => ((b.toAccount && !sharedAcc(b.toAccount)) || putAside(b)) && !sharedAcc(b.accountId)), perMonth));
// money coming into an account that's really one of your own regular moves into it (seen from both statements)
const dupOfMove = inc => state.bills.some(b => b.toAccount && b.toAccount === inc.accountId && FREQ[b.freq] === FREQ[inc.freq] && Math.abs(b.amount - inc.amount) <= Math.max(1, inc.amount * 0.02));
function sharedMonth(a) {
  const pots = potsOf(a.id), potInc = new Set(pots.map(p => p.incomeId).filter(Boolean));
  const ins = [...state.incomes.filter(i => i.accountId === a.id && !dupOfMove(i)).map(i => ({ name: i.name, pm: perMonth(i), pot: potInc.has(i.id) })),
    ...state.bills.filter(b => b.toAccount === a.id).map(b => ({ name: `From ${accountName(b.accountId)}`, pm: perMonth(b) })),
    ...state.incomes.flatMap(i => allocPlan(i, i.amount).filter(p => p.to === a.id).map(p => ({ name: `${i.name} moved in`, pm: p.amount * (FREQ[i.freq] || FREQ.monthly).perMonth })))];
  const outs = state.bills.filter(b => b.accountId === a.id && !b.toAccount).map(b => ({ name: b.name, pm: perMonth(b) }))
    .concat(state.bills.filter(b => b.accountId === a.id && b.toAccount).map(b => ({ name: `To ${accountName(b.toAccount)}`, pm: perMonth(b) })));
  const inn = r2(sum(ins.filter(x => !x.pot), x => x.pm)), potIn = r2(sum(ins.filter(x => x.pot), x => x.pm)), out = r2(sum(outs, x => x.pm));
  return { ins, outs, inn, potIn, out, left: r2(inn - out), pots };
}
function budgetSummary() {
  // one sum for the month: income, minus bills, debt payments and money moved, leaves what your limits can use
  const income = incomeMonthly(), toShared = toSharedMonthly(), toSave = r2(movesMonthly() + toSavingsMonthly() - sum(state.bills.filter(b => b.sinking && b.toAccount && !sharedAcc(b.toAccount) && !sharedAcc(b.accountId)), perMonth));
  const debtPlan = activeDebts().length ? planBudget() : 0;
  const billsPM = r2(sum(myBills(), perMonth)), fixedBudgets = r2(sum(spendCats().filter(c => !flexCat(c.id)), c => c.budget));
  const bills = Math.max(billsPM, fixedBudgets), limits = r2(sum(flexLimits(), c => c.budget));
  const free = r2(income - bills - debtPlan - toShared - toSave), spare = r2(free - limits);
  const row = (l, v, cls = '') => `<tr><td>${l}</td><td class="n ${cls}">${money(v)}</td></tr>`;
  return `<table class="data">${row(`Income${!state.settings.income && state.incomes.length ? ' <span class="muted tiny">(from your income list)</span>' : ''}`, income)}
    ${bills ? row(`− Your bills${billsPM >= fixedBudgets ? ' <span class="muted tiny">(from Plan)</span>' : ''}`, bills) : ''}
    ${debtPlan ? row('− Debt payments (your plan)', debtPlan) : ''}
    ${toShared ? row('− Moved to the joint account', toShared) : ''}
    ${toSave ? row('− Moved to savings / investments', toSave) : ''}
    <tr><td><b>Left for everyday spending</b></td><td class="n"><b>${money(free)}</b></td></tr>
    ${row('Your everyday limits add up to', limits)}
    <tr><td><b>${spare >= 0 ? 'Not given a job yet' : 'Limits are more than you have by'}</b></td><td class="n"><b class="${spare >= 0 ? 'good' : 'bad'}">${money(Math.abs(spare))}</b></td></tr></table>
    ${income && spare < 0 ? `<p class="small bad">⚠ Your limits are ${money(-spare, true)} more than what's left after bills, debts and moves. Trim a limit, or the app will run short before payday.</p>` : ''}
    ${income && spare > 20 && activeDebts().length ? `<p class="small muted">💡 ${money(spare, true)} hasn't got a job. Putting it on your debts would ${(() => { const b = plan(), a = plan(spare); return !b.never && !a.never && b.months > a.months ? `clear them ${b.months - a.months} months sooner and save about ${money(b.totalInterest - a.totalInterest, true)} interest` : 'cut the interest you pay'; })()}.</p>` : ''}`;
}
function viewBudget() {
  const cats = spendCats(), income = Number(state.settings.income) || 0;
  return `<div class="card"><h2>Monthly overview</h2>
    <label class="field"><span>Take-home income per month${state.incomes.length ? ' (leave blank to use your income list)' : ''}</span><input type="text" inputmode="decimal" value="${income ? income.toFixed(2) : ''}" placeholder="${myIncomes().length ? r2(sum(myIncomes(), perMonth)).toFixed(2) : '0.00'}" data-change="income"></label>
    <div id="budgetSummary">${budgetSummary()}</div></div>
  <div class="card"><h2>Budget per category</h2><p class="small muted" style="margin-top:-4px">Leave at 0 to track a category without a limit.</p>
    ${cats.map(c => `<div class="cat-row row"><span class="emoji">${c.emoji}</span><button class="link grow" style="text-align:left;color:inherit;font-weight:400" data-act="cat-form" data-id="${c.id}">${esc(c.name)}</button>
      <input type="text" inputmode="decimal" style="width:110px;text-align:right" value="${c.budget ? Number(c.budget).toFixed(2) : ''}" placeholder="0" data-change="cat-budget" data-id="${c.id}" aria-label="Budget for ${esc(c.name)}"></div>`).join('')}
    <button class="btn block" style="margin-top:12px" data-act="cat-form">+ Add a category</button>
  </div>
  <div class="card"><h2>Budget month</h2>
    <label class="field"><span>My month starts…</span><select data-change="start-day">${mainIncome() && mainIncome().freq === 'monthly' ? `<option value="pay" ${state.settings.payMonth ? 'selected' : ''}>On payday (${esc(mainIncome().name)})</option>` : ''}${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${!state.settings.payMonth && state.settings.monthStartDay === i + 1 ? 'selected' : ''}>On day ${i + 1}</option>`).join('')}</select></label>
    <p class="small muted" style="margin:0">Current period: ${esc(periodFor(0).label)}</p>
  </div>
  <div class="card"><h2>Other categories</h2>${state.categories.filter(c => c.kind !== 'spend').map(c => `<div class="cat-row row"><span class="emoji">${c.emoji}</span><button class="link grow" style="text-align:left;color:inherit;font-weight:400" data-act="cat-form" data-id="${c.id}">${esc(c.name)}</button><span class="muted small">${c.id === 'refund' ? 'Takes money off your spending' : KIND_LABEL[c.kind]}</span></div>`).join('')}</div>`;
}

function viewMore() {
  const imps = [...state.imports].reverse().slice(0, 15);
  return `<div class="card"><h2>Statements you've added</h2>
    ${imps.length ? `<ul class="list">${imps.map(m => `<li style="cursor:default"><span class="emoji">📄</span><div class="grow"><div class="title small">${esc(m.file)}</div><div class="muted tiny">${fmtDay(m.date)} · ${m.n} transaction${m.n === 1 ? '' : 's'} → ${esc(accountName(m.accountId))}</div></div><div class="row" style="gap:6px"><button class="btn small" data-act="move-import" data-id="${m.id}">Move</button><button class="btn small" data-act="undo-import" data-id="${m.id}">Undo</button></div></li>`).join('')}</ul>
      <p class="tiny muted">If a statement went into the wrong account (say the joint one landed in yours), tap <b>Move</b>. Undo removes its transactions so you can add it again.</p>` : '<p class="small muted" style="margin-top:0">None yet.</p>'}
    <button class="btn primary block" data-act="go-import">＋ Add statements</button>
    <button class="btn block" style="margin-top:8px" data-act="tab" data-tab="rules">Category rules (${state.rules.length})</button></div>
    ${state.settings.setupHidden && setupSteps().some(x => !x.done && !x.skipped) ? '<button class="btn block" style="margin-bottom:14px" data-act="setup-show">Show the setup checklist on Home</button>' : ''}
  ${NATIVE ? nativeNotifyCard() : `<div class="card"><h2>Log payments from Nationwide's notifications</h2>
    <p class="small muted" style="margin-top:0"><b>Quick way:</b> screenshot the notification, then share it to Finances (or tap ＋ → details → 📸). It fills in the amount and the shop for you.</p>
    <details><summary class="small"><b>Automatic way</b> (free MacroDroid app, about 5 minutes)</summary>
      <ol class="small" style="padding-left:18px">
        <li>Install <b>MacroDroid</b> from the Play Store and allow it to read notifications.</li>
        <li>Add a macro. <b>Trigger:</b> Notification received → app <b>Nationwide</b> → text contains <b>£</b>.</li>
        <li><b>Action:</b> Open website / URL → paste the link below, then add the magic text <b>[notification]</b> straight after <code>#pay=</code>.</li>
        <li>Save. Next time a payment goes out, Finances opens with it filled in. Tap <b>Add</b>.</li>
      </ol>
      <button class="btn block" data-act="copy-pay-link">Copy the link</button>
      <p class="tiny muted">The notification text goes from MacroDroid straight into this app on your phone. The part after # is never sent to any website. If the app is locked, it asks for your passcode first.</p>
    </details></div>`}
  <div class="card"><h2>Passcode</h2><p class="small muted" style="margin-top:0">${cryptoKey ? '🔒 On. Your data is encrypted and needs your passcode to open.' : 'Off. Anyone who can open your phone can open the app.'}</p>
    <button class="btn block ${cryptoKey ? '' : 'primary'}" data-act="security">${cryptoKey ? 'Passcode settings' : 'Set a passcode'}</button></div>
  <div class="card"><h2>Backup</h2><p class="small muted" style="margin-top:0">Your data lives only on this phone. If you clear Chrome's data or lose the phone, it's gone, so save a backup now and then (e.g. to Google Drive).</p>
    <div class="btn-row"><button class="btn" data-act="export">Save backup</button><button class="btn" data-act="restore">Restore backup</button></div>
    <button class="btn block" style="margin-top:8px" data-act="merge-backup">Add from a backup (keeps what's here)</button>
    <p class="tiny muted" style="margin-bottom:0">Restore replaces everything on this phone. "Add from a backup" only adds the accounts, debts, bills and income that aren't here yet.</p>
    <p class="tiny muted">${state.settings.lastBackup ? 'Last backup: ' + fmtDay(state.settings.lastBackup) : 'No backup yet.'} · ${state.txns.length} transactions, ${state.accounts.length} accounts, ${state.bills.length} bills, ${state.debts.length} cards & loans</p>
    <input type="file" id="restoreFile" accept=".json,application/json" hidden></div>
  ${NATIVE ? '' : `<div class="card"><h2>Install on your phone</h2>
    ${deferredInstall ? '<button class="btn primary block" data-act="install">Install Finance Tracker</button>' : '<p class="small muted" style="margin:0">In Chrome, tap the ⋮ menu → <b>Add to Home screen</b> → <b>Install</b>. It then opens like a normal app and works offline. Long-press the icon for a quick “Add spend” shortcut.</p>'}</div>`}
  <div class="card"><h2>Privacy</h2><p class="small muted" style="margin:0">No accounts, no servers, no tracking. Statements are read on the phone and never uploaded anywhere.</p></div>
  <button class="btn danger block" data-act="reset">Erase all data</button>
  ${NATIVE && nativeVersion() < 2 ? `<div class="card"><h2>📲 Update the Android app</h2><p class="small">The new version hides your money in the recent-apps screen, so nobody sees it when they flick through your open apps. Your data stays as it is.</p><a class="btn primary block" href="./finances.apk" download>Download the update</a><p class="tiny muted">Open the download and tap Update. Android may warn it's from an unknown source, as before.</p></div>` : ''}
  <p class="tiny muted" style="text-align:center">Version ${APP_VERSION}${NATIVE ? ` · Android app ${(() => { try { return FT_native.version(); } catch (e) { return '?'; } })()}` : ''}</p>`;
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
`;
}
const catOptions = sel => state.categories.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('');

/* ---------- quick add ---------- */
function usualPlaces(accId) {
  // places from the account you're paying from: joint-account shops don't crowd your own
  const sh = isShared(acct(accId)), since = addDaysISO(todayISO(), -120), m = {};
  for (const t of state.txns) {
    if (accId && (isDebtId(accId) ? isShared(acct(t.account)) : isShared(acct(t.account)) !== sh)) continue;
    if (t.date < since || !(t.amount > 0) || t.toAccount || kindOf(t) !== 'spend' || ['bills', 'housing', 'subs', 'interest'].includes(t.catId) || state.bills.some(b => billMatch(b, t))) continue;
    const name = t.note || prettyDesc(t.desc); if (!name || name.length > 24) continue;
    const e = m[name] || (m[name] = { name, n: 0, last: '', catId: t.catId });
    e.n += t.source === 'manual' ? 3 : 1; if (t.date >= e.last) { e.last = t.date; e.catId = t.catId; }
  }
  return Object.values(m).filter(x => x.n >= 2).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 8);
}
function usualCats(isIn) {
  const since = addDaysISO(todayISO(), -120), n = {};
  for (const t of state.txns) if (t.date >= since) n[t.catId] = (n[t.catId] || 0) + (t.source === 'manual' ? 3 : 1);
  const pool = state.categories.filter(c => isIn ? c.kind === 'income' || c.kind === 'transfer' : c.kind === 'spend' || c.kind === 'debt' || c.kind === 'transfer');
  const def = isIn ? [] : ['groceries', 'eating', 'fuel', 'transport', 'shopping', 'fun'];
  return pool.map(c => ({ c, score: (n[c.id] || 0) + (def.includes(c.id) ? 0.5 : 0) })).sort((a, b) => b.score - a.score).map(x => x.c);
}
function quickAdd(pre) {
  const last = state.categories.some(c => c.id === state.settings.lastCat) ? state.settings.lastCat : 'groceries';
  const isIn = !!(pre && pre.isIn);
  ui.sheet = { quick: true, isIn, catId: (pre && pre.catId) || (isIn ? 'income' : last), amt: pre && pre.amount ? pre.amount.toFixed(2) : '', note: (pre && pre.note) || '', allCats: false, typed: null };
  openSheet(`${pre ? `<p class="tiny muted" style="text-align:center;margin:0 0 6px">📲 From ${esc(pre.from || 'your notification')}. Check it, then tap Add.</p>` : ''}<div class="seg" style="max-width:260px;margin:0 auto 6px"><button class="${isIn ? '' : 'on'}" data-act="qa-dir" data-in="0">Money out</button><button class="${isIn ? 'on' : ''}" data-act="qa-dir" data-in="1">Money in</button></div>
    <input type="text" id="qaType" class="qa-type" placeholder="Type it, e.g. bike insurance 32.50" autocomplete="off" enterkeyhint="done">
    <div id="qaMatch" class="qa-match small"></div>
    <div class="qa-amount num" id="qaAmt">£0</div>
    <div id="qaImpact" class="qa-impact small"></div>
    <div id="qaPlaces"></div>
    <div class="tiny muted" style="margin:2px 0 6px">Category</div><div class="chips scroll" id="qaCats"></div>
    <button type="button" class="qa-details" data-act="qa-details" id="qaSummary"></button>
    <div id="qaMore" class="hidden">
      <label class="field"><span>What was it? (optional)</span><input type="text" id="tNote" placeholder="e.g. Greggs"></label>
      <div class="field-row"><label class="field"><span>Date</span><input type="date" id="tDate" value="${(pre && pre.date) || todayISO()}" max="${todayISO()}" data-change="qa-field"></label>
      <label class="field"><span>Paid from</span><select id="tAcc" data-change="qa-field">${accountOptions(defaultAccountId(), { cards: true })}</select></label></div>
      <label class="btn block" for="qaShot" style="margin-bottom:10px">📸 Fill in from a screenshot of a payment notification</label><input type="file" id="qaShot" accept="image/*" hidden></div>
    <div class="keypad qa-keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => `<button type="button" data-act="qa-key" data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`).join('')}</div>
    <button class="btn primary block big" data-act="qa-save" id="qaSave">Add</button>`, () => qaRefresh(true));
  if (pre && pre.account && $('#tAcc') && [...$('#tAcc').options].some(o => o.value === pre.account)) { $('#tAcc').value = pre.account; ui.sheet.userAcc = true; }
  if (pre && pre.toAccount) ui.sheet.toAccount = pre.toAccount;
}
/* ---------- "type it": bike insurance 32.50 → amount, where it belongs ---------- */
const TYPE_STOP = new Set(['on', 'for', 'the', 'at', 'to', 'my', 'a', 'an', 'of', 'and', 'in', 'from', 'paid', 'pay', 'payment', 'bought', 'spent', 'got', 'some', 'gbp', 'quid', 'pounds', 'p']);
const TYPE_GENERIC = new Set(['insurance', 'bill', 'bills', 'cover', 'tax', 'sub', 'subscription', 'monthly', 'direct', 'debit', 'loan', 'card', 'account']);
const TYPE_SYN = {
  bike: ['motorbike', 'motorcycle', 'moto'], motorbike: ['bike', 'motorcycle'], motorcycle: ['bike', 'motorbike'], car: ['vehicle'],
  phone: ['mobile'], mobile: ['phone'], internet: ['broadband', 'wifi'], wifi: ['broadband', 'internet'], broadband: ['internet', 'wifi'],
  electric: ['electricity', 'energy', 'eon'], electricity: ['electric', 'energy'], gas: ['energy'], energy: ['gas', 'electric'],
  telly: ['tv'], tv: ['television', 'licence', 'telly'], petrol: ['fuel'], diesel: ['fuel'], fuel: ['petrol', 'diesel'],
  pet: ['petplan', 'vet'], dog: ['pet', 'vet'], cat: ['pet', 'vet'], house: ['home'], home: ['house', 'contents', 'buildings'],
};
// everyday words for categories the app has
const TYPE_CAT = {
  eating: /^(lunch|dinner|breakfast|brunch|coffee|tea|takeaway|takeout|pizza|chippy|chips|kebab|curry|chinese|indian|mcdonalds|maccies|kfc|nandos|greggs|starbucks|costa|cafe|restaurant|meal|snack|sandwich|subway|dominos|deliveroo|ubereats|justeat)$/,
  groceries: /^(groceries|grocery|food|foodshop|shopping|tesco|asda|aldi|lidl|sainsburys|morrisons|coop|waitrose|iceland|milk|bread|supermarket)$/,
  fuel: /^(petrol|diesel|fuel|esso|shell|bp|texaco|charging|mot|service|tyres?|garage)$/,
  transport: /^(bus|train|taxi|uber|bolt|parking|tram|metro|tube|ticket|toll)$/,
  fun: /^(cinema|pub|beer|pint|pints|drinks|night|gig|concert|bowling|game|games|steam|playstation|xbox|day)$/,
  health: /^(pharmacy|chemist|dentist|prescription|boots|doctor|optician|glasses|medicine)$/,
  gifts: /^(present|presents|gift|gifts|birthday|christmas|xmas|card)$/,
  cash: /^(cash|atm|withdrawal)$/,
  shopping: /^(clothes|shoes|amazon|argos|ebay|primark|ikea|b&q|screwfix|toolstation)$/,
};
const typeWords = t => String(t || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9&]+/).filter(w => w && !TYPE_STOP.has(w) && !/^\d/.test(w));
const wordHit = (a, b) => a === b || (a.length >= 3 && b.startsWith(a) && (a.length >= 4 || b.length - a.length >= 3)) || (a.length >= 4 && b.includes(a)) || (b.length >= 4 && a.includes(b));
function typedScore(words, target) {
  const tw = typeWords(target); if (!tw.length) return 0;
  let hits = 0, real = 0, miss = 0;
  for (const w of words) {
    const alts = [w, ...(TYPE_SYN[w] || [])];
    if (tw.some(x => alts.some(a => wordHit(a, x)))) { hits += TYPE_GENERIC.has(w) ? 0.5 : 1; if (!TYPE_GENERIC.has(w)) real++; }
    else if (!TYPE_GENERIC.has(w)) miss++;
  }
  return real ? hits - miss * 0.6 : 0;
}
const titleCase = t => t.replace(/\s+/g, ' ').trim().replace(/^./, c => c.toUpperCase());
function parseTyped(text) {
  const raw = String(text || '');
  const m = raw.match(/[-+]?£?\s*(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:p\b|pence\b)?/g);
  let amount = 0, rest = raw;
  if (m) {
    const last = m[m.length - 1], pence = /p\b|pence/.test(last), n = parseFloat(last.replace(/[^\d.,]/g, '').replace(',', '.'));
    amount = r2(pence && !/[.,]/.test(last) ? n / 100 : n);
    rest = raw.replace(last, ' ');
  }
  const isIn = /\b(got|received|refund(ed)?|paid in|came in|wages|salary|sold|cashback|back from)\b/i.test(rest) || /^\s*\+/.test(raw);
  const label = rest.replace(/[£+]/g, ' ').replace(/\b(on|for|at|paid|bought|spent|got|received)\b\s*$/i, '').replace(/^\s*(paid|bought|spent|got|received)\b/i, '').replace(/\s+/g, ' ').trim();
  return { amount, label, isIn };
}
function matchTyped(label, isIn, amount) {
  const words = typeWords(label);
  if (!words.length) return null;
  // money moving between your own accounts: "savings 200", "to joint 300", "from joint 50"
  const L = ` ${String(label).toLowerCase()} `, me = mainAccount();
  const others = state.accounts.filter(a => !isDebtId(a.id) && (!me || a.id !== me.id));
  // where each of your accounts is mentioned: by its own name first, then by "joint" / "savings"
  const at = a => { const ws = (String(a.name || '').toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !OWN_GENERIC.test(w.toUpperCase())); for (const w of ws) { const x = L.indexOf(` ${w} `); if (x >= 0) return { a, pos: x, byName: true }; }
    const g = isShared(a) ? L.search(/\bjoint\b/) : a.type === 'savings' ? L.search(/\b(savings?|saver|isa)\b/) : -1; return g >= 0 ? { a, pos: g, byName: false } : null; };
  let hits = others.map(at).filter(Boolean);
  if (hits.some(h => h.byName)) { const nameHits = hits.filter(h => h.byName); hits = [...nameHits, ...hits.filter(h => !h.byName && !nameHits.some(n => (n.a.type === h.a.type && h.a.type === 'savings')))]; }
  if (!hits.length && /\bpot\b/.test(L)) { const pots = others.filter(a => a.type === 'savings'); if (pots.length === 1) hits = [{ a: pots[0], pos: L.search(/\bpot\b/), byName: false }]; }
  // one word ("savings") can only mean one account: the one called a saver/savings/ISA, else none
  const byPos = {}; for (const h of hits) (byPos[h.pos] = byPos[h.pos] || []).push(h);
  hits = Object.values(byPos).map(g => g.length === 1 ? g[0] : (g.filter(h => /saver|savings?|isa/i.test(h.a.name || '')).length === 1 ? g.find(h => /saver|savings?|isa/i.test(h.a.name || '')) : null)).filter(Boolean);
  hits = hits.sort((x, y) => x.pos - y.pos).slice(0, 2);
  const named = hits.length ? hits[0].a : null;
  const acctWords = [...hits.flatMap(h => String(h.a.name || '').toLowerCase().match(/[a-z]+/g) || []), 'joint', 'savings', 'saving', 'saver', 'isa', 'pot', 'account', 'acc', 'a/c', 'current', 'main'];
  const leftover = (L.match(/[a-z]{2,}/g) || []).filter(w => !acctWords.includes(w) && !/^(to|from|moved?|transfer(red)?|sent|send|put|into|in|the|my|our|for|bills?|money|cash|withdrew|withdraw|took|out|of)$/.test(w));
  if (named && me && !leftover.length) {
    if (hits.length === 2) {
      // "joint to savings 100", "from savings to joint", "to joint from savings"
      const [h1, h2] = hits, fromSecond = new RegExp(`\\bfrom\\s+(?:the\\s+|my\\s+|our\\s+)?\\S*\\s*$`).test(L.slice(0, h2.pos + 1)) || /\bto\b/.test(L.slice(0, h1.pos + 1));
      const src = fromSecond ? h2.a : h1.a, dst = fromSecond ? h1.a : h2.a;
      return { kind: 'move', catId: 'transfer', note: `${src.name} to ${dst.name}`, account: src.id, toAccount: dst.id };
    }
    const from = /\bfrom\b|\bwithdr[ae]w\b|\btook\b|\bout of\b/.test(L);
    return { kind: 'move', catId: 'transfer', note: from ? `From ${named.name}` : `To ${named.name}`, account: from ? named.id : me.id, toAccount: from ? me.id : named.id };
  }
  const best = (list, f) => list.map(x => ({ x, sc: f(x) })).filter(o => o.sc > 0.4).sort((a, b) => b.sc - a.sc)[0];
  if (!isIn) {
    // one of your bills
    const bills = state.bills.filter(b => !b.toAccount);
    const b = best(bills, b => typedScore(words, `${b.name} ${(b.match || '').replace(/\|/g, ' ')}`) + (b.type || billType(b) ? typedScore(words, BILL_TYPE[billType(b)][2]) * 0.3 : 0) + (amount && Math.abs(b.amount - amount) <= Math.max(1, b.amount * 0.1) ? 0.3 : 0));
    // a card or loan you're paying off
    const debts = activeDebts();
    const d = best(debts, d => typedScore(words, `${d.name} ${lenderWord(d)} ${d.type || ''}`));
    if (b && (!d || b.sc >= d.sc)) return { kind: 'bill', bill: b.x, catId: b.x.catId || 'bills', note: b.x.name, account: b.x.accountId };
    if (d) return { kind: 'debt', debt: d.x, catId: 'debtpay', note: `Payment to ${splitBase(d.x)}` };
  }
  // somewhere you've added before
  const seen = {};
  for (const t of state.txns) {
    if (isIn !== (t.amount < 0) || t.toAccount) continue;
    const name = t.note || prettyDesc(t.desc || ''); if (!name || name.length > 30) continue;
    const k = normName(name); if (!seen[k] || t.date > seen[k].date) seen[k] = { name, catId: t.catId, date: t.date };
  }
  const past = best(Object.values(seen), x => { const tw = typeWords(x.name); return tw.length && words.every(w => tw.some(y => wordHit(w, y))) ? 1 + words.length * 0.1 : 0; });
  if (past && state.categories.some(c => c.id === past.x.catId)) return { kind: 'past', catId: past.x.catId, note: past.x.name };
  // everyday words, then the app's own sorting rules
  const has = id => state.categories.some(c => c.id === id);
  if (!isIn) for (const [id, re] of Object.entries(TYPE_CAT)) if (has(id) && words.some(w => re.test(w))) return { kind: 'word', catId: id, note: titleWords(label) };
  const byName = state.categories.find(c => (isIn ? c.kind === 'income' : c.kind !== 'income') && words.some(w => typeWords(c.name).some(y => w.length >= 4 && wordHit(w, y))));
  if (byName) return { kind: 'word', catId: byName.id, note: titleWords(label) };
  const c = categorise(label.toUpperCase(), isIn, false, amount);
  if (c && c !== 'other' && c !== 'income' && has(c)) return { kind: 'rule', catId: c, note: titleWords(label) };
  return { kind: 'none', catId: null, note: titleWords(label) };
}
function qaTyped() {
  const s = ui.sheet; if (!s || !s.quick) return;
  const box = $('#qaType'), text = box ? box.value : '';
  if (!text.trim()) { s.typed = null; s.billId = s.debtId = null; $('#qaMatch').innerHTML = ''; return qaRefresh(true); }
  const p = parseTyped(text);
  if (p.amount > 0) s.amt = p.amount.toFixed(2).replace(/\.00$/, '');
  if (p.isIn !== s.isIn) { s.isIn = p.isIn; $$('[data-act="qa-dir"]').forEach(b => b.classList.toggle('on', (b.dataset.in === '1') === s.isIn)); }
  const m = matchTyped(p.label, s.isIn, p.amount);
  s.typed = m; s.billId = m && m.kind === 'bill' ? m.bill.id : null; s.debtId = m && m.kind === 'debt' ? m.debt.id : null;
  if (m && m.kind === 'move' && s.isIn) { s.isIn = false; $$('[data-act="qa-dir"]').forEach(b => b.classList.toggle('on', (b.dataset.in === '1') === s.isIn)); }
  if (m) { s.note = m.note; s.catId = m.catId || null; if ($('#tNote')) $('#tNote').value = ''; }
  else if (p.label) { s.note = titleWords(p.label); s.catId = null; }
  if ($('#tAcc') && !s.userAcc) {
    if (m && m.account && [...$('#tAcc').options].some(o => o.value === m.account)) { $('#tAcc').value = m.account; s.autoAcc = true; }
    else if (s.autoAcc) { $('#tAcc').value = defaultAccountId(); s.autoAcc = false; }
  }
  const c = m && m.catId ? cat(m.catId) : null;
  const looksRegular = m && m.kind !== 'bill' && m.kind !== 'debt' && !s.isIn && (['bills', 'housing', 'subs'].includes(m.catId) || /insurance|tax|licen[cs]e|subscription|membership|broadband|phone|mobile|gym|rent|mortgage|water|council/i.test(p.label));
  $('#qaMatch').innerHTML = !m ? '' : m.kind === 'move' ? `🔁 Moving money from <b>${esc(accountName(m.account))}</b> to <b>${esc(accountName(m.toAccount))}</b><div class="tiny muted">Not spending: it just changes which account it's in.</div>` : m.kind === 'bill' ? `${esc(m.bill.emoji || '🧾')} Your bill <b>${esc(m.bill.name)}</b>${m.bill.accountId ? ` · paid from ${esc(accountName(m.bill.accountId))}` : ''}<div class="tiny muted">It counts as this month's payment.</div>`
    : m.kind === 'debt' ? `💳 A payment to <b>${esc(splitBase(m.debt))}</b><label class="check tiny"><input type="checkbox" id="qaOffBal" checked> Take it off what you owe (${money(m.debt.balance, true)})</label>`
    : c ? `${c.emoji} <b>${esc(c.name)}</b>${m.kind === 'past' ? ' <span class="tiny muted">· like last time</span>' : ''}${looksRegular ? `<label class="check tiny"><input type="checkbox" id="qaMakeBill"> It's a regular bill: add <b>${esc(m.note)}</b> to my bills, monthly</label>` : ''}`
    : `<span class="muted">Pick a category below.</span>`;
  qaRefresh(true);
}

// "kfc" → "KFC", "mcdonalds" → "McDonald's", "bike insurance" → "Bike insurance"
function titleWords(x) {
  const t = String(x || '').trim(); if (!t) return '';
  const known = MERCHANTS.find(([re]) => re.test(t.toUpperCase()));
  if (known) return known[1];
  return t.split(/\s+/).map((w, i) => w.length <= 3 && /^[a-z]+$/i.test(w) && i === 0 && !/[aeiou]/i.test(w) ? w.toUpperCase() : i === 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()).join(' ');
}
function qaRefresh(all) {
  const s = ui.sheet; if (!s || !s.quick) return;
  const amt = s.amt || '0';
  $('#qaAmt').textContent = (s.isIn ? '+£' : '£') + amt;
  $('#qaSave').textContent = s.check ? (parseFloat(amt) > 0 ? `I bought it · add £${amt}` : 'I bought it · add it') : parseFloat(amt) > 0 ? `Add ${s.isIn ? '+' : ''}£${amt}${s.note ? ` · ${s.note}` : ''}` : 'Add';
  const imp = $('#qaImpact');
  if (imp) { const a = parseFloat(amt) || 0, w = $('#tDate') ? $('#tDate').value : todayISO(); imp.innerHTML = s.isIn ? '' : [!s.catId && a > 0 ? '<span class="muted">Pick what it is to see how it fits your limits.</span>' : spendImpact(a, s.catId, w), s.check ? debtInstead(a) : ''].filter(Boolean).join('<br>'); }
  if (all) {
    const places = s.isIn ? [] : usualPlaces($('#tAcc') ? $('#tAcc').value : defaultAccountId());
    $('#qaPlaces').innerHTML = places.length ? `<div class="tiny muted" style="margin:2px 0 6px">Your usual places</div><div class="chips scroll">${places.map(x => `<button type="button" class="chip ${s.note === x.name ? 'on' : ''}" data-act="qa-place" data-name="${esc(x.name)}" data-cat="${x.catId}">${cat(x.catId).emoji} ${esc(x.name)}</button>`).join('')}</div>` : '';
    const cats = usualCats(s.isIn), shown = s.allCats ? cats : cats.slice(0, 6);
    if (s.catId && !shown.some(c => c.id === s.catId)) { const c = cats.find(x => x.id === s.catId); if (c) shown.unshift(c); else s.catId = (shown[0] || {}).id; }
    $('#qaCats').innerHTML = shown.map(c => `<button type="button" class="chip ${c.id === s.catId ? 'on' : ''}" data-act="qa-cat" data-id="${c.id}">${c.emoji} ${esc(c.name)}</button>`).join('') + (cats.length > shown.length ? `<button type="button" class="chip ghost" data-act="qa-allcats">More…</button>` : '');
  }
  const acc = $('#tAcc') ? $('#tAcc').value : defaultAccountId(), d = $('#tDate') ? $('#tDate').value : todayISO();
  $('#qaSummary').innerHTML = `📅 ${d === todayISO() ? 'Today' : esc(fmtDay(d))} · ${isDebtId(acc) ? '💳' : '🏦'} ${esc(accountName(acc))} · <span class="link">Change</span>`;
}
function qaKey(k) {
  const s = ui.sheet; let a = s.amt;
  if (k === '⌫') a = a.slice(0, -1);
  else if (k === '.') { if (!a.includes('.')) a = (a || '0') + '.'; }
  else { if (/\.\d\d$/.test(a) || a.replace('.', '').length >= 7) return; a = a === '0' ? k : a + k; }
  s.amt = a; qaRefresh();
}
function affordCheck() {
  quickAdd(); const s = ui.sheet; s.check = true;
  const pl = $('#qaPlaces'); if (pl) pl.style.display = 'none';
  const panel = $('#sheet .sheet-panel');
  panel.insertAdjacentHTML('afterbegin', `<h2 style="text-align:center;margin:0 0 4px">Can I afford it?</h2><p class="tiny muted" style="text-align:center;margin:0 0 8px">Type the price and pick what it is. Nothing is added unless you buy it.</p>`);
  $('#qaSave').insertAdjacentHTML('afterend', `<button class="btn block" style="margin-top:8px" data-act="qa-skip">I'll skip it 💪</button>`);
  qaRefresh(true);
}
function qaSkip() {
  const s = ui.sheet, amt = r2(parseFloat(s.amt));
  if (!(amt > 0)) return toast('Type the price first');
  state.skips = [...(state.skips || []).filter(x => x.date >= addDaysISO(todayISO(), -400)), { date: todayISO(), amount: amt, note: ($('#qaType') && $('#qaType').value.trim()) || s.note || '', catId: s.catId }];
  const p = periodFor(0), tot = sum(state.skips.filter(x => x.date >= p.start), x => x.amount);
  save(); closeSheet(); render(); toast(tot > amt + 0.005 ? `Nice: ${money(amt, true)} kept 💪 (${money(tot, true)} this month)` : `Nice: ${money(amt, true)} kept 💪`);
}
function qaSave() {
  const s = ui.sheet, amt = r2(parseFloat(s.amt));
  if (!(amt > 0)) { toast('Type the amount first'); $('#qaAmt').classList.remove('shake'); void $('#qaAmt').offsetWidth; $('#qaAmt').classList.add('shake'); return; }
  if (!s.catId) { toast('Pick a category for it'); const el = $('#qaCats'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  const note = ($('#tNote').value.trim() || s.note || '').trim(), date = $('#tDate').value || todayISO(), account = $('#tAcc').value;
  const t = { amount: s.isIn ? -amt : amt, catId: s.catId, note, date, account };
  if (s.billId && !s.isIn) t.billId = s.billId;
  if (s.debtId && !s.isIn) t.debtId = s.debtId;
  if (s.typed && s.typed.kind === 'move' && (s.catId === 'transfer' || !s.userCat)) { t.catId = 'transfer'; t.amount = amt; const to = account === s.typed.toAccount ? s.typed.account : s.typed.toAccount; if (to && to !== account) t.toAccount = to; }
  if (s.debtId && !s.isIn && $('#qaOffBal') && $('#qaOffBal').checked) {
    const d = state.debts.find(x => x.id === s.debtId);
    if (d) { setDebtBalance(d, rawBal(d) - amt); (d.log = d.log || []).push({ id: uid(), date, kind: 'payment', amount: amt, balance: d.balance }); }
  }
  if (!s.isIn && $('#qaMakeBill') && $('#qaMakeBill').checked && note) {
    const b = { id: uid(), name: note, emoji: '🧾', amount: amt, freq: 'monthly', start: date, accountId: isDebtId(account) ? defaultAccountId() : account, catId: s.catId || 'bills', match: '' };
    b.type = billType(b); b.emoji = (BILL_TYPE[b.type] || [])[1] || '🧾';
    state.bills.push(b); t.billId = b.id;
  }
  addManualTxn(t, s.isIn);
}
function addManualTxn(t, isIn) {
  state.txns.push({ id: uid(), source: 'manual', created: Date.now(), ...t });
  if (!isIn) state.settings.lastCat = t.catId;
  const c = cat(t.catId), p = periodFor(0);
  let msg = `Added ${money(Math.abs(t.amount))}${t.note ? ' · ' + t.note : ''}`;
  if (c.kind === 'spend' && c.budget > 0 && t.date >= p.start) {
    const sp = r2(sum(txnsIn(p).filter(x => x.catId === c.id), x => x.amount));
    msg = sp > c.budget ? `⚠ ${c.name}: ${money(sp - c.budget)} over your limit` : `Added · ${money(c.budget - sp)} left for ${c.name}`;
  }
  save(); closeSheet(); render(); toast(msg);
}

/* ---------- payment notifications, e.g. "You've spent £4.50 at GREGGS" ---------- */
// "Jane sent you £20", "J Bloggs sent £45 to you", "Your joint account: Jane Bloggs sent £300"
const SENT_TO_YOU = /^(?!.*\b(?:later|reminder|request(?:ed|s)?|owe)\b).*(?:\b(?:sent|paid|transferred)\s+you\b|\bto\s+you\b(?!r)|^\s*[Yy]our\s+[A-Za-z ]*account\s*:\s*[A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,3}\s+(?:has\s+)?(?:sent|paid|transferred)\b(?!.*\bto\b)|^\s*(?!(?:[Yy]ou|[Yy]ou've|[Yy]ouve|[Ss]ent|[Pp]ayment|[Aa]|[Yy]our|[Ww]e|[Tt]ransfer|[Mm]oney|[Cc]ard|[Dd]irect|[Ss]tanding|[Rr]ent|[Bb]ill)\b)[A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,3}\s+(?:has\s+)?(?:sent|paid|transferred)\s+(?:you\s+)?£?\s?[\d,.]+\s+(?:in)?to\s+your\b)/;
const SENT_BARE = /^\s*(?!(?:You|You've|Youve|Your|We|Payment|Sent|Transfer|Money|Card|Direct|Standing|Rent|Bill|A|PayPal|Klarna|Clearpay)\b)[A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,3}\s+(?:has\s+)?(?:sent|transferred)\s+(?:you\s+)?£\s?[\d,]+(?:\.\d{1,2})?\s*(?:[.!]|$)/;
const PAY_IN_RE = /\b(received|paid in|paid into|credited|credit of|deposit(?:ed)?|refund(?:ed)?|came in|money in|incoming|(?:been|got|get)\s+paid|payday|landed|arrived|wages|salary|cashback|reversed|reversal|returned|money back|interest paid|gave you\s+£\s?[\d,.]+\s+back)\b/i;
const REFUND_RE = /\b(refund(?:ed)?|reversed|reversal|returned|money back|gave you\s+£\s?[\d,.]+\s+back)\b/i;
const PAY_OUT_RE = /\b(spent|spend|paid|payment|purchase|debit(?:ed)?|withdrawn|withdrawal|sent|transaction|direct debit|standing order|taken|went out|money out|outgoing)\b/i;
const NOTE_JUNK = /^(nationwide|nationwide building society|now|\d+\s*(m|min|mins|h|hr|hrs)( ago)?|yesterday|today|\d{1,2}:\d{2}( ?[ap]m)?)$/i;
function cleanPayee(x) {
  return String(x || '').replace(/\s+(?:has|have)\s+(?:landed|arrived)\b.*$/i, '').replace(/\s+(?:split with|your share|to your joint|to your savings)\b.*$/i, '').replace(/\b(?:has|have|was|is) (?:left|gone|been|now|just|successfully).*$/i, '').replace(/\b(?:left|leaving) your account.*$/i, '').replace(/\b(?:on|using|with) (?:your )?(?:debit |credit )?card.*$/i, '').replace(/\b(?:from|to|in|into) your (?:current )?account.*$/i, '').replace(/\b(?:card )?ending (?:in )?\d{3,4}.*$/i, '')
    .replace(/\b(?:on|at) \d{1,2}[:/.]\d{2}.*$/i, '').replace(/\bfor £.*$/i, '').replace(/\b(?:of|for)\s*$/i, '').replace(/[.,;:!·•\-–\s]+$/, '').replace(/^[.,;:!·•\-–\s]+/, '').trim();
}
// find every payment in some text (a notification, or a screenshot of several)
function parsePaymentNotes(text) {
  const lines = String(text || '').split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean), out = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i].replace(/\b(?:your\s+)?(?:new\s+|available\s+|current\s+|account\s+)?balance\s*(?:is|was|of|now|:)?\s*(?:now\s+)?£\s?[\d,]+(?:\.\d{1,2})?/gi, ' ').replace(/\b(?:you(?:'ve| have)\s+)?£\s?[\d,]+(?:\.\d{1,2})?\s+left\b/gi, ' ').replace(/\b(?:leaves?|leaving)\s+you\s+with\s+£\s?[\d,]+(?:\.\d{1,2})?/gi, ' ').replace(/\s+/g, ' ').trim();
    const m = L.match(/£\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/);
    if (!m) continue;
    if (/\b(?:is|are)\s+due\b|\bdue\s+(?:tomorrow|today|on|in|soon)\b|\bupcoming\b|\bcoming up\b|\bwill\s+(?:be\s+(?:taken|paid|collected)|leave|go out)\b|\bscheduled\b|\byou\s+owe\b/i.test(L) || (/\blow balance\b/i.test(L) && !/\b(spent|paid|payment|purchase|sent)\b/i.test(L))) continue;
    if (/\b(declined|failed|unsuccessful|cancel(?:l)?ed|rejected|bounced|not (?:been )?(?:sent|paid|processed|taken))\b/i.test(L)) continue;
    // someone paying someone else ("Jane sent £20 to Tom"): nothing to do with your money
    if (/^\s*(?!(?:You|You've|Youve|Your|We|Payment|PayPal|Klarna|Clearpay|Laybuy|Apple|Google|Amazon|Revolut|Monzo|Starling|Wise|Curve)\b)[A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,2}\s+(?:has\s+)?(?:sent|transferred)\s+£\s?[\d,.]+\s+to\s+(?!you\b|your\b)[A-Z]/.test(L)) continue;
    const amount = r2(parseFloat(m[1].replace(/,/g, ''))); if (!(amount > 0) || amount > 100000) continue;
    if (/\b(reminder|request(?:ed|s)?|owes? you|pay .* later)\b/i.test(L)) continue; // a reminder or a request, not money that moved
    const before = L.slice(0, m.index), after = L.slice(m.index + m[0].length), near = `${lines[i - 1] && !/£/.test(lines[i - 1]) && lines[i - 1].length < 40 ? lines[i - 1] : ''} ${L}`;
    const inWords = PAY_IN_RE.test(L);
    let payee = (inWords && (L.match(/\b(?:from|by)\s+(?!direct debit|card|standing order|bank transfer|faster payment)([A-Z][^£]*?)(?=\s+(?:has|have|was|is|to|into|in)\b|[.!]|$)/i) || [])[1]) || (after.match(/\b(?:at|to|from|with|in)\s+(.+)/i) || [])[1] || (before.match(/\b(?:at|to|from|with)\s+(.+?)\s*(?:of|for)?\s*$/i) || [])[1] || '';
    if (!payee) { const bp = before.match(/^\s*(?:bill|direct debit|standing order|dd)\s+paid:?\s+(.+?)\s*$/i); if (bp) payee = bp[1]; }
    payee = cleanPayee(payee);
    if (!payee) { const nx = lines[i + 1] || ''; if (nx && !/£/.test(nx) && !NOTE_JUNK.test(nx) && !PAY_OUT_RE.test(nx) && nx.length < 60) payee = cleanPayee(nx); }
    const subj = L.match(/^\s*(?!(?:You|You've|Youve|Your|We|Payment|Sent|Transfer|Money|Card|A|Bill|Reversal|Cashback|Interest|Payday)\b)([A-Z][A-Za-z'&.-]*(?:\s+[A-Za-z'&.-]+){0,3}?)\s+(?:was\s+|has\s+been\s+)?(?:paid|has\s+taken|took|collected|has\s+collected|refunded|has\s+refunded|gave\s+you|returned)\s+£/);
    if ((!payee || /^by\b/i.test(payee) || /^back\b/i.test(payee)) && subj) payee = subj[1];
    if (!payee) { const rest = cleanPayee(after.replace(/^\s*(?:at|to|from|with|in)\s+/i, '')); if (rest && /[A-Za-z]{3}/.test(rest) && !/^by\b/i.test(rest)) payee = rest; }
    const isIn = PAY_IN_RE.test(L) || SENT_TO_YOU.test(L) || SENT_BARE.test(L) || (!PAY_OUT_RE.test(L) && PAY_IN_RE.test(near));
    if (SENT_TO_YOU.test(L) || SENT_BARE.test(L)) { const who = L.replace(/^\s*[Yy]our\s+[A-Za-z ]*account\s*:\s*/, '').match(/^([A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,3})\s+(?:has\s+)?(?:sent|paid|transferred)\b/); if (who && !/^(You|Sent)\b/.test(who[1])) payee = who[1]; else if (/^you$/i.test(payee)) payee = ''; }
    out.push({ amount, payee, isIn, refund: isIn && REFUND_RE.test(L), text: near, worded: PAY_IN_RE.test(near) || PAY_OUT_RE.test(near) || /nationwide/i.test(near) });
  }
  return out;
}
// turn found payments into quick-add (one) or a short list (several)
function paymentsFlow(list, from) {
  const today = todayISO(), fromInbox = list.some(p => p.inboxId);
  const items = list.map(p => {
    const payee0 = String(p.payee || '').replace(/^\s*(?:your\s+)?(?:joint|savings?|current)\s+account\s+to\s+/i, '');
    const note = payee0 ? (prettyDesc(payee0) || payee0) : '';
    let catId = p.isIn ? categorise(p.payee, true, false) : categorise(p.payee, false, false, p.amount);
    if (p.isIn && p.refund) catId = 'refund';
    const bill = !p.isIn && p.payee && state.bills.find(b => b.match && hasWords(p.payee, b.match));
    if (bill && !bill.toAccount) catId = bill.catId || 'bills';
    if (!p.isIn && catId === 'other' && note) { const prev = [...state.txns].reverse().find(t => t.note && normName(t.note) === normName(note)); if (prev) catId = prev.catId; }
    const day = p.date || today;
    let account = notifAccount(p, bill, note), toAccount;
    // "you've sent £300 to your joint account": money moving, not spending
    const said = ` ${p.text || ''} `, me = mainAccount();
    // one of your own accounts named after "to", "from" or "into", with nothing more to the name ("to JOINT CARE PHYSIO" isn't your joint account)
    const phrases = a => [isShared(a) ? 'joint' : '', a.type === 'savings' ? 'savings|saver|isa' : '', String(a.name || '').trim().toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, '\\s+')].filter(Boolean);
    const named = (word, a) => new RegExp(`\\b${word}\\s+(?:your\\s+|my\\s+|the\\s+|our\\s+)?(?:${phrases(a).join('|')})(?:\\s+(?:account|a\\/c|acc|pot|space))?(?=\\s*(?:$|[^\\w\\s£]|\\s(?:on|at|has|have|was|is|ref|reference|today|just|to|into)\\b))`, 'i').test(said);
    const own = state.accounts.filter(a => !isDebtId(a.id));
    const fromAcc = own.find(a => a.id !== (me && me.id) && named('from', a)), toAcc = own.find(a => a.id !== (me && me.id) && (named('to', a) || named('into', a)));
    const mineNamed = /\b(?:into|to|from)\s+your\s+(?:current\s+)?account\b/i.test(said) && !/\bfrom\s+your\s+(?:current\s+)?account\b/i.test(said);
    let debtId;
    // someone else paying into one of your accounts ("Jane Bloggs sent £300 to your joint account"): money in there
    let isIn = p.isIn;
    const someoneElse = !isIn && toAcc && SENT_TO_YOU.test(said.trim());
    // money taken out of a pot or savings ("You withdrew £30 from your Holiday pot"): back into your account
    const outOfPot = !isIn && fromAcc && !toAcc && me && !isShared(fromAcc) && ['savings', 'investment'].includes(fromAcc.type) && /withdr[ae]w|\bmoved?\b|transferr?ed|\btook\b|taken/i.test(said);
    if (someoneElse) { isIn = true; account = toAcc.id; catId = categorise(p.payee || '', true, false); if (catId === 'transfer') catId = 'income'; }
    else if (outOfPot) { account = fromAcc.id; toAccount = me.id; catId = 'transfer'; }
    else if (p.isIn && fromAcc && me) { account = fromAcc.id; toAccount = (toAcc || me).id; catId = 'transfer'; }
    else if (!p.isIn && toAcc && me) { account = (fromAcc || me).id; toAccount = toAcc.id; catId = 'transfer'; }
    else if (!p.isIn && fromAcc) { account = fromAcc.id; } // paid from your joint account: spending there
    else if (p.isIn && toAcc && !mineNamed) { account = toAcc.id; }
    if (toAccount === account) toAccount = undefined;
    if (!toAccount && catId === 'transfer') catId = 'other';
    if (toAccount) {
    } else if (!p.isIn) {
      const D = `${p.payee || ''} ${p.text || ''}`.toUpperCase(), d = debtPaymentMatch(D, p.amount) || state.debts.find(x => lenderWord(x) && lenderHit(D, lenderWord(x)) && /CARD|CREDIT|LOAN|FINANCE|PAYMENT/.test(D));
      if (d && /CARD|CREDIT|LOAN|FINANCE|SENT|PAYMENT|PAID/.test(D)) { catId = 'debtpay'; debtId = d.id; account = payAccOf(d) || (me && me.id) || account; }
    }
    // already added: the same amount, in the same account, to the same payee, within a couple of days
    const same = t => Math.abs(Math.abs(t.amount) - p.amount) < 0.005 && t.account === account && Math.abs(daysBetween(t.date, day)) <= (p.inboxId ? 2 : 0);
    const dup = state.txns.some(t => same(t) && (!note || !(t.note || t.desc) ? !p.inboxId || t.source === 'manual' : sameish({ note }, t.note || t.desc)));
    return { ...p, isIn, note, catId, dup, date: day, account, toAccount, debtId, billId: bill && !bill.toAccount && !debtId && !isIn ? bill.id : undefined };
  });
  if (items.length === 1 && !fromInbox) { const x = items[0]; if (x.dup) toast(`You've already added ${money(x.amount)}${x.note ? ' · ' + x.note : ''} today`); return quickAdd({ amount: x.amount, note: x.note, catId: x.catId, isIn: x.isIn, date: x.date, from, account: x.account, toAccount: x.toAccount }); }
  ui.pays = items;
  openSheet(`<h2>${fromInbox ? 'Payments to check' : `Payments in ${esc(from || 'your screenshot')}`}</h2><p class="small muted" style="margin-top:0">${fromInbox ? `From ${esc(from)}. Untick any you don't want (they're cleared), check the categories, then add them.` : "Untick any you don't want, check the categories, then add them."}</p>
    ${items.map((x, i) => `<div class="card" style="margin:0 0 8px;padding:10px 12px"><label class="check" style="margin:0"><input type="checkbox" class="payInc" data-i="${i}" ${x.dup ? '' : 'checked'}><span><b class="num ${x.isIn ? 'good' : ''}">${x.isIn ? '+' : ''}${money(x.amount)}</b> ${esc(x.note || 'Unknown')}${fromInbox ? ` <span class="tiny muted">· ${fmtDay(x.date)}</span>` : ''}${x.dup ? ' <span class="tiny muted">· looks already added</span>' : ''}</span></label>
      <div class="field-row" style="margin-top:6px"><select class="payCat" data-i="${i}">${catOptions(x.catId)}</select><select class="payAcc" data-i="${i}" aria-label="Account">${accountOptions(x.account, { cards: true })}</select></div></div>`).join('')}
    <button class="btn primary block" data-act="pays-save">Add these</button>
    ${fromInbox ? '<button class="btn block" data-act="close-sheet">Later</button>' : ''}`);
}
// which account a notified payment most likely came from: the notification's own words, the bill it pays, or where that payee went before
function notifAccount(p, bill, note) {
  const own = state.accounts.filter(a => !isDebtId(a.id));
  const text = `${p.text || ''} ${p.payee || ''}`;
  if (/\bjoint\b/i.test(p.text || '') && !/\bto (?:your |the )?joint\b/i.test(p.text || '')) { const j = own.find(isShared); if (j) return j.id; }
  const byL4 = own.find(a => a.last4 && new RegExp(`\\b${a.last4}\\b`).test(text)); if (byL4) return byL4.id;
  if (bill && bill.accountId && acct(bill.accountId)) return bill.accountId;
  if (note) { const prev = [...state.txns].reverse().find(t => (t.note || t.desc) && normName(t.note || prettyDesc(t.desc) || '') === normName(note) && acct(t.account)); if (prev) return prev.account; }
  return defaultAccountId();
}
function savePays() {
  const items = ui.pays || []; let n = 0;
  for (const el of $$('.payInc')) if (el.checked) { const x = items[+el.dataset.i], c = $(`.payCat[data-i="${el.dataset.i}"]`).value, acc = ($(`.payAcc[data-i="${el.dataset.i}"]`) || {}).value || x.account; const t = { id: uid(), source: 'manual', created: Date.now(), date: x.date, amount: x.isIn ? -x.amount : x.amount, catId: c, note: x.note, account: acc }; if (c === 'transfer' && x.toAccount && x.toAccount !== acc) { t.toAccount = x.toAccount; t.amount = x.amount; } if (x.billId && c !== 'transfer') t.billId = x.billId; if (x.debtId && c === 'debtpay') { t.debtId = x.debtId; const d = state.debts.find(y => y.id === x.debtId); if (d) applyDebtPayment(d, x.amount, x.date, undefined, `n|${t.id}`); } state.txns.push(t); n++; }
  const done = new Set(items.map(x => x.inboxId).filter(Boolean));
  if (done.size) state.inbox = (state.inbox || []).filter(x => !done.has(x.id));
  ui.pays = null; save(); closeSheet(); render(); toast(n ? `Added ${n} payment${n > 1 ? 's' : ''} ✓` : 'Nothing added');
}
function takePaymentText(text) {
  const found = parsePaymentNotes(text);
  if (!found.length) { toast("Couldn't find an amount in that notification"); return quickAdd(); }
  paymentsFlow(found, 'your Nationwide notification');
}

/* ---------- sort everything in "Other" in one go ---------- */
function sortOtherGroups() {
  const groups = {}, singles = [];
  for (const t of state.txns) {
    if (t.catId !== 'other' || t.toAccount) continue;
    const k = t.desc ? merchantKey(t.desc) : normName(t.note || '');
    if (!k) { singles.push(t); continue; }
    const g = groups[k] || (groups[k] = { key: k, name: txnTitle(t), tx: [] }); g.tx.push(t);
  }
  return { groups: Object.values(groups).sort((a, b) => sum(b.tx, t => Math.abs(t.amount)) - sum(a.tx, t => Math.abs(t.amount))), singles: singles.sort((a, b) => b.date.localeCompare(a.date)) };
}
const nativeVersion = () => { try { return NATIVE ? Number(FT_native.version()) || 1 : 0; } catch (e) { return 1; } };
window.ftBackupSaved = () => { state.settings.lastBackup = todayISO(); save(); render(); };
function sortOtherSheet() {
  const { groups, singles } = sortOtherGroups();
  if (!groups.length && !singles.length) return toast('Nothing in Other 🎉');
  ui.sortOther = { groups, singles };
  const opts = (isIn) => `<option value="">Leave in Other</option>` + state.categories.filter(c => c.id !== 'other' && (isIn ? ['income', 'refund', 'transfer', 'savings'].includes(c.id) || c.kind === 'income' : c.kind !== 'income')).map(c => `<option value="${c.id}">${c.emoji} ${esc(c.name)}</option>`).join('');
  openSheet(`<h2>Sort “Other”</h2><p class="small muted" style="margin-top:0">Pick a category for each. Shops you sort are remembered for future statements.</p>
    <ul class="list sort-list">${groups.map((g, i) => `<li><div class="grow"><div class="title">${esc(g.name)}</div><div class="tiny muted">${g.tx.length > 1 ? `${g.tx.length} payments · ` : ''}${money(sum(g.tx, t => Math.abs(t.amount)))}${g.tx[0].desc ? ` · ${esc(g.tx[0].desc.slice(0, 32))}` : ''}</div></div><select class="sortCat" data-g="${i}">${opts(g.tx[0].amount < 0)}</select></li>`).join('')}
    ${singles.map((t, i) => `<li><div class="grow"><div class="title">${esc(txnTitle(t))} <span class="tiny muted">· ${fmtDay(t.date)}</span></div><div class="tiny muted">${money(Math.abs(t.amount))} · no shop name on the statement</div><input type="text" class="sortNote" data-s="${i}" placeholder="What was it? (optional)"></div><select class="sortCat" data-s="${i}">${opts(t.amount < 0)}</select></li>`).join('')}</ul>
    <button class="btn primary block" data-act="sort-other-save">Save</button>`);
}
const RULE_GENERIC = /^(STORE|STORES|CARD|PAYMENT|PAYMENTS|TRANSFER|ONLINE|SHOP|SHOPS|BANK|DIRECT|DEBIT|CREDIT|CONTACTLESS|PURCHASE|LTD|LIMITED|UK|THE|AND|SERVICES?|INTERNET|MOBILE|BILL|STANDING|ORDER|FROM|TO|FASTER|RETAIL|SUPERSTORE|EXPRESS|LOCAL|MARKET|CAFE|BAR|PAY|APP)$/;
// a word is safe to remember as a rule if it isn't a generic one (or there are two words)
const ruleWorthy = k => { const w = String(k || '').trim().split(/\s+/).filter(Boolean); return w.length >= 2 ? w.some(x => !RULE_GENERIC.test(x)) && w.join(' ').length >= 5 : w.length === 1 && w[0].length >= 3 && !RULE_GENERIC.test(w[0]); };
function saveSortOther() {
  const { groups, singles } = ui.sortOther || { groups: [], singles: [] }; let n = 0;
  for (const el of $$('.sortCat')) {
    const c = el.value; if (!c) continue;
    if (el.dataset.g != null) {
      const g = groups[+el.dataset.g]; g.tx.forEach(t => { t.catId = c; n++; });
      if (g.tx[0].desc && ruleWorthy(g.key)) { state.rules = state.rules.filter(r => r.match !== g.key); state.rules.unshift({ id: uid(), match: g.key, catId: c }); }
    } else { const t = singles[+el.dataset.s]; t.catId = c; n++; }
  }
  for (const el of $$('.sortNote')) { const v = el.value.trim(); if (v) singles[+el.dataset.s].note = v; }
  ui.sortOther = null; save(); closeSheet(); render(); toast(n ? `Sorted ${n} ✓` : 'Nothing changed');
}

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
    <div id="tPotWrap">${potPicker(t ? t.account : defaultAccountId(), t && t.pot)}</div>
    ${mk && ruleWorthy(mk) ? `<label class="check"><input type="checkbox" id="tRule" checked><span>Always put “${esc(mk)}” in this category (now and in future statements)</span></label>` : ''}
    ${t && t.desc ? `<p class="tiny muted">From statement: ${esc(t.desc)}</p>` : ''}
    <button class="btn primary block" data-act="save-txn">Save</button>
    ${t ? '<button class="btn danger block" data-act="del-txn">Delete</button>' : ''}`,
    panel => { if (!t) setTimeout(() => $('#tAmt', panel).focus(), 60); });
}
function potPicker(accId, sel) {
  const pots = potsOf(accId);
  return pots.length ? `<label class="field"><span>Paid from</span><select id="tPot"><option value="">${esc(accountName(accId))} (general)</option>${pots.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.emoji || '🫙')} ${esc(p.name)}</option>`).join('')}</select></label>` : '';
}
function chipsHTML() {
  const s = ui.sheet;
  const cats = s.isIn ? [...state.categories.filter(c => c.kind === 'income'), ...state.categories.filter(c => c.kind !== 'income')]
    : state.categories.filter(c => c.kind !== 'income');
  return cats.map(c => `<button type="button" class="chip ${c.id === s.catId ? 'on' : ''}" data-act="pick-cat" data-id="${c.id}">${c.emoji} ${esc(c.name)}</button>`).join('');
}
// a payment you recorded by hand: take it off (gone) or change its amount, unless a later statement already has it in its balance
function handPayChange(t, newAmount, newDate) {
  if (!t || !t.payLogId) return;
  for (const d of state.debts) {
    const l = (d.log || []).find(x => x.id === t.payLogId); if (!l) continue;
    const ls = [...(d.log || []).filter(x => x !== l && ((x.kind === 'statement' && x.applied !== false) || x.kind === 'start')).map(x => x.date), d.balanceAsOf || ''].sort().pop() || '';
    const counts = l.applied !== false && !l.twin && !(ls && l.date <= ls);
    const inStmt = l.applied !== false && !l.twin && !counts;
    if (newAmount == null) { if (counts) setDebtBalance(d, r2(rawBal(d) + l.amount)); else if (inStmt) bumpStmtPrev(d, l.date, l.amount); d.log = d.log.filter(x => x !== l); }
    else { if (newDate && newDate !== l.date) l.date = newDate; }
    if (newAmount != null && Math.abs(newAmount - l.amount) > 0.004) { if (counts) setDebtBalance(d, r2((rawBal(d) + l.amount - newAmount))); else if (inStmt) bumpStmtPrev(d, l.date, r2(l.amount - newAmount)); l.amount = newAmount; l.balance = d.balance; }
  }
}
function saveTxn() {
  const s = ui.sheet; const amt = r2(parseMoney($('#tAmt').value));
  if (!(amt > 0)) { toast('Enter an amount'); $('#tAmt').focus(); return; }
  const date = $('#tDate').value || todayISO();
  let signed = s.isIn ? -amt : amt;
  if (s.id) {
    const t = state.txns.find(x => x.id === s.id), was = t.catId;
    if (!s.dirTouched) signed = t.amount < 0 ? -amt : amt;
    if (t.payLogId) handPayChange(t, s.catId === 'debtpay' && signed > 0 ? amt : null, date);
    Object.assign(t, { amount: t.toAccount ? amt : signed, catId: s.catId, note: $('#tNote').value.trim(), date, account: $('#tAcc').value, pot: ($('#tPot') && $('#tPot').value) || undefined });
    if (was !== s.catId) { delete t.askWho; t.userCat = true; } // you've said what it is: the app won't change it again
    if ($('#tRule') && $('#tRule').checked && was !== s.catId) {
      const mk = merchantKey(t.desc);
      if (!ruleWorthy(mk)) toast(`Saved. Not made a rule: “${mk}” is too general (it would catch other payments)`);
      else {
        state.rules = state.rules.filter(r => r.match !== mk); state.rules.unshift({ id: uid(), match: mk, catId: s.catId });
        const like = x => x !== t && x.desc && merchantKey(x.desc) === mk && x.catId !== s.catId && Math.sign(x.amount) === Math.sign(t.amount) && !x.toAccount && !x.debtId && !x.billId && !x.pairedWith && !['debtpay', 'transfer', 'interest'].includes(x.catId) && !isDebtId(x.account) === !isDebtId(t.account);
        let n = 0; for (const x of state.txns) if (like(x)) { x.catId = s.catId; n++; }
        toast(`Rule saved${n ? ` · ${n} other${n > 1 ? 's' : ''} updated` : ''}`);
      }
    } else toast('Saved');
  } else {
    return addManualTxn({ date, amount: signed, catId: s.catId, note: $('#tNote').value.trim(), account: $('#tAcc').value, pot: ($('#tPot') && $('#tPot').value) || undefined }, s.isIn);
  }
  save(); closeSheet(); render();
}

/* ---------- debt sheets ---------- */
function partRow(p = {}) {
  return `<div class="part-row field-row" style="align-items:flex-end"><label class="field"><span>Balance (£)</span><input type="text" inputmode="decimal" class="pBal" value="${p.balance != null ? Number(p.balance).toFixed(2) : ''}"></label>
    <label class="field" style="max-width:80px"><span>Rate %</span><input type="text" inputmode="decimal" class="pRate" value="${p.rate != null ? p.rate : '0'}"></label>
    <label class="field"><span>Until</span><input type="date" class="pUntil" value="${p.until || ''}"></label>
    <button class="btn" style="margin-bottom:12px;padding:10px 12px" data-act="part-del" aria-label="Remove this balance">✕</button></div>`;
}
function debtForm(id, pre) {
  const d = id ? state.debts.find(x => x.id === id) : (pre || {});
  const v = (k, dp = 2) => d[k] != null && d[k] !== '' ? Number(d[k]).toFixed(dp) : '';
  openSheet(`<h2>${id ? `Edit ${esc(d.name || 'debt')}` : 'Add a card or loan'}</h2>
    <label class="field"><span>Name</span><input type="text" id="dName" value="${esc(d.name || '')}" placeholder="e.g. Barclaycard, Car loan"></label>
    <label class="field"><span>Type</span><select id="dType">${['Credit card', 'Loan', 'Overdraft', 'Buy now pay later', 'Car finance', 'Store card', 'Other'].map(x => `<option ${d.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <div class="field-row"><label class="field"><span>Balance now (£)</span><input type="text" inputmode="decimal" id="dBal" value="${v('balance')}"></label>
    <label class="field"><span>Interest rate (APR %)</span><input type="text" inputmode="decimal" id="dApr" value="${d.apr != null ? d.apr : ''}" placeholder="e.g. 24.9"></label></div>
    <div class="field-row"><label class="field"><span>Minimum payment (£/mo)</span><input type="text" inputmode="decimal" id="dMin" value="${v('minPayment')}"></label>
    <label class="field"><span>What I actually pay (£/mo)</span><input type="text" inputmode="decimal" id="dPay" value="${v('payment')}" placeholder="same as minimum"></label></div>
    <div class="field-row"><label class="field"><span>Paid from</span><select id="dAcc">${accountOptions(id ? d.accountId : (d.accountId || (mainAccount() || {}).id), { none: '— not set —' })}</select></label>
    <label class="field"><span>Payment day of month</span><input type="text" inputmode="numeric" id="dDay" value="${d.payDay || ''}" placeholder="e.g. 15"></label></div>
    <details ${d.promoEnd && !hasParts(d) ? 'open' : ''} id="dPromoBox" ${hasParts(d) ? 'hidden' : ''}><summary class="small muted" style="margin-bottom:10px">0% / promo rate (optional)</summary>
    <div class="field-row"><label class="field"><span>Promo rate (%)</span><input type="text" inputmode="decimal" id="dPApr" value="${d.promoApr != null ? d.promoApr : '0'}"></label>
    <label class="field"><span>Promo ends</span><input type="date" id="dPEnd" value="${d.promoEnd || ''}"></label></div></details>
    <details ${hasParts(d) ? 'open' : ''}><summary class="small muted" style="margin-bottom:10px">Several balances on this card, e.g. 0% deals ending on different dates (optional)</summary>
      <p class="tiny muted" style="margin-top:0">Add each deal from your statement. Whatever is left of the balance above is at the standard rate (the APR above), and each deal goes to that rate when it ends. Payments go to the highest rate first, then to the deal that ends soonest.</p>
      <div id="dParts">${(hasParts(d) ? d.parts : []).map(partRow).join('')}</div>
      <button class="btn block" data-act="part-add" style="margin-bottom:12px">＋ Add a balance</button>
    </details>
    <details ${d.stmtDay || debtLast4(d) ? '' : ''}><summary class="small muted" style="margin-bottom:10px">Statement day and card number (optional)</summary>
      <div class="field-row"><label class="field"><span>Statement day (optional)</span><input type="text" inputmode="numeric" id="dStmtDay" value="${d.stmtDay || ''}" placeholder="e.g. 9"></label>
      <label class="field"><span>Card ends in (optional)</span><input type="text" inputmode="numeric" id="dLast4" maxlength="4" value="${esc(debtLast4(d))}" placeholder="e.g. 1234"></label></div>
      <p class="tiny muted" style="margin-top:-4px">Some lenders keep a 0% deal going until the first statement on or after its end date. With a statement day, warnings use that date. The last 4 digits let statements find this card.</p>
    </details>
    <button class="btn primary block" data-act="save-debt" data-id="${id || ''}" data-bill="${(pre && pre.billId) || ''}">Save</button>
    ${id ? `<button class="btn danger block" data-act="del-debt" data-id="${id}">Delete or merge</button>` : ''}`);
}
function cardPaymentSeen(amount, date, D = '', self) {
  // only a line that reads like a card payment, and only if that card payment hasn't already been found on your bank statement
  if (!/CARD|CREDIT|VISA|MASTERCARD|AMEX|BILL PAYMENT|\bBP\b|PMT|PAYMT|ONLINE PAYMENT|FASTER PAYMENT|\bFPO\b|MOBILE/.test(D) || /COUNCIL|\bTAX\b|WATER|ENERGY|\bGAS\b|ELECTRIC|INSURANCE|\bRENT\b|MORTGAGE|TV LICEN|BROADBAND/.test(D)) return null;
  const hits = state.debts.filter(d => state.txns.some(x => x.account === d.id && x.amount < 0 && x.catId === 'transfer' && Math.abs(x.amount + amount) < 0.005 && Math.abs(daysBetween(x.date, date)) <= 6)
    && !state.txns.some(y => y !== self && y.debtId === d.id && y.catId === 'debtpay' && Math.abs(y.amount - amount) < 0.005 && Math.abs(daysBetween(y.date, date)) <= 6));
  return hits.length === 1 ? hits[0] : null;
}
function relinkDebtPayments() {
  let n = 0;
  for (const t of state.txns) {
    if (!(t.amount > 0) || isDebtId(t.account) || t.debtId || t.toAccount || ['debtpay', 'transfer', 'savings'].includes(t.catId) || t.source !== 'import') continue;
    const D = String(t.desc || '').toUpperCase();
    // a card you've only just added has no payment amounts yet: its name is enough
    const d = debtPaymentMatch(D, t.amount) || (t.billId ? null : cardPaymentSeen(t.amount, t.date, D, t)) || state.debts.find(x => !(Number(x.minPayment) > 0) && !(Number(x.payment) > 0) && lenderWord(x) && lenderHit(D, lenderWord(x)) && /PAYMENT|PAYMT|PMT|\bDD\b|DIRECT DEBIT|STANDING|REPAY|CARD|LOAN|CREDIT/.test(D));
    if (d && (t.catId === 'other' || t.catId === 'bills' || !ruleFor(t.desc))) { t.catId = 'debtpay'; t.debtId = d.id; delete t.billId; n++; }
  }
  return n;
}
const ruleFor = desc => state.rules.find(r => r.match && hasWords(String(desc || '').toUpperCase(), r.match));
function saveDebt(id) {
  const name = $('#dName').value.trim(), bal = r2(parseMoney($('#dBal').value)), apr = parseMoney($('#dApr').value);
  const min = r2(parseMoney($('#dMin').value)) || 0, payRaw = $('#dPay').value.trim();
  if (!name) return toast('Give it a name');
  if (!(bal >= 0)) return toast('Enter the balance');
  if (!(apr >= 0)) return toast('Enter the APR (0 if interest-free)');
  const parts = $$('#dParts .part-row').map(r => ({ id: uid(), balance: r2(parseMoney($('.pBal', r).value)), rate: parseMoney($('.pRate', r).value) || 0, until: $('.pUntil', r).value || '' })).filter(p => p.balance > 0);
  let total = bal; const ps = r2(sum(parts, p => p.balance));
  if (ps > total + 0.005) { total = ps; toast(`The balances add up to ${money(ps)}, so the total is now ${money(ps)}`); }
  const l4 = ($('#dLast4').value.match(/\d{4}/) || [])[0] || '';
  const fields = { name, type: $('#dType').value, balance: total, apr, minPayment: min, payment: payRaw ? r2(parseMoney(payRaw)) : null, promoApr: parts.length ? 0 : parseMoney($('#dPApr').value) || 0, promoEnd: parts.length ? '' : $('#dPEnd').value || '', accountId: $('#dAcc').value, payDay: Math.min(31, Math.max(0, parseInt($('#dDay').value, 10) || 0)) || null,
    parts: parts.length ? parts.sort((a, b) => (a.until || '9999').localeCompare(b.until || '9999')) : undefined, stmtDay: Math.min(31, Math.max(0, parseInt($('#dStmtDay').value, 10) || 0)) || null, last4: l4 || undefined };
  if (id && total === 0) { const d0 = state.debts.find(x => x.id === id), charged = d0 && (d0.log || []).some(l => Number(l.interest) > 0 || Number(l.balance) > 0);
    if (!confirm(charged ? `${d0.name} has had a balance or interest before. Is it really at £0 now? The app will stop asking about it.` : `Save ${d0 ? d0.name : 'this card'} at £0? The app will stop asking about it.`)) return; }
  if (id) { const d = state.debts.find(x => x.id === id); if (Math.abs((Number(d.balance) || 0) - total) > 0.004) { d.balanceAsOf = todayISO(); delete d.credit; } Object.assign(d, fields); if (total === 0) d.zeroOk = todayISO(); else delete d.zeroOk; if (!parts.length) delete d.parts; d.startBalance = Math.max(d.startBalance || 0, total); }
  else state.debts.push({ id: uid(), ...fields, startBalance: total, created: todayISO(), log: [{ id: uid(), date: todayISO(), kind: 'start', balance: total }], ...(total === 0 ? { zeroOk: todayISO() } : {}) });
  const billId = ($('[data-act="save-debt"]') || { dataset: {} }).dataset.bill;
  if (billId) { const b = state.bills.find(x => x.id === billId); state.bills = state.bills.filter(x => x.id !== billId); toast(`${b ? b.name : 'That bill'} is now a debt ✓`); }
  state.settings.planBudget = null; // recalc plan from payments
  const relinked = relinkDebtPayments();
  save(); closeSheet(); render(); if (!billId) toast(relinked ? `Saved · ${relinked} earlier payment${relinked > 1 ? 's' : ''} to it no longer count as spending` : 'Saved');
}
function debtDetail(id) {
  const d = state.debts.find(x => x.id === id); if (!d) return;
  const log = d.log.filter(l => l.kind !== 'replaced').sort((a, b) => b.date.localeCompare(a.date));
  const interestLogged = r2(sum(d.log, l => l.interest));
  const yearAgo = iso(new Date(new Date().getFullYear() - 1, new Date().getMonth(), new Date().getDate()));
  const interest12 = r2(sum(d.log.filter(l => l.date >= yearAgo), l => l.interest));
  const label = { start: 'Started tracking', payment: 'Payment', statement: 'Statement', interest: 'Interest charged' };
  const pts = [...d.log].filter(l => l.balance != null).sort((a, b) => a.date.localeCompare(b.date)).map(l => ({ x: fmtDay(l.date), y: l.balance }));
  openSheet(`<h2>${esc(d.name)}</h2>
    <div class="row between"><div><div class="muted small">Balance</div><div class="hero-num num">${money(d.balance)}</div>${Number(d.credit) > 0.004 ? `<div class="tiny good">${money(d.credit)} in credit: paid more than was owed, so new spending uses this first</div>` : ''}</div><div class="right"><div class="muted small">${esc(d.type || '')}</div><div><b>${rateOn(d, todayISO())}%</b> APR</div></div></div>
    <div class="stats" style="margin-top:12px"><div class="stat"><div class="label">Interest / mo now</div><div class="value bad num">${money(monthlyInterest(d))}</div></div><div class="stat"><div class="label">Interest, last 12 mo</div><div class="value num">${money(interest12)}</div></div><div class="stat"><div class="label">Interest logged</div><div class="value num">${money(interestLogged)}</div></div></div>
    ${hasParts(d) ? `<h3 style="margin:14px 0 4px">Balances on this card</h3><p class="tiny muted" style="margin:0">Listed in the order your payments clear them.</p>${subsHTML(d)}` : ''}
    <div class="btn-row"><button class="btn primary" data-act="debt-pay" data-id="${id}">Record payment</button><button class="btn" data-act="debt-stmt" data-id="${id}">Log statement</button></div>
    ${pts.length > 2 ? `<h3 style="margin:16px 0 0">Balance history</h3>${lineChart('dhist', pts, 'Balance history')}` : ''}
    <h3>History</h3>
    ${log.length ? `<table class="data"><tr><th>Date</th><th>What</th><th class="n">Interest</th><th class="n">Balance</th></tr>${log.map(l => `<tr><td>${fmtDay(l.date)}</td><td>${label[l.kind] || l.kind}${l.amount ? ` ${money(l.amount)}` : ''}${l.payment ? `<div class="tiny muted">paid ${money(l.payment)}</div>` : ''}${l.kind === 'payment' && !l.key && !l.auto && !l.twin ? ` <button class="link tiny" data-act="del-hand-pay" data-id="${esc(id)}" data-log="${esc(l.id || '')}">Remove</button>` : ''}</td><td class="n ${l.interest ? 'bad' : ''}">${l.interest ? money(l.interest) : ''}</td><td class="n">${l.balance != null ? money(l.balance) : ''}</td></tr>`).join('')}</table>` : '<p class="muted small">Nothing logged yet.</p>'}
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
  const ls = lastKnownDate(d), already = ls && date <= ls;
  if (!already) setDebtBalance(d, rawBal(d) - amt);
  const logId = uid(), txnId = $('#pTxn').checked ? uid() : null;
  d.log.push({ id: logId, date, kind: 'payment', amount: amt, balance: d.balance, ...(already ? { applied: false } : {}), ...(txnId ? { txnId } : {}) });
  if (already) toast(`Logged. The balance from ${fmtDay(ls)} already includes it.`);
  if (txnId) state.txns.push({ id: txnId, date, amount: amt, catId: 'debtpay', debtId: d.id, payLogId: logId, note: `Payment to ${d.name}`, account: $('#pAcc').value, source: 'manual', created: Date.now() });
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
  const sd = $('#sDate').value || todayISO(), newest = isNewestStatement(d, sd), before = r2(rawBal(d) - estIn(d)), prevMin0 = d.minPayment;
  if (newest) { setDebtBalance(d, balanceAfterStatement(d, sd, bal)); d.startBalance = Math.max(d.startBalance || 0, bal); if (min >= 0) d.minPayment = r2(min); }
  if (apr >= 0) d.apr = apr;
  d.log.push({ id: uid(), date: sd, kind: 'statement', balance: bal, interest: r2(int + fee) || undefined, applied: newest, prevBalance: before, min: min >= 0 ? r2(min) : undefined, prevMin: prevMin0 });
  save(); closeSheet(); render(); toast(newest ? 'Statement logged' : 'Older statement logged: your newer balance is kept');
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

/* ---------- bills (PDF) ---------- */
// [how it appears in the bill, friendly name, kind, how it shows on bank statements]
const BILLERS = [
  [/E\.?\s?ON NEXT|EONNEXT|\bE\.ON\b/i, 'E.ON Next', 'energy', 'E.ON NEXT|EON NEXT|E ON NEXT|EONNEXT|E.ON|EON ENERGY'], [/OCTOPUS ENERGY/i, 'Octopus Energy', 'energy', 'OCTOPUS'], [/BRITISH GAS/i, 'British Gas', 'energy', 'BRITISH GAS'], [/\bEDF\b/i, 'EDF', 'energy', 'EDF'], [/\bOVO\b/i, 'OVO', 'energy', 'OVO'],
  [/SCOTTISH ?POWER/i, 'ScottishPower', 'energy', 'SCOTTISHPOWER|SCOTTISH POWER'], [/UTILITA/i, 'Utilita', 'energy', 'UTILITA'], [/SO ENERGY/i, 'So Energy', 'energy', 'SO ENERGY'], [/OUTFOX/i, 'Outfox the Market', 'energy', 'OUTFOX'], [/SHELL ENERGY/i, 'Shell Energy', 'energy', 'SHELL ENERGY'], [/\bSSE\b/i, 'SSE', 'energy', 'SSE'],
  [/UNITED UTILITIES/i, 'United Utilities', 'water', 'UNITED UTILITIES'], [/THAMES WATER/i, 'Thames Water', 'water', 'THAMES WATER'], [/SEVERN TRENT/i, 'Severn Trent', 'water', 'SEVERN TRENT'], [/ANGLIAN WATER/i, 'Anglian Water', 'water', 'ANGLIAN WATER'], [/YORKSHIRE WATER/i, 'Yorkshire Water', 'water', 'YORKSHIRE WATER'],
  [/SOUTHERN WATER/i, 'Southern Water', 'water', 'SOUTHERN WATER'], [/WESSEX WATER/i, 'Wessex Water', 'water', 'WESSEX WATER'], [/SOUTH WEST WATER/i, 'South West Water', 'water', 'SOUTH WEST WATER'], [/NORTHUMBRIAN WATER/i, 'Northumbrian Water', 'water', 'NORTHUMBRIAN WATER'], [/WELSH WATER|DWR CYMRU/i, 'Welsh Water', 'water', 'WELSH WATER|DWR CYMRU'],
  [/AFFINITY WATER/i, 'Affinity Water', 'water', 'AFFINITY WATER'], [/CAMBRIDGE WATER/i, 'Cambridge Water', 'water', 'CAMBRIDGE WATER'], [/SOUTH STAFFS WATER/i, 'South Staffs Water', 'water', 'SOUTH STAFFS'], [/BRISTOL WATER/i, 'Bristol Water', 'water', 'BRISTOL WATER'], [/PORTSMOUTH WATER/i, 'Portsmouth Water', 'water', 'PORTSMOUTH WATER'], [/SES WATER/i, 'SES Water', 'water', 'SES WATER'], [/SOUTH EAST WATER/i, 'South East Water', 'water', 'SOUTH EAST WATER'], [/SCOTTISH WATER/i, 'Scottish Water', 'water', 'SCOTTISH WATER'],
  [/TV LICENSING|TV LICENCE/i, 'TV Licensing', 'tv', 'TV LICENCE|TV LICENSING|TVL'], [/VIRGIN MEDIA/i, 'Virgin Media', 'broadband', 'VIRGIN MEDIA'], [/\bSKY\b/i, 'Sky', 'broadband', 'SKY'], [/TALKTALK/i, 'TalkTalk', 'broadband', 'TALKTALK'], [/PLUSNET/i, 'Plusnet', 'broadband', 'PLUSNET'], [/HYPEROPTIC/i, 'Hyperoptic', 'broadband', 'HYPEROPTIC'], [/COMMUNITY FIBRE/i, 'Community Fibre', 'broadband', 'COMMUNITY FIBRE'], [/\bBT\b/, 'BT', 'broadband', 'BT'],
  [/VODAFONE/i, 'Vodafone', 'mobile', 'VODAFONE'], [/\bEE\b/, 'EE', 'mobile', 'EE'], [/\bO2\b/, 'O2', 'mobile', 'O2'], [/GIFFGAFF/i, 'giffgaff', 'mobile', 'GIFFGAFF'], [/\bTHREE\b/, 'Three', 'mobile', 'THREE'],
  [/AVIVA/i, 'Aviva', 'insurance', 'AVIVA'], [/ADMIRAL/i, 'Admiral', 'insurance', 'ADMIRAL'], [/DIRECT LINE/i, 'Direct Line', 'insurance', 'DIRECT LINE'], [/\bLV=|LIVERPOOL VICTORIA/i, 'LV=', 'insurance', 'LV|LIVERPOOL VICTORIA'], [/HASTINGS/i, 'Hastings Direct', 'insurance', 'HASTINGS'], [/CHURCHILL/i, 'Churchill', 'insurance', 'CHURCHILL'], [/\bAXA\b/i, 'AXA', 'insurance', 'AXA'], [/\bSAGA\b/i, 'Saga', 'insurance', 'SAGA'], [/MORE ?TH[AE]N/i, 'MORE TH>N', 'insurance', 'MORETHAN|MORE THAN'], [/LEGAL (&|AND) GENERAL/i, 'Legal & General', 'insurance', 'LEGAL & GENERAL|L&G'], [/ZURICH/i, 'Zurich', 'insurance', 'ZURICH'], [/\bESURE\b/i, 'esure', 'insurance', 'ESURE'], [/PETPLAN/i, 'Petplan', 'insurance', 'PETPLAN'], [/VITALITY/i, 'Vitality', 'insurance', 'VITALITY'],
];
const BILL_KIND = { energy: ['⚡', 'bills'], water: ['💧', 'bills'], council: ['🏛️', 'bills'], tv: ['📺', 'bills'], broadband: ['🌐', 'bills'], mobile: ['📱', 'bills'], insurance: ['🛡️', 'bills'], other: ['🧾', 'bills'] };
function looksLikeBill(full) {
  const billy = [/bill reference|your (latest )?bill\b|bill date|date of bill|this bill|(water|council tax|energy) bill/i, /instal?ments?\b|payment plan|payment schedule/i, /\bmeter\b|tariff|kwh|standing charge/i, /council tax|band [A-H]\b/i, /policy (number|schedule|document)|premium|renewal/i, /direct debit (collection|amount|payment)|monthly (payment|direct debit|instalment)/i, /water|sewerage|wastewater/i, /broadband|landline|airtime/i, /tv licen[cs]e/i].filter(re => re.test(full)).length;
  const stmt = [/sort\s*code/i, /account\s*(number|no\.?)[:\s]*\d{8}\b/i, /balance brought forward|brought forward/i, /money (in|out)|paid (in|out)/i, /credit limit|minimum payment/i].filter(re => re.test(full)).length;
  return billy >= 2 && stmt === 0;
}
const moneyIn = m => m ? r2(parseFloat(m.replace(/,/g, ''))) : null;
const wordDate = s => parseDate(String(s || '').replace(/(\d)(st|nd|rd|th)\b/i, '$1').replace(',', ''));
const DATE_RE = '(\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]{3,9},?\\s+\\d{4}|\\d{1,2}[\\/.\\-]\\d{1,2}[\\/.\\-]\\d{2,4})';
const ordinal = n => n + ([11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
function parseBill(pages, fileName) {
  const lines = pages.flat().map(r => r.text), full = lines.join('\n');
  const first = re => { const m = full.match(re); return m ? m[1] : null; };
  const info = { fileName };
  // who it's from: their name in the small print or at the top first, then anywhere
  const legal = lines.filter(l => /limited|\bltd\b|\bplc\b|registered|authorised|regulated/i.test(l)).join('\n'), top = (pages[0] || []).slice(0, 15).map(r => r.text).join('\n');
  const pick = txt => BILLERS.map(b => ({ b, i: txt.search(b[0]) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
  const who = pick(legal) || pick(top) || pick(full);
  const council = full.match(/([A-Z][A-Za-z]+(?:[ -][A-Z][A-Za-z]+){0,2} (?:District |City |Borough |County |Metropolitan Borough )?Council)/);
  if (/council tax/i.test(full) && council) { info.supplier = council[1]; info.kind = 'council'; info.match = 'COUNCIL TAX|' + council[1].toUpperCase().replace(/ COUNCIL$/, ''); }
  else if (who) { info.supplier = who.b[1]; info.kind = who.b[2]; info.match = who.b[3]; }
  else info.kind = /kwh|tariff|meter/i.test(full) ? 'energy' : /water|sewerage/i.test(full) ? 'water' : /policy|premium|insur/i.test(full) ? 'insurance' : /broadband|landline/i.test(full) ? 'broadband' : 'other';
  // what it is
  const elec = /electricity/i.test(full), gas = /\bgas\b/i.test(full);
  const insType = /car insurance|motor (insurance|policy)|vehicle|registration (number|mark)|make and model|\bcar\b/i.test(full) ? 'Car insurance' : /home insurance|household|buildings|contents|\bhome\b(?! address)/i.test(full) ? 'Home insurance' : /van insurance/i.test(full) ? 'Van insurance' : /travel insurance/i.test(full) ? 'Travel insurance' : /\bpet\b/i.test(full) ? 'Pet insurance' : /life (insurance|cover)/i.test(full) ? 'Life insurance' : 'Insurance';
  info.what = { energy: elec && gas ? 'Gas & electricity' : elec ? 'Electricity' : gas ? 'Gas' : 'Energy', water: 'Water', council: 'Council tax', tv: 'TV licence', broadband: 'Broadband', mobile: 'Mobile phone', insurance: insType, other: 'Bill' }[info.kind];
  info.name = info.kind === 'council' ? 'Council tax' : info.supplier ? `${info.what} (${info.supplier})` : info.what;
  // how much and how often
  let m;
  // a number of instalments: "10 monthly payments of £21.28", "deposit of £53.51 followed by 11 monthly instalments of £53.51"
  const inst = full.match(/(\d{1,2})\s+(?:further |remaining |subsequent |equal |consecutive )*(?:monthly )?(?:instal?ments?|payments|direct debits?|collections)\s+(?:of|at)\s+£\s?([\d,]+\.\d{2})/i);
  const deposit = inst && /deposit[^\n]{0,40}followed by/i.test(full);
  // a payment schedule: lines with a date and an amount ("01 April 2026   £231.00")
  const sched = lines.map(l => l.match(new RegExp('^\\s*(?:\\w+\\s+)?' + DATE_RE + '[^£\\d]{0,30}£\\s?([\\d,]+\\.\\d{2})\\s*$', 'i'))).filter(Boolean).map(x => ({ d: wordDate(x[1]), amt: moneyIn(x[2]) })).filter(x => x.d);
  if (sched.length >= 3) {
    const counts = {}; sched.forEach(x => { counts[x.amt] = (counts[x.amt] || 0) + 1; });
    const amt = +Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const ms = [...new Set(sched.map(x => +x.d.slice(5, 7)))];
    if (sched.length <= 12 && ms.length === sched.length) {
      info.amount = amt; info.freq = 'monthly'; info.instalments = sched.length; info.payDay = +sched[sched.length > 1 ? 1 : 0].d.slice(8);
      if (ms.length < 12) info.months = [...ms].sort((a, b) => ((a - ms[0] + 12) % 12) - ((b - ms[0] + 12) % 12));
      const up = sched.find(x => x.d >= todayISO()); if (up) info.next = up.d;
    }
  }
  if (!info.amount && inst) {
    const n = +inst[1] + (deposit ? 1 : 0);
    info.amount = moneyIn(inst[2]); info.freq = 'monthly'; info.instalments = n;
    if (n >= 8 && n <= 11 && !deposit && info.kind !== 'insurance') {
      const st = full.match(new RegExp('(?:starting|first (?:payment|instal?ment)(?: (?:is|will be))?(?: due)?(?: on)?|from)\\s+' + DATE_RE, 'i'));
      const m0 = st && wordDate(st[1]) ? +wordDate(st[1]).slice(5, 7) : 4;  // most councils and water companies start in April
      info.months = Array.from({ length: n }, (_, i) => ((m0 - 1 + i) % 12) + 1);
    }
  }
  if (info.amount) { if (!info.how && /direct debit/i.test(full)) info.how = 'Direct Debit'; }
  else if ((m = full.match(/direct debit (?:collection|payment|amount)s?\s*(?:of|is|will be)?[^£\n]{0,40}?£\s?([\d,]+\.\d{2})/i)) || (m = full.match(/(?:monthly|regular) (?:direct debit|payment|instalment|amount)s?(?: amount)?(?: (?:is|will be|of))?[^£\n]{0,30}?£\s?([\d,]+\.\d{2})/i)) || (m = full.match(/£\s?([\d,]+\.\d{2})\s*(?:a|per|each|every)\s*month/i))) { info.amount = moneyIn(m[1]); info.freq = 'monthly'; info.how = /direct debit/i.test(full) ? 'Direct Debit' : ''; }
  else if ((m = full.match(/(\d{1,2}) (?:monthly )?instal?ments? of £\s?([\d,]+\.\d{2})/i))) { info.amount = moneyIn(m[2]); info.freq = 'monthly'; info.instalments = +m[1]; }
  else if ((m = full.match(/£\s?([\d,]+\.\d{2})\s*(?:a|per|each)\s*quarter/i))) { info.amount = moneyIn(m[1]); info.freq = 'quarterly'; }
  const ddDate = full.match(new RegExp('direct debit (?:collection|payment)s?\\s+(?:on\\s+)?' + DATE_RE, 'i')) || full.match(new RegExp('(?:collect(?:ed)?|take|paid)[^\\n]{0,30}?on\\s+' + DATE_RE, 'i'));
  const ddDay = full.match(/(?:on or (?:around|after) the|on the)\s+(\d{1,2})(?:st|nd|rd|th)\s+(?:of each|every|each) month/i);
  if (!info.payDay) info.payDay = ddDay ? +ddDay[1] : ddDate && wordDate(ddDate[1]) ? +wordDate(ddDate[1]).slice(8) : null;
  const yearly = [...full.matchAll(/£\s?([\d,]+\.\d{2})\s*(?:a|per)\s*year\b/gi)].map(x => moneyIn(x[1]));
  if (yearly.length) info.annual = r2(sum(yearly));
  const premium = first(/(?:total (?:annual )?(?:premium|amount payable|cost)|annual premium|(?:total )?amount payable|total charges for the year|annual charges?|council tax (?:payable|for the year)[^£\n]*)[^£\n]{0,30}?£\s?([\d,]+\.\d{2})/i);
  if (premium && !info.annual) info.annual = moneyIn(premium);
  if (!info.amount && info.annual) { info.amount = info.annual; info.freq = 'yearly'; }
  info.total = moneyIn(first(/total (?:charges for (?:this )?bill|amount (?:due|to pay)|to pay|due|bill)[^£\n]{0,25}?£\s?([\d,]+\.\d{2})/i) || first(/amount due[^£\n]{0,25}?£\s?([\d,]+\.\d{2})/i));
  const bal = [...full.matchAll(/(?:new|current|account|closing|outstanding) balance(?: (?:was|is|of))?[^£\n]{0,20}?£\s?([\d,]+\.\d{2})\s*(DR|CR|debit|credit|in credit|in debit)?/gi)].pop();
  if (bal) { info.balance = moneyIn(bal[1]); info.owed = bal[2] ? /dr|debit/i.test(bal[2]) && !/credit/i.test(bal[2]) : null; }
  const ren = full.match(new RegExp('(?:price guaranteed until|fixed until|fix(?:ed)? ends?(?: on)?|tariff end(?:s| date)?(?: on)?|contract end(?:s| date)?(?: on)?|renewal date|renews on|policy (?:end|expiry) date|cover ends?(?: on)?|end date|expiry date|expires(?: on)?)[:\\s]*' + DATE_RE, 'i'));
  info.renewal = ren ? wordDate(ren[1]) : null;
  const bd = full.match(new RegExp('(?:bill date|date of bill|issued(?: on)?|(?:^|\\n|\\s)date)[:\\s]+' + DATE_RE, 'i'));
  info.billDate = bd ? wordDate(bd[1]) : null;
  const per = full.match(new RegExp(DATE_RE + '\\s*(?:-|–|to)\\s*' + DATE_RE, 'i'));
  if (per) info.period = [wordDate(per[1]), wordDate(per[2])];
  // insurance: the cover period's end is the renewal date; payments usually come out on the day it started
  if (info.kind === 'insurance' && info.period && info.period[1] && !info.renewal) info.renewal = info.period[1];
  const startD = full.match(new RegExp('(?:policy start date|start date|cover starts?(?: on)?|inception date)[:\\s]+' + DATE_RE, 'i'));
  if (info.kind === 'insurance' && info.freq === 'monthly' && !info.payDay) { const s0 = startD ? wordDate(startD[1]) : info.period && info.period[0]; if (s0) info.payDay = +s0.slice(8); }
  if (info.renewal && info.renewal < todayISO() && info.kind === 'insurance') info.renewal = null;
  info.ok = !!(info.amount || info.total || info.annual);
  return info;
}
/* reading photos & scanned PDFs: text recognition (tesseract.js) runs on the phone, nothing is uploaded */
let ocrWorker = null;
const isImageFile = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name);
const isPdfFile = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
function loadScript(src) { return new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(el); }); }
async function getOcr(onProgress) {
  if (ocrWorker) return ocrWorker;
  if (!window.Tesseract) await loadScript('ocr/tesseract.min.js');
  const abs = p => new URL(p, location.href).href;
  ocrWorker = await Tesseract.createWorker('eng', 1, { workerPath: abs('ocr/worker.min.js'), corePath: abs('ocr'), langPath: abs('ocr'), logger: m => onProgress && onProgress(m) });
  return ocrWorker;
}
async function stopOcr() { if (ocrWorker) { const w = ocrWorker; ocrWorker = null; try { await w.terminate(); } catch (e) { } } }
async function imageCanvas(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  const w = bmp.width, h = bmp.height, k = Math.min(2, 2400 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.filter = 'grayscale(1) contrast(1.35)'; g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
async function pdfCanvases(file, max = 3) {
  const lib = await loadPdfJs(), doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, out = [];
  for (let i = 1; i <= Math.min(max, doc.numPages); i++) {
    const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(3, 2400 / Math.max(v1.width, v1.height)) });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise; out.push(c);
  }
  return out;
}
// tidy what the reader gets wrong most often on bills: £ read as E/f/€, letter O in amounts, stray spaces
const ocrTidy = t => t.replace(/(^|[\s(:])[Ef€]\s?(?=\d[\d,]*[.,]\d{2}\b)/g, '$1£').replace(/£\s+(?=\d)/g, '£').replace(/(£\d{1,3}(?:,\d{3})*) (\d{2})(?=$|[\s,.;)])/gm, '$1.$2').replace(/(£\d[\d,]*)[.,]\s?([0-9Oo]{2})\b/g, (m, a, b) => `${a}.${b.replace(/[Oo]/g, '0')}`);
async function readPictures(canvases, label, status) {
  const ocr = await getOcr(m => {
    if (/loading|initializ/i.test(m.status) && !ui.ocrReady) status(`Getting the text reader ready… ${Math.round((m.progress || 0) * 100)}%`, 'The first time only, this downloads about 7 MB. After that it works offline.');
    else if (/recogni/i.test(m.status)) status(`Reading ${label}… ${Math.round((m.progress || 0) * 100)}%`);
  });
  ui.ocrReady = true; const pages = [];
  for (const c of canvases) { const { data } = await ocr.recognize(c); pages.push(ocrTidy(data.text || '').split('\n').map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).map(text => ({ text }))); }
  return pages;
}
function readingSheet(title, note) {
  if (!$('#ocrMsg')) openSheet(`<h2>📷 Reading your picture</h2><p id="ocrMsg" class="small"></p><div class="bar"><span id="ocrBar" style="width:0%"></span></div><p id="ocrNote" class="tiny muted"></p><p class="tiny muted">The text is read on this phone. Nothing is uploaded.</p>`);
  $('#ocrMsg').textContent = title; if (note != null) $('#ocrNote').textContent = note;
  const pc = title.match(/(\d+)%/); if (pc) $('#ocrBar').style.width = pc[1] + '%';
}
async function handleBillFiles(files, keepQueue) {
  if (!keepQueue || !ui.billQueue) ui.billQueue = [];
  const list = [...files]; let usedOcr = false; const pays = [];
  for (const [i, f] of list.entries()) {
    const label = list.length > 1 ? `${f.name} (${i + 1} of ${list.length})` : 'your bill';
    try {
      let pages, fromPhoto = '';
      if (isPdfFile(f)) {
        pages = await pdfLines(f);
        if (pages.flat().map(r => r.text).join('').replace(/\s/g, '').length < 40) { usedOcr = true; fromPhoto = 'scanned PDF'; readingSheet(`Reading ${label}…`, ''); pages = await readPictures(await pdfCanvases(f), label, readingSheet); }
      } else if (isImageFile(f)) {
        usedOcr = true; fromPhoto = 'photo'; readingSheet(`Reading ${label}…`, '');
        let c; try { c = await imageCanvas(f); } catch (e) { toast(`${f.name}: this kind of picture can't be opened. Try a JPG or screenshot.`); continue; }
        pages = await readPictures([c], label, readingSheet);
      } else { toast(`${f.name} isn't a PDF or a photo`); continue; }
      const full = pages.flat().map(r => r.text).join('\n');
      if (fromPhoto === 'photo' && !looksLikeBill(full)) { const found = parsePaymentNotes(full).filter(x => x.worded); if (found.length) { pays.push(...found); continue; } }
      if (full.replace(/\s/g, '').length < 40) { toast(`Couldn't make out any writing in ${f.name}. Try a sharper, flatter photo in good light.`); continue; }
      if (!fromPhoto && !looksLikeBill(full)) { const st = await parsePdfStatement(f, pages); if (st.rows.length) { toast(`${f.name} looks like a bank statement. Use “Add statements” for that.`); continue; } }
      const info = parseBill(pages, f.name); info.fromPhoto = fromPhoto;
      if (info.ok) ui.billQueue.push(info);
      else toast(`Couldn't find the amount in ${f.name}. ${fromPhoto ? 'Try a closer photo of the part showing what you pay, or a' : 'Add that bill by hand, or try a'} PDF from their website or app.`);
    } catch (e) { console.error(e); toast(/load|fetch|network/i.test(String(e)) ? 'The text reader needs the internet the first time. Try again when you’re online.' : `Couldn't read ${f.name}`); }
  }
  if (usedOcr) stopOcr();
  if (pays.length) { if (ui.billQueue.length) ui.paysAfterBills = pays; else { if ($('#ocrMsg')) closeSheet(); return paymentsFlow(pays, 'your screenshot'); } }
  if (ui.billQueue.length || ui.foundAfterBills) nextBillSheet(); else if ($('#ocrMsg')) closeSheet();
}
function nextBillSheet() {
  const info = (ui.billQueue || []).shift();
  $('#toast').classList.remove('show');
  if (info) return billPdfSheet(info);
  if (ui.paysAfterBills) { const p = ui.paysAfterBills; ui.paysAfterBills = null; return paymentsFlow(p, 'your screenshot'); }
  closeSheet();
  if (ui.foundAfterBills) { ui.foundAfterBills = false; if (detectRecurring().length + detectIncome().length + detectTransfers().length) setTimeout(foundSheet, 300); }
}
function existingBillFor(info) {
  return state.bills.find(b => !b.toAccount && ((info.match && hasWords(`${b.name} ${(b.match || '').replace(/\|/g, ' ')}`, info.match)) || (info.supplier && hasWords(b.name, info.supplier)) || (info.kind === 'council' && /council/i.test(b.name))));
}
function nextDayOfMonth(day, months) {
  const t = new Date(), d = new Date(t.getFullYear(), t.getMonth(), Math.min(28, day));
  if (iso(d) < todayISO()) d.setMonth(d.getMonth() + 1);
  for (let i = 0; months && i < 12 && !months.includes(d.getMonth() + 1); i++) d.setMonth(d.getMonth() + 1);
  return iso(d);
}
function billPdfSheet(info) {
  ui.billInfo = info;
  const ex = existingBillFor(info), k = BILL_KIND[info.kind] || BILL_KIND.other;
  const next = info.next || (info.payDay ? nextDayOfMonth(info.payDay, info.months) : info.freq === 'yearly' && info.renewal ? info.renewal : ex ? (nextDue(ex) || '') : '');
  const facts = [];
  if (info.amount && info.freq === 'monthly') facts.push(`You pay <b>${money(info.amount)} a month</b>${info.how ? ` by ${info.how}` : ''}${info.payDay ? `, around the ${ordinal(info.payDay)}` : ''}${info.months ? ` (${payMonthsText(info.months)})` : info.instalments ? ` (${info.instalments} payments)` : ''}`);
  else if (info.amount) facts.push(`It costs <b>${money(info.amount)}</b> ${FREQ[info.freq] ? FREQ[info.freq].label.toLowerCase() : ''}`);
  if (info.total) facts.push(`This bill: ${money(info.total)}${info.period && info.period[0] && info.period[1] ? ` for ${fmtDay(info.period[0])} – ${fmtDay(info.period[1])}` : ''}`);
  if (info.annual && info.freq !== 'yearly') facts.push(`Estimated cost for the year: ${money(info.annual, true)} (about ${money(info.annual / 12)} a month)`);
  if (info.balance != null) facts.push(info.owed === true ? `Account balance: <b class="bad">${money(info.balance)} owed</b> (in debit)` : info.owed === false ? `Account balance: <b class="good">${money(info.balance)} in credit</b>` : `Account balance: ${money(info.balance)}`);
  if (info.renewal) facts.push(`${info.kind === 'energy' ? 'Price fixed until' : 'Renews'} <b>${fmtDay(info.renewal)}</b>. You'll get a reminder a month before`);
  let tip = '';
  const nPay = info.months ? info.months.length : 12;
  if (info.freq === 'monthly' && info.amount && info.annual) {
    const diff = r2(info.amount * nPay - info.annual);
    if (Math.abs(diff) > info.annual * 0.08) tip = diff > 0
      ? `Your payments add up to ${money(info.amount * nPay, true)} a year, about ${money(diff, true)} more than the ${money(info.annual, true)} estimate.${info.owed ? ` That extra is probably paying off the ${money(info.balance, true)} you owe them. Once that's cleared, ask them to lower your Direct Debit.` : ' You may be building up credit; you can ask for it back or to pay less.'}`
      : `Your payments add up to ${money(info.amount * nPay, true)} a year, about ${money(-diff, true)} less than the ${money(info.annual, true)} estimate, so expect your Direct Debit to go up.`;
  }
  if (!tip && info.owed && info.balance > (info.amount || 0) && info.kind !== 'council') tip = `You owe them ${money(info.balance)}, more than a month's payment. Worth checking your Direct Debit is high enough.`;
  const photo = info.fromPhoto ? `<div class="banner warn small">📷 Read from a ${info.fromPhoto}. Photos are easy to misread, so <b>check the amounts and dates</b> against your bill before saving.</div>` : '';
  openSheet(`<h2>📄 Read from your bill</h2>
    <div class="banner"><div class="row" style="align-items:flex-start"><span class="emoji">${k[0]}</span><div class="grow"><b>${esc(info.supplier || info.what)}</b><div class="tiny muted">${esc(info.what)}${info.billDate ? ` · bill dated ${fmtDay(info.billDate)}` : ''}</div></div></div>
      <ul class="facts small">${facts.map(f => `<li>${f}</li>`).join('')}</ul></div>
    ${photo}${tip ? `<div class="banner warn small">💡 ${tip}</div>` : ''}
    <label class="field"><span>Save as</span><select id="bpTarget">${ex ? `<option value="${ex.id}">Update “${esc(ex.name)}”</option>` : ''}<option value="">Add as a new bill</option></select></label>
    <div class="field-row" style="grid-template-columns:70px 1fr"><label class="field"><span>Emoji</span><input type="text" id="bEmoji" value="${k[0]}" maxlength="4" style="text-align:center"></label><label class="field"><span>Name</span><input type="text" id="bName" value="${esc(ex ? ex.name : info.name)}"></label></div>
    <div class="field-row"><label class="field"><span>Amount (£)</span><input type="text" inputmode="decimal" id="bAmt" value="${info.amount ? info.amount.toFixed(2) : ''}"></label><label class="field"><span>How often</span><select id="bFreq">${freqOptions(info.freq || 'monthly')}</select></label></div>
    ${monthsBox(info.months)}
    <div class="field-row"><label class="field"><span>Next payment</span><input type="date" id="bStart" value="${next}"></label><label class="field"><span>Paid from</span><select id="bAcc">${accountOptions(ex && ex.accountId ? ex.accountId : billAccountFromTxns({ match: info.match || '', amount: info.amount || 0 }) || defaultAccountId(), { cards: true, none: '— not set —' })}</select></label></div>
    <label class="field"><span>${info.kind === 'energy' ? 'Price fixed until / renewal' : 'Renewal / contract end'}</span><input type="date" id="bRenew" value="${info.renewal || (ex && ex.renewal) || ''}"></label>
    <button class="btn primary block" data-act="bill-pdf-save">Save</button>
    <button class="btn block" style="margin-top:8px" data-act="bill-pdf-skip">${(ui.billQueue || []).length ? 'Skip this one' : 'Cancel'}</button>
    <p class="tiny muted">The bill was read on this phone and isn't kept. Only the details above are saved.</p>`);
  ui.billSheetOpen = true;
}
function saveBillPdf() {
  const info = ui.billInfo, name = $('#bName').value.trim(), amount = r2(parseMoney($('#bAmt').value)), start = $('#bStart').value;
  if (!name) return toast('Give it a name');
  if (!(amount > 0)) return toast('Enter the amount');
  if (!start) return toast('Enter when the next payment is');
  const k = BILL_KIND[info.kind] || BILL_KIND.other;
  const fields = { name, emoji: $('#bEmoji').value.trim() || k[0], amount, freq: $('#bFreq').value, start, accountId: $('#bAcc').value, renewal: $('#bRenew').value, months: monthsFromBox(),
    info: { supplier: info.supplier || '', billDate: info.billDate || todayISO(), total: info.total, balance: info.balance, owed: info.owed, annual: info.annual } };
  const id = $('#bpTarget').value, b = id && state.bills.find(x => x.id === id);
  if (b) { Object.assign(b, fields); if (info.match) b.match = [...new Set([...(b.match || '').split('|'), ...info.match.split('|')].filter(Boolean))].join('|'); }
  else state.bills.push({ id: uid(), catId: k[1], match: info.match || '', ...fields });
  save(); render(); toast(b ? `${name} updated ✓` : `${name} added ✓`);
  nextBillSheet();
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
function parseDate(s, us) {
  s = String(s || '').trim(); let m, y, mo, d;
  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) [d, mo, y] = us ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{2,4})/))) [d, mo, y] = [+m[1], MON[m[2].toUpperCase()], +m[3]];
  else if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/))) [mo, d, y] = [MON[m[1].toUpperCase()], +m[2], +m[3]];
  else return null;
  if (y < 100) y += 2000;
  if (!mo || mo > 12 || !d || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  return dt.getMonth() === mo - 1 ? iso(dt) : null;
}
function parseAmount(s) {
  let t = String(s ?? '').trim().replace(/[\u2212\u2013\u2014]/g, '-'); if (!t) return null;
  let sign = 1;
  if (/^[^-]*\d-$/.test(t)) { sign = -1; t = t.slice(0, -1); }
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
  let debit = amount >= 0 ? -1 : find([/debit/, /paid out/, /money out/, /withdraw/, /^out$/], /indicator|credit|^d ?\/ ?c$/);
  let credit = amount >= 0 ? -1 : find([/credit/, /paid in/, /money in/, /deposit/, /^in$/], /indicator|debit|^c ?\/ ?d$/);
  const type = find([/^type$/, /^transaction type$/, /^dr ?\/? ?cr$/, /^cr ?\/? ?dr$/, /^debit ?\/ ?credit$/, /^in ?\/ ?out$/, /^credit ?\/ ?debit$/, /indicator/, /^d ?\/ ?c$/, /^c ?\/ ?d$/, /debit.?credit/, /credit.?debit/]);
  const state_ = find([/^state$/, /^status$/]), fee = find([/^fees?$/]);
  // no header row: the amount is the first column of numbers (a second one is usually the balance)
  let amount_ = amount, balance_ = balance;
  if (amount < 0 && debit < 0 && credit < 0 && rows.length) {
    const cells = j => rows.map(r => String(r[j] == null ? '' : r[j]).trim().replace(/[£,]/g, '')).filter(Boolean);
    const idLike = j => { const c = cells(j); return c.length > 0 && c.every(x => /^\d{5,}$/.test(x)) && new Set(c.map(x => x.length)).size === 1; };
    const numeric = j => !used.has(j) && j !== date && !idLike(j) && rows.filter(r => r[j] && parseAmount(r[j]) !== null && !parseDate(r[j]) && /\d\.\d{2}\b|^-?\d+$/.test(String(r[j]).trim().replace(/[£,]/g, ''))).length >= rows.length * 0.8;
    const pence = j => cells(j).filter(x => /\d\.\d{2}(\s*(DR|CR|D|C))?$/i.test(x)).length >= cells(j).length * 0.5;
    // the amount column: pence, money-out signs ("-41.17", "41.17 DR") - a reference number or a balance has fewer of them
    const amtScore = j => { const c = cells(j); if (!c.length) return 0; return c.filter(x => /\d\.\d{2}(\s*(DR|CR|D|C))?$/i.test(x)).length / c.length + (c.some(x => /^-|^\(|\d\s*DR$/i.test(x)) ? 0.5 : 0) + c.filter(x => /\d\s*(DR|CR)$/i.test(x)).length / c.length; };
    // two columns where each row fills one or the other: paid out, then paid in
    const has = (r, j) => { const v = r[j] == null ? '' : String(r[j]).trim(); return v !== '' && !parseDate(v) && !!parseAmount(v); };
    const free = header.map((_, j) => j).filter(j => !used.has(j) && j !== date && !idLike(j));
    let pair = null;
    for (const j of free) for (const k of free) if (!pair && k > j && rows.filter(r => has(r, j) !== has(r, k)).length >= rows.length * 0.8 && !rows.some(r => has(r, j) && has(r, k)) && rows.some(r => has(r, j)) && rows.some(r => has(r, k))) pair = [j, k];
    if (pair) { debit = pair[0]; credit = pair[1]; used.add(pair[0]); used.add(pair[1]); const b = header.map((_, j) => j).find(j => !used.has(j) && numeric(j)); if (balance_ < 0 && b != null) { balance_ = b; used.add(b); } }
    const cand = pair ? [] : header.map((_, j) => j).filter(numeric), nums = [...cand].sort((a, b) => amtScore(b) - amtScore(a) || a - b);
    // a second column of numbers is the balance only if it moves by the amounts (a reference number doesn't)
    const runs = (b, a) => { const v = rows.map(r => [parseAmount(r[b]), parseAmount(r[a])]).filter(x => x[0] !== null && x[1] !== null); if (v.length < 2) return true;
      let ok = 0; for (let i = 1; i < v.length; i++) { const d = Math.abs(v[i][0] - v[i - 1][0]); if (Math.abs(d - Math.abs(v[i][1])) < 0.011 || Math.abs(d - Math.abs(v[i - 1][1])) < 0.011) ok++; }
      return ok >= (v.length - 1) * 0.6; };
    if (nums.length) { amount_ = nums[0]; used.add(nums[0]); const b = nums.slice(1).find(j => runs(j, nums[0])); if (balance_ < 0 && b != null) { balance_ = b; used.add(b); } }
  }
  let type_ = type;
  if (type_ < 0 && amount_ >= 0 && rows.length) { const ind = header.map((_, j) => j).find(j => !used.has(j) && j !== date && (() => { const v = rows.slice(0, 40).map(r => String(r[j] || '').trim()).filter(Boolean); return v.length >= Math.min(2, rows.length) && v.every(x => /^(D|C|DR|CR|DEBIT|CREDIT)$/i.test(x)); })()); if (ind != null) { type_ = ind; used.add(ind); } }
  let desc = find([/^name$/, /^description$/, /transaction description/, /counter ?party/, /description/, /narrative/, /details/, /merchant/, /payee/, /memo/, /reference/]);
  // no header: a column of payment kinds ("Contactless payment", "Direct Debit", "Bank credit") is the type, not the description
  const TYPE_VALUE = /^(CONTACTLESS( PAYMENT)?|(DEBIT |CREDIT )?CARD (PAYMENT|PURCHASE)|CARD|DIRECT DEBIT|STANDING ORDER|FASTER PAYMENTS?( (IN|OUT|RECEIVED|SENT))?|BANK (CREDIT|TRANSFER|GIRO CREDIT)|(ONLINE |MOBILE |INTERNAL )?(TRANSFER|PAYMENT)( (IN|OUT))?|CREDIT|DEBIT|CASH( WITHDRAWAL)?|ATM( WITHDRAWAL)?|POS|DD|DDR|SO|STO|BGC|BP|FPO|FPI|FPS|TFR|TRF|FT|CHQ|CHEQUE|DEB|VIS|CPT|INTEREST|FEES?|CHARGE|REFUND|DEPOSIT|WITHDRAWAL|PURCHASE|PAY IN|PAID IN|PAID OUT)$/i;
  const typeCol = j => { const v = rows.slice(0, 40).map(r => String(r[j] || '').trim()).filter(Boolean); return v.length > 0 && v.filter(x => TYPE_VALUE.test(x)).length >= v.length * 0.6; };
  let typeGuess = -1;
  if (desc < 0) { const txt0 = header.map((_, j) => j).filter(j => !used.has(j) && rows.slice(0, 5).some(r => r[j] && parseAmount(r[j]) === null && !parseDate(r[j])));
    const tc = txt0.filter(typeCol); if (tc.length && tc.length < txt0.length) { typeGuess = tc[0]; used.add(tc[0]); } }
  if (desc < 0) { const txt = header.map((_, j) => j).filter(j => !used.has(j) && rows.slice(0, 5).some(r => r[j] && parseAmount(r[j]) === null && !parseDate(r[j]))), len = j => sum(rows.slice(0, 20), r => String(r[j] || '').length);
    const kinds = j => new Set(rows.slice(0, 40).map(r => String(r[j] || '').trim().toUpperCase())).size;
    desc = txt.length ? txt.sort((x, y) => (kinds(y) >= 4 ? 1 : 0) - (kinds(x) >= 4 ? 1 : 0) || kinds(y) / Math.max(1, Math.min(40, rows.length)) * len(y) - kinds(x) / Math.max(1, Math.min(40, rows.length)) * len(x))[0] : -1; }
  const ttype = type_ >= 0 ? type_ : (() => { const t = find([/subcategory/, /^transaction type$/, /^type$/]); return t >= 0 ? t : typeGuess; })();
  const ref = /counter ?party|^name$|payee/.test(H[desc] || '') ? find([/^reference$/, /reference/, /^notes?( and #tags)?$/]) : -1;
  const category = find([/^category$/]);
  return { date, desc, amount: amount_, debit, credit, balance: balance_, type: type_, ttype, ref, category, state: state_, fee };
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
    const goneKeys = new Set(state.txns.filter(t => t.account === id && !(t.toAccount && t.toAccount !== id) && t.key).map(t => t.key));
    if (goneKeys.size) unapplyDebtLines(l => ((l.kind === 'payment' && l.auto) || l.kind === 'charge') && goneKeys.has(l.key));
    state.txns = state.txns.filter(t => {
      if (t.account === id && t.toAccount && t.toAccount !== id) { t.account = t.toAccount; t.amount = -t.amount; delete t.toAccount; return true; } // keep the other side
      if (t.account === id) return false;
      if (t.toAccount === id) delete t.toAccount; // money that left another account stays as money out
      return true;
    });
  } else if (to) {
    // a copy of a line already there goes; genuine repeats (two coffees that day) stay: match one for one
    const keyOf = t => `${t.date}|${r2(t.amount)}|${normName(t.desc || t.note || '')}`, there = {};
    for (const t of state.txns) if (t.account === to) there[keyOf(t)] = (there[keyOf(t)] || 0) + 1;
    state.txns = state.txns.filter(t => { if (t.account !== id || t.toAccount) return true; const k = keyOf(t); if (there[k] > 0) { there[k]--; return false; } return true; });
    state.txns = state.txns.filter(t => {
      if (t.account === id) t.account = to;
      if (t.toAccount === id) t.toAccount = to;
      return t.account !== t.toAccount; // a move between the two merged accounts no longer means anything
    });
    for (const t of state.txns) {
      if (t.account === to || t.toAccount !== to) continue;
      const inn = state.txns.find(x => x.account === to && x.source === 'import' && !x.pairedWith && Math.abs(x.amount + t.amount) < 0.005 && Math.abs(daysBetween(x.date, t.date)) <= 3);
      if (inn) { delete t.toAccount; t.movedTo = to; t.catId = 'transfer'; inn.catId = 'transfer'; t.pairedWith = inn.id; inn.pairedWith = t.id; }
    }
    const target = acct(to) || state.debts.find(d => d.id === to), src = acct(id) || state.debts.find(d => d.id === id);
    // the newer of the two balances
    if (target && src && !isDebtId(to) && src.anchor && (!target.anchor || src.anchor.date > target.anchor.date)) target.anchor = { ...src.anchor, prev: anchorPrev(target.anchor) };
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
// lines from a card statement's balance summary, rates table or "if you only pay the minimum" box
const CARD_SUMMARY_RE = /\d+(?:\.\d+)?\s?%(?!\s*off)|\bp\.a\b|summary of balances|purchases you made|interest incurred on those|important information|\((?:promotional|standard)\)|\b\d\.\d{4}\b|^\d\.\s|^(?:purchases|fees|cash(?: advances?)?|balance transfers?|money transfers?|transfer balance)\b(?!.*\b(?:payment|refund)\b).*\b\d{1,2}\/\d{2}\/\d{2,4}\b/i;
function cardSummaryLine(desc) {
  const d = String(desc || '').trim();
  if (!d) return false;
  if (/^\d{1,2} \w{3} \d{2} interest\b/i.test(d) || /^(?:\w+ )?interest(?: adjustment| charged)?$/i.test(d)) return false;
  return CARD_SUMMARY_RE.test(d) && !/\bFEE\b|NON[- ]?STERLING|COMMISSION|CHARGE\b|FX\b/i.test(d);
}
function matchDatePrefix(text) {
  const t = text.trim(); let m;
  if ((m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?=\s|$)\s*(.*)$/))) return +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12 ? { d: +m[1], mo: +m[2], y: +m[3], rest: m[4] } : null;
  if ((m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]?([A-Za-z]{3,9})\.?(?:[\s-](\d{4}|\d{2}))?(?=\s|$)\s*(.*)$/))) {
    const w = m[2].toUpperCase(), mo = MON3[w.slice(0, 3)];
    if (mo && +m[1] >= 1 && +m[1] <= 31 && (w.length === 3 || w === 'SEPT' || MONTHS_LONG.some(n => n.toUpperCase() === w))) {
      if (m[3] && m[3].length === 2 && MON3[(m[4] || '').slice(0, 3).toUpperCase()] && /^[A-Za-z]{3,9}\.?(\s|$)/.test(m[4])) return { d: +m[1], mo, y: null, rest: m[4].replace(/^[A-Za-z]{3,9}\.?\s*/, '') };
      return { d: +m[1], mo, y: m[3] ? +m[3] : null, rest: m[4] };
    }
  }
  if ((m = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?(?=\s|$)\s*(.*)$/)) && MON3[m[1].toUpperCase()]) return { d: +m[2], mo: MON3[m[1].toUpperCase()], y: m[3] ? +m[3] : null, rest: m[4] };
  return null;
}
const COLS = {
  out: /paid out|money out|withdrawn|withdrawals?|debits?|payments? out|^(?:£\s*)?out\b|spent/i,
  in: /paid in|money in|deposits?|credits?|receipts|^(?:£\s*)?in\b|received/i,
  bal: /balance/i,
  amt: /^amount|amount\s?\(|^value|^£$|transaction amount/i,
};
const BANKS = ['Barclaycard', 'Barclays', 'Lloyds', 'Halifax', 'Bank of Scotland', 'NatWest', 'Royal Bank of Scotland', 'Ulster Bank', 'HSBC', 'first direct', 'Santander', 'Nationwide', 'Monzo', 'Starling', 'TSB', 'Metro Bank', 'Co-operative Bank', 'Virgin Money', 'Chase', 'Revolut', 'American Express', 'Capital One', 'Vanquis', 'Aqua', 'MBNA', 'Tesco Bank', "Sainsbury's Bank", 'NewDay', 'Zopa', 'Marbles', 'Fluid', 'Jaja', 'Danske', 'Yorkshire Building Society', 'Coventry Building Society', 'Skipton', 'Kroo', 'Atom Bank', 'Trading 212', 'Vanguard', 'Hargreaves Lansdown'];
const SORT_BANKS = [['040004', 'Monzo'], ['040075', 'Revolut'], ['608371', 'Starling'], ['608407', 'Chase'], ['07', 'Nationwide'], ['82', 'Virgin Money'], ['05', 'Virgin Money'], ['20', 'Barclays'], ['40', 'HSBC'], ['11', 'Halifax'], ['09', 'Santander'], ['30', 'Lloyds']];
async function parsePdfStatement(file, pagesIn) {
  const pages = pagesIn || await pdfLines(file);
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
  if (!meta.bank && meta.sortCode) meta.bank = (SORT_BANKS.find(([p]) => meta.sortCode.startsWith(p)) || [])[1] || '';
  const an = full.match(/account\s*(?:number|no\.?)[:\s]*(\d{8})\b/i) || (meta.sortCode ? heads.match(/\d{2}[-\s]?\d{2}[-\s]?\d{2}\D{1,20}(\d{8})\b/) : null);
  meta.accNo = an ? an[1] : '';
  const cd = heads.match(/(?:[\dX*•]{4}[\s-]?){3}(\d{4})\b/) || full.match(/card[^\n]{0,30}?(?:ending|ends)\s*(?:in\s*)?[:\s]*(\d{4})\b/i) || heads.match(/(?:\*{3,}|X{4}|•{3,})\s?(\d{4})\b/);
  meta.card = cd ? cd[1] : '';
  const nonTx = lines.filter(r => !matchDatePrefix(r.text)).map(r => r.text).join('\n'); // ignore transaction lines like "BARCLAYCARD CREDIT CARD"
  const isCard = /credit limit|minimum (payment|amount)|available credit|card number|credit card|statement balance/i.test(nonTx);
  const headsNoSmallPrint = heads.replace(/personal savings allowance/gi, '');
  const looksCurrent = /current account|overdraft|flex ?direct|flex ?account|flex ?plus|flex ?one|club lloyds|debit card/i.test(heads);
  meta.kind = isCard ? 'card' : !looksCurrent && /\bISA\b|savings|saver/i.test(headsNoSmallPrint) ? 'savings' : 'current';
  meta.joint = /joint/i.test(top) || /\b(MR|MRS|MS|MISS|DR|MX)\b\.?\s+[A-Z][A-Za-z .'-]{1,40}\s(?:&|AND)\s+(MR|MRS|MS|MISS|DR|MX)\b/i.test(top);
  if (isCard) {
    meta.newBalance = money(/(?:new|statement|closing)\s+balance[^\d\n%]{0,25}(-?[\d,]+\.\d{2})(?!\s*%)/i);
    if (meta.newBalance != null && /(?:new|statement|closing)\s+balance[^\d\n%]{0,25}-?[\d,]+\.\d{2}\s*(?:CR|CREDIT|IN CREDIT)\b/i.test(full)) meta.newBalance = -Math.abs(meta.newBalance);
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

  // statements that mark money out with a minus and leave money in unsigned
  let negN = 0, posN = 0;
  for (const r of lines) { const mc = r.cells.filter(c => MONEY_RE.test(c.s.trim())); if (mc.length >= 2 && matchDatePrefix(r.text) == null) { const m = moneyVal(mc[0].s); if (m.neg) negN++; else if (!m.cr) posN++; } else if (mc.length >= 2) { const m = moneyVal(mc[0].s); if (m.neg) negN++; else if (!m.cr) posN++; } }
  const signedStyle = !isCard && negN >= 2 && posN >= 1;
  // walk the lines, page by page, inside transaction tables
  const out = [];
  let cols = null, curDate = null, prevBal = null, pending = null, last = null, lastIdx = -9, sawHeader = false;
  for (const rows of pages) {
    pending = null; last = null;
    let k = 0;
    rows.forEach(r0 => {
      // ignore anything right of the table, e.g. a box with the statement date, sort code and account number
      let r = r0;
      if (cols) {
        const edge = Math.max(...Object.values(cols).map(c => c.r)) + 20, cells = r0.cells.filter(c => c.x <= edge);
        if (cells.length !== r0.cells.length) { if (!cells.length) return; r = { ...r0, cells, text: cells.map(c => c.s).join(' ') }; }
      }
      const idx = ++k;
      // lines under a card payment that aren't the shop: "GOOGLE ****1234", "Effective Date 08 Nov 2026"
      if (last && /^(?:(?:GOOGLE|APPLE|SAMSUNG|FITBIT|GARMIN)(?:\s+PAY)?\s*\*{2,}\d{4}|Effective Date\b.*|[\d.,]+\s?[A-Z]{3} at [\d.,]+)$/i.test(r.text.trim())) { lastIdx = idx; return; }
      const T = r.text;
      // interest-rate notes ("34.049% per year") aren't transactions
      if (/\d%\s*(?:per (?:year|annum|month)|p\.?a\.?\b|AER|EAR|APR)/i.test(r0.text)) return;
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
        else if (last && idx - lastIdx === 1 && /^(?:M\s+|\d{3}\s+)?(?:(?:Utilities|Earnings|Transfer|Other|Direct Debit|Giro|Standing Order|Card Payment|Bills|Shopping|Groceries|Eating Out|Entertainment|Transport|Income|General|Holidays|Personal Care|Family|Charity|Savings|Cash|Fees|M)\s*)+$/i.test(desc)) { last.type = desc.replace(/^(M|\d{3})\s+/i, ''); }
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
      else if (amt && signedStyle) value = amt.neg ? amt.v : -amt.v;
      else if (amt) {
        if (bal != null && prevBal != null && Math.abs(Math.abs(bal - prevBal) - amt.v) < 0.015) value = r2(prevBal - bal) * (isCard ? -1 : 1);
        else if (amt.cr) value = -amt.v;
        else if (amt.neg) value = isCard ? -amt.v : amt.v;
        else if (isCard) value = amt.v;
        else value = /\b(BGC|CREDIT|SALARY|WAGES|REFUND|FROM|FPI|TRANSFER IN|PAYMENT RECEIVED|DEPOSIT|INTEREST PAID|HMRC|DWP)\b/i.test(desc || pending || '') ? -amt.v : amt.v;
      } else if (bal != null && prevBal != null) value = r2(prevBal - bal) * (isCard ? -1 : 1);
      if (outAmt == null && inAmt == null && amt == null && bal != null && (!desc || /^\d{4}$/.test(desc))) { prevBal = bal; return; }
      if (bal != null) prevBal = bal;
      if (value == null || !r2(value)) { pending = null; return; }
      if (isCard && cardSummaryLine(desc || pending || '')) { pending = null; return; }
      const generic = /^(contactless( payment)?|card payment|visa (purchase|payment)|debit card( payment)?|payment|purchase|pos|google pay|apple pay)$/i;
      const clean = (pending && desc && generic.test(desc.trim()) ? `${desc} ${pending}` : (desc || pending || '')).replace(/\s+(DD|DEB|FPI|FPO|BGC|SO|CPT|BP|TFR|CHQ|POS|ATM|DEP|BACS|COR|D\/D|S\/O|VIS|DR|CR|PAY)$/i, '').trim();
      last = { date: curDate, desc: clean || 'Transaction', amount: r2(value), balance: bal };
      out.push(last); lastIdx = idx; pending = null;
    });
  }
  if (meta.closing == null) { const wb = out.filter(t => t.balance != null); if (wb.length) { const newestFirst = wb[0].date > wb[wb.length - 1].date; meta.closing = newestFirst ? wb[0].balance : wb[wb.length - 1].balance; } }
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
  return { header, data, map: guessMapping(header, data), preamble: hi > 0 ? rows.slice(0, hi).map(r => r.join(' ')).join(' ') : '' };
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
  Object.assign(imp, { n: imp.total - imp.queue.length, step: 'loading', fileName: file.name, src: null, header: null, data: null, map: null, pdf: null, meta: null, fp: '', rows: null, account: null, detected: false });
  render();
  try {
    if (isImageFile(file)) { (imp.pictures = imp.pictures || []).push(file); imp.results.push({ name: file.name, n: 0, bill: true }); return nextImportFile(); }
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      const pages = await pdfLines(file), full = pages.flat().map(r => r.text).join('\n');
      if (full.replace(/\s/g, '').length < 40) { (imp.pictures = imp.pictures || []).push(file); imp.results.push({ name: file.name, n: 0, bill: true }); return nextImportFile(); }
      if (full.trim() && looksLikeBill(full)) { const info = parseBill(pages, file.name); if (info.ok) { (ui.billQueue = ui.billQueue || []).push(info); imp.results.push({ name: file.name, n: 0, bill: true }); return nextImportFile(); } }
      const res = await parsePdfStatement(file, pages);
      if (!res.rows.length) { imp.results.push({ name: file.name, n: 0, failed: true }); toast(`Couldn’t find any transactions in ${file.name}`); return nextImportFile(); }
      imp.src = 'pdf'; imp.pdf = res; imp.meta = res.meta; imp.fp = res.fp;
    } else {
      const text = await readFileText(file), res = parseCsvFile(text);
      if (!res) { imp.results.push({ name: file.name, n: 0, failed: true }); toast(`${file.name} looks empty`); return nextImportFile(); }
      Object.assign(imp, { src: 'csv' }, res);
      const cm = csvMeta(text, res, file.name); imp.meta = cm.meta; imp.fp = cm.fp;
    }
  } catch (e) {
    imp.results.push({ name: file.name, n: 0, failed: true }); toast(`Couldn’t read ${file.name}`); return nextImportFile();
  }
  const fp = imp.fp;
  const known = fp && [...state.accounts, ...state.debts].find(x => (x.ids || []).includes(fp));
  // the same account seen before in another format (a PDF vs a CSV): same last 4 digits, same kind
  const l4 = fpLast4(fp), card = /^card:/.test(fp || '');
  const near = !known && l4 ? [...state.accounts, ...state.debts].filter(x => (x.ids || []).some(f => fpLast4(f) === l4 && /^card:/.test(f) === card)) : [];
  if (known) useImportAccount(known.id, true);
  else { imp.step = 'assign'; imp.guess = near.length === 1 ? near[0].id : guessAccount(imp.meta || null); }
  render(); window.scrollTo(0, 0);
}
function useImportAccount(id, detected) {
  const imp = ui.imp;
  imp.account = id; imp.detected = !!detected; imp.outPositive = isDebtId(id);
  // card files differ: purchases as positive (most) or negative. The "payment received" line, or the majority, decides
  if (isDebtId(id) && imp.src === 'csv' && imp.map && imp.map.amount >= 0) {
    const vals = imp.data.map(r => ({ v: parseAmount(r[imp.map.amount]), d: String(imp.map.desc >= 0 ? r[imp.map.desc] : r.join(' ')) })).filter(x => x.v);
    const pay = vals.find(x => /PAYMENT RECEIVED|PAYMENT\s*-?\s*THANK|THANK YOU|DIRECT DEBIT/i.test(x.d));
    imp.outPositive = pay ? pay.v < 0 : vals.filter(x => x.v > 0).length >= vals.filter(x => x.v < 0).length;
  }
  imp.step = imp.src === 'pdf' ? 'review' : 'map';
  // the columns are plain (date, description, money in and out read cleanly): the columns step just asks "does this look right?"
  const m = imp.map;
  imp.autoMapped = false;
  if (imp.step === 'map' && m && m.date >= 0 && m.desc >= 0 && (m.amount >= 0 || (m.debit >= 0 && m.credit >= 0))) {
    const vals = m.amount >= 0 ? imp.data.map(r => parseAmount(r[m.amount])).filter(v => v) : [];
    const signsClear = m.amount < 0 || isDebtId(id) || vals.filter(v => v < 0).length > vals.length * 0.6;
    if (signsClear && importRows().length >= imp.data.length * 0.9) imp.autoMapped = true;
  }
  if (imp.step === 'review') imp.rows = importRows();
}
// what a CSV says about its account: sort code and number columns, "Account Name: Joint ****3141", card-style lines
function csvMeta(text, res, fileName) {
  const head = `${res.preamble || ''} ${res.header.join(' ')}`, H = res.header.map(h => h.toLowerCase()), meta = { bank: '', kind: 'current', joint: false, accNo: '', sortCode: '', card: '' };
  let evidence = false;
  const col = re => H.findIndex(h => re.test(h));
  const sc = col(/sort ?code/), an = col(/account ?(number|no)/);
  if (sc >= 0 && res.data[0]) { meta.sortCode = String(res.data[0][sc] || '').replace(/\D/g, ''); }
  if (an >= 0 && res.data[0]) { const v = String(res.data[0][an] || '').replace(/\D/g, ''); if (v.length >= 4) { meta.accNo = v; evidence = true; } }
  const pre = `${head} ${fileName || ''}`;
  const masked = pre.match(/(?:\*{2,}|ending(?:[\s_-]*in)?|x{3,})[\s_-]*(\d{4})\b/i);
  if (!meta.accNo && masked) { meta.accNo = masked[1]; evidence = true; }
  if (!meta.sortCode) { const m = head.match(/\b(\d{2})[- ](\d{2})[- ](\d{2})\b/); if (m && !/\d{2}[- ]\d{2}[- ]\d{2}\d/.test(m[0])) meta.sortCode = m[1] + m[2] + m[3]; }
  if (!meta.accNo) { const m = head.match(/account[^\d]{0,20}(\d{8})\b/i); if (m) { meta.accNo = m[1]; evidence = true; } }
  if (/\bjoint\b/i.test(pre)) { meta.joint = true; evidence = true; }
  const descs = res.data.map(r => (res.map.desc >= 0 ? r[res.map.desc] : r.join(' ')) || '').join('\n');
  if (/credit card|card number|card ending/i.test(pre) || (/PAYMENT RECEIVED|PAYMENT\s*-?\s*THANK|THANK YOU FOR YOUR PAYMENT|DIRECT DEBIT PAYMENT\s*-\s*THANK/i.test(descs) && (descs.match(/STANDING ORDER|\bS\/O\b|\bBGC\b|FASTER PAYMENT|\bFP[IO]\b|BANK CREDIT|\bTFR\b|TRANSFER (TO|FROM)|SALARY|WAGES|DIRECT DEBIT TO|\bDD\b/gi) || []).length < 2)) { meta.kind = 'card'; evidence = true; if (meta.accNo) { meta.card = meta.accNo.slice(-4); meta.accNo = ''; } }
  else if (/\b(savings?|saver|isa)\b/i.test(pre) || (/INTEREST PAID|GROSS INTEREST|INTEREST EARNED/i.test(descs) && res.data.length <= 15)) { meta.kind = 'savings'; evidence = true; }
  if (!evidence) return { meta: null, fp: '' };
  const fp = meta.card ? `card:${meta.card}` : meta.accNo && meta.sortCode ? `acc:${meta.sortCode}${meta.accNo.slice(-4)}` : meta.accNo ? `l4:${meta.accNo.slice(-4)}${meta.joint ? 'j' : ''}` : '';
  return { meta, fp };
}
const fpLast4 = f => (String(f || '').match(/(\d{4})j?$/) || [])[1] || '';
function guessAccount(meta) {
  // nothing in the file says which account: don't guess, so it can't land in the wrong one
  if (!meta) return state.accounts.length === 1 && !state.debts.length ? state.accounts[0].id : '';
  const bankWord = (meta.bank || '').toLowerCase().split(' ')[0];
  if (meta.kind === 'card') {
    const byL4 = meta.card ? state.debts.filter(d => debtLast4(d) === meta.card) : [];
    if (byL4.length) return (byL4.find(d => d.balance > 0) || byL4[0]).id;
    const d = state.debts.find(d => bankWord && d.name.toLowerCase().includes(bankWord) && !(d.ids || []).length && !debtLast4(d));
    if (d) return d.id;
    const cards = state.debts.filter(d => !/loan|finance|mortgage/i.test(d.type || '') && !(d.ids || []).length);
    return !meta.card && !bankWord ? (cards.length ? '' : 'new-card') : 'new-card';
  }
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
  // 12/18/2026 can only be December the 18th: the whole column is month-first
  const parts = data.map(r => String(r[map.date] || '').match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-]\d{2,4}/)).filter(Boolean);
  const us = parts.some(m => +m[2] > 12 && +m[1] <= 12) && !parts.some(m => +m[1] > 12);
  // a "Type" column (DEBIT / CREDIT) when every amount is positive
  const allPos = map.amount >= 0 && data.every(r => { const v = parseAmount(r[map.amount]); return v === null || v >= 0; });
  const TYPE_IN = /^(CR|CREDIT|IN|DEPOSIT|PAID IN|MONEY IN|PAYMENT FROM|FPI|BGC|BANK CREDIT|REFUND|INTEREST|C|CRDT|CRD)\b/i, TYPE_OUT = /^(DR|DEBIT|OUT|WITHDRAWAL|PAID OUT|MONEY OUT|PAYMENT TO|PURCHASE|DD|DIRECT DEBIT|SO|STANDING|DEB|FPO|CHG|CHARGE|POS|ATM|CARD|D|DBIT|DBT)\b/i;
  // on a card: a "Payment" (paying it off), "Credit" or "Cashback" is money in
  const cardIn = isDebtId(imp.account), CARD_IN = /^(PAYMENT|PAYMENT RECEIVED|REPAYMENT|CASHBACK|REWARD|ADJUSTMENT|BALANCE TRANSFER IN)\b/i;
  const byType = map.type >= 0 && allPos && data.filter(r => TYPE_IN.test(r[map.type] || '') || TYPE_OUT.test(r[map.type] || '') || (cardIn && CARD_IN.test(r[map.type] || ''))).length >= data.length * 0.8;
  for (const r of data) {
    const date = parseDate(r[map.date], us); if (!date) continue;
    // a payment that was reversed, declined or never completed (Revolut's State column) didn't happen
    if (map.state >= 0 && /^(REVERTED|DECLINED|FAILED|CANCELL?ED|REJECTED|PENDING_REVERSAL)$/i.test(String(r[map.state] || '').trim())) continue;
    let amt;
    if (byType && parseAmount(r[map.amount]) !== null) { const v = Math.abs(parseAmount(r[map.amount])); amt = TYPE_IN.test(r[map.type] || '') || (cardIn && CARD_IN.test(r[map.type] || '')) ? -v : v; }
    else if (map.amount >= 0) { const v = parseAmount(r[map.amount]); if (v === null) continue; amt = outPositive ? v : -v; }
    else { const d = parseAmount(r[map.debit]) || 0, c = parseAmount(r[map.credit]) || 0; if (!d && !c) continue; amt = Math.abs(d) - Math.abs(c); }
    // a fee charged on top (Revolut's Fee column) is money out too
    if (map.fee >= 0) { const f = parseAmount(r[map.fee]); if (f) amt += Math.abs(f); }
    amt = r2(amt); if (!amt) continue;
    let desc = (map.desc >= 0 ? r[map.desc] : '') || r.filter((c, j) => j !== map.date && j !== map.amount && j !== map.debit && j !== map.credit && j !== map.balance && c).join(' ');
    // the bank's own word for what kind of payment it was, when it says money moved between accounts
    const tt = String(map.ttype >= 0 ? r[map.ttype] || '' : '').trim(), cg = String(map.category >= 0 ? r[map.category] || '' : '').trim(), rf = String(map.ref >= 0 ? r[map.ref] || '' : '').trim();
    if (rf && rf.length <= 40 && !String(desc).toUpperCase().includes(rf.toUpperCase())) desc = `${desc} ${rf}`;
    const moveType = /^(SO|STO|TFR|TRF|FT|FPO|FPI|BP)$/i.test(tt) ? tt.toUpperCase() : /^(direct debits?|DD|DDR|D\/D)$/i.test(tt) ? 'DD' : /^faster payments?$/i.test(tt) ? 'FPS' : /^card payments?$/i.test(tt) ? '' : /pot transfer|internal transfer|standing order|funds transfer|\btransfer\b|\bspace\b/i.test(tt) ? tt.toUpperCase() : /^savings$/i.test(cg) && !/card/i.test(tt) ? 'SAVINGS TRANSFER' : '';
    const raw = (map.desc >= 0 ? r[map.desc] : '') || desc;
    if (moveType && !String(desc).toUpperCase().includes(moveType)) desc = `${desc} ${moveType}`;
    out.push({ date, amount: amt, desc, raw });
  }
  return out;
}
// an earlier import into this account that covers the same dates (e.g. the same statement, read less well before)
function earlierCopy(account, rows) {
  if (!rows.length) return null;
  const lo = addDaysISO(rows.reduce((m, r) => r.date < m ? r.date : m, rows[0].date), -3), hi = addDaysISO(rows.reduce((m, r) => r.date > m ? r.date : m, rows[0].date), 3);
  let best = null;
  for (const m of state.imports || []) {
    if (m.accountId !== account) continue;
    const tx = state.txns.filter(t => t.batch === m.id); if (tx.length < 3) continue;
    const inside = tx.filter(t => t.date >= lo && t.date <= hi).length;
    // most of this file's lines have to be in the earlier one (same amounts, about the same dates)
    const same = rows.filter(r => tx.some(t => Math.abs(t.amount - r.amount) < 0.005 && Math.abs(daysBetween(t.date, r.date)) <= 2)).length;
    if (same < Math.max(2, rows.length * 0.6)) continue;
    if (inside / tx.length >= 0.8 && tx.length >= rows.length * 0.5 && (!best || inside > best.inside)) best = { id: m.id, file: m.file, date: m.date, n: tx.length, inside };
  }
  return best;
}
// a hand-added payment and a statement line are the same if the shop matches (or there's nothing to compare)
function sameish(t, desc) {
  const a = normName(t.note || ''), b = normName(prettyDesc(desc) || desc || '');
  if (!a || !b) return false;
  return a === b || b.includes(a) || a.includes(b) || a.split(' ').some(w => w.length >= 4 && b.includes(w));
}
function importRows() {
  const { account } = ui.imp;
  const isCard = isDebtId(account);
  const forKey = `${account}|${ui.imp.fileName}|${ui.imp.src}`;
  if (ui.imp.prevFor !== forKey) { ui.imp.prevFor = forKey; ui.imp.prev = earlierCopy(account, rawImportRows()); ui.imp.replacePrev = !!ui.imp.prev; }
  const skip = ui.imp.prev && ui.imp.replacePrev ? ui.imp.prev.id : null;
  const pool = skip ? state.txns.filter(t => t.batch !== skip) : state.txns;
  const existing = new Set(pool.map(t => t.key).filter(Boolean));
  const manual = pool.filter(t => (t.source === 'manual' && (t.account === account || t.toAccount === account)) || (t.source === 'import' && t.toAccount === account && t.account !== account));
  // hand-added payments in your other accounts that this statement shows came from here instead
  const elsewhere = isCard ? [] : pool.filter(t => t.source === 'manual' && !t.seenOn && t.account !== account && t.toAccount !== account && !isDebtId(t.account) && acct(t.account));
  const usedManual = new Set();
  const imported = {};
  for (const t of pool) if (t.source === 'import' && t.account === account) { const k = `${t.date}|${(+t.amount).toFixed(2)}`; imported[k] = (imported[k] || 0) + 1; }
  const seen = {}, out = [], allRows = rawImportRows();
  // the same line from another download of this statement, dated a day out (transaction vs posting date)
  const inFile = new Set(allRows.map(r => `${r.date}|${(+r.amount).toFixed(2)}`)), usedNear = new Set();
  const nearPool = pool.filter(t => t.source === 'import' && t.account === account && !inFile.has(`${t.date}|${(+t.amount).toFixed(2)}`));
  const w1 = x => (normName(prettyDesc(x || '') || x || '').split(' ')[0] || '');
  // when two lines in this file could be the money another account already sent here, pick the one that reads like a move
  const bestRow = new Map();
  { const rowScore = (r, t) => (STRONG_MOVE.test(String(r.desc || '').toUpperCase()) ? 2 : 0) + ([...(String(t.desc || t.note || '').toUpperCase().match(/[A-Z]{4,}/g) || [])].some(w => !OWN_GENERIC.test(w) && hasWord1(r.desc, w)) ? 2 : 0) - Math.abs(daysBetween(t.date, r.date)) * 0.1;
    for (const t of manual) { let bi = -1, bs = -1e9; allRows.forEach((r, i) => { if (Math.abs(flowFor(t, account) + r.amount) < 0.005 && Math.abs(daysBetween(t.date, r.date)) <= 4) { const sc = rowScore(r, t); if (sc > bs) { bs = sc; bi = i; } } }); if (bi >= 0) bestRow.set(t.id, bi); } }
  let rowIx = -1;
  for (const { date, amount: amt, desc, raw } of allRows) {
    rowIx++;
    // the key uses the line as the bank wrote it, so a statement added before this change is still recognised
    const base = `${account}|${date}|${amt.toFixed(2)}|${String(raw || desc).toUpperCase().replace(/\s+/g, ' ').slice(0, 40)}`;
    seen[base] = (seen[base] || 0) + 1;
    const key = `${base}#${seen[base]}`;
    const da = `${date}|${amt.toFixed(2)}`;
    const dup = existing.has(key);
    let likely = false;
    if (imported[da] > 0) { imported[da]--; likely = !dup; }
    if (!dup && !likely) { const n = nearPool.find(t => !usedNear.has(t.id) && Math.abs(t.amount - amt) < 0.005 && Math.abs(daysBetween(t.date, date)) <= 2 && w1(t.desc) && w1(t.desc) === w1(desc)); if (n) { usedNear.add(n.id); likely = true; } }
    const m = dup || likely ? null : manual.find(t => !usedManual.has(t.id) && Math.abs(flowFor(t, account) + amt) < 0.005 && Math.abs(daysBetween(t.date, date)) <= (t.catId === 'debtpay' ? 5 : 4) && (!bestRow.has(t.id) || bestRow.get(t.id) === rowIx || usedManual.has(`row${bestRow.get(t.id)}`)));
    if (m) usedManual.add(`row${rowIx}`);
    if (m) usedManual.add(m.id);
    // "did it go out? yes" added the usual amount: the statement's real amount replaces it
    const billGuess = !m && !dup && !likely && !isCard && amt > 0 ? manual.find(t => !usedManual.has(t.id) && t.billId && t.account === account && Math.abs(daysBetween(t.date, date)) <= 7 && Math.abs(t.amount - amt) <= Math.max(1, t.amount * 0.25) && (billForLine(desc, amt, account) || {}).id === t.billId) : null;
    if (billGuess) { usedManual.add(billGuess.id); out.push({ key, date, amount: amt, desc, catId: billGuess.catId, billId: billGuess.billId, toAccount: billGuess.toAccount, include: true, movedFrom: billGuess.id, movedName: accountName(account), replaced: true }); continue; }
    const wrong = dup || likely || m ? null : elsewhere.find(t => !usedManual.has(t.id) && Math.abs(t.amount - amt) < 0.005 && Math.abs(daysBetween(t.date, date)) <= 4 && sameish(t, desc));
    if (wrong) usedManual.add(wrong.id);
    const bill = !isCard && amt > 0 ? billForLine(desc, amt, account) : null, dbt = !isCard && amt > 0 ? debtPaymentMatch(String(desc).toUpperCase(), amt) || (!bill && cardPaymentSeen(amt, date, String(desc).toUpperCase())) : null;
    const moveIn = !isCard && amt < 0 ? state.bills.find(b => b.toAccount === account && Math.abs(-amt - b.amount) <= Math.max(1, b.amount * 0.02)) : null;
    if (moveIn) { out.push({ key, date, amount: amt, desc, catId: 'transfer', include: !dup && !m && !likely, dup, likely, manual: !!m }); continue; }
    if (wrong) { out.push({ key, date, amount: amt, desc, catId: wrong.catId, note: wrong.note, include: true, movedFrom: wrong.id, movedName: accountName(wrong.account), ...(wrong.debtId && wrong.catId === 'debtpay' ? { debtId: wrong.debtId, payLogId: wrong.payLogId } : {}) }); continue; }
    if (isCard && amt < 0) { out.push({ key, date, amount: amt, desc, catId: !/CASHBACK|REWARD/i.test(desc) && (/REFUND|RETURN/i.test(desc) || !/PAYMENT|THANK|RECEIVED|DIRECT DEBIT|\bDD\b|\bBACS\b|FASTER|\bFPS\b|BALANCE TRANSFER|\bBT\b|ADJUSTMENT|INTEREST|\bBGC\b|CREDIT\s+(FROM|RECEIVED)/i.test(desc)) ? 'refund' : 'transfer', include: !dup && !m && !likely, dup, likely, manual: !!m }); continue; }
    if (m) { out.push({ key, date, amount: amt, desc, catId: m.catId, include: false, dup, likely, manual: true, manualId: m.id }); continue; }
    const own = !isCard && !dbt && !(bill && !bill.toAccount) ? ownMoveTarget(desc, account, amt, date) : null;
    if (own) {
      // money out: carry it into the other account, unless that account's own statement already shows it arriving
      // money in from a pot or Space you keep no statement for: it comes out of that pot (a negative move)
      const there = pool.some(t => t.account === own && t.source === 'import' && Math.abs(t.amount + amt) < 0.005 && Math.abs(daysBetween(t.date, date)) <= 3);
      const potLike = amt < 0 && (acct(own) || {}).type === 'savings' && !(state.imports || []).some(x => x.accountId === own);
      out.push({ key, date, amount: amt, desc, catId: 'transfer', toAccount: (amt > 0 || potLike) && !there ? own : undefined, movedTo: own, billId: bill ? bill.id : undefined, include: !dup && !m && !likely, dup, likely, manual: !!m });
      continue;
    }
    out.push({ key, date, amount: amt, desc, catId: dbt ? 'debtpay' : bill ? (bill.toAccount ? 'transfer' : (bill.catId || 'bills')) : categorise(desc, amt < 0, isCard, amt), billId: bill && !dbt ? bill.id : undefined, debtId: dbt ? dbt.id : undefined, include: !dup && !m && !likely, dup, likely, manual: !!m });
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
      <p class="tiny muted">Tip: in your banking app, Downloads or email, tap <b>Share</b> on a statement, bill or photo and choose <b>Finances</b> to add it straight away.</p>
      <label class="btn primary block" for="impFile">Choose statement files</label><input type="file" id="impFile" accept=".pdf,.csv,application/pdf,text/csv,text/comma-separated-values,application/vnd.ms-excel,text/plain,image/*" multiple hidden>
      <p class="tiny muted">The first time, it asks which account each statement belongs to. After that it recognises them by the sort code, account number or card number.</p>
      <details><summary class="small muted">Tips</summary><div class="small muted">
      <p>PDF statements from your banking app or website work. Scanned paper statements (photos) don't.</p>
      <p>CSV downloads (from the bank's website) are the most reliable if a PDF doesn't read properly.</p></div></details></div>
      <button class="btn block" data-act="back">Cancel</button>`;
  }
  if (imp.step === 'loading') return `<div class="card">${fileHead}<h2>Reading ${esc(imp.fileName || 'statement')}…</h2><p class="small muted">This takes a few seconds for long PDFs.</p></div>`;
  if (imp.step === 'assign') {
    const meta = imp.meta || null, g = imp.guess;
    const rows = imp.pdf ? imp.pdf.rows : [];
    const range = rows.length ? `${fmtDay(rows.reduce((m, r) => r.date < m ? r.date : m, rows[0].date))} – ${fmtDay(rows.reduce((m, r) => r.date > m ? r.date : m, ''))}` : '';
    const last4 = meta ? (meta.card || (meta.accNo || '').slice(-4)) : '';
    const newName = meta ? `${meta.bank || (meta.kind === 'card' ? 'Credit card' : 'Bank')}${meta.joint ? ' joint' : ''}${last4 ? ' ·' + last4 : ''}` : '';
    const newType = meta ? (meta.joint ? 'joint' : meta.kind === 'savings' ? 'savings' : 'current') : 'current';
    const sameCard = meta && meta.card ? state.debts.filter(d => debtLast4(d) === meta.card) : [];
    const splitWarn = sameCard.length > 1 ? `<div class="banner warn small">You have ${sameCard.length} debts for the card ending ${esc(meta.card)}. Merge them into one card first, so this statement updates it rather than one piece of it.<button class="btn block" style="margin-top:8px" data-act="merge-split" data-id="${sameCard.map(d => d.id).join(',')}">Merge into one card</button></div>` : '';
    return `<div class="card">${fileHead}<h2>Which account is this?</h2>${splitWarn}
      <p class="small" style="margin-top:0">📄 ${esc(imp.fileName)}</p>
      ${meta ? `<p class="small muted">${describeMeta(meta)}${rows.length ? ` · ${rows.length} transactions (${range})` : ''}</p>` : ''}
      ${!g ? `<p class="small" style="margin:0 0 6px">${meta && meta.kind === 'card' ? 'This looks like a <b>credit card</b> statement, but it doesn’t say which card.' : 'This file doesn’t say which account it’s from.'} Pick it below.</p>` : ''}
      <select id="impAcc" data-change="imp-acc-sel">
        ${!g ? '<option value="" selected disabled>Choose which account…</option>' : ''}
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
        ${meta && meta.newBalance != null ? `<p class="tiny muted" style="margin-top:-6px">Balance ${money(meta.newBalance)}${meta.minPayment ? `, minimum payment ${money(meta.minPayment)}` : ''} will be taken from the statement.</p>` : `<label class="field"><span>What you owe on it now (£)</span><input type="text" inputmode="decimal" id="ncBal" placeholder="from your card app"></label>`}</div>
      ${imp.fp ? `<label class="check"><input type="checkbox" id="impRemember" checked><span>Recognise this account automatically next time</span></label>` : ''}
      <div class="btn-row" style="margin-top:8px"><button class="btn" data-act="imp-skip">Skip file</button><button class="btn primary" data-act="imp-assign">Continue</button></div></div>`;
  }
  if (imp.step === 'map') {
    const opt = (sel) => `<option value="-1">— none —</option>` + imp.header.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('');
    const rows = importRows();
    const easy = imp.autoMapped && rows.length;
    const prev = rows.length ? `<div class="preview"><table class="data"><tr><th>Date</th><th>Description</th><th class="n">Out / In</th></tr>${rows.slice(0, easy ? 4 : 6).map(r => `<tr><td>${fmtDay(r.date)}</td><td>${esc(r.desc.slice(0, 40))}</td><td class="n ${r.amount < 0 ? 'good' : ''}">${r.amount < 0 ? '+' + money(-r.amount) : money(r.amount)}</td></tr>`).join('')}</table></div>` : '';
    if (easy) return `<div class="card">${fileHead}<h2>Does this look right?</h2><p class="small muted" style="margin-top:0">${esc(imp.fileName)} → ${esc(accountName(imp.account))} · ${imp.data.length} payments. Spending should show as a plain amount and money in as a green “+”.</p>
      ${prev}
      <button class="btn primary block" data-act="imp-review" style="margin-top:10px">Yes, next</button>
      <h3 style="margin-top:18px">Something wrong? Fix the columns</h3>
      <label class="field"><span>Date</span><select data-change="imp-map" data-k="date">${opt(imp.map.date)}</select></label>
      <label class="field"><span>Description</span><select data-change="imp-map" data-k="desc">${opt(imp.map.desc)}</select></label>
      <label class="field"><span>Amount (one column)</span><select data-change="imp-map" data-k="amount">${opt(imp.map.amount)}</select></label>
      ${acct(imp.account) ? `<label class="field"><span>Balance (optional)</span><select data-change="imp-map" data-k="balance">${opt(imp.map.balance)}</select></label>` : ''}
      ${imp.map.amount < 0 ? `<div class="field-row"><label class="field"><span>Money out column</span><select data-change="imp-map" data-k="debit">${opt(imp.map.debit)}</select></label><label class="field"><span>Money in column</span><select data-change="imp-map" data-k="credit">${opt(imp.map.credit)}</select></label></div>`
        : `<label class="field"><span>In this file, spending shows as…</span><select data-change="imp-sign"><option value="0" ${!imp.outPositive ? 'selected' : ''}>Negative, e.g. -12.50 (most bank accounts)</option><option value="1" ${imp.outPositive ? 'selected' : ''}>Positive, e.g. 12.50 (most credit cards)</option></select></label>`}
      <div class="btn-row"><button class="btn" data-act="imp-to-assign">Back</button></div></div>`;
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
    const shown = rows.slice(0, 400), meta = imp.meta || null, debt = state.debts.find(d => d.id === imp.account), account = acct(imp.account);
    let summary = '';
    const stmtDate = meta && (meta.statementDate || meta.lastDate);
    if (meta && debt && meta.newBalance != null && debt.log.some(l => l.kind === 'statement' && l.date === stmtDate)) summary += `<p class="small muted">✓ This statement is already logged to ${esc(debt.name)}.</p>`;
    else if (meta && debt && meta.newBalance != null) summary += `<label class="check"><input type="checkbox" id="impLogStmt" checked><span>Log this statement to <b>${esc(debt.name)}</b>: balance ${money(meta.newBalance)}${meta.interest != null ? `, interest ${money(meta.interest)}` : ''}${meta.minPayment ? `, minimum ${money(meta.minPayment)}` : ''}</span></label>`;
    if (meta && account && meta.closing != null) summary += `<label class="check"><input type="checkbox" id="impSetBal" checked><span>Set <b>${esc(account.name)}</b>'s balance to ${money(meta.closing)} (closing balance on ${fmtDay(meta.periodEnd || meta.lastDate)})</span></label>`;
    return `<div class="card">${fileHead}<h2>Review</h2>
      <p class="small" style="margin-top:0">📄 ${esc(imp.fileName)} → <b>${esc(accountName(imp.account))}</b>${imp.detected ? ' <span class="muted">(recognised)</span>' : ''} <button class="link small" data-act="imp-to-assign">Change</button></p>
      <p class="small"><b>${fresh.length - lik}</b> new transaction${fresh.length - lik === 1 ? '' : 's'}${dups + lik ? `, <span class="muted">${dups + lik} already imported (skipped)</span>` : ''}.</p>
      ${man ? `<p class="small muted">${man} look like things you already added by hand, so they're unticked. Tick them if they're different.</p>` : ''}
      <p class="small muted">Spending: ${money(spendT)} · Interest & fees: <span class="${intT ? 'bad' : ''}">${money(intT)}</span> · In “Other”: ${inc.filter(r => r.catId === 'other').length}</p>
      ${imp.prev ? `<label class="check"><input type="checkbox" data-change="imp-replace" ${imp.replacePrev ? 'checked' : ''}><span>Replace the earlier copy of this statement (${imp.prev.n} transactions${imp.prev.file ? ` from ${esc(imp.prev.file)}` : ''}, added ${fmtDay(imp.prev.date)}). Recommended: this copy is read with today's improvements, and nothing is counted twice.</span></label>` : ''}
      ${summary}
      <p class="tiny muted">Change a category and similar ones change too, and it'll remember for next time.</p>
      <button class="btn primary block" data-act="imp-commit">Import ${inc.length}</button></div>
      ${(() => { const rowH = (r, i) => `<div class="imp-row ${r.dup || r.likely ? 'dup' : ''}"><input type="checkbox" data-change="imp-inc" data-i="${i}" ${r.include ? 'checked' : ''} ${r.dup ? 'disabled' : ''} aria-label="Include"><div>
        <div class="row between"><span class="small grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.desc)}</span><b class="num small ${r.amount < 0 ? 'good' : ''}">${r.amount < 0 ? '+' + money(-r.amount) : money(r.amount)}</b></div>
        <div class="tiny muted">${fmtDay(r.date)}${r.dup || r.likely ? ' · already imported' : r.manual ? ' · probably added by hand already' : r.movedFrom ? (r.replaced ? ' · replaces the amount you added by hand' : ` · you added it to ${esc(r.movedName)}: it's moving here`) : ''}</div>
        <select data-change="imp-cat" data-i="${i}">${catOptions(r.catId)}</select></div></div>`;
        const idx = rows.map((_, k) => k).slice(0, 400);
        const moveLike = r => { const D = String(r.desc || '').toUpperCase(); return (/\b(JOINT|SAVINGS?|SAVER|ISA|POT|SPACE)\b/.test(D) && MOVE_WORDS.test(D)) || /\b(CARD|CREDIT CARD|MASTERCARD|VISA|AMEX)\s+(RE)?PAYMENT\b\s*$/.test(D.trim()); };
        if (imp.needFor !== rows) { imp.needFor = rows; imp.need = idx.filter(k => rows[k].include && !rows[k].dup && rows[k].catId === 'other' && !moveLike(rows[k])); }
        const need = imp.need.filter(k => k < rows.length), rest = idx.filter(k => !need.includes(k));
        return (need.length ? `<div class="card"><h2>Check these first</h2><p class="tiny muted" style="margin-top:-6px">${need.length} the app couldn't sort. Pick a category (it'll remember), or leave them in Other.</p>${need.map(k => rowH(rows[k], k)).join('')}</div>` : '')
          + (() => { const fold = rest.length > 8;
            const by = {}; for (const k of rest) { const r = rows[k]; if (!r.include || r.dup || cat(r.catId).kind !== 'spend' || !(r.amount > 0)) continue; by[r.catId] = (by[r.catId] || 0) + r.amount; }
            const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, v]) => `${cat(c).emoji || ''} ${esc(cat(c).name)} ${money(v, true)}`).join(' · ');
            const list = rest.map(k => rowH(rows[k], k)).join('') + (rows.length > shown.length ? `<p class="small muted">…and ${rows.length - shown.length} more (they'll be imported with their auto categories).</p>` : '');
            return `<div class="card">${need.length || fold ? `<h2>${need.length ? 'The rest' : 'Transactions'} (${rest.length})</h2><p class="tiny muted" style="margin-top:-6px">These look right. No need to go through them unless you want to.</p>` : ''}${top ? `<p class="small" style="margin:4px 0 8px">${top}</p>` : ''}
              ${fold ? `<details class="imp-fold"><summary class="small">Show all ${rest.length}</summary>${list}</details>` : list}</div>`; })(); })()}
      <div class="btn-row"><button class="btn" data-act="imp-skip">Skip file</button><button class="btn primary" data-act="imp-commit">Import ${inc.length}</button></div>`;
  }
  return '';
}
function dropPendingNew(keep) {
  const used = new Set(state.txns.map(t => t.account));
  state.accounts = state.accounts.filter(a => !a.pendingImport || a.id === keep || used.has(a.id));
  state.debts = state.debts.filter(d => !d.pendingImport || d.id === keep || used.has(d.id));
}
function assignImportAccount() {
  const imp = ui.imp, meta = imp.meta || {};
  dropPendingNew();
  let id = $('#impAcc').value;
  if (!id) return toast('Choose which account this statement is for');
  if (id === 'new-account') {
    const name = $('#naName').value.trim() || 'New account', type = $('#naType').value;
    const a = { id: 'a' + uid(), name, type, low: ['current', 'joint'].includes(type) ? 100 : 0, weekly: 0 };
    a.pendingImport = true; state.accounts.push(a); id = a.id;
  } else if (id === 'new-card') {
    const name = $('#ncName').value.trim() || 'Credit card', apr = parseMoney($('#ncApr').value);
    const typed = $('#ncBal') ? parseMoney($('#ncBal').value) : NaN;
    const bal = meta.newBalance != null ? meta.newBalance : typed >= 0 ? r2(typed) : 0;
    if (meta.newBalance == null && !(typed >= 0)) setTimeout(() => toast(`Add what you owe on ${name} on the Money tab, or it won't be in your debt plan`), 1800);
    const d = { id: uid(), name, type: 'Credit card', balance: bal, apr: apr >= 0 ? apr : 0, minPayment: meta.minPayment || 0, payment: null, promoApr: 0, promoEnd: '', last4: meta.card || undefined, startBalance: bal, created: todayISO(), log: [{ id: uid(), date: todayISO(), kind: 'start', balance: bal }] };
    d.pendingImport = true; state.debts.push(d); id = d.id;
    if (!(apr >= 0)) toast(`Add ${name}'s interest rate on the Debts tab`);
  }
  if (imp.fp && $('#impRemember') && $('#impRemember').checked) {
    for (const x of [...state.accounts, ...state.debts]) if (x.ids) x.ids = x.ids.filter(f => f !== imp.fp);
    const ent = acct(id) || state.debts.find(d => d.id === id);
    ent.ids = [...(ent.ids || []), imp.fp];
  }
  save();
  useImportAccount(id, false);
  render(); window.scrollTo(0, 0);
}
function commitImport() {
  const imp = ui.imp;
  let kept = [];
  if (imp.prev && imp.replacePrev) {
    const ds = imp.rows.map(r => r.date).filter(Boolean).sort(), lo = ds[0], hi = ds[ds.length - 1];
    const same = t => imp.rows.some(r => Math.abs(r.amount - t.amount) < 0.005 && Math.abs(daysBetween(r.date, t.date)) <= 3 && (normName(prettyDesc(r.desc || '')).split(' ')[0] || '-') === (normName(prettyDesc(t.desc || '')).split(' ')[0] || '+'));
    const inRange = t => t.batch === imp.prev.id && lo && ((t.date >= lo && t.date <= hi) || (t.date >= addDaysISO(lo, -3) && t.date <= addDaysISO(hi, 3) && same(t)));
    kept = state.txns.filter(inRange);
    const goneKeys = new Set(kept.map(t => t.key).filter(Boolean));
    unapplyDebtLines(l => l.batch === imp.prev.id && l.kind !== 'statement' && (goneKeys.has(l.key) || (l.kind === 'interest' && l.est)));
    for (const d of state.debts) for (const l of d.log || []) if (l.twin && goneKeys.has(l.twin)) delete l.twin;
    state.txns = state.txns.filter(t => !inRange(t));
    if (!state.txns.some(t => t.batch === imp.prev.id)) state.imports = state.imports.filter(m => m.id !== imp.prev.id);
  }
  const inc = imp.rows.filter(r => r.include && !state.txns.some(t => t.key === r.key));
  // where the old copy had a note or a category you chose, carry it over to the same payment
  const chosen = t => t.catId !== categorise(t.desc || '', t.amount < 0, isDebtId(t.account), Math.abs(t.amount));
  for (const r of inc) {
    const o = kept.find(t => Math.abs(t.amount - r.amount) < 0.005 && Math.abs(daysBetween(t.date, r.date)) <= 12 && (t.note || t.userCat || chosen(t) || t.allocated || t.pot || t.billId || t.debtId));
    if (o) { if (o.note) r.note = o.note; if (o.userCat || chosen(o)) r.catId = o.catId; if (o.userCat) r.userCat = true; for (const k of ['allocated', 'pot', 'billId', 'debtId', 'toAccount']) if (o[k] != null) r[k] = o[k]; kept = kept.filter(x => x !== o); }
  }
  const moved = new Set(inc.map(r => r.movedFrom).filter(Boolean));
  for (const r of imp.rows) if (r.manualId) { const t = state.txns.find(x => x.id === r.manualId); if (t) t.seenOn = 'pending'; }
  if (moved.size) state.txns = state.txns.filter(t => !moved.has(t.id));
  const debt = state.debts.find(d => d.id === imp.account), account = acct(imp.account), meta = imp.meta || null;
  for (const t of state.txns) if (t.seenOn === 'pending') t.seenOn = 'x';
  for (const x of [...state.accounts, ...state.debts]) if (x.id === imp.account) delete x.pendingImport;
  dropPendingNew(imp.account);
  const now = Date.now();
  const batch = uid();
  for (const r of inc) {
    const t = { id: uid(), date: r.date, amount: r.amount, catId: r.catId, desc: r.desc, note: r.note || '', source: 'import', account: imp.account, key: r.key, created: now, batch };
    if (r.userCat) t.userCat = true;
    for (const k of ['allocated', 'pot', 'billId', 'debtId', 'toAccount', 'payLogId']) if (r[k] != null) t[k] = r[k];
    if (t.catId !== 'debtpay') { delete t.debtId; delete t.payLogId; }
    if (t.payLogId) for (const d of state.debts) for (const l of d.log || []) if (l.id === t.payLogId) l.txnId = t.id;
    state.txns.push(t);
  }
  // payments to cards and loans found in the statement bring their balances down (until the next card statement says otherwise)
  for (const r of inc) if (r.debtId && r.catId === 'debtpay' && r.amount > 0) applyDebtPayment(state.debts.find(d => d.id === r.debtId), r.amount, r.date, batch, r.key);
  relinkMovesInto(imp.account);
  if (inc.length || imp.rows.some(r => r.manual || r.dup || r.likely)) state.imports.push({ id: batch, date: todayISO(), file: imp.fileName || 'Statement', accountId: imp.account, n: inc.length, fp: imp.fp || undefined, from: (imp.meta || {}).from || imp.rows.map(r => r.date).sort()[0], to: (imp.meta || {}).to || imp.rows.map(r => r.date).sort().pop(), seen: imp.rows.filter(r => (r.likely || r.dup || r.manual) && !r.include).map(r => `${r.date}|${Number(r.amount).toFixed(2)}`).slice(0, 400) });
  pairOwnTransfers();
  const intT = r2(sum(inc.filter(r => r.catId === 'interest'), r => r.amount));
  if (account) {
    if (imp.src === 'csv' && imp.map.balance >= 0) {
      const rows = imp.data.map(r => ({ date: parseDate(r[imp.map.date]), bal: parseAmount(r[imp.map.balance]) })).filter(x => x.date && x.bal !== null);
      if (rows.length) {
        const newestFirst = rows[0].date >= rows[rows.length - 1].date;
        const maxDate = rows.reduce((m, x) => x.date > m ? x.date : m, '');
        const atMax = rows.filter(x => x.date === maxDate);
        const pick = newestFirst ? atMax[0] : atMax[atMax.length - 1];
        if (!account.anchor || maxDate >= account.anchor.date) { const lo = rows.reduce((m, x) => x.date < m ? x.date : m, maxDate); account.anchor = { amount: r2(pick.bal), date: maxDate, at: now, batch, prev: anchorPrev(account.anchor) }; const pe = statementUnseen(account, lo, maxDate); if (pe.length) account.anchor.pending = pe; }
      }
    }
    if (meta && meta.closing != null && $('#impSetBal') && $('#impSetBal').checked) {
      const d = meta.periodEnd && meta.periodEnd >= meta.lastDate ? meta.periodEnd : meta.lastDate;
      if (!account.anchor || d >= account.anchor.date) { const lo = inc.reduce((m, x) => x.date < m ? x.date : m, d); account.anchor = { amount: r2(meta.closing), date: d, at: now, batch, prev: anchorPrev(account.anchor) }; const pe = statementUnseen(account, lo, d); if (pe.length) account.anchor.pending = pe; }
    }
  }
  let logged = false;
  if (debt && meta && meta.newBalance != null && $('#impLogStmt') && $('#impLogStmt').checked) {
    const sd = meta.statementDate || meta.lastDate || todayISO(), newest = isNewestStatement(debt, sd), before = r2(rawBal(debt) - estIn(debt)), prevMin = debt.minPayment;
    if (newest) {
      setDebtBalance(debt, balanceAfterStatement(debt, sd, meta.newBalance)); debt.startBalance = Math.max(debt.startBalance || 0, r2(meta.newBalance));
      if (meta.minPayment) debt.minPayment = meta.minPayment;
    }
    if (meta.card && !debt.last4) debt.last4 = meta.card;
    if (meta.apr != null && !debt.apr) debt.apr = meta.apr;
    debt.log.push({ id: uid(), date: sd, kind: 'statement', balance: r2(meta.newBalance), interest: (meta.interest != null ? meta.interest : intT) || undefined, batch, applied: newest, prevBalance: before, min: meta.minPayment || undefined, prevMin });
    logged = true;
  }
  if (debt && !logged) {
    for (const r of inc.filter(r => r.catId === 'interest' && r.amount > 0)) debt.log.push({ id: uid(), date: r.date, kind: 'interest', interest: r.amount, batch });
    // no closing balance on this statement (a CSV): its lines after your last balance move what you owe
    applyCardLines(debt, [...inc].sort((a, b) => a.date.localeCompare(b.date)), batch);
  }
  if (debt || inc.some(r => r.amount > 0)) relinkDebtPayments();
  save();
  imp.results.push({ name: imp.fileName, n: inc.length, accountId: imp.account, interest: intT });
  nextImportFile();
}
function finishImports() {
  const res = ui.imp.results.filter(r => !r.failed && !r.bill), pictures = ui.imp.pictures || [];
  fillBillAccounts();
  ui.imp = null; ui.tab = 'home'; ui.offset = 0; render(); window.scrollTo(0, 0);
  const n = sum(res, r => r.n || 0), intT = r2(sum(res, r => r.interest || 0));
  if (res.length || !pictures.length) toast(res.length ? `Imported ${n} transaction${n === 1 ? '' : 's'}${res.length > 1 ? ` from ${res.length} statements` : ''}${intT ? ` · ${money(intT)} interest & fees` : ''}` : 'Nothing imported');
  ui.foundAfterBills = res.some(r => r.n) && (pictures.length > 0 || (ui.billQueue || []).length > 0);
  if (pictures.length) setTimeout(() => handleBillFiles(pictures, true), 500);
  else if ((ui.billQueue || []).length) setTimeout(nextBillSheet, 500);
  else if (res.some(r => r.n) && detectRecurring().length + detectIncome().length + detectTransfers().length) setTimeout(foundSheet, 500);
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
    else { d = new Date(s.getFullYear(), s.getMonth() + k * f.months, 1); d.setDate(Math.min(item.day || s.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    const x = iso(d);
    if (x > to) break;
    if (x >= from && !(monthsOnly(item) && !item.months.includes(d.getMonth() + 1))) out.push(x);
  }
  return out;
}
const nextDue = item => occurrences(item, todayISO(), addDaysISO(todayISO(), 800))[0] || null;
// England & Wales bank holidays: pay due on one comes the working day before
const bankHols = {};
function bankHolidays(y) {
  if (bankHols[y]) return bankHols[y];
  const D = (m, d) => new Date(y, m - 1, d), out = [];
  const sub = d => { const w = d.getDay(); if (w === 6) d.setDate(d.getDate() + 2); else if (w === 0) d.setDate(d.getDate() + 1); return d; };
  out.push(sub(D(1, 1)));
  // Easter (anonymous Gregorian)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), em = Math.floor((h + l - 7 * m + 114) / 31), ed = ((h + l - 7 * m + 114) % 31) + 1;
  out.push(new Date(y, em - 1, ed - 2), new Date(y, em - 1, ed + 1));
  const firstMon = mo => { const x = D(mo, 1); while (x.getDay() !== 1) x.setDate(x.getDate() + 1); return x; };
  const lastMon = mo => { const x = new Date(y, mo, 0); while (x.getDay() !== 1) x.setDate(x.getDate() - 1); return x; };
  out.push(firstMon(5), lastMon(5), lastMon(8));
  const xmas = D(12, 25), box = D(12, 26), xw = xmas.getDay();
  if (xw === 6) { out.push(D(12, 27), D(12, 28)); } else if (xw === 0) { out.push(D(12, 26), D(12, 27)); } else if (xw === 5) { out.push(xmas, D(12, 28)); } else { out.push(xmas, box); }
  return (bankHols[y] = new Set(out.map(iso)));
}
const weekdayBefore = x => { const d = parseISO(x); for (let n = 0; n < 7 && (d.getDay() === 6 || d.getDay() === 0 || bankHolidays(d.getFullYear()).has(iso(d))); n++) d.setDate(d.getDate() - 1); return iso(d); };
const weekdayAfter = x => { const d = parseISO(x); for (let n = 0; n < 7 && (d.getDay() === 6 || d.getDay() === 0 || bankHolidays(d.getFullYear()).has(iso(d))); n++) d.setDate(d.getDate() + 1); return iso(d); };
const monthly = inc => !!(FREQ[inc.freq] || FREQ.monthly).months;
const payShift = (inc, d) => !monthly(inc) || inc.workday === false || inc.workday === 'none' ? d : inc.workday === 'after' ? weekdayAfter(d) : weekdayBefore(d);
const incomeDates = (inc, from, to) => occurrences(inc, addDaysISO(from, -5), addDaysISO(to, 5)).map(d => payShift(inc, d)).filter(d => d >= from && d <= to);
function incomeTxnMatch(inc, t) {
  if (!(t.amount < 0) || t.account !== inc.accountId && inc.accountId) return false;
  if (inc.match && hasWords(`${t.desc || ''} ${t.note || ''}`, inc.match)) return true;
  const close = Math.abs(-t.amount - inc.amount) <= Math.max(5, inc.amount * 0.25);
  // a line another income's words claim isn't this one
  if (state.incomes.some(o => o !== inc && o.match && hasWords(`${t.desc || ''} ${t.note || ''}`, o.match))) return false;
  if (t.catId !== inc.catId) return kindOf(t) === 'income' && !t.toAccount && !t.pairedWith && !/\b(SALE|SOLD|REFUND|GIFT|PRIZE|WINNINGS|CLAIM|PAYOUT|DEPOSIT RETURN|CASHBACK|LOAN|BIRTHDAY|XMAS|CHRISTMAS)\b/i.test(`${t.desc || ''} ${t.note || ''}`) && !(inc.match && state.txns.filter(x => x.amount < 0 && hasWords(`${x.desc || ''} ${x.note || ''}`, inc.match)).length >= 2) && (t.source === 'manual' ? close : Math.abs(-t.amount - inc.amount) <= Math.max(5, inc.amount * 0.1));
  if (!close) return false;
  // several incomes can share a category: then the amount has to be close
  const shared = state.incomes.filter(i => i.catId === inc.catId).length > 1;
  return !shared || close;
}
function incomeArrived(inc, d) {
  const lo = addDaysISO(d, inc.freq === 'weekly' ? -2 : -6), hi = addDaysISO(d, inc.freq === 'weekly' ? 3 : monthly(inc) ? 7 : 4);
  const t = state.txns.find(t => t.date >= lo && t.date <= hi && t.date <= todayISO() && incomeTxnMatch(inc, t));
  if (t) return t;
  // a balance typed in on (or just after) payday that jumped by about the pay: it's already in there
  const a = acct(inc.accountId), an = a && a.anchor;
  // a balance typed in: the incomes it was judged to include when you typed it
  if (an && !an.batch && Array.isArray(an.incs)) return an.incs.includes(`${inc.id}|${d}`) ? { date: an.date, amount: -inc.amount, typed: true } : null;
  if (an && !an.batch && an.date >= (an.jump != null ? lo : d) && an.date <= hi && an.date <= todayISO() && (an.jump != null ? an.jump >= inc.amount * 0.6 : Number(an.amount) >= inc.amount * 0.8)) return { date: an.date, amount: -inc.amount, typed: true };
  return null;
}
const monthsOnly = item => item.freq === 'monthly' && Array.isArray(item.months) && item.months.length > 0 && item.months.length < 12;
const perMonth = item => (Number(item.amount) || 0) * (monthsOnly(item) ? item.months.length / 12 : (FREQ[item.freq] || FREQ.monthly).perMonth);
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const payMonthsText = ms => `${ms.length} payments a year, ${MON_SHORT[ms[0] - 1]}–${MON_SHORT[ms[ms.length - 1] - 1]}`;
const monthsBox = (ms, on = true) => ms && ms.length && ms.length < 12 ? `<label class="check"><input type="checkbox" id="bMonths" data-months="${ms.join(',')}" ${on ? 'checked' : ''}><span>Only ${payMonthsText(ms)} (nothing to pay in the other months)</span></label>` : '';
const monthsFromBox = () => { const el = $('#bMonths'); return el && el.checked && $('#bFreq').value === 'monthly' ? el.dataset.months.split(',').map(Number) : undefined; };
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
  return t.date > an.date || (t.date === an.date && t.source !== 'import' && (t.created || 0) > (an.at || 0));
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
    const from = inc && (inc.allocSince ? addDaysISO(inc.allocSince, -3) : inc.created ? addDaysISO(inc.created, -7) : '');
    if (inc && (!from || t.date >= from)) out.push({ t, inc });
  }
  return out.sort((a, b) => b.t.date.localeCompare(a.t.date));
}
/* bills */
const BILL_PRESETS = [
  ['Water', '💧', 'monthly'], ['Gas & electricity', '🔥', 'monthly'], ['Electricity', '⚡', 'monthly'], ['Gas', '🔥', 'monthly'],
  ['Council tax', '🏛️', 'monthly'], ['Home insurance', '🏠', 'monthly'], ['Car insurance', '🚗', 'monthly'], ['Broadband', '🌐', 'monthly'],
  ['Mobile phone', '📱', 'monthly'], ['TV licence', '📺', 'monthly'], ['Mortgage / rent', '🏡', 'monthly'], ['Life insurance', '❤️', 'monthly'],
  ['Pet insurance', '🐾', 'monthly'], ['Childcare', '🧸', 'monthly'], ['Car tax', '🚙', 'monthly'], ['Breakdown cover', '🛠️', 'yearly'], ['MOT & service', '🔧', 'yearly'], ['Christmas', '🎄', 'yearly'],
];
// which account a bill comes out of, worked out from the statements it's been seen in
function billAccountFromTxns(b) {
  const seen = state.txns.filter(t => acct(t.account) || isDebtId(t.account)).filter(t => billMatch({ ...b, accountId: '' }, t)).sort((x, y) => y.date.localeCompare(x.date))[0];
  return seen ? seen.account : '';
}
function fillBillAccounts() {
  let n = 0;
  for (const b of state.bills) if (!b.accountId && !b.toAccount) { const id = billAccountFromTxns(b); if (id) { b.accountId = id; n++; } }
  if (n) save();
  return n;
}
function billMatch(b, t) {
  if (!(t.amount > 0)) return false;
  if (t.billId) return t.billId === b.id;
  if (b.toAccount && t.account !== b.accountId) return false;
  if (t.source === 'manual' && !t.desc && t.amount > 0 && t.account === b.accountId && (t.catId === (b.catId || 'bills') || t.catId === 'bills') && Math.abs(t.amount - b.amount) <= Math.max(1, b.amount * 0.05) && !state.bills.some(o => o !== b && o.accountId === b.accountId && Math.abs(t.amount - o.amount) <= Math.max(1, o.amount * 0.05))) return true;
  if (b.match) return hasWords(`${t.desc || ''} ${t.note || ''}`, b.match);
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
/* bill types (for the breakdown) and payment history (for price rises) */
const BILL_TYPES = [
  ['housing', '🏠', 'Mortgage & rent', /MORTGAGE|\bRENT\b|HOUSING|BUILDING SOC|LETTINGS?/],
  ['council', '🏛️', 'Council tax', /COUNCIL|^[A-Z]{1,4}DC\b|\bMBC\b/],
  ['insurance', '🛡️', 'Insurance & life cover', /INSURANCE|ASSURANCE|\bLV\b|LV=|\bLIFE\b|AVIVA|ADMIRAL|DIRECT LINE|HASTINGS|CHURCHILL|\bAXA\b|ZURICH|LEGAL (&|AND) GENERAL|PETPLAN|VITALITY|\bSAGA\b|ESURE|ROYAL LONDON|SCOTTISH WIDOWS|BUPA|SIMPLYHEALTH/],
  ['energy', '⚡', 'Gas & electricity', /E\.?ON|OCTOPUS|BRITISH GAS|\bEDF\b|\bOVO\b|SCOTTISH ?POWER|ENERGY|ELECTRIC|\bGAS\b|UTILITA|OUTFOX|\bSSE\b|\bBULB\b/],
  ['water', '💧', 'Water', /WATER|DWR CYMRU/],
  ['comms', '📡', 'Phone, broadband & TV', /VIRGIN MEDIA|\bSKY\b|\bBT\b|TALKTALK|PLUSNET|VODAFONE|\bEE\b|\bO2\b|\bTHREE\b|GIFFGAFF|TV LICEN|BROADBAND|MOBILE|HYPEROPTIC|COMMUNITY FIBRE|VOXI|LEBARA|LYCA|\bID MOBILE\b|TESCO MOBILE/],
  ['car', '🚗', 'Car', /CAR FINANCE|MOTOR FINANCE|\bPCP\b|\bRAC\b|\bAA\b|BREAKDOWN|DVLA|VEHICLE TAX|ROAD TAX/],
  ['subs', '📺', 'Subscriptions', /NETFLIX|SPOTIFY|DISNEY|PRIME|APPLE|GOOGLE|YOUTUBE|GYM|AUDIBLE|PATREON|NOW ?TV|PARAMOUNT|DAZN/],
  ['other', '🧾', 'Other bills', /.^/],
];
const BILL_TYPE = Object.fromEntries(BILL_TYPES.map(t => [t[0], t]));
function billType(b) {
  if (b.type && BILL_TYPE[b.type]) return b.type;
  const t = `${b.name} ${(b.match || '').replace(/\|/g, ' ')}`.toUpperCase();
  const hit = BILL_TYPES.find(x => x[3].test(t));
  if (hit) return hit[0];
  return b.catId === 'housing' ? 'housing' : b.catId === 'subs' ? 'subs' : 'other';
}
const SHOP_TIP = {
  energy: "Compare fixed tariffs on a comparison site, or ask your supplier for their cheapest tariff. Also check your Direct Debit isn't set higher than you use.",
  insurance: 'Get a few quotes a few weeks before it renews. Comparison sites and going direct can both beat the renewal price.',
  comms: "You may be out of contract: ask for a better deal (mentioning you're thinking of leaving helps), or switch. Ask about social tariffs if you get Universal Credit or similar.",
  water: "You can't switch water company, but a water meter or your water company's discount scheme might cost less.",
  council: "You can't shop around, but check you get any discounts you're due (e.g. 25% off if one adult lives there) and that your band looks right.",
  housing: "If your mortgage deal is ending, start looking at new deals 3 to 6 months before. Otherwise you may move to a higher standard rate.",
  car: 'Check whether a cheaper breakdown cover or finance deal is available.',
  subs: "Check you still use it, or whether there's a cheaper plan (e.g. with adverts, or yearly).",
  other: "Worth checking whether there's a cheaper option.",
};
const billHistory = b => state.txns.filter(t => !b.toAccount && billMatch(b, t)).sort((x, y) => x.date.localeCompare(y.date));
// the latest payment compared with what you usually paid before it
function priceRise(b) {
  const h = billHistory(b); if (h.length < 2) return null;
  const last = h[h.length - 1];
  if (last.date < addDaysISO(todayISO(), -75)) return null;
  const before = h.slice(0, -1).filter(t => t.date >= addDaysISO(last.date, -420)).slice(-6).map(t => t.amount).sort((a, b) => a - b);
  if (!before.length) return null;
  const usual = before[Math.floor(before.length / 2)], diff = r2(last.amount - usual);
  if (diff < 2 || diff < usual * 0.05) return null;
  return { from: usual, to: last.amount, diff, pct: Math.round(diff / usual * 100), date: last.date };
}
const riseKey = (b, r) => `rise:${b.id}:${r.date}`;
function billBreakdown() {
  const groups = {};
  for (const b of realBills()) { const k = billType(b); (groups[k] = groups[k] || []).push(b); }
  return BILL_TYPES.filter(t => groups[t[0]]).map(t => ({ k: t[0], emoji: t[1], label: t[2], bills: groups[t[0]], pm: r2(sum(groups[t[0]], perMonth)) })).sort((a, b) => b.pm - a.pm);
}
function rollRenewals() {
  const today = todayISO(); let n = 0;
  for (const b of state.bills) if (b.renewal && b.renewal < today) {
    const d = parseISO(b.renewal); let k = 0;
    while (iso(d) < today && k++ < 20) d.setFullYear(d.getFullYear() + 1);
    b.lastRenewal = b.renewal; b.renewal = iso(d); n++;
  }
  return n;
}
function renewalsSoon(days = 45) {
  const today = todayISO(), lim = addDaysISO(today, days);
  return state.bills.filter(b => b.renewal && b.renewal >= today && b.renewal <= lim).sort((a, b) => a.renewal.localeCompare(b.renewal));
}
const BILLISH = ['bills', 'housing', 'subs', 'health', 'other'];
const saveish = tx => tx.some(t => t.catId === 'savings');
function detectRecurring() {
  const since = addDaysISO(todayISO(), -130), dismissed = new Set(state.settings.dismissed || []);
  const groups = {};
  for (const t of state.txns) {
    if (t.source !== 'import' || !(t.amount > 0) || !t.desc || t.date < since || t.toAccount) continue;
    const saveOut = t.catId === 'savings' && !t.pairedWith && !t.movedTo;
    if (!saveOut && (!(BILLISH.includes(t.catId) || !DEFAULT_CATS.some(c => c.id === t.catId)) || kindOf(t) !== 'spend')) continue;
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
    const freq = guessFreq(tx.map(t => t.date));
    if (!freq) continue;
    const amts = tx.map(t => t.amount).sort((a, b) => a - b), med = amts[Math.floor(amts.length / 2)];
    if (amts[amts.length - 1] > med * 1.6 || (amts[0] < med * 0.6 && !saveish(tx))) continue; // too variable to be a bill
    if (['monthly', '4weekly'].includes(freq)) {
      const flat = amts[amts.length - 1] - amts[0] <= Math.max(1, med * 0.05), gs = tx.slice(1).map((t, j) => daysBetween(tx[j].date, t.date));
      const dom = [...new Set(tx.map(t => +t.date.slice(8)))].sort((x, y) => x - y), wrap = dom.map((d, j) => j ? d - dom[j - 1] : d + 31 - dom[dom.length - 1]), arc = 31 - Math.max(...wrap);
      if (gs.filter(g => g < 18).length > 1 || (!flat && arc > 10)) continue; // a shop you go to now and then
    }
    const last = tx[tx.length - 1];
    const name = k.split(' ').map(w => w[0] + w.slice(1).toLowerCase()).join(' ');
    out.push({ key: k, match: matchTextFor(tx.map(t => t.desc), k), name: (last.catId === 'savings' ? 'Put aside · ' : '') + (prettyDesc(last.desc) || name), amount: r2(sum(tx.slice(-3), t => t.amount) / Math.min(3, tx.length)), freq, start: last.date, accountId: acct(last.account) || isDebtId(last.account) ? last.account : defaultAccountId(), catId: last.catId, count: tx.length });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

function guessFreq(dates) {
  const ds = [...dates].sort(), gaps = ds.slice(1).map((d, i) => daysBetween(ds[i], d)).filter(g => g > 3);
  if (!gaps.length) return null;
  const avg = sum(gaps) / gaps.length, dom = new Set(ds.map(d => +d.slice(8)));
  const spread = Math.max(...ds.map(d => +d.slice(8))) - Math.min(...ds.map(d => +d.slice(8)));
  // monthly on a fixed day, moved for weekends and bank holidays, can look like every 4 weeks
  const onDay = ds.length >= 2 && [...Array(31).keys()].some(k => ['before', 'after'].some(w => ds.every(x => { const y = +x.slice(0, 4), m = +x.slice(5, 7), dd = `${x.slice(0, 8)}${String(Math.min(k + 1, new Date(y, m, 0).getDate())).padStart(2, '0')}`; const nx = iso(new Date(y, m, Math.min(k + 1, new Date(y, m + 1, 0).getDate()))); return (w === 'before' ? [weekdayBefore(dd), weekdayBefore(nx)] : [weekdayAfter(dd), weekdayAfter(iso(new Date(y, m - 2, Math.min(k + 1, new Date(y, m - 1, 0).getDate()))))]).includes(x); })));
  if (!onDay && gaps.every(g => g >= 27 && g <= 29) && dom.size > 1 && spread > 3) return '4weekly';
  if (avg >= 24 && avg <= 38) return 'monthly';
  if (avg >= 13 && avg <= 15) return 'fortnightly';
  if (avg >= 6 && avg <= 8) return 'weekly';
  if (avg >= 85 && avg <= 97) return 'quarterly';
  return null;
}
// Text that appears in every one of these descriptions, so a rule/bill can match them
function matchTextFor(descs, key) {
  const norm = descs.map(d => String(d || '').toUpperCase().replace(/\s+/g, ' '));
  const cands = [key, ...String(key).split(' ').sort((a, b) => b.length - a.length)].filter(c => c && c.length > 1);
  return cands.find(c => norm.every(d => hasWords(d, c))) || key;
}
function billEmoji(name, catId) {
  const n = String(name || '').toUpperCase();
  const map = [[/WATER/, '💧'], [/OCTOPUS|GAS|EDF|E\.ON|OVO|POWER|ENERGY|ELECTRIC/, '⚡'], [/COUNCIL/, '🏛️'], [/INSURANCE|AVIVA|ADMIRAL|DIRECT LINE|HASTINGS|CHURCHILL|LEGAL/, '🛡️'], [/SKY|VIRGIN|BT|TALKTALK|PLUSNET|BROADBAND/, '🌐'], [/\bEE\b|VODAFONE|O2|GIFFGAFF|THREE|MOBILE/, '📱'], [/TV LICEN/, '📺'], [/MORTGAGE|RENT/, '🏡'], [/NETFLIX|SPOTIFY|DISNEY|PRIME|NOW|APPLE|GOOGLE/, '📺'], [/GYM/, '🏋️']];
  for (const [re, e] of map) if (re.test(n)) return e;
  return catId === 'housing' ? '🏡' : catId === 'subs' ? '📺' : '🧾';
}
/* regular income spotted in imported statements */
function detectIncome() {
  const since = addDaysISO(todayISO(), -130), dismissed = new Set(state.settings.dismissed || []);
  const groups = {};
  for (const t of state.txns) {
    if (t.source !== 'import' || !(t.amount < 0) || !t.desc || t.date < since || t.toAccount || t.catId !== 'income') continue;
    if (state.bills.some(b => b.toAccount === t.account && Math.abs(b.amount + t.amount) <= Math.max(1, b.amount * 0.02)) || t.pairedWith) continue;
    if (state.incomes.some(inc => (inc.match && hasWords(t.desc, inc.match)) || (Math.abs(-t.amount - inc.amount) <= Math.max(5, inc.amount * 0.1) && (!inc.accountId || inc.accountId === t.account)))) continue;
    const k = merchantKey(t.desc); if (!k || dismissed.has('inc:' + k)) continue;
    (groups[k] = groups[k] || []).push(t);
  }
  const out = [];
  for (const [k, tx] of Object.entries(groups)) {
    if (tx.length < 2) continue;
    tx.sort((a, b) => a.date.localeCompare(b.date));
    if (daysBetween(tx[0].date, tx[tx.length - 1].date) < 12) continue;
    const freq = guessFreq(tx.map(t => t.date)); if (!freq) continue;
    const amts = tx.map(t => -t.amount).sort((a, b) => a - b), med = amts[Math.floor(amts.length / 2)];
    if (amts[amts.length - 1] > med * 1.6 || med < 5) continue;
    const last = tx[tx.length - 1], name = prettyDesc(last.desc);
    let start = last.date, dayFound;
    if (freq === 'monthly') {
      // the day it's really due: pay that lands on a Friday may be for the weekend after
      const dayIn = (t, D) => { const y = +t.date.slice(0, 4), m = +t.date.slice(5, 7), dim = new Date(y, m, 0).getDate(); return weekdayBefore(`${t.date.slice(0, 8)}${String(Math.min(D, dim)).padStart(2, '0')}`); };
      const cands = [...new Set(tx.flatMap(t => [0, 1, 2].map(k => +t.date.slice(8, 10) + k)))].filter(D => D <= 31).sort((a, b) => b - a);
      const fits = D => tx.filter(t => dayIn(t, D) === t.date).length;
      const best = cands.reduce((m, D) => fits(D) > fits(m) ? D : m, +last.date.slice(8, 10));
      if (fits(best) >= tx.length - 1) dayFound = best;
      if (fits(best) >= tx.length - 1) start = dayIn(last, best) === last.date ? `${last.date.slice(0, 8)}${String(Math.min(best, new Date(+last.date.slice(0, 4), +last.date.slice(5, 7), 0).getDate())).padStart(2, '0')}` : last.date;
    }
    out.push({ key: k, match: matchTextFor(tx.map(t => t.desc), k), name: /SALARY|WAGES|PAYROLL/i.test(last.desc) && !/salary/i.test(name) ? `Salary (${name})` : name, amount: r2(-sum(tx.slice(-3), t => t.amount) / Math.min(3, tx.length)), freq, start, day: dayFound, workday: dayFound ? 'before' : undefined, accountId: acct(last.account) ? last.account : defaultAccountId(), count: tx.length });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/* regular moves between your own accounts (e.g. £900 from your account into the joint account each month) */
function detectTransfers() {
  const since = addDaysISO(todayISO(), -130), dismissed = new Set(state.settings.dismissed || []), groups = {};
  for (const t of state.txns) {
    if (t.source !== 'import' || !(t.amount > 0) || t.toAccount || !['transfer', 'savings'].includes(t.catId) || t.date < since || !acct(t.account)) continue;
    const k = `${t.account}|${merchantKey(t.desc)}|${Math.round(t.amount)}`;
    (groups[k] = groups[k] || []).push(t);
  }
  const out = [];
  for (const [k, tx] of Object.entries(groups)) {
    if (tx.length < 2 || dismissed.has('tr:' + k)) continue;
    const freq = guessFreq(tx.map(t => t.date)); if (!freq) continue;
    const from = tx[0].account, amt = tx[tx.length - 1].amount;
    const to = state.accounts.find(a => a.id !== from && tx.filter(t => state.txns.some(x => x.account === a.id && x.amount < 0 && Math.abs(x.amount + t.amount) < 0.01 && Math.abs(daysBetween(x.date, t.date)) <= 3)).length >= 2);
    if (!to || state.bills.some(b => b.accountId === from && b.toAccount === to.id && Math.abs(b.amount - amt) <= amt * 0.1)) continue;
    out.push({ key: 'tr:' + k, match: matchTextFor(tx.map(t => t.desc), merchantKey(tx[0].desc)), name: `Move to ${to.name}`, amount: amt, freq, start: tx[tx.length - 1].date, accountId: from, toAccount: to.id, catId: 'transfer', count: tx.length });
  }
  return out;
}
const realBills = () => state.bills.filter(b => !b.toAccount && !putAside(b));

/* payday and "safe to spend" */
function nextPayday() {
  const today = todayISO();
  const main = [...(myIncomes().length ? myIncomes() : state.incomes)].sort((a, b) => perMonth(b) - perMonth(a))[0];
  if (main) { const ds = incomeDates(main, today, addDaysISO(today, 400)).filter(x => !incomeArrived(main, x)), d = ds[0]; if (d) return { date: d, name: main.name, today: d === today, after: d === today ? ds[1] : null }; }
  const p = periodFor(0);
  return { date: addDaysISO(p.end, 1), name: '' };
}
const spendingAccounts = () => state.accounts.filter(a => forecastable(a) && a.anchor && !isShared(a));
function safeToSpend() {
  const accs = spendingAccounts(); if (!accs.length) return null;
  let pay = nextPayday(); const today = todayISO();
  // payday, pay not in yet: what's free until the next one once it lands (not a scary minus from today's bills alone)
  if (pay.today && pay.after) pay = { ...pay, date: pay.after, today: false, landing: true };
  const days = Math.max(1, daysBetween(today, pay.date));
  let safe = 0, have = 0, buffer = 0, out = 0, inn = 0; const events = [], dips = [];
  for (const a of accs) {
    const f = forecast(a, days, { noSpend: true });
    if (pay.today) f.events = f.events.filter(e => e.date === today && e.amount < 0);
    const win = f.series.filter(x => x.date < pay.date);
    const low = pay.today ? r2(f.start + sum(f.events, e => e.amount)) : Math.min(...(win.length ? win : f.series.slice(0, 1)).map(x => x.bal));
    const bal = balanceOf(a), b = floorOf(a);
    have += bal; buffer += b; safe += low - b;
    let o = 0, i = 0;
    for (const e of f.events.filter(e => e.date < pay.date)) { events.push({ ...e, account: a.name }); if (e.amount < 0) o += -e.amount; else i += e.amount; }
    out += o; inn += i;
    const dip = r2(bal + i - o - low); if (dip > 0.5) dips.push({ name: a.name, amount: dip });
  }
  safe = r2(safe);
  const timing = r2(have + inn - out - buffer - safe);
  return { safe, perDay: r2(Math.max(0, safe) / days), days, pay, have: r2(have), out: r2(out), inn: r2(inn), buffer: r2(buffer), timing: timing > 0.5 ? timing : 0, dips, events: events.sort((x, y) => x.date.localeCompare(y.date)), accs };
}

/* forecast: day-by-day balance for an account */
function forecast(a, days = 60, opts = {}) {
  const today = todayISO(), end = addDaysISO(today, days), ev = [];
  // anything due since the balance was set and not seen yet is still to come off (or still to arrive)
  const anc = a.anchor && a.anchor.date, anc1 = anc && (a.anchor.batch ? anc : addDaysISO(anc, 1)), from = anc ? (anc1 > addDaysISO(today, -31) ? anc1 : addDaysISO(today, -31)) : addDaysISO(today, -3);
  const soon = addDaysISO(today, 7), incFrom = anc && anc > addDaysISO(today, -31) ? anc : from;
  const push = (d, amount, label, kind, ref) => ev.push({ date: d < today ? today : d, amount: r2(amount), label: d < today ? `${label} (due ${fmtDay(d)}, not seen yet)` : label, kind, ref, due: d });
  for (const b of state.bills) if (b.accountId === a.id || b.toAccount === a.id) for (const d of occurrences(b, from, end)) {
    if ((b.settled || []).includes(d)) continue;
    if (b.accountId === a.id) { if (d <= soon && billPaidNear(b, d)) continue; push(d, -b.amount, b.name, b.toAccount || b.catId === 'savings' ? 'move' : 'bill', { act: 'bill-form', id: b.id }); }
    else {
      // money moved in: already here if this account's own statement shows it, or its balance was set after it went
      const paid = d <= soon && billPaidNear(b, d), landed = d <= soon && state.txns.some(t => t.account === a.id && t.amount < 0 && Math.abs(-t.amount - b.amount) <= 1 && Math.abs(daysBetween(t.date, d)) <= 6);
      if (landed || (paid && (paid.toAccount === a.id || (anc && anc >= paid.date)))) continue;
      push(d, b.amount, `From ${accountName(b.accountId)}`, 'move', { act: 'bill-form', id: b.id });
    }
  }
  for (const inc of state.incomes) for (const d of incomeDates(inc, incFrom, end)) {
    if (d <= soon && incomeArrived(inc, d)) continue;
    const typedBefore = d === anc && !a.anchor.batch && (Array.isArray(a.anchor.incs) ? !a.anchor.incs.includes(`${inc.id}|${d}`) : a.anchor.jump != null && a.anchor.jump < inc.amount * 0.6);
    if (d < from && !typedBefore) continue;
    if (d < today && inc.accountId === a.id && (!anc || d < anc || (d === anc && !a.anchor.batch && !typedBefore))) continue;
    if (inc.accountId === a.id && !dupOfMove(inc) && !potsOf(a.id).some(p => p.incomeId === inc.id)) push(d, inc.amount, `${inc.name} (expected)`, 'income', { act: 'inc-form', id: inc.id });
    for (const p of allocPlan(inc, inc.amount)) {
      if (inc.accountId === a.id) push(d, -p.amount, `${inc.name} → ${accountName(p.to)}`, 'move', { act: 'inc-form', id: inc.id });
      if (p.to === a.id) push(d, p.amount, `${inc.name} moved in`, 'move', { act: 'inc-form', id: inc.id });
    }
  }
  for (const x of stillMissed(a)) push(x.date, -x.amount, x.name, x.kind, x.ref);
  for (const db of activeDebts()) if (payAccOf(db) === a.id && db.payDay) {
    for (const d of debtDates(db, from, end)) {
      if (d <= soon && debtPaidNear(db, d, a)) continue;
      push(d, -Math.min(plannedPayment(db), db.balance), `${db.name} payment`, 'debt', { act: 'debt-form', id: db.id });
    }
  }
  ev.sort((x, y) => x.date.localeCompare(y.date));
  const daily = opts.noSpend ? 0 : (Number(a.weekly) || 0) / 7, startBal = balanceOf(a);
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
  return { series, low, events: ev, start: startBal, warn: low.bal < floorOf(a) };
}
const forecastable = a => ['current', 'joint', 'cash'].includes(a.type);
const floorOf = a => r2((Number(a.low) || 0) + potsTotal(a.id));

/* ---------- pots: money set aside inside an account (e.g. a child's money kept in the joint account) ---------- */
const potsOf = accId => (state.pots || []).filter(p => p.accountId === accId);
const potIncome = p => p.incomeId && state.incomes.find(i => i.id === p.incomeId);
const potTopUps = p => { const inc = potIncome(p); return inc ? state.txns.filter(t => t.catId === inc.catId && t.account === p.accountId && t.amount < 0 && t.date > p.since) : []; };
const potSpends = p => state.txns.filter(t => t.pot === p.id);
const potBalance = p => r2((Number(p.start) || 0) + sum(p.entries || [], e => e.amount) + sum(potTopUps(p), t => -t.amount) - sum(potSpends(p), t => t.amount));
const potsTotal = accId => r2(sum(potsOf(accId), p => Math.max(0, potBalance(p))));
function potSheet(id) {
  const p = state.pots.find(x => x.id === id); if (!p) return;
  const inc = potIncome(p);
  const rows = [...potTopUps(p).map(t => ({ date: t.date, label: `${inc.name} came in`, amount: -t.amount })),
    ...potSpends(p).map(t => ({ date: t.date, label: txnTitle(t), amount: -t.amount, act: 'edit-txn', id: t.id })),
    ...(p.entries || []).map(e => ({ date: e.date, label: e.note || (e.amount > 0 ? 'Added' : 'Taken out'), amount: e.amount }))].sort((a, b) => b.date.localeCompare(a.date));
  openSheet(`<h2>${esc(p.emoji || '🫙')} ${esc(p.name)}</h2>
    <div class="muted small">Set aside in ${esc(accountName(p.accountId))}</div><div class="hero-num num">${money(potBalance(p))}</div>
    <p class="tiny muted" style="margin-top:2px">${inc ? `Goes up automatically when ${esc(inc.name)} arrives in ${esc(accountName(p.accountId))}. ` : ''}To spend from it, open a transaction and choose “Paid from: ${esc(p.name)}”.</p>
    <div class="btn-row"><button class="btn primary" data-act="pot-entry" data-id="${p.id}" data-dir="1">Add money</button><button class="btn" data-act="pot-entry" data-id="${p.id}" data-dir="-1">Take money out</button></div>
    <h3>History</h3>${rows.length ? `<table class="data">${rows.slice(0, 40).map(r => `<tr ${r.act ? `class="tap" data-act="${r.act}" data-id="${r.id}"` : ''}><td>${fmtDay(r.date)}</td><td>${esc(r.label)}</td><td class="n ${r.amount > 0 ? 'good' : ''}">${r.amount > 0 ? '+' : '−'}${money(Math.abs(r.amount))}</td></tr>`).join('')}</table>` : `<p class="small muted">Nothing since ${fmtDay(p.since)}.</p>`}
    <button class="btn block" style="margin-top:12px" data-act="pot-form" data-id="${p.id}">Edit</button>`);
}
function potForm(id, accId) {
  const p = id ? state.pots.find(x => x.id === id) : { name: '', emoji: '🧒', accountId: accId || (state.accounts.find(isShared) || state.accounts[0]).id, incomeId: (state.incomes.find(i => /child benefit/i.test(i.name)) || {}).id || '' };
  openSheet(`<h2>${id ? 'Edit' : 'Set money aside'}</h2>
    <p class="small muted" style="margin-top:0">A pot is money kept inside an account for something or someone, e.g. a child's money or a holiday fund. The app takes it off what's free to spend and warns you before bills would eat into it.</p>
    <div class="field-row" style="grid-template-columns:70px 1fr"><label class="field"><span>Emoji</span><input type="text" id="pEmoji" value="${esc(p.emoji || '🫙')}" maxlength="4" style="text-align:center"></label><label class="field"><span>Name</span><input type="text" id="pName" value="${esc(p.name)}" placeholder="e.g. Kids' money, Holiday"></label></div>
    <div class="field-row"><label class="field"><span>Kept in</span><select id="pAcc">${accountOptions(p.accountId)}</select></label>
    <label class="field"><span>In it right now (£)</span><input type="text" inputmode="decimal" id="pAmt" value="${id ? potBalance(p).toFixed(2) : ''}" placeholder="0.00"></label></div>
    <label class="field"><span>Top it up automatically with</span><select id="pInc"><option value="">— nothing, I'll add money myself —</option>${state.incomes.map(i => `<option value="${i.id}" ${i.id === p.incomeId ? 'selected' : ''}>${esc(i.emoji || '💰')} ${esc(i.name)} (${money(i.amount)})</option>`).join('')}</select></label>
    ${state.incomes.length ? '' : '<p class="tiny muted" style="margin-top:-6px">No income set up yet. Add Child Benefit in Plan → Money coming in (or add the statement it arrives in) and it can top this up automatically.</p>'}
    <button class="btn primary block" data-act="save-pot" data-id="${id || ''}">Save</button>
    ${id ? `<button class="btn danger block" data-act="del-pot" data-id="${id}">Delete pot</button>` : ''}`);
}
function savePot(id) {
  const name = $('#pName').value.trim(); if (!name) return toast('Give it a name');
  const amt = r2(parseMoney($('#pAmt').value)) || 0;
  const fields = { name, emoji: $('#pEmoji').value.trim() || '🫙', accountId: $('#pAcc').value, incomeId: $('#pInc').value };
  let p = id && state.pots.find(x => x.id === id);
  if (p) { Object.assign(p, fields); const diff = r2(amt - potBalance(p)); if (Math.abs(diff) > 0.004) (p.entries = p.entries || []).push({ date: todayISO(), amount: diff, note: 'Corrected' }); }
  else { p = { id: uid(), ...fields, start: amt, since: todayISO(), entries: [] }; state.pots.push(p); }
  save(); render(); potSheet(p.id); toast('Saved');
}
function potEntrySheet(id, dir) {
  const p = state.pots.find(x => x.id === id);
  openSheet(`<h2>${dir > 0 ? 'Add to' : 'Take out of'} ${esc(p.name)}</h2>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="peAmt" type="text" inputmode="decimal" placeholder="0.00" aria-label="Amount"></div>
    <label class="field"><span>Note</span><input type="text" id="peNote" placeholder="${dir > 0 ? 'e.g. birthday money' : 'e.g. school shoes'}"></label>
    <label class="field"><span>Date</span><input type="date" id="peDate" value="${todayISO()}"></label>
    <p class="tiny muted">This only changes the pot, not the account. If the spending is in an imported statement, tag that transaction instead (open it and choose “Paid from”).</p>
    <button class="btn primary block" data-act="save-pot-entry" data-id="${id}" data-dir="${dir}">Save</button>`, panel => setTimeout(() => $('#peAmt', panel).focus(), 60));
}

/* ---------- money (accounts & income) view ---------- */
function viewMoney() {
  const mine = state.accounts.filter(a => !isShared(a)), shared = state.accounts.filter(isShared);
  const assets = r2(sum(mine, balanceOf)), owed = r2(sum(activeDebts(), d => d.balance));
  let out = `<div class="card"><div class="row between"><div><div class="muted small">You have</div><div class="big-num num">${money(assets, true)}</div></div><div class="right"><div class="muted small">You owe</div><div class="big-num num ${owed ? 'bad' : ''}">${money(owed, true)}</div></div></div>
    <div class="divider"></div><div class="row between small"><span class="muted">Overall (what you have minus what you owe)</span><b class="num ${assets - owed < 0 ? 'bad' : ''}">${money(assets - owed, true)}</b></div>
    ${shared.length ? `<div class="row between small" style="margin-top:6px"><span class="muted">Shared accounts (not counted above)</span><span class="num">${money(sum(shared, balanceOf), true)}</span></div>` : ''}</div>`;
  out += `<h2 class="section">${shared.length ? 'Your accounts' : 'Accounts'}</h2>` + mine.map(accountCard).join('');
  if (shared.length) out += `<h2 class="section">Shared accounts</h2><p class="tiny muted" style="margin:-4px 0 10px">Tracked for bills and warnings, but not counted as your money.</p>` + shared.map(accountCard).join('');
  out += `<button class="btn block" data-act="acc-form" style="margin-bottom:22px">＋ Add an account</button>`;
  out += `<h2 class="section">Cards & loans</h2>`;
  const ad = activeDebts();
  if (ad.length) {
    const pl = plan(), mi = r2(sum(ad, monthlyInterest));
    out += `<div class="card tap" data-act="tab" data-tab="debts"><div class="row between"><div><div class="muted small">Debt-free</div><div class="big-num">${pl.never ? (debtsWithoutPayment().length ? '<span class="muted">Payments missing</span>' : '<span class="bad">Not at this rate</span>') : fmtMonthYr(monthDate(pl.start, pl.months))}</div></div><div class="right"><div class="muted small">Interest a month</div><div class="big-num num bad">${money(mi)}</div></div></div>
      <p class="small" style="margin:8px 0 0"><span class="link">See your payoff plan and what paying more would save ›</span></p></div>`;
  }
  out += state.debts.map(d => `<div class="card tap" data-act="debt-detail" data-id="${d.id}"><div class="row between"><div class="row" style="min-width:0"><span class="emoji">💳</span><div style="min-width:0"><b>${esc(d.name)}</b><div class="muted tiny">${d.balance > 0.005 ? `${rateOn(d, todayISO())}% APR · ${money(monthlyInterest(d))} interest a month` : 'Paid off ✓'}</div></div></div><div class="big-num num ${d.balance > 0.005 ? 'bad' : 'good'}">${money(d.balance, true)}</div></div></div>`).join('');
  if (!state.debts.length) out += `<p class="small muted">Add credit cards, loans, overdrafts or Buy Now Pay Later to see when you'll be debt-free and what the interest costs. A credit card statement adds itself.</p>`;
  out += `<button class="btn block" data-act="debt-form">＋ Add a card or loan</button>`;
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
  const pots = potsOf(a.id);
  if (pots.length) fc = `<div class="small" style="margin-top:8px">${pots.map(p => `<span class="pot-chip">${esc(p.emoji || '🫙')} ${esc(p.name)} <b class="num">${money(potBalance(p), true)}</b></span>`).join(' ')}<span class="muted"> · free to use ${money(balanceOf(a) - potsTotal(a.id), true)}</span></div>` + fc;
  return `<div class="card debt-card" data-act="acc-detail" data-id="${a.id}"><div class="row between"><div class="row" style="min-width:0"><span class="emoji">${ACC_EMOJI[a.type] || '🏦'}</span><div style="min-width:0"><b>${esc(a.name)}</b><div class="muted tiny">${ACC_TYPES[a.type]} · ${upd}</div></div></div><div class="big-num num ${bal < 0 ? 'bad' : ''}">${money(bal, true)}</div></div>${fc}</div>`;
}
function incomeRow(inc) {
  const nd = incomeDates(inc, todayISO(), addDaysISO(todayISO(), 400)).find(x => !incomeArrived(inc, x)) || nextDue(inc), plan = allocPlan(inc, inc.amount);
  return `<div class="cat-row" data-act="inc-form" data-id="${inc.id}" style="cursor:pointer"><div class="row between"><b>${esc(inc.emoji || '💰')} ${esc(inc.name)}</b><span class="num good">+${money(inc.amount)}</span></div>
    <div class="muted tiny">${(FREQ[inc.freq] || FREQ.monthly).label}${nd ? ` · next ${fmtDay(nd)}` : ''} · into ${esc(accountName(inc.accountId))}</div>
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
    fc = `<h3>Next 60 days</h3>${f.warn ? `<div class="banner warn">⚠ Could drop to <b>${money(f.low.bal)}</b> on ${fmtDay(f.low.date)}, below your ${money(floorOf(a), true)} safety level${potsTotal(a.id) ? ' (including money set aside)' : ''}.</div>` : `<p class="small muted" style="margin:0">✓ Lowest point: <b class="num" style="color:var(--text)">${money(f.low.bal)}</b> on ${fmtDay(f.low.date)}</p>`}
      ${lineChart('accfc', pts, 'Forecast balance for the next 60 days')}
      <p class="tiny muted">Includes bills, expected income, planned moves and debt payments linked to this account${a.weekly ? `, plus about ${money(a.weekly, true)}/week everyday spending` : ''}.</p>
      ${ev30.length ? `<table class="data"><tr><th>Next 30 days</th><th></th><th class="n">£</th></tr>${ev30.slice(0, 20).map(e => `<tr><td>${fmtDay(e.date)}</td><td>${esc(e.label)}</td><td class="n ${e.amount > 0 ? 'good' : ''}">${e.amount > 0 ? '+' : ''}${money(e.amount)}</td></tr>`).join('')}</table>` : ''}`;
  }
  const recent = state.txns.filter(t => t.account === id || t.toAccount === id).sort((x, y) => y.date.localeCompare(x.date) || (y.created || 0) - (x.created || 0)).slice(0, 8);
  openSheet(`<h2>${ACC_EMOJI[a.type] || ''} ${esc(a.name)}</h2>
    <div class="muted small">Balance</div><div class="hero-num num ${bal < 0 ? 'bad' : ''}">${money(bal)}</div>
    <p class="tiny muted" style="margin-top:2px">${a.anchor ? `Last checked against the bank ${fmtDay(a.anchor.date)}; updated since from transactions you've added or imported.` : 'Set the balance so the app can keep it up to date.'}</p>
    <div class="btn-row"><button class="btn primary" data-act="acc-balance" data-id="${id}">Update balance</button><button class="btn" data-act="transfer" data-id="${id}">Move money</button></div>
    ${isShared(a) ? '<p class="tiny muted">👫 Shared account: not counted as your money.</p>' : ''}
    <h3>Set aside in this account</h3>
    ${potsOf(id).length ? `<ul class="list">${potsOf(id).map(p => `<li data-act="pot" data-id="${p.id}"><span class="emoji">${esc(p.emoji || '🫙')}</span><div class="grow"><div class="title">${esc(p.name)}</div><div class="muted tiny">${potIncome(p) ? `topped up by ${esc(potIncome(p).name)}` : 'added by hand'}</div></div><div class="num">${money(potBalance(p))}</div></li>`).join('')}</ul>
      <div class="row between small" style="margin:6px 0"><span class="muted">Free to use</span><b class="num">${money(bal - potsTotal(id))}</b></div>` : '<p class="tiny muted" style="margin:0 0 6px">Keep track of money in here that belongs to something or someone, e.g. a child\'s money.</p>'}
    <button class="btn block" data-act="pot-form" data-acc="${id}">＋ Set money aside</button>
    ${fc}
    <h3>Recent activity</h3>${recent.length ? `<ul class="list">${recent.map(txnItem).join('')}</ul>` : '<p class="muted small">Nothing yet. Import a statement for this account or add transactions with +.</p>'}
    <button class="btn block" style="margin-top:12px" data-act="acc-form" data-id="${id}">Edit account</button>`);
  setTimeout(bindCharts, 0);
}
function accountForm(id) {
  const a = id ? acct(id) : { name: '', type: 'current', low: 100, weekly: 0, shared: false };
  const guess = id ? weeklySpendGuess(a) : 0;
  openSheet(`<h2>${id ? 'Edit' : 'Add'} account</h2>
    <label class="field"><span>Name</span><input type="text" id="aName" value="${esc(a.name)}" placeholder="e.g. Joint account, Kids savings, Stocks ISA"></label>
    <label class="field"><span>Type</span><select id="aType">${Object.entries(ACC_TYPES).map(([k, l]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${ACC_EMOJI[k]} ${l}</option>`).join('')}</select></label>
    <label class="field"><span>Balance right now (£) — from the banking app</span><input type="text" inputmode="decimal" id="aBal" value="${id ? balanceOf(a).toFixed(2) : ''}" placeholder="0.00"></label>
    <div class="field-row"><label class="field"><span>Warn me if it could drop below (£)</span><input type="text" inputmode="decimal" id="aLow" value="${a.low != null ? a.low : ''}"></label>
    <label class="field"><span>Everyday spending from it (£/week)</span><input type="text" inputmode="decimal" id="aWeekly" value="${a.weekly || ''}" placeholder="${guess ? guess.toFixed(0) : '0'}"></label></div>
    <p class="tiny muted" style="margin-top:-6px">Weekly spending is for things that aren't bills (food shop, fuel…) so the forecast is realistic.${guess ? ` Recent average from this account: about ${money(guess, true)}/week.` : ''}</p>
    <label class="check"><input type="checkbox" id="aShared" ${isShared(a) ? 'checked' : ''}><span>Shared account (e.g. a joint account): track it, but don't count it as my money</span></label>
    <label class="check"><input type="checkbox" id="aDef" ${defaultAccountId() === id ? 'checked' : ''}><span>Use this account by default when I tap +</span></label>
    <button class="btn primary block" data-act="save-acc" data-id="${id || ''}">Save</button>
    ${id && state.accounts.length > 1 ? `<button class="btn danger block" data-act="del-acc" data-id="${id}">Delete or merge account</button>` : ''}`);
}
function saveAccount(id) {
  const name = $('#aName').value.trim(); if (!name) return toast('Give it a name');
  const balRaw = $('#aBal').value.trim(), bal = r2(parseMoney(balRaw));
  const fields = { name, type: $('#aType').value, low: r2(parseMoney($('#aLow').value)) || 0, weekly: r2(parseMoney($('#aWeekly').value)) || 0, shared: $('#aShared').checked };
  let a = id && acct(id);
  if (a) Object.assign(a, fields); else { a = { id: 'a' + uid(), ...fields }; state.accounts.push(a); }
  if (balRaw && isFinite(bal) && (!a.anchor || Math.abs(bal - balanceOf(a)) > 0.004)) setTyped(a, bal);
  if ($('#aDef').checked) state.settings.defaultAccount = a.id;
  save(); closeSheet(); render(); if ((ui.askTyped || []).length) setTimeout(askTypedSheet, 350); else toast('Saved');
}
function balanceSheet(id) {
  const a = acct(id);
  openSheet(`<h2>Update balance · ${esc(a.name)}</h2><p class="small muted" style="margin-top:0">What does your banking app say right now?</p>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="bBal" type="text" inputmode="decimal" ${a.anchor ? `value="${balanceOf(a).toFixed(2)}"` : 'placeholder="0.00"'} aria-label="Balance"></div>
    <button class="btn primary block" data-act="save-balance" data-id="${id}">Save</button>`, p => setTimeout(() => $('#bBal', p).select(), 60));
}
function transferSheet(fromId, toId) {
  openSheet(`<h2>Move money</h2>
    <div class="amount-wrap"><span>£</span><input class="amount-input num" id="mAmt" type="text" inputmode="decimal" placeholder="0.00" aria-label="Amount"></div>
    <div class="field-row"><label class="field"><span>From</span><select id="mFrom">${accountOptions(fromId)}</select></label><label class="field"><span>To</span><select id="mTo">${accountOptions(toId || state.accounts.find(a => a.id !== fromId)?.id)}</select></label></div>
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
    <div class="field-row" id="iDayRow"${monthly(inc) ? '' : ' hidden'}><label class="field"><span>Paid on the</span><select id="iDay">${Array.from({ length: 31 }, (_, k) => k + 1).map(n => `<option value="${n}"${n === (inc.day || parseISO(inc.start || todayISO()).getDate()) ? ' selected' : ''}>${ordinal(n)}${n >= 29 ? ' (or the last day)' : ''}</option>`).join('')}</select></label>
      <label class="field"><span>On a weekend or bank holiday</span><select id="iShift"><option value="before"${inc.workday !== 'after' && inc.workday !== false && inc.workday !== 'none' ? ' selected' : ''}>Paid the working day before</option><option value="after"${inc.workday === 'after' ? ' selected' : ''}>Paid the working day after</option><option value="none"${inc.workday === false || inc.workday === 'none' ? ' selected' : ''}>Paid that day anyway</option></select></label></div>
    <p class="tiny muted" id="iNextPay" style="margin-top:-4px">${monthly(inc) && inc.amount ? `Next: <b>${fmtDayOr(incomeDates(inc, todayISO(), addDaysISO(todayISO(), 400)).find(x => !incomeArrived(inc, x)))}</b>` : ''}</p>
    <div class="field-row"><label class="field" id="iStartRow"${monthly(inc) ? ' hidden' : ''}><span>Next payment date</span><input type="date" id="iStart" value="${nextDue(inc) || inc.start}"></label><label class="field"><span>Paid into</span><select id="iAcc">${accountOptions(inc.accountId)}</select></label></div>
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
  const old = id && state.incomes.find(x => x.id === id);
  if (monthly(fields)) {
    const D = Number($('#iDay').value) || 1, base = (old && old.start) || todayISO(), y = +base.slice(0, 4), m = +base.slice(5, 7);
    fields.day = D; fields.workday = $('#iShift').value === 'none' ? 'none' : $('#iShift').value;
    fields.start = `${base.slice(0, 8)}${String(Math.min(D, new Date(y, m, 0).getDate())).padStart(2, '0')}`;
  } else { fields.day = undefined; }
  if (alloc.length && (!old || JSON.stringify(old.alloc || []) !== JSON.stringify(alloc))) fields.allocSince = todayISO();
  upsertIncome(id, fields);
  save(); closeSheet(); render(); toast('Saved');
  const day = fields.day || parseISO(fields.start).getDate(), main = [...myIncomes()].sort((a, b) => perMonth(b) - perMonth(a))[0];
  if (fields.freq === 'monthly' && main && main.name === fields.name && day > 1 && !state.settings.payMonth && !state.settings.askedMonthStart) setTimeout(askPayMonth, 350);
}
function askPayMonth() {
  const inc = mainIncome(); if (!inc || inc.freq !== 'monthly') return;
  const t = todayISO(), next = incomeDates(inc, t, addDaysISO(t, 70)).slice(0, 2);
  openSheet(`<h2>Run your month payday to payday?</h2><p class="small muted" style="margin-top:0">${esc(inc.name)} is your main pay. Starting each month the day it lands makes “spent this month”, your limits and the month review match your money${next.length ? `: the next ones start ${next.map(fmtDay).join(' and ')}` : ''}. If payday moves for a weekend or bank holiday, so does the month.</p>
    <button class="btn primary block" data-act="month-payday" data-d="${inc.day || parseISO(inc.start).getDate()}">Yes, payday to payday</button><button class="btn block" style="margin-top:8px" data-act="month-keep">Keep calendar months</button>`);
}
function upsertIncome(id, fields) {
  fields.match = String(fields.match || '').toUpperCase();
  let inc = id && state.incomes.find(x => x.id === id);
  if (inc) Object.assign(inc, fields); else { inc = { id: uid(), created: todayISO(), ...fields }; inc.catId = 'inc_' + inc.id; state.incomes.push(inc); }
  let c = state.categories.find(x => x.id === inc.catId);
  if (!c) { c = { id: inc.catId, kind: 'income', budget: 0 }; state.categories.push(c); }
  Object.assign(c, { name: inc.name, emoji: inc.emoji });
  state.rules = state.rules.filter(r => r.catId !== inc.catId);
  if (inc.match) {
    state.rules.unshift({ id: uid(), match: inc.match, catId: inc.catId });
    for (const t of state.txns) if (t.amount < 0 && (t.catId === 'income' || t.catId === inc.catId) && hasWords(`${t.desc || ''} ${t.note || ''}`, inc.match)) { if (t.catId !== inc.catId) t.allocated = true; t.catId = inc.catId; }
  }
  return inc;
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

/* ---------- plan view ---------- */
function viewPlan() {
  const shared = state.accounts.filter(isShared);
  const income = incomeMonthly(), bills = r2(sum(myBills(), perMonth)), debts = activeDebts().length ? planBudget() : 0, moves = r2(movesMonthly() + toSavingsMonthly()), toShared = toSharedMonthly(), limits = totalBudget();
  const left = r2(income - bills - debts - moves - toShared);
  // a long page: jump straight to the part you want
  const ya = yearAheadHTML(), su = savingUpHTML(), fy = fiveYearsHTML();
  let out = `<div class="jump-row">${[ya && ['p-year', '📅 Year ahead'], su && ['p-save', '🫙 Yearly bills'], fy && ['p-five', '🔭 5 years'], ['p-income', '💷 Income'], ['p-bills', '🧾 Bills']].filter(Boolean).map(([id, t]) => `<button class="chip" data-act="jump" data-id="${id}">${t}</button>`).join('')}</div>`;
  out += `<div class="card"><h2>A typical month${shared.length ? ' (your money)' : ''}</h2>`;
  if (!income && !bills) out += `<p class="small muted" style="margin-top:0">Add your income and bills below (or add statements and let the app find them) to see how your month adds up.</p>`;
  else out += `<table class="data plan-table"><tr><td>Money coming in</td><td class="n good">+${money(income)}</td></tr>
      <tr><td>Bills & regular payments</td><td class="n">−${money(bills)}</td></tr>
      ${debts ? `<tr><td>Paying off debts</td><td class="n">−${money(debts)}</td></tr>` : ''}
      ${moves ? `<tr><td>Into savings & investments</td><td class="n">−${money(moves)}</td></tr>` : ''}
      ${toShared ? `<tr><td>Into ${shared.length === 1 ? esc(shared[0].name) : 'shared accounts'}</td><td class="n">−${money(toShared)}</td></tr>` : ''}
      <tr><td><b>Left for everything else</b></td><td class="n"><b class="${left < 0 ? 'bad' : ''}">${left < 0 ? '−' : ''}${money(Math.abs(left))}</b></td></tr></table>
    <p class="small" style="margin-bottom:0">${left < 0 ? `<span class="bad">More goes out than comes in, by ${money(-left, true)} a month.</span> Look at the bills below, or the debt plan.` : `That's about <b>${money(left / (52 / 12), true)} a week</b> for food, fuel, fun and everything else.`}
    ${limits ? ` Your spending limits add up to ${money(limits, true)}.` : ''} <button class="link small" data-act="tab" data-tab="budget">${limits ? 'Change limits' : 'Set spending limits'}</button></p>`;
  out += `</div>`;
  for (const a of shared) {
    const m = sharedMonth(a); if (!m.ins.length && !m.outs.length) continue;
    out += `<div class="card"><h2>${ACC_EMOJI[a.type] || '👫'} ${esc(a.name)}: a typical month</h2>
      <table class="data plan-table">${m.ins.filter(x => !x.pot).map(x => `<tr><td>${esc(x.name)}</td><td class="n good">+${money(x.pm)}</td></tr>`).join('')}
        <tr><td>Bills & payments from it</td><td class="n">−${money(m.out)}</td></tr>
        <tr><td><b>${m.left < 0 ? 'Short by' : 'Spare'}</b></td><td class="n"><b class="${m.left < 0 ? 'bad' : 'good'}">${money(Math.abs(m.left))}</b></td></tr></table>
      <p class="small" style="margin-bottom:0">${m.left < 0 ? `<span class="bad">The bills come to ${money(-m.left, true)} a month more than goes in.</span> Paying in a bit more each month would cover it.` : `Comfortably covers its bills, with about ${money(m.left, true)} a month to spare.`}
      ${m.potIn ? ` ${m.ins.filter(x => x.pot).map(x => esc(x.name)).join(' and ')} (${money(m.potIn, true)} a month) isn't counted, because it's set aside in ${m.pots.filter(p => p.incomeId).map(p => esc(p.name)).join(' and ')}.` : ''}
      Not counted as your money.</p></div>`;
  }
  out += `<div class="btn-row" style="margin:0 0 10px"><button class="btn" data-act="payday">💷 Payday plan</button><button class="btn" data-act="review">📊 Last month</button></div>`;
  out += `<div id="p-year">${ya}</div><div id="p-save">${su}</div><div id="p-five">${fy}</div>`;
  out += `<h2 class="section" id="p-income">Money coming in</h2><div class="card">` +
    (state.incomes.length ? state.incomes.map(incomeRow).join('') : `<p class="small muted" style="margin-top:0">Salary, Child Benefit and so on. Say where each should go (e.g. Child Benefit → Kids savings) and the app reminds you to move it.</p>`) +
    `<button class="btn block" data-act="inc-form" style="margin-top:10px">＋ Add income</button></div>`;
  out += `<h2 class="section" id="p-bills">Bills & regular payments</h2>` + viewBills();
  return out;
}

/* ---------- bills view ---------- */
function viewBills() {
  const bills = state.bills;
  let out = '';
  for (const b of bills) { const r = priceRise(b); if (r) out += `<div class="banner warn tap" data-act="bill-form" data-id="${b.id}">📈 <b>${esc(b.name)}</b> went up ${fmtDay(r.date)}: ${money(r.to)}, was ${money(r.from)} (+${money(r.diff)}). <span class="link">See tips</span></div>`; }
  for (const b of renewalsSoon()) out += `<div class="banner warn">🔔 <b>${esc(b.name)}</b> renews ${dueText(b.renewal)} (${fmtDay(b.renewal)}). Worth comparing quotes before it auto-renews.</div>`;
  const pm = r2(sum(realBills(), perMonth)), up = upcomingBills(30), dueSum = r2(sum(up.filter(u => !u.paid && !u.b.toAccount && !putAside(u.b)), u => u.b.amount));
  if (bills.length) {
    out += `<div class="card"><div class="row between"><div><div class="muted small">Bills add up to about</div><div class="hero-num num">${money(pm, true)}</div><div class="muted small">a month · ${money(pm * 12, true)} a year</div>${(() => { const j = r2(sum(realBills().filter(b => sharedAcc(b.accountId)), perMonth)); return j > 0.5 && j < pm - 0.5 ? `<div class="small" style="margin-top:4px">Yours <b>${money(r2(pm - j), true)}</b> · Joint <b>${money(j, true)}</b></div>` : ''; })()}</div>
      <div class="right"><div class="muted small">Due next 30 days</div><div class="big-num num">${money(dueSum, true)}</div></div></div></div>`;
  } else {
    out += `<div class="card"><h2>Your household bills</h2><p class="small muted" style="margin-top:0">Add each bill once: water, energy, council tax, insurance… The app then shows what's coming up, warns if an account could run low, and reminds you before insurance renews. Upload a bill below (a PDF, or a photo of a paper bill), or tap one to type it in:</p>
      <div class="chips" style="max-height:none">${BILL_PRESETS.map((p, i) => `<button type="button" class="chip" data-act="bill-form" data-preset="${i}">${p[1]} ${esc(p[0])}</button>`).join('')}</div>
      <p class="tiny muted" style="margin:0">Tip: add a bank statement and the app will spot your regular payments for you.</p></div>`;
  }
  const bd = billBreakdown();
  if (bd.length > 1) {
    const top = Math.max(...bd.map(x => x.pm));
    out += `<div class="card"><h2>Where your bills go</h2><p class="tiny muted" style="margin-top:-6px">Per month, averaged over the year. Tap a bill below to change its type.</p>${bd.map(x => `
      <div class="cat-row"><div class="row"><span class="emoji">${x.emoji}</span><div class="grow"><div class="row between"><span>${esc(x.label)}</span><span class="num">${money(x.pm)}</span></div>
      <div class="bar"><span style="width:${Math.max(2, Math.round(x.pm / top * 100))}%"></span></div><div class="tiny muted">${x.bills.map(b => `${esc(b.name)}${sharedAcc(b.accountId) ? ' (joint)' : ''}`).join(' · ')}</div></div></div></div>`).join('')}</div>`;
  }
  const found = detectRecurring().length + detectIncome().length + detectTransfers().length;
  if (found) out += `<div class="banner warn tap" data-act="found">🔎 Found <b>${found}</b> regular payment${found > 1 ? 's' : ''} in your statements. <span class="link">Review</span></div>`;
  if (up.length) {
    const shownUp = ui.allUp ? up : up.slice(0, 5);
    out += `<div class="card"><h2>Next 30 days</h2><ul class="list">${shownUp.map(u => `<li data-act="bill-form" data-id="${u.b.id}"><span class="emoji">${esc(u.b.emoji || '🧾')}</span><div class="grow"><div class="title">${esc(u.b.name)}</div><div class="muted tiny">${fmtDay(u.date)} · ${u.paid ? '<span class="good">✓ paid</span>' : dueText(u.date)}${u.b.accountId ? ` · ${esc(accountName(u.b.accountId))}` : ''}</div></div><span class="num ${u.paid ? 'muted' : ''}">${money(u.b.amount)}</span></li>`).join('')}</ul>${up.length > 5 ? `<button class="link small" data-act="all-up">${ui.allUp ? 'Show fewer' : `Show all ${up.length}`}</button>` : ''}</div>`;
  }
  if (bills.length) {
    const groups = {};
    for (const b of bills) (groups[b.accountId || ''] = groups[b.accountId || ''] || []).push(b);
    out += Object.entries(groups).map(([accId, list]) => `<div class="card"><div class="card-head"><h2>${accId ? esc(accountName(accId)) : 'Which account pays these?'}</h2><span class="muted small">${money(sum(list, perMonth), true)}/mo</span></div>${accId ? '' : '<p class="tiny muted" style="margin:-4px 0 6px">Tap a bill and choose “Paid from” so the right account’s forecast includes it.</p>'}<ul class="list">${list.sort((a, b) => perMonth(b) - perMonth(a)).map(b => {
      const nd = nextDue(b);
      return `<li data-act="bill-form" data-id="${b.id}"><span class="emoji">${esc(b.emoji || '🧾')}</span><div class="grow"><div class="title">${esc(b.name)}</div><div class="muted tiny">${b.toAccount ? `→ ${esc(accountName(b.toAccount))} · ` : ''}${monthsOnly(b) ? payMonthsText(b.months) : FREQ[b.freq].label}${nd ? ` · next ${fmtDay(nd)}` : ''}${b.renewal ? ` · ${b.emoji === '⚡' ? 'fixed until' : 'renews'} ${fmtDay(b.renewal)}` : ''}${b.info && b.info.owed && b.info.balance ? ` · <span class="bad">${money(b.info.balance, true)} owed</span>` : ''}${priceRise(b) ? ` · <span class="bad">↑ was ${money(priceRise(b).from)}</span>` : ''}</div></div><div class="right"><div class="num">${money(b.amount)}</div>${b.freq !== 'monthly' || monthsOnly(b) ? `<div class="muted tiny">${money(perMonth(b))}/mo avg</div>` : ''}</div></li>`;
    }).join('')}</ul></div>`).join('');
  }
  out += `<div class="btn-row"><label class="btn" for="billFile">📄 Upload a bill (PDF or photo)</label><button class="btn" data-act="bill-form">＋ Add by hand</button></div>
    <input type="file" id="billFile" accept=".pdf,application/pdf,image/*" multiple hidden>`;
  return out;
}
function billForm(id, preset, sug) {
  let b = id ? state.bills.find(x => x.id === id) : { name: '', emoji: '🧾', amount: '', freq: 'monthly', start: '', accountId: defaultAccountId(), catId: 'bills', match: '', renewal: '' };
  if (preset != null) { const p = BILL_PRESETS[preset]; b = { ...b, name: p[0], emoji: p[1], freq: p[2], catId: /mortgage/i.test(p[0]) ? 'housing' : 'bills' }; }
  if (sug) b = { ...b, ...sug, match: sug.match || sug.key, emoji: billEmoji(sug.name, sug.catId) };
  const yearly = ['yearly', 'quarterly'].includes(b.freq) || /insurance|breakdown/i.test(b.name);
  openSheet(`<h2>${id ? 'Edit' : 'Add'} bill</h2>
    ${!id && preset == null && !sug ? `<div class="chips" style="max-height:130px">${BILL_PRESETS.map((p, i) => `<button type="button" class="chip" data-act="bill-preset" data-i="${i}">${p[1]} ${esc(p[0])}</button>`).join('')}</div>` : ''}
    <div class="field-row" style="grid-template-columns:70px 1fr"><label class="field"><span>Emoji</span><input type="text" id="bEmoji" value="${esc(b.emoji || '🧾')}" maxlength="4" style="text-align:center"></label><label class="field"><span>Name</span><input type="text" id="bName" value="${esc(b.name)}" placeholder="e.g. Water"></label></div>
    <div class="field-row"><label class="field"><span>Amount (£)</span><input type="text" inputmode="decimal" id="bAmt" value="${b.amount ? Number(b.amount).toFixed(2) : ''}"></label><label class="field"><span>How often</span><select id="bFreq">${freqOptions(b.freq)}</select></label></div>
    ${monthsBox(b.months, monthsOnly(b))}
    <div class="field-row"><label class="field"><span>Next due date</span><input type="date" id="bStart" value="${b.start ? (nextDue(b) || b.start) : ''}"></label><label class="field"><span>Paid from</span><select id="bAcc">${accountOptions(b.accountId, { cards: true, none: '— not set —' })}</select></label></div>
    <div class="field-row"><label class="field"><span>Category</span><select id="bCat">${state.categories.filter(c => c.kind === 'spend').map(c => `<option value="${c.id}" ${c.id === b.catId ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Renewal / contract end ${yearly ? '' : '(optional)'}</span><input type="date" id="bRenew" value="${b.renewal || ''}"></label></div>
    <label class="field"><span>Type (for the breakdown)</span><select id="bType">${BILL_TYPES.map(t => `<option value="${t[0]}" ${(id ? billType(b) : b.type || 'other') === t[0] ? 'selected' : ''}>${t[1]} ${t[2]}</option>`).join('')}</select></label>
    <label class="field"><span>Shows on statements as (optional)</span><input type="text" id="bMatch" value="${esc(b.match || '')}" placeholder="e.g. UNITED UTILITIES" autocapitalize="characters"></label>
    <p class="tiny muted" style="margin-top:-6px">Lets the app tick the bill off as paid when it appears in an imported statement.</p>
    ${b.info ? `<p class="small muted">From your bill of ${fmtDay(b.info.billDate)}${b.info.total ? `: ${money(b.info.total)}` : ''}${b.info.annual ? ` · estimated ${money(b.info.annual, true)} a year` : ''}${b.info.balance != null ? ` · balance ${money(b.info.balance)} ${b.info.owed ? 'owed' : b.info.owed === false ? 'in credit' : ''}` : ''}</p>` : ''}
    ${id ? billHistoryHTML(b) : ''}
    <button class="btn primary block" data-act="save-bill" data-id="${id || ''}">Save</button>
    ${id && !b.toAccount ? `<button class="btn block" data-act="bill-to-debt" data-id="${id}">${b.catId === 'debtpay' || /loan|finance|credit|card/i.test(b.name) ? 'This is a loan or card: track it as a debt' : 'Track this as a debt instead'}</button>` : ''}
    ${id ? `<button class="btn danger block" data-act="del-bill" data-id="${id}">Delete bill</button>` : ''}`);
}
function billHistoryHTML(b) {
  const h = billHistory(b), r = priceRise(b); if (!h.length) return '';
  const last = h[h.length - 1];
  return `${r ? `<div class="banner warn small">📈 <b>Up ${money(r.diff)} (+${r.pct}%)</b>: ${money(r.to)} on ${fmtDay(r.date)}, you usually paid ${money(r.from)}.<br>💡 ${SHOP_TIP[billType(b)]}
      <div class="btn-row" style="margin-top:8px">${Math.abs(last.amount - b.amount) > 0.004 ? `<button class="btn small primary" data-act="bill-use-latest" data-id="${b.id}">Expect ${money(last.amount)} from now on</button>` : ''}<button class="btn small" data-act="rise-ok" data-id="${b.id}" data-k="${riseKey(b, r)}">Got it</button></div></div>`
    : Math.abs(last.amount - b.amount) > 0.004 && last.date >= addDaysISO(todayISO(), -75) ? `<p class="small">The last payment was ${money(last.amount)} (${fmtDay(last.date)}). <button class="link small" data-act="bill-use-latest" data-id="${b.id}">Use that amount</button></p>` : ''}
    <h3>Payments seen</h3><table class="data">${h.slice(-12).reverse().map((t, i, a) => { const prev = a[i + 1]; const ch = prev ? r2(t.amount - prev.amount) : 0; return `<tr><td>${fmtDay(t.date)}</td><td class="muted tiny">${esc(accountName(t.account))}</td><td class="n">${money(t.amount)}${Math.abs(ch) >= 0.01 ? ` <span class="tiny ${ch > 0 ? 'bad' : 'good'}">${ch > 0 ? '↑' : '↓'}${money(Math.abs(ch))}</span>` : ''}</td></tr>`; }).join('')}</table>`;
}
function saveBill(id) {
  const name = $('#bName').value.trim(), amount = r2(parseMoney($('#bAmt').value)), start = $('#bStart').value;
  if (!name) return toast('Give it a name');
  if (!(amount > 0)) return toast('Enter the amount');
  if (!start) return toast('Enter the next due date');
  const fields = { name, emoji: $('#bEmoji').value.trim() || '🧾', amount, freq: $('#bFreq').value, start, accountId: $('#bAcc').value, catId: $('#bCat').value, renewal: $('#bRenew').value, match: $('#bMatch').value.trim().toUpperCase(), months: monthsFromBox(), type: $('#bType').value };
  const b = id && state.bills.find(x => x.id === id);
  if (b && b.start && fields.freq === b.freq && occurrences(b, fields.start, fields.start).includes(fields.start)) fields.start = b.start;
  if (b) Object.assign(b, fields); else state.bills.push({ id: uid(), ...fields });
  save(); closeSheet(); render(); toast('Saved');
}

/* ---------- backup ---------- */
async function exportData() {
  const content = cryptoKey ? JSON.stringify(await encryptText(JSON.stringify(state), cryptoKey, encSalt)) : JSON.stringify(state, null, 1);
  if (NATIVE) {
    FT_native.saveFile(`finance-tracker-backup-${todayISO()}.json`, 'application/json', content);
    // the newer Android app says when the file was really saved; the first one couldn't
    if (nativeVersion() < 2) { state.settings.lastBackup = todayISO(); save(); render(); }
    return;
  }
  const blob = new Blob([content], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `finance-tracker-backup-${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  state.settings.lastBackup = todayISO(); save(); render(); toast(cryptoKey ? 'Encrypted backup saved to Downloads (needs your passcode to restore)' : 'Backup saved to Downloads');
}
async function restoreData(file, mode = 'replace') {
  try {
    const s = JSON.parse(await file.text());
    ui.restoreMode = mode;
    if (s && s.ct && s.salt) {
      ui.restoreBlob = s;
      openSheet(`<h2>Encrypted backup</h2><p class="small muted" style="margin-top:0">Enter the passcode that was set when this backup was made.</p>
        <label class="field"><span>Passcode</span><input type="password" inputmode="numeric" id="rsPass"></label>
        <button class="btn primary block" data-act="restore-pass-save">Restore</button>`);
      return;
    }
    if (mode === 'merge') mergeBackupSheet(s); else applyRestore(s);
  } catch (e) { toast('That isn’t a Finance Tracker backup file'); }
}
// adding from a backup: what's new, and what's already on this phone
const normName = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function backupNewItems(b) {
  const accByName = n => state.accounts.find(a => normName(a.name) === normName(n));
  const debtKey = d => { const l4 = debtLast4(d); return l4 ? `${lenderWord(d)}#${l4}` : ''; };
  const items = [];
  for (const a of b.accounts || []) if (!accByName(a.name)) items.push({ kind: 'account', label: a.name, src: a });
  for (const d of b.debts || []) {
    if (!(d.balance > 0)) continue;
    const k = debtKey(d);
    if (!state.debts.some(x => normName(x.name) === normName(d.name) || (k && debtKey(x) === k) || normName(splitBase(x)) === normName(splitBase(d)))) items.push({ kind: 'debt', label: `${d.name} · ${money(d.balance, true)}`, src: d });
  }
  for (const x of b.bills || []) if (!state.debts.some(d => normName(d.name) === normName(x.name)) && !state.bills.some(y => normName(y.name) === normName(x.name) || (x.match && y.match && normName(y.match) === normName(x.match) && Math.abs((y.amount || 0) - (x.amount || 0)) < 1))) items.push({ kind: 'bill', label: `${x.name} · ${money(x.amount, true)}`, src: x });
  for (const x of b.incomes || []) if (!state.incomes.some(y => normName(y.name) === normName(x.name) || (x.match && normName(y.match) === normName(x.match)))) items.push({ kind: 'income', label: `${x.name} · ${money(x.amount, true)}`, src: x });
  return items;
}
function mergeBackupSheet(raw) {
  if (!raw || !raw.version) return toast('That isn’t a Finance Tracker backup file');
  const b = migrate(JSON.parse(JSON.stringify(raw))), items = backupNewItems(b);
  const total = (b.accounts || []).length + (b.debts || []).filter(d => d.balance > 0).length + (b.bills || []).length + (b.incomes || []).length;
  ui.mergeBackup = { b, items };
  if (!items.length) return openSheet(`<h2>Nothing new to add</h2><p class="small muted" style="margin-top:0">Everything in that backup is already on this phone.</p><button class="btn block" data-act="close-sheet">OK</button>`);
  const KIND = { account: '🏦 Accounts', debt: '💳 Debts', bill: '🧾 Bills', income: '💰 Income' };
  openSheet(`<h2>Add from a backup</h2><p class="small muted" style="margin-top:0">${items.length} new item${items.length > 1 ? 's' : ''} found.${total > items.length ? ` ${total - items.length} already on this phone will be skipped.` : ''} Nothing already here is changed or removed.</p>
    ${Object.keys(KIND).filter(k => items.some(x => x.kind === k)).map(k => `<h3>${KIND[k]}</h3>${items.map((x, i) => x.kind === k ? `<label class="check"><input type="checkbox" class="mbItem" data-i="${i}" checked><span>${esc(x.label)}</span></label>` : '').join('')}`).join('')}
    <button class="btn primary block" data-act="merge-backup-go">Add these</button>`);
}
function applyMergeBackup() {
  const { b, items } = ui.mergeBackup || {};
  if (!b) return;
  const pick = $$('.mbItem').filter(x => x.checked).map(x => items[+x.dataset.i]);
  const idMap = {}, taken = new Set([...state.accounts, ...state.debts].map(x => x.id));
  const newId = (old, prefix = '') => { const id = taken.has(old) ? prefix + uid() : old; taken.add(id); idMap[old] = id; return id; };
  // accounts in the backup that are already here (same name) map onto the ones on this phone
  for (const a of b.accounts || []) { const here = state.accounts.find(x => normName(x.name) === normName(a.name)); if (here) idMap[a.id] = here.id; }
  let n = 0;
  for (const x of pick.filter(x => x.kind === 'account')) { const a = { ...x.src, id: newId(x.src.id, 'a'), ids: [] }; delete a.anchor; state.accounts.push(a); n++; }
  const addedDebts = [];
  for (const x of pick.filter(x => x.kind === 'debt')) { const d = JSON.parse(JSON.stringify(x.src)); d.id = newId(d.id); d.ids = []; state.debts.push(d); addedDebts.push(d); n++; }
  const known = v => [...state.accounts, ...state.debts].some(x => x.id === v);
  const ref = v => !v ? v : idMap[v] || (known(v) ? v : state.accounts[0].id);
  for (const d of addedDebts) if (d.accountId) d.accountId = ref(d.accountId);
  for (const x of pick.filter(x => x.kind === 'bill')) { const c = { ...x.src, id: uid(), accountId: ref(x.src.accountId) }; if (c.toAccount) c.toAccount = ref(c.toAccount); state.bills.push(c); n++; }
  for (const x of pick.filter(x => x.kind === 'income')) {
    const c = JSON.parse(JSON.stringify(x.src));
    c.id = uid(); c.accountId = ref(c.accountId);
    c.alloc = (c.alloc || []).filter(a => !a.to || idMap[a.to] || known(a.to)).map(a => a.to ? { ...a, to: ref(a.to) } : a);
    if (c.catId && c.catId.startsWith('inc_')) {
      const bc = (b.categories || []).find(k => k.id === x.src.catId);
      c.catId = 'inc_' + c.id;
      state.categories.push({ ...(bc || { name: c.name, emoji: c.emoji || '💰', kind: 'income' }), id: c.catId, budget: 0 });
    }
    state.incomes.push(c); n++;
  }
  ui.mergeBackup = null; save(); closeSheet(); render(); toast(`Added ${n} item${n === 1 ? '' : 's'} ✓`);
}
function applyRestore(s) {
  if (!s || !s.version || !Array.isArray(s.txns)) return toast('That isn’t a Finance Tracker backup file');
  if (!confirm(`Replace everything on this phone with the backup (${s.txns.length} transactions, ${(s.debts || []).length} debts)?`)) return;
  state = migrate(s); resortOther(); save(); setTab('home'); toast('Backup restored');
}

/* ---------- events ---------- */
const actions = {
  tab: el => setTab(el.dataset.tab),
  back: goBack,
  add: () => quickAdd(),
  'qa-key': el => qaKey(el.dataset.k),
  'qa-dir': el => { const s = ui.sheet; s.dirTouched = true; s.isIn = el.dataset.in === '1'; s.billId = s.debtId = null; if ($('#qaMatch')) $('#qaMatch').innerHTML = ''; s.catId = s.isIn ? 'income' : (state.settings.lastCat || 'groceries'); s.note = ''; $$('.seg button', $('#sheet')).forEach(b => b.classList.toggle('on', b === el)); qaRefresh(true); },
  'qa-place': el => { const s = ui.sheet, same = s.note === el.dataset.name; s.billId = s.debtId = null; if ($('#qaMatch')) $('#qaMatch').innerHTML = ''; s.note = same ? '' : el.dataset.name; if (!same) s.catId = el.dataset.cat; if ($('#tNote')) $('#tNote').value = ''; qaRefresh(true); },
  'qa-cat': el => { ui.sheet.catId = el.dataset.id; ui.sheet.userCat = true; $$('#qaCats .chip').forEach(c => c.classList.toggle('on', c === el)); qaRefresh(); },
  'qa-allcats': () => { ui.sheet.allCats = true; qaRefresh(true); },
  'qa-details': () => { $('#qaMore').classList.toggle('hidden'); },
  'qa-save': qaSave,
  'qa-skip': qaSkip,
  afford: affordCheck,
  'pays-save': savePays,
  inbox: () => inboxFlow(),
  'native-access': () => { try { FT_native.openAccess(); } catch (e) { toast('Open Settings → Notifications → Device & app notifications'); } },
  'copy-pay-link': async () => { const link = `${location.origin}${location.pathname}#pay=`; try { await navigator.clipboard.writeText(link); toast('Link copied ✓'); } catch (e) { prompt('Copy this link:', link); } },
  'safe-why': safeWhySheet,
  'why-low': el => whyLowSheet(el.dataset.id),
  'ask-typed': el => { const a = acct(el.dataset.id); if (!a || !a.anchor) return closeSheet();
    const an = a.anchor; $$('.askT', $('#sheet')).forEach(cb => { const x = an.ask[Number(cb.dataset.i)]; if (!x) return;
      // what you changed is kept, and what's left unexplained is worked out again with your answers
      (an.userAns = an.userAns || {})[x.k] = cb.checked;
      if (x.yes !== cb.checked) { if (an.left != null) an.left = r2(an.left + (x.kind === 'in' ? (cb.checked ? -x.amount : x.amount) : (cb.checked ? x.amount : -x.amount))); }
      x.yes = cb.checked; });
    for (const x of an.ask || []) {
      if (x.kind === 'in') { an.incs = (an.incs || []).filter(k => k !== x.k); if (x.yes) an.incs.push(x.k); }
      else { an.pending = (an.pending || []).filter(k => k !== x.k); an.paid = (an.paid || []).filter(q => q.key !== x.k); if (x.yes) an.paid.push({ key: x.k, amount: x.amount, date: x.date }); else an.pending.push(x.k); }
    }
    delete an.ask; finishTyped(a); save(); closeSheet(); render(); if ((ui.askTyped || []).length) setTimeout(askTypedSheet, 350); else toast('Thanks ✓'); },
  who: el => { const k = el.dataset.id, ts = state.txns.filter(t => t.askWho === k); if (!ts.length) return;
    const tt = lineTitle(ts[0].desc);
    openSheet(`<h2>Who is ${esc((tt ? tt[0] + tt.slice(1).toLowerCase() + ' ' : '') + (whoName(ts[0].desc) || k))}?</h2><p class="small">${ts.length} payment${ts.length === 1 ? '' : 's'} by transfer, for example ${esc(ts[0].desc)} (${money(Math.abs(ts[0].amount), true)} on ${fmtDay(ts[0].date)}).</p>
      <button class="btn primary block" data-act="who-me" data-id="${esc(k)}">It's me: my own account the app doesn't track</button><p class="small muted">Then it's money moving, not spending or income.</p>
      <button class="btn block" data-act="who-other" data-id="${esc(k)}">Someone else</button><p class="small muted">Then money to them is spending and money from them is income.</p>`); },
  'who-me': el => { const k = el.dataset.id, kn = rememberWho('own', k);
    const ownIds = new Set(state.accounts.map(a => a.id));
    for (const t of state.txns) if (t.askWho === k || (!t.askWho && t.source === 'import' && ownIds.has(t.account) && !t.userCat && ['other', 'income', 'housing', 'gifts'].includes(t.catId) && /\b(?:TO|FROM|FPO|FPI|SO|STO|TFR|TRF|TRANSFER)\b/i.test(t.desc || '') && !yourRule(t.desc) && ownNameHit(kn, t.desc))) {
      t.catId = 'transfer'; delete t.askWho; t.userCat = true;
    } save(); closeSheet(); render(); toast('Got it: counted as your own money moving'); },
  'who-other': el => { const k = el.dataset.id; rememberWho('other', k); for (const t of state.txns) if (t.askWho === k) delete t.askWho; save(); closeSheet(); render(); toast('Got it'); },
  'transfer-to': el => transferSheet(state.accounts.find(a => a.id !== el.dataset.id && ['current', 'savings'].includes(a.type))?.id || state.accounts.find(a => a.id !== el.dataset.id)?.id, el.dataset.id),
  found: foundSheet,
  'found-save': saveFound,
  'all-needs': () => { ui.allNeeds = !ui.allNeeds; rerenderKeepScroll(); },
  'all-up': () => { ui.allUp = !ui.allUp; rerenderKeepScroll(); },
  'all-cats': () => { ui.allCats = !ui.allCats; rerenderKeepScroll(); },
  'filter-clear': () => { ui.filterCat = ''; render(); },
  'filter-cat': el => { ui.filterCat = el.dataset.id; render(); const l = $('#txList'); if (l) l.scrollIntoView({ behavior: 'smooth' }); },
  'fix-other': () => sortOtherSheet(),
  'sort-other-save': () => saveSortOther(),
  'undo-import': el => { const m = state.imports.find(x => x.id === el.dataset.id); if (!m || !confirm(`Remove the ${m.n} transactions from ${m.file}? You can add the statement again afterwards.`)) return; const before = state.txns.length; unapplyBatch(m.id); state.txns = state.txns.filter(t => t.batch !== m.id); state.imports = state.imports.filter(x => x !== m); save(); render(); toast(`Removed ${before - state.txns.length} transactions`); },
  'close-sheet': () => closeSheet(),
  'edit-txn': el => txnSheet(el.dataset.id),
  'txn-dir': el => { ui.sheet.isIn = el.dataset.in === '1'; ui.sheet.catId = ui.sheet.isIn ? 'income' : (state.settings.lastCat || 'groceries'); $$('.seg button', $('#sheet')).forEach(b => b.classList.toggle('on', b === el)); $('#tChips').innerHTML = chipsHTML(); },
  'pick-cat': el => { ui.sheet.catId = el.dataset.id; $$('#tChips .chip').forEach(c => c.classList.toggle('on', c === el)); },
  'save-txn': saveTxn,
  'del-hand-pay': el => { const d = state.debts.find(x => x.id === el.dataset.id); const l = d && (d.log || []).find(x => x.id === el.dataset.log); if (!l || !confirm(`Remove the ${money(l.amount)} payment you recorded on ${fmtDay(l.date)}?`)) return;
    const t = l.txnId ? state.txns.find(x => x.id === l.txnId) : null;
    if (t) { handPayChange(t, null); state.txns = state.txns.filter(x => x !== t); }
    else handPayChange({ payLogId: l.id }, null);
    save(); closeSheet(); render(); setTimeout(() => debtDetail(d.id), 50); toast('Removed'); },
  'del-txn': () => { const gone = state.txns.find(t => t.id === ui.sheet.id);
    const payDebt = gone && gone.payLogId && state.debts.find(d => (d.log || []).some(l => l.id === gone.payLogId));
    if (!confirm(payDebt ? `Delete this transaction? It also takes the ${money(Math.abs(gone.amount))} payment off ${payDebt.name}.` : 'Delete this transaction?')) return;
    // a card payment this line took off what you owe goes back on
    if (gone && gone.key) for (const d of state.debts) { const l = (d.log || []).find(x => ((x.kind === 'payment' && x.auto) || x.kind === 'charge') && x.key === gone.key); if (l) {
      const ls = [...(d.log || []).filter(x => x !== l && ((x.kind === 'statement' && x.applied !== false) || x.kind === 'start')).map(x => x.date), d.balanceAsOf || ''].sort().pop() || '', covered = !!ls && l.date <= ls;
      if (!covered) setDebtBalance(d, r2((rawBal(d) + (l.kind === 'charge' ? -l.amount : l.amount)))); else bumpStmtPrev(d, l.date, l.kind === 'charge' ? -l.amount : l.amount); d.log = d.log.filter(x => x !== l);
      for (const g of d.log) if (g.kind === 'replaced' && g.replacedBy === gone.key) { g.kind = 'payment'; delete g.replacedBy; if (!(ls && g.date <= ls)) setDebtBalance(d, r2(rawBal(d) - g.amount)); else bumpStmtPrev(d, g.date, -g.amount); } } }
    if (gone && gone.payLogId) handPayChange(gone, null);
    state.txns = state.txns.filter(t => t.id !== ui.sheet.id); save(); closeSheet(); render(); toast('Deleted'); },
  period: el => { ui.offset = Math.min(0, ui.offset + Number(el.dataset.d)); render(); },
  'debt-form': el => debtForm(el.dataset.id),
  'save-debt': el => saveDebt(el.dataset.id),
  'del-debt': el => removeSheet(el.dataset.id),
  'rm-go': el => { const id = el.dataset.id, sel = $('#rmTo'), to = sel ? sel.value : '__del', name = placeName(id); if (sel && !to) return toast('Choose what happens to its transactions'); removePlace(id, to); save(); closeSheet(); render(); toast(to && to !== '__del' ? `Merged into ${placeName(to)} ✓` : `${name} deleted`); },
  'debt-detail': el => debtDetail(el.dataset.id),
  jump: el => { const t = document.getElementById(el.dataset.id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  'debt-pay': el => debtPaySheet(el.dataset.id),
  'save-pay': el => savePay(el.dataset.id),
  'debt-stmt': el => debtStmtSheet(el.dataset.id),
  'save-stmt': el => saveStmt(el.dataset.id),
  strategy: el => { state.settings.strategy = el.dataset.s; save(); render(); },
  'boost-apply': () => { const x = Number(($('#xtra') || {}).value || 0); if (!x) return; state.settings.planBudget = r2(planBudget() + x); save(); render(); toast(`Plan set to ${money(planBudget(), true)} a month ✓`); },
  'boost-try': el => { const r = $('#xtra'); if (!r) return; r.value = Math.min(Number(r.max), Number(el.dataset.v)); updateBoost(); r.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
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
  'bill-use-latest': el => { const b = state.bills.find(x => x.id === el.dataset.id), h = billHistory(b); b.amount = h[h.length - 1].amount; const r = priceRise(b); if (r) state.settings.dismissed = [...(state.settings.dismissed || []), riseKey(b, r)]; save(); billForm(b.id); render(); toast(`${b.name}: now expecting ${money(b.amount)}`); },
  'rise-ok': el => { state.settings.dismissed = [...(state.settings.dismissed || []), el.dataset.k]; save(); closeSheet(); render(); },
  'set-plan-budget': el => { state.settings.planBudget = Number(el.dataset.v); save(); render(); toast(`Plan set to ${money(Number(el.dataset.v), true)} a month`); },
  'setup-skip': el => { state.settings.setupSkip = { ...(state.settings.setupSkip || {}), [el.dataset.k]: true }; save(); render(); },
  'setup-show': () => { state.settings.setupHidden = false; save(); setTab('home'); },
  'setup-hide': () => { state.settings.setupHidden = true; save(); render(); toast('Hidden. Everything is still in Plan and Money.'); },
  'setup-found': () => { if (detectRecurring().length + detectIncome().length + detectTransfers().length) foundSheet(); else { setTab('plan'); toast('Nothing new found in your statements. Add bills and income here.'); } },
  'setup-balances': balancesSheet,
  missed: el => missedSheet(el.dataset.id),
  'setup-open': () => { ui.setupOpen = true; render(); },
  'make-sinking': makeSinking,
  cross: () => crossSheet(),
  doubles: () => doublesSheet(),
  'add-missing-debt': el => { const m = missingDebts().find(x => x.key === el.dataset.id); if (!m) return; debtForm(null, { name: m.name.replace(/^(direct debit|standing order|payment to)\s+/i, ''), type: /LOAN/i.test(m.name) ? 'Loan' : 'Credit card', payment: m.amount, payDay: m.day, accountId: m.account, match: m.key }); },
  'doubles-fix': () => { const ids = new Set(doubleImports().map(x => x.t.id)); state.txns = state.txns.filter(t => !ids.has(t.id)); for (const m of state.imports) m.n = state.txns.filter(t => t.batch === m.id).length; save(); closeSheet(); render(); toast(`Removed ${ids.size} doubles ✓`); },
  'move-import': el => moveImportSheet(el.dataset.id),
  'move-import-go': el => moveImport(el.dataset.id, $('#mvAcc').value),
  'big-spend': () => bigSpendSheet(),
  'big-save': () => { let n = 0; for (const el of $$('.bigCat')) { const t = state.txns.find(x => x.id === el.dataset.id); if (t && t.catId !== el.value) { t.catId = el.value; n++; } } save(); closeSheet(); render(); toast(n ? `Updated ${n} ✓` : 'No changes'); },
  'cross-fix': () => { const ids = new Set(crossDoubles().map(x => x.t.id)); state.txns = state.txns.filter(t => !ids.has(t.id)); save(); closeSheet(); render(); toast(`Tidied ${ids.size} ✓`); },
  payday: () => paydaySheet(),
  'pd-check': el => paydayCheck(el.dataset.k),
  'pd-done': () => { paydayRec().done = true; save(); closeSheet(); render(); toast('Payday sorted ✓'); },
  review: () => reviewSheet(),
  'review-done': () => { state.settings.reviewSeen = periodFor(-1).start; save(); closeSheet(); render(); },
  'review-to-debt': el => { state.settings.reviewSeen = periodFor(-1).start; save(); paydaySheet(+el.dataset.a); },
  'month-payday': el => { state.settings.payMonth = true; state.settings.monthStartDay = Math.min(28, +el.dataset.d || 1); state.settings.askedMonthStart = true; save(); closeSheet(); render(); toast('Your month now starts on payday ✓'); },
  'ask-paymonth': () => askPayMonth(),
  'month-keep': () => { state.settings.askedMonthStart = true; state.settings.payMonth = false; save(); closeSheet(); render(); },
  'missed-yes': el => settleMissed(el.dataset.id, true),
  'missed-no': el => settleMissed(el.dataset.id, false),
  'save-balances': () => { $$('[data-bal]', $('#sheet')).forEach(inp => { const a = acct(inp.dataset.bal), raw = inp.value.trim(), v = r2(parseMoney(raw)); if (!a || !raw || !isFinite(v)) return; if (!a.anchor || Math.abs(v - balanceOf(a)) > 0.004) setTyped(a, v); a.checked = todayISO(); }); state.settings.balChecked = true; save(); closeSheet(); render(); if ((ui.askTyped || []).length) setTimeout(askTypedSheet, 350); else toast('Balances saved ✓'); },
  'setup-paper': () => { setTab('plan'); const f = $('#billFile'); if (f) f.click(); },
  'imp-assign': assignImportAccount,
  'imp-skip': () => { dropPendingNew(); ui.imp.results.push({ name: ui.imp.fileName, n: 0, skipped: true }); nextImportFile(); },
  'imp-to-assign': () => { ui.imp.step = 'assign'; ui.imp.guess = ui.imp.account; render(); window.scrollTo(0, 0); },
  'imp-review': () => { ui.imp.rows = importRows(); ui.imp.step = 'review'; render(); window.scrollTo(0, 0); },
  'imp-back': () => { ui.imp.step = 'map'; render(); },
  'imp-commit': commitImport,
  'acc-detail': el => accountDetail(el.dataset.id),
  scope: el => { ui.scope = el.dataset.s; ui.filterAcc = ''; ui.filterCat = ''; render(); },
  pot: el => potSheet(el.dataset.id),
  'pot-form': el => potForm(el.dataset.id, el.dataset.acc),
  'save-pot': el => savePot(el.dataset.id),
  'del-pot': el => { const p = state.pots.find(x => x.id === el.dataset.id); if (!confirm(`Delete ${p.name}? The money stays in the account; it just isn't set aside any more.`)) return; state.pots = state.pots.filter(x => x !== p); state.txns.forEach(t => { if (t.pot === p.id) delete t.pot; }); save(); closeSheet(); render(); },
  'pot-entry': el => potEntrySheet(el.dataset.id, +el.dataset.dir),
  'save-pot-entry': el => { const p = state.pots.find(x => x.id === el.dataset.id), v = r2(parseMoney($('#peAmt').value)); if (!(v > 0)) return toast('Enter an amount'); (p.entries = p.entries || []).push({ date: $('#peDate').value || todayISO(), amount: v * +el.dataset.dir, note: $('#peNote').value.trim() }); save(); render(); potSheet(p.id); },
  'acc-form': el => accountForm(el.dataset.id),
  'save-acc': el => saveAccount(el.dataset.id),
  'del-acc': el => removeSheet(el.dataset.id),
  'acc-balance': el => balanceSheet(el.dataset.id),
  'save-balance': el => { const v = r2(parseMoney($('#bBal').value)); if (!isFinite(v)) return toast('Enter the balance'); const a = acct(el.dataset.id); const diff = r2(v - balanceOf(a)); setTyped(a, v); a.checked = todayISO(); state.settings.balChecked = true; save(); closeSheet(); render(); if ((ui.askTyped || []).length) return void setTimeout(askTypedSheet, 350); toast(Math.abs(diff) > 0.004 ? `Balance updated (${diff > 0 ? '+' : ''}${money(diff)})` : 'Balance confirmed ✓'); },
  transfer: el => transferSheet(el.dataset.id),
  'save-transfer': () => { const amt = r2(parseMoney($('#mAmt').value)), from = $('#mFrom').value, to = $('#mTo').value; if (!(amt > 0)) return toast('Enter an amount'); if (from === to) return toast('Pick two different accounts'); addTransfer(from, to, amt, $('#mDate').value || todayISO(), $('#mNote').value.trim() || 'Moved money'); save(); closeSheet(); render(); toast(`Moved ${money(amt)} to ${accountName(to)}`); },
  'inc-form': el => incomeForm(el.dataset.id),
  'inc-preset': el => { const p = INCOME_PRESETS[+el.dataset.i]; $('#iName').value = p[0]; $('#iEmoji').value = p[1]; $('#iFreq').value = p[2]; $('#iMatch').value = p[3]; $$('.chips .chip', $('#sheet')).forEach(c => c.classList.toggle('on', c === el)); $('#iAmt').focus(); },
  'save-inc': el => saveIncome(el.dataset.id),
  'del-inc': el => { const inc = state.incomes.find(x => x.id === el.dataset.id); if (!confirm(`Delete ${inc.name}? Past payments stay, filed under Income.`)) return; state.txns.forEach(t => { if (t.catId === inc.catId) t.catId = 'income'; }); state.rules = state.rules.filter(r => r.catId !== inc.catId); state.categories = state.categories.filter(c => c.id !== inc.catId); state.incomes = state.incomes.filter(x => x !== inc); save(); closeSheet(); render(); },
  alloc: el => allocSheet(el.dataset.id),
  'save-alloc': el => { const t = state.txns.find(x => x.id === el.dataset.id), inc = state.incomes.find(i => i.catId === t.catId), from = acct(t.account) ? t.account : inc.accountId, date = $('#alDate').value || todayISO(); let n = 0; $$('[id^=alA]', $('#sheet')).forEach(inp => { const v = r2(parseMoney(inp.value)); if (v > 0) { addTransfer(from, inp.dataset.to, v, date, `${inc.name} → ${accountName(inp.dataset.to)}`); n += v; } }); t.allocated = true; save(); closeSheet(); render(); toast(`${money(n)} recorded as moved ✓`); },
  'skip-alloc': el => { const t = state.txns.find(x => x.id === el.dataset.id); t.allocated = true; save(); closeSheet(); render(); },
  'bill-pdf-save': saveBillPdf,
  'bill-pdf-skip': () => nextBillSheet(),
  'bill-form': el => billForm(el.dataset.id, el.dataset.preset != null ? +el.dataset.preset : null),
  'save-bill': el => saveBill(el.dataset.id),
  'bill-preset': el => { const p = BILL_PRESETS[+el.dataset.i]; $('#bName').value = p[0]; $('#bEmoji').value = p[1]; $('#bFreq').value = p[2]; $('#bCat').value = /mortgage/i.test(p[0]) ? 'housing' : 'bills'; $$('.chips .chip', $('#sheet')).forEach(c => c.classList.toggle('on', c === el)); $('#bAmt').focus(); },
  'del-bill': el => { if (!confirm('Delete this bill?')) return; state.bills = state.bills.filter(b => b.id !== el.dataset.id); save(); closeSheet(); render(); },
  'sug-add': el => billForm(null, null, detectRecurring()[+el.dataset.i]),
  'sug-dismiss': el => { state.settings.dismissed = [...(state.settings.dismissed || []), el.dataset.key]; save(); rerenderKeepScroll(); },
  export: exportData,
  restore: () => pickBackup('replace'),
  'merge-backup': () => pickBackup('merge'),
  'merge-backup-go': () => applyMergeBackup(),
  'close-sheet': () => closeSheet(),
  'merge-split': el => {
    const ids = String(el.dataset.id || '').split(',').filter(Boolean), ds = ids.map(i => state.debts.find(d => d.id === i)).filter(Boolean);
    if (ds.length < 2 || !confirm(`Merge ${ds.map(d => d.name).join(', ')} into one card, ${splitBase(ds[0])}, with ${ds.length} balances?`)) return;
    const t = mergeDebts(ids); state.settings.planBudget = null; save();
    if (ui.imp && ui.imp.step === 'assign') ui.imp.guess = t.id;
    render(); toast(`${t.name}: ${(t.parts || []).length} balances on one card ✓`);
  },
  'part-add': () => { $('#dParts').insertAdjacentHTML('beforeend', partRow()); $('#dPromoBox').hidden = true; const r = $$('#dParts .part-row').pop(); $('.pBal', r).focus(); },
  'part-del': el => { el.closest('.part-row').outerHTML = ''; if (!$$('#dParts .part-row').length) $('#dPromoBox').hidden = false; },
  'bill-to-debt': el => {
    const b = state.bills.find(x => x.id === el.dataset.id); if (!b) return;
    const day = b.start ? Number(b.start.slice(8, 10)) : null, loan = !/card/i.test(b.name);
    debtForm(null, { billId: b.id, name: b.name, type: loan ? 'Loan' : 'Credit card', minPayment: loan ? null : b.amount, payment: loan ? b.amount : null, accountId: b.accountId, payDay: day });
    toast('Add the balance and interest rate, then Save');
  },
  install: async () => { if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; render(); } },
  reset: () => { if (confirm('Erase ALL data on this phone? This cannot be undone.') && confirm('Really erase everything? Have you saved a backup?')) { state = defaultState(); save(); setTab('home'); } },
  'add-rule': () => { const m = $('#ruleText').value.trim().toUpperCase(); if (!m) return toast('Type some text to match'); state.rules.unshift({ id: uid(), match: m, catId: $('#ruleCat').value }); save(); render(); toast('Rule added'); },
  'del-rule': el => { state.rules = state.rules.filter(r => r.id !== el.dataset.id); save(); render(); },
  'reapply-rules': () => { let n = 0; for (const t of state.txns) if (t.catId === 'other' && t.desc) { const c = categorise(t.desc, t.amount < 0, isDebtId(t.account), t.amount); if (c !== 'other') { t.catId = c; n++; } } save(); toast(`${n} re-sorted`); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
});
const changes = {
  'filter-cat': el => { ui.filterCat = el.value; render(); },
  'qa-field': el => qaRefresh(!!el && el.id === 'tAcc'),
  'filter-acc': el => { ui.filterAcc = el.value; render(); },
  'plan-budget': el => { const v = parseMoney(el.value); state.settings.planBudget = v >= 0 ? r2(v) : null; save(); render(); },
  income: el => { state.settings.income = r2(parseMoney(el.value)) || 0; save(); $('#budgetSummary').innerHTML = budgetSummary(); },
  'cat-budget': el => { const v = r2(parseMoney(el.value)) || 0; cat(el.dataset.id).budget = v; el.value = v ? v.toFixed(2) : ''; save(); $('#budgetSummary').innerHTML = budgetSummary(); },
  'start-day': el => { if (el.value === 'pay') { state.settings.payMonth = true; } else { state.settings.payMonth = false; state.settings.monthStartDay = Number(el.value); } save(); render(); },
  'imp-acc-sel': el => { $('#newAccFields').classList.toggle('hidden', el.value !== 'new-account'); $('#newCardFields').classList.toggle('hidden', el.value !== 'new-card'); },
  'imp-map': el => { ui.imp.map[el.dataset.k] = Number(el.value); ui.imp.autoMapped = false; render(); },
  'imp-replace': el => { ui.imp.replacePrev = el.checked; if (ui.imp.step === 'review') ui.imp.rows = importRows(); render(); },
  'imp-sign': el => { ui.imp.outPositive = el.value === '1'; render(); },
  'imp-inc': el => { ui.imp.rows[+el.dataset.i].include = el.checked; rerenderKeepScroll(); },
  'imp-cat': el => {
    const rows = ui.imp.rows, r = rows[+el.dataset.i], from = r.catId, to = el.value, mk = merchantKey(r.desc);
    let n = 0;
    for (const x of rows) if (x === r || (mk && merchantKey(x.desc) === mk && x.catId === from)) { x.catId = to; x.userCat = true; n++; }
    if (mk) { state.rules = state.rules.filter(x => x.match !== mk); state.rules.unshift({ id: uid(), match: mk, catId: to }); save(); }
    rerenderKeepScroll();
    toast(mk ? `“${mk}” → ${cat(to).name}${n > 1 ? ` (${n} rows)` : ''}` : 'Updated');
  },
};
document.addEventListener('change', e => {
  if (['iDay', 'iShift', 'iFreq'].includes(e.target.id) && $('#iDay')) {
    const tmp = { freq: $('#iFreq').value, day: Number($('#iDay').value), workday: $('#iShift').value, start: `${todayISO().slice(0, 8)}01` };
    tmp.start = `${todayISO().slice(0, 8)}${String(Math.min(tmp.day, new Date(+todayISO().slice(0, 4), +todayISO().slice(5, 7), 0).getDate())).padStart(2, '0')}`;
    $('#iDayRow').hidden = !monthly(tmp); $('#iStartRow').hidden = monthly(tmp);
    $('#iNextPay').innerHTML = monthly(tmp) ? `Next: <b>${fmtDayOr(incomeDates(tmp, todayISO(), addDaysISO(todayISO(), 400))[0])}</b>, then ${incomeDates(tmp, todayISO(), addDaysISO(todayISO(), 400)).slice(1, 4).map(fmtDay).join(', ')}` : '';
  }
  const el = e.target;
  if (el.id === 'impFile' && el.files.length) return handleImportFiles([...el.files]);
  if (el.id === 'qaShot' && el.files[0]) { const f = el.files[0]; el.value = ''; closeSheet(); return handleBillFiles([f]); }
  if (el.id === 'restoreFile' && el.files[0]) { const f = el.files[0]; el.value = ''; return restoreData(f, ui.restorePick || 'replace'); }
  if (el.id === 'billFile' && el.files.length) { const f = [...el.files]; el.value = ''; return handleBillFiles(f); }
  if (el.id === 'tAcc' && $('#tPotWrap')) $('#tPotWrap').innerHTML = potPicker(el.value);
  const fn = changes[el.dataset.change]; if (fn) fn(el);
});
let searchTimer;
document.addEventListener('change', e => { if (e.target.id === 'tAcc' && ui.sheet && ui.sheet.quick) ui.sheet.userAcc = true; }, true);
document.addEventListener('input', e => {
  if ((e.target.id === 'pdAmt' || e.target.id === 'pdDebt') && $('#pdImpact')) { const a = r2(parseMoney($('#pdAmt').value)); $('#pdImpact').innerHTML = debtInstead(a); const rec = paydayRec(); if (!(rec.extra && rec.extra.paid)) { rec.extra = { amount: a, debtId: $('#pdDebt').value, paid: false }; save(); } }
  if (e.target.id === 'aType' && $('#aShared') && !$('#aShared').dataset.touched) $('#aShared').checked = e.target.value === 'joint';
  if (e.target.id === 'qaType') { clearTimeout(ui.typeT); ui.typeT = setTimeout(qaTyped, 180); }
  if (e.target.id === 'xtra' || e.target.id === 'lump') updateBoost();
  if (e.target.id === 'clRate' || e.target.id === 'clYears') { const o = $('#clOut'); if (o) o.innerHTML = consolidationText(); }
  if (e.target.dataset.input === 'search') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { ui.search = e.target.value; render(); const s = $('[data-input=search]'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250);
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  if (ui.sheet && ui.sheet.quick && !$('#sheet').hidden && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) {
    if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); qaKey(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); qaKey('⌫'); } else if (e.key === 'Enter') { e.preventDefault(); qaSave(); }
  }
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
  await saveChain;
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(pin, salt);
  const blob = JSON.stringify({ ...(await encryptText(JSON.stringify(state), key, salt)), len: pin.length });
  const plain = localStorage.getItem(KEY), oldEnc = localStorage.getItem(ENC);
  try { localStorage.setItem(ENC, blob); }
  catch (e) {
    // nearly full: make room by removing the plain copy, and put it back if the encrypted one still won't fit
    try { localStorage.removeItem(KEY); localStorage.setItem(ENC, blob); }
    catch (e2) { if (oldEnc) localStorage.setItem(ENC, oldEnc); else localStorage.removeItem(ENC); if (plain) localStorage.setItem(KEY, plain); throw new Error('Not enough space to encrypt. Save a backup, then try again.'); }
  }
  if (localStorage.getItem(ENC) !== blob) { if (plain) localStorage.setItem(KEY, plain); throw new Error("Couldn't save the encrypted copy. Nothing was changed."); }
  encSalt = salt; cryptoKey = key; pinLen = pin.length;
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
    afterOpen();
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
  if (cryptoKey && hiddenAt && Date.now() - hiddenAt >= mins * 60000 && !(Date.now() - pickingAt < 10 * 60e3)) lockNow();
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
  'sec-set': async () => { const pin = newPinValid(); if (!pin) return; try { await setPasscode(pin); } catch (e) { return toast(e.message); } closeSheet(); render(); toast('Passcode on 🔒'); },
  'sec-lock': () => lockNow(),
  'sec-change': changePasscodeSheet,
  'sec-change-save': async () => { if (!(await checkPasscode($('#secOld').value))) return toast('Current passcode is wrong'); const pin = newPinValid(); if (!pin) return; try { await setPasscode(pin); } catch (e) { return toast(e.message); } closeSheet(); toast('Passcode changed'); },
  'sec-off': () => openSheet(`<h2>Turn off passcode</h2><p class="small muted" style="margin-top:0">Your data will be stored without encryption on this phone.</p>
    <label class="field"><span>Current passcode</span><input type="password" inputmode="numeric" pattern="[0-9]*" id="secOld" maxlength="8"></label>
    <button class="btn danger block" data-act="sec-off-save">Turn off passcode</button>`),
  'sec-off-save': async () => { if (!(await checkPasscode($('#secOld').value))) return toast('Wrong passcode'); await removePasscode(); closeSheet(); render(); toast('Passcode turned off'); },
  'restore-pass-save': async () => {
    try {
      const blob = ui.restoreBlob, key = await deriveKey($('#rsPass').value, fromB64(blob.salt));
      const s = JSON.parse(await decryptText(blob, key));
      ui.restoreBlob = null; closeSheet(); if (ui.restoreMode === 'merge') mergeBackupSheet(s); else applyRestore(s);
    } catch (e) { toast('Wrong passcode for that backup'); }
  },
});
document.addEventListener('change', e => { if (e.target.id !== 'rmTo') return; const b = $('[data-act="rm-go"]'), v = e.target.value; b.textContent = v && v !== '__del' ? `Merge into ${placeName(v)}` : `Delete ${placeName(b.dataset.id)}`; b.classList.toggle('primary', !!v && v !== '__del'); b.classList.toggle('danger', !(v && v !== '__del')); });
document.addEventListener('change', e => { if (e.target.id === 'secAfter') { state.settings.lockAfter = Number(e.target.value); save(); } });

/* ---------- PWA ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (ui.tab === 'more') render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // a new version took over: reload when nothing is open, so the update shows without closing the app
  let hadController = !!navigator.serviceWorker.controller, updateWaiting = false;
  const reloadIfIdle = () => { if (updateWaiting && $('#sheet').hidden && Date.now() - pickingAt > 10 * 60e3 && !ui.imp) location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadController) { hadController = true; return; } updateWaiting = true; reloadIfIdle(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); setTimeout(reloadIfIdle, 1500); } });
  window.ftReloadIfIdle = reloadIfIdle;
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

let pendingAdd = !!new URLSearchParams(location.search).get('add');
let pendingShare = new URLSearchParams(location.search).has('shared');
// an automation app (e.g. MacroDroid) can open the app with a notification's text after #pay= ; the part after # never leaves the phone
const payFromUrl = () => new URLSearchParams(location.hash.slice(1)).get('pay') || new URLSearchParams(location.search).get('pay') || '';
let pendingPay = payFromUrl();
if (pendingAdd || pendingShare || pendingPay) history.replaceState(null, '', location.pathname);
window.addEventListener('hashchange', () => { const t = payFromUrl(); if (!t) return; history.replaceState(null, '', location.pathname); if (localStorage.getItem(ENC) && !cryptoKey) pendingPay = t; else takePaymentText(t); });
// files shared from another app (banking app, Downloads, email): statements, bills and photos all go through "Add statements",
// which sends bills and photos on to the bill reader
async function takeSharedFiles() {
  pendingShare = false;
  try {
    const cache = await caches.open('finance-tracker-shared'), files = [];
    for (const k of await cache.keys()) { const r = await cache.match(k); const b = await r.blob(); files.push(new File([b], decodeURIComponent(r.headers.get('x-name') || 'shared'), { type: r.headers.get('content-type') || b.type })); await cache.delete(k); }
    handleSharedFiles(files);
  } catch (e) { toast("Couldn't open the shared file"); }
}
function handleSharedFiles(files) {
  if (!files.length) return toast("Nothing came through. Try sharing the file again.");
  const json = files.find(f => /\.json$/i.test(f.name) || /json/i.test(f.type));
  if (json) return restoreData(json, state.txns.length ? 'merge' : 'replace');
  const ok = files.filter(f => isPdfFile(f) || isImageFile(f) || /\.(csv|txt)$/i.test(f.name) || /csv|text\/plain|ms-excel/i.test(f.type));
  if (!ok.length) return toast("That kind of file can't be read. Share a PDF, CSV or photo.");
  if (ok.every(isImageFile)) return handleBillFiles(ok);
  ui.imp = { step: 'pick' }; setTab('import'); handleImportFiles(ok);
}

// a file box of its own, so redrawing the screen while the phone's picker is open can't lose the file
function pickBackup(mode) {
  ui.restorePick = mode;
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json'; inp.style.display = 'none';
  inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.remove(); if (f) restoreData(f, mode); });
  document.body.appendChild(inp); inp.click();
}

/* ---------- inside the Android app: notifications, shared files, back button ---------- */
function nativeAccess() { try { return !!FT_native.hasAccess(); } catch (e) { return false; } }
const appLocked = () => !!localStorage.getItem(ENC) && !cryptoKey;
// payments the Android app saved from Nationwide's notifications, waiting to be checked
function takeNativeNotes() {
  if (!NATIVE || appLocked()) return 0;
  let notes = [];
  try { notes = JSON.parse(FT_native.peekNotes() || '[]'); } catch (e) { return 0; }
  if (!notes.length) return 0;
  state.inbox = state.inbox || [];
  const have = new Set(state.inbox.map(x => x.id)), seen = new Set(state.settings.inboxSeen || []);
  let n = 0;
  for (const note of notes) {
    if (seen.has(note.id) || have.has(note.id)) continue;
    const date = iso(new Date(Number(note.t) || Date.now()));
    parsePaymentNotes(note.text).forEach((p, k) => { state.inbox.push({ id: k ? `${note.id}#${k}` : note.id, date, amount: p.amount, payee: p.payee, isIn: p.isIn, text: String(note.text || '').slice(0, 200) }); n++; });
    seen.add(note.id);
  }
  state.settings.inboxSeen = [...seen].slice(-500);
  save();
  try { FT_native.ackNotes(JSON.stringify(notes.map(x => x.id))); } catch (e) { /* ignore */ }
  return n;
}
function inboxFlow() {
  const list = state.inbox || []; if (!list.length) return toast('Nothing waiting');
  paymentsFlow(list.map(x => ({ ...x, inboxId: x.id })), "Nationwide's notifications");
}
function takeNativeShared() {
  if (!NATIVE || appLocked()) return;
  let n = 0; try { n = FT_native.sharedCount(); } catch (e) { return; }
  if (!n) return;
  const files = [];
  for (let i = 0; i < n; i++) {
    try {
      const o = JSON.parse(FT_native.sharedFile(i)), bin = atob(o.b64), bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      files.push(new File([bytes], o.name || 'shared', { type: o.type || '' }));
    } catch (e) { /* skip */ }
  }
  FT_native.clearShared();
  handleSharedFiles(files);
}
window.ftNativeShared = () => takeNativeShared();
// coming back from the phone's file picker: don't redraw, or the chosen file is lost with the old file box
let pickingAt = 0;
document.addEventListener('click', e => { if (e.target.matches && e.target.matches('input[type=file]')) pickingAt = Date.now(); }, true);
document.addEventListener('change', e => { if (e.target.type === 'file') pickingAt = 0; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'qaType') { e.preventDefault(); clearTimeout(ui.typeT); qaTyped(); if (ui.sheet && parseFloat(ui.sheet.amt) > 0 && !ui.sheet.check) qaSave(); else e.target.blur(); } });
window.ftNativeResume = () => {
  if (appLocked()) return;
  if (window.ftReloadIfIdle) { navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); }
  const n = takeNativeNotes(), picking = Date.now() - pickingAt < 10 * 60e3;
  if (n) { if (!picking) render(); toast(`📲 ${n} new payment${n > 1 ? 's' : ''} to check`); }
  else if (!picking && $('#sheet').hidden && ui.tab === 'home') render();
};
window.ftNativeBack = () => {
  if (!$('#sheet').hidden) { closeSheet(); return true; }
  if (ui.tab !== 'home') { goBack(); return true; }
  return false;
};
function nativeNotifyCard() {
  const on = nativeAccess();
  return `<div class="card"><h2>Nationwide payment notifications</h2>
    <p class="small" style="margin-top:0">${on ? '✅ <b>On.</b> When Nationwide sends a payment notification, Finances saves it quietly. Next time you open the app, it’s waiting under “Needs you” to check and add.' : '⚪ <b>Off.</b> Let Finances read notifications and it will log Nationwide’s payment notifications for you, silently.'}</p>
    <button class="btn block ${on ? '' : 'primary'}" data-act="native-access">${on ? 'Notification access settings' : 'Turn on notification access'}</button>
    <p class="tiny muted">Android warns that this lets the app read all notifications. Finances only keeps ones from the Nationwide app that mention £, and they never leave your phone. Nationwide's notifications can be set to Silent and this still works.</p>
    ${(state.inbox || []).length ? `<button class="btn block" style="margin-top:8px" data-act="inbox">Check ${state.inbox.length} waiting payment${state.inbox.length > 1 ? 's' : ''}</button>` : ''}</div>`;
}
// when the built-in sorting learns new shops, re-sort what's still in "Other" (once)
const RESORT_VERSION = 3;
function resortOther() {
  if ((state.settings.resort || 0) >= RESORT_VERSION) return 0;
  let n = 0;
  for (const t of state.txns) {
    if (t.catId !== 'other' || !t.desc || t.toAccount) continue;
    const c = categorise(t.desc, t.amount < 0, isDebtId(t.account), Math.abs(t.amount));
    if (c && !['other', 'income', 'transfer'].includes(c) && state.categories.some(x => x.id === c)) { t.catId = c; n++; }
  }
  state.settings.resort = RESORT_VERSION; save(); return n;
}
function afterOpen() {
  if (!appLocked() && !(ui.askTyped || []).length) settleTyped(); if (!appLocked() && !ui.imp && state.accounts.concat(state.debts).some(x => x.pendingImport)) { dropPendingNew(); for (const x of state.accounts.concat(state.debts)) delete x.pendingImport; save(); }
  if (!appLocked() && (repairData() | repairData3() | repairData4() | resortOther() | rollRenewals())) { save(); render(); } if (NATIVE) { if (takeNativeNotes()) render(); takeNativeShared(); } if (pendingShare) takeSharedFiles(); else if (pendingPay) { const t = pendingPay; pendingPay = ''; takePaymentText(t); } else if (pendingAdd) { pendingAdd = false; quickAdd(); } }
if (localStorage.getItem(ENC)) showLock();
else { render(); afterOpen(); }
