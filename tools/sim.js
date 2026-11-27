// Симулятор баланса «Оборота»: партии ботами разных стратегий на настоящем движке (web/engine.js).
// Запуск из папки проекта:
//   node tools/sim.js                         — 3000 партий на 3, 4 и 5 игроков, 24 раунда, колода с рыночными событиями
//   node tools/sim.js --games 6000 --players 4 --rounds 32 --market off
//   node tools/sim.js --compare               — одни и те же сиды с рыночными событиями и без, разница по стратегиям
//   node tools/sim.js --duel                  — партии на двоих: каждая пара стратегий
// Ключи: --games N, --players 3,4,5, --rounds 20|24|32, --market on|off, --seed N, --json файл, --strats buyer,developer,...
//        --verbose (имущество, уровни, кредиты), --nobonus (без стартового бонуса мест), --bonus a/b/c/d (свой бонус мест), --san off|ent|all (санация в Кризис), --taxcheck old|move|choice, --noise N (неточность выбора карт, по умолчанию 80), --fails
'use strict';
const path = require('path');
const fs = require('fs');
// движок берём прямо из web/: подставляем таблицу предприятий так же, как это делает сборка
const E = (() => { const src = fs.readFileSync(path.resolve(__dirname, '../web/engine.js'), 'utf8').replace('__ENT__', fs.readFileSync(path.resolve(__dirname, '../web/ent.json'), 'utf8'));
  const m = { exports: {} }; new Function('module', 'exports', src)(m, m.exports); return m.exports; })();

// ---------------- стратегии ----------------
// reserve — сколько держать наличными; bid — до какой доли цены торговаться на аукционе;
// build — 0..1 охота строить; loan — брать кредит под покупку/стройку; group — бонус за отрасль; log/util — интерес к логистике и ЖКХ
const STRATS = {
  // ent — интерес к предприятиям, log/util — к логистике и ЖКХ; loanBuy/loanBuild — занимать под покупку / под стройку;
  // only — покупать предприятия только в «своих» отраслях (где уже есть доля или всё свободно)
  buyer:     { name: 'Скупщик',    reserve: 60,  bid: 0.95, build: 0.25, loanBuy: false, loanBuild: false, group: 0.2, ent: 1.0, log: 1.0, util: 1.0 },
  developer: { name: 'Девелопер',  reserve: 60,  bid: 0.85, build: 1.0,  loanBuy: false, loanBuild: true,  group: 0.3, ent: 1.0, log: 0.6, util: 0.6 },
  industry:  { name: 'Отраслевик', reserve: 60,  bid: 0.95, build: 0.9,  loanBuy: true,  loanBuild: true,  group: 1.2, ent: 1.0, log: 0.4, util: 0.4, only: true },
  cautious:  { name: 'Осторожный', reserve: 250, bid: 0.7,  build: 0.6,  loanBuy: false, loanBuild: false, group: 0.3, ent: 1.0, log: 0.8, util: 0.8 },
  logist:    { name: 'Логист',     reserve: 60,  bid: 0.9,  build: 0.4,  loanBuy: true,  loanBuild: false, group: 0.1, ent: 0.7, log: 1.8, util: 1.5 },
  creditor:  { name: 'Кредитчик',  reserve: 20,  bid: 1.0,  build: 0.3,  loanBuy: true,  loanBuild: false, group: 0.3, ent: 1.0, log: 1.0, util: 1.0 },
};

// ---------------- аргументы ----------------
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const GAMES = +arg('games', 3000), ROUNDS = +arg('rounds', 24), SEED = +arg('seed', 1);
const PLAYERS = String(arg('players', '3,4,5')).split(',').map(Number);
const TAXC = arg('taxcheck', 'old');   // --taxcheck old|move|choice — «Налоговая проверка»
const SAN = (() => { const v = arg('san', 'all'); return v === 'off' ? false : v; })();   // --san off|ent|all — санация в начале Кризиса (ent — без логистики и ЖКХ)
const DUMB = !!arg('dumb', false), DUMB_SEAT = +arg('dumbseat', 0);   // --dumb: игрок на месте --dumbseat выбирает карты наугад (цена умения ходить)
// --credit fixplus | rates | both — варианты цены кредита
const CREDIT = { fixplus: { fix: 5 }, fixzero: { fix: 0 }, rates: { fix: -5, add: { 'Подъём': 5, 'Стабильность': 5, 'Спад': 5, 'Кризис': 10 } }, both: { fix: 5, add: { 'Подъём': 5, 'Стабильность': 5, 'Спад': 5, 'Кризис': 10 } } }[arg('credit', '')] || undefined;
// --base half | full | entonly — базовое содержание за каждое предприятие (испытание)
const BASE = { half: { ent: { 'Агро': 5, 'Лес': 5, 'Пищепром': 5, 'Торговля': 5, 'Стройка': 10, 'Металл': 10, 'Энергохимия': 10, 'Технологии': 10 }, log: 5, util: 5 },
  full: { ent: { 'Агро': 5, 'Лес': 5, 'Пищепром': 10, 'Торговля': 10, 'Стройка': 15, 'Металл': 15, 'Энергохимия': 20, 'Технологии': 20 }, log: 10, util: 10 },
  logup: { ent: {}, log: 10, util: 0 },
  entonly: { ent: { 'Агро': 5, 'Лес': 5, 'Пищепром': 5, 'Торговля': 5, 'Стройка': 10, 'Металл': 10, 'Энергохимия': 10, 'Технологии': 10 }, log: 0, util: 0 } }[arg('base', '')] || undefined;
const OPEN = !!arg('open', false), NOREACT = !!arg('noreact', false); let GKEYS = [];
const MARKET = arg('market', 'on') !== 'off';
const NOISE = +arg('noise', 80);
const VERB = !!arg('verbose', false);
const FAILLOG = arg('fails', false) ? {} : null;
const KEYS = String(arg('strats', Object.keys(STRATS).join(','))).split(',');

// детерминированный ГСЧ симулятора (выбор стратегий и мест), движок использует свой сид
let rs = SEED >>> 0 || 1;
const rnd = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------------- оценки ----------------
const C = E.CELLS;
function S() { return E.state; }
const alive = () => S().players.filter((p) => !p.bankrupt);
const mult = () => E.ph().m;
const remainingQuarters = (p) => Math.max(0, (S().rounds - S().round) / 7.5);

// ценность объекта для стратегии (в млн): цена + бонус за отрасль/логистику + доход до конца партии
function valueOf(p, st, pos) {
  const c = C[pos], s = S().props[pos], q = remainingQuarters(p);
  if (st.hot && st.hot.includes(pos)) return valueOf(p, Object.assign({}, st, { hot: null }), pos) * st.hotK;   // «знаток»: клетки конца цикла
  if (c.t === 'ent') {
    const g = E.GROUPS[c.group], mine = g.filter((x) => S().props[x].owner === p.id).length, free = g.filter((x) => S().props[x].owner < 0 || x === pos).length;
    const completes = mine + 1 === g.length, possible = mine + free >= g.length;
    if (st.only && !completes && mine === 0 && g.some((x) => x !== pos && S().props[x].owner >= 0)) return c.price * 0.5;   // чужая отрасль — неинтересно
    let v = c.price * st.ent + q * c.rev[s.level] * mult() * 0.8;
    v += st.group * (completes ? c.price * 0.6 : possible ? c.price * 0.2 * (mine + 1) / g.length : 0);
    // отнять у соперника последнее предприятие отрасли — тоже ценно
    const rivalNear = S().players.some((o) => o.id !== p.id && g.filter((x) => S().props[x].owner === o.id).length === g.length - 1 && !g.some((x) => S().props[x].owner === p.id));
    if (rivalNear) v += c.price * 0.3;
    return v;
  }
  if (c.t === 'log') { const n = E.LOGS.filter((x) => S().props[x].owner === p.id).length; return st.log * (c.price + q * (20 * mult() + 6 * [30, 60, 120, 240][n])); }
  if (c.t === 'util') { const n = E.UTILS.filter((x) => S().props[x].owner === p.id).length; return st.util * (c.price + q * (20 * mult() + 6 * 20 * (n + 1))); }
  return 0;
}
const canPay = (p, st, sum) => p.cash - sum >= st.reserve || (st.loanBuy && E.canBorrow(p) * 100 + p.cash - sum >= 0);

// оценка клетки, куда приведёт карта n (для того, кто ходит)
function cellScore(p, st, n) {
  const to = (p.pos + n) % 40, c = C[to], s = S().props[to];
  let v = 0;
  if (p.pos + n >= 40) v += 60 + (to === 0 ? 50 : 0);
  if (c.t === 'ent' || c.t === 'log' || c.t === 'util') {
    const h = E.holderOf(to);
    if (s.owner < 0) v += p.cash - c.price >= st.reserve ? 40 : 10;
    else if (h !== p.id && h >= 0) v -= E.fee(to, p);
  } else if (c.t === 'taxI') v -= Math.max(20, Math.ceil(p.cash * 0.1 / 10) * 10);
  else if (c.t === 'taxP') v -= E.PROPS.filter((x) => S().props[x].owner === p.id && C[x].t === 'ent').reduce((a, x) => a + 10 + 20 * S().props[x].level, 0);
  else if (c.t === 'goaudit') { const left = S().rounds - S().round, go = 0.5 * Math.max(0, E.quarterCalc(p).net) * Math.min(1, left / 7);
    v -= TAXC === 'move' ? go : TAXC === 'choice' ? Math.min(go, E.taxPAmt(p) + 0.28 * go) : go + 60; }
  else if (c.t === 'news') v += 15;
  else if (c.t === 'biz') v += E.ENT_POS.some((x) => S().props[x].owner < 0) ? 30 : 0;
  else if (c.t === 'bank') v += 5;
  return v;
}

// ---------------- решения ботов ----------------
const turnMemo = { key: '', builds: 0 };
function decide(pid, st, strat) {
  const s = S(), p = s.players[pid], stage = s.stage;
  // долг: добрать деньги и заплатить
  if (E.dueOf(p).length && s.active === pid) {
    const need = E.dueSum(p);
    if (p.cash >= need) return { a: 'settle' };
    if (p.soft > 0) return { a: 'softloan' };
    if (E.canBorrow(p) > 0) return { a: 'borrow' };
    const mine = E.PROPS.filter((x) => s.props[x].owner === pid);
    const lv = mine.filter((x) => s.props[x].level > 0).sort((a, b) => s.props[a].level - s.props[b].level || C[a].price - C[b].price)[0];
    const mo = mine.filter((x) => !s.props[x].mort && s.props[x].level === 0 && !E.lockedByHolding(x)).sort((a, b) => C[a].price - C[b].price)[0];
    if (mo !== undefined) return { a: 'mortgage', pos: mo };
    if (lv !== undefined) return { a: 'sell', pos: lv };
    return { a: 'restructure' };
  }
  switch (stage) {
    case 'audit': return { a: p.cash - 100 >= st.reserve ? 'auditPay' : 'auditSkip' };
    case 'taxcheck': { // налог или полкруга назад: полкруга ≈ половина отчётного периода, к концу партии — меньше (финальный период получат все)
      const t = E.taxPAmt(p), left = s.rounds - s.round, k = Math.max(0, E.quarterCalc(p).net) * Math.min(1, left / 7), go = 0.5 * k, stay = t + 0.14 * k;   // налог + пропуск хода (≈5,5 клетки)
      return { a: stay < go && p.cash - t >= st.reserve ? 'taxPay' : 'taxGo' }; }
    case 'card': if (DUMB && pid === DUMB_SEAT % s.players.length) { const h = p.hand.slice().sort(() => rnd() - 0.5); return s.blind && h.length > 1 ? { a: 'pair', cards: [h[0], h[1]] } : { a: 'card', n: h[0] }; }
      return s.blind && p.hand.length > 1 ? { a: 'pair', cards: choosePair(p, st) } : { a: 'card', n: chooseCard(p, st) };
    case 'blind': { if (!OPEN) return { a: 'blind', i: rnd() < 0.5 ? 0 : 1 };   // вслепую — информации нет, выбор случаен
      // --open (сравнение со сводом v1.1–1.3): выбирающий видит карты и шлёт соперника туда, где тому хуже, а ему лучше
      const q = s.players[s.active], sc = s.pair.c.map((n) => { const to = (q.pos + n) % 40; return (E.holderOf(to) === pid ? E.fee(to, q) : 0) - cellScore(q, STRATS[GKEYS[s.active]], n); });
      return { a: 'blind', i: sc[0] >= sc[1] ? 0 : 1 }; }
    case 'confirm': return { a: 'confirm' };
    case 'san': return { a: 'sanPick', pos: E.sanAuto(p) };   // санация: отдать то, что дешевле всего потерять
    case 'buy': { const c = C[p.pos];
      return valueOf(p, st, p.pos) >= c.price && canPay(p, st, c.price) ? { a: 'buy', credit: true } : { a: 'decline' }; }
    case 'auction': { const au = s.auc, next = E.aucNext(10), c = C[au.pos];
      const lim = Math.min(valueOf(p, st, au.pos) * st.bid, c.price * 1.6);
      const cash = p.cash - st.reserve + (st.loanBuy ? E.canBorrow(p) * 100 : 0);
      return next <= lim && next <= cash && !p.ext ? { a: 'bid', step: 10 } : { a: 'pass' }; }
    case 'news': return { a: 'news', k: chooseNews(p) };
    case 'biz': { const free = E.ENT_POS.filter((x) => s.props[x].owner < 0);
      if (!free.length) return { a: 'bizSkip' };
      const best = free.map((x) => [x, valueOf(p, st, x) - E.c10(C[x].price * 1.2)]).sort((a, b) => b[1] - a[1])[0];
      if (best[1] > 0 && canPay(p, st, E.c10(C[best[0]].price * 1.2))) return { a: 'bizBuy', pos: best[0], credit: true };
      return { a: 'bizAuction', pos: free.map((x) => [x, valueOf(p, st, x) / C[x].price]).sort((a, b) => b[1] - a[1])[0][0] }; }
    case 'pickfree': { const free = E.ENT_POS.filter((x) => s.props[x].owner < 0 && canPay(p, st, E.c10(C[x].price * 0.7)));
      if (!free.length) return { a: 'skip' };
      return { a: 'pickFree', pos: free.sort((a, b) => valueOf(p, st, b) - valueOf(p, st, a))[0], credit: true }; }
    case 'pickmine': { const mine = E.ENT_POS.filter((x) => s.props[x].owner === pid && !s.props[x].mort);
      return mine.length ? { a: 'pickMine', pos: mine.sort((a, b) => E.fee(b, { id: -1 }) - E.fee(a, { id: -1 }))[0] } : { a: 'skip' }; }
    case 'privat': { const free = E.ENT_POS.filter((x) => s.props[x].owner < 0);
      return { a: 'privat', pos: free.sort((a, b) => valueOf(p, st, b) / C[b].price - valueOf(p, st, a) / C[a].price)[0] }; }
    case 'free': return freeAction(p, st);
    default: return { a: 'end' };
  }
}

// предложить две карты: лучшие для себя; сосед слева выбирает ту, что хуже для ходящего и лучше для него
// ход вслепую: предлагаем две лучшие по оценке карты (сыграет любая из них с вероятностью ½)
function choosePair(p, st) {
  if (OPEN) {   // открытый выбор: пара, у которой худшая карта лучше всего
    const sc = p.hand.map((n) => [n, cellScore(p, st, n) + (rnd() - 0.5) * NOISE]); let best = null;
    for (let i = 0; i < sc.length; i++) for (let j = i + 1; j < sc.length; j++) { const v = Math.min(sc[i][1], sc[j][1]) + 0.1 * Math.max(sc[i][1], sc[j][1]); if (!best || v > best[0]) best = [v, sc[i][0], sc[j][0]]; }
    return [best[1], best[2]];
  }
  const sc = p.hand.map((n) => [n, cellScore(p, st, n) + (rnd() - 0.5) * NOISE]).sort((a, b) => b[1] - a[1]);
  return [sc[0][0], sc[1][0]];
}
function chooseCard(p, st) {
  const hand = p.hand.slice();
  if (hand.length === 1) return hand[0];
  // шум: люди оценивают клетки неточно, иначе все боты ходят «в ногу» и места за столом решают слишком много
  const sc = hand.map((n) => [n, cellScore(p, st, n) + (rnd() - 0.5) * NOISE]).sort((a, b) => b[1] - a[1]);
  if (arg('free', false)) return sc[0][0];   // --free --classic: игрок сам играет лучшую карту (так было в коде игры до v1.4)
  const pair = [sc[0], sc[1]];
  const n = S().players.length; let nb = (p.id + 1) % n; while (S().players[nb].bankrupt) nb = (nb + 1) % n;
  const forNb = (n2) => { const to = (p.pos + n2) % 40; return E.holderOf(to) === nb ? E.fee(to, p) : 0; };
  pair.sort((a, b) => (forNb(b[0]) - b[1]) - (forNb(a[0]) - a[1]));
  return pair[0][0];
}

// новость: пробуем каждую карту ленты на копии партии и берём лучшую по капиталу
function chooseNews(p) {
  const s0 = S(); const snap = JSON.stringify(s0); let best = 0, bv = -1e9;
  for (let k = 0; k < s0.feed.length; k++) {
    const t = JSON.parse(snap); E.load(t);
    const r = E.perform(p.id, { a: 'news', k });
    const q = E.state.players[p.id];
    let v = r ? -1e9 : E.netWorth(q) + (q.news.length > s0.players[p.id].news.length ? 40 : 0) - (q.investorDue || 0) - (q.staff ? 60 : 0);
    if (E.state.stage === 'pickfree') v += 60;
    if (v > bv) { bv = v; best = k; }
  }
  E.load(s0);
  return best;
}

function freeAction(p, st) {
  const s = S(), key = s.round + ':' + s.active;
  if (turnMemo.key !== key) { turnMemo.key = key; turnMemo.builds = 0; turnMemo.tried = {}; }
  const tried = turnMemo.tried;
  const once = (k) => { if (tried[k]) return false; tried[k] = 1; return true; };
  // 1) фиксируем ставку на «Банке»
  { const nx = E.ECO[S().eco.next].ph, worth = Math.max(E.rate(), E.phR(nx));   // фиксируем, только если ставка банка не выше текущей или следующей фазы
  if (p.atBank && p.atBank <= worth && p.loans.some((l) => !l.fixed || l.fixed > p.atBank) && once('refi')) return { a: 'refi' }; }
  // 2) выкуп заложенного, если денег с запасом
  const mo = E.PROPS.filter((x) => s.props[x].owner === p.id && s.props[x].mort).sort((a, b) => C[b].price - C[a].price)[0];
  if (mo !== undefined && p.cash - E.c10(C[mo].price * 0.6) >= st.reserve * 1.5 && once('un' + mo)) return { a: 'unmortgage', pos: mo };
  // 3) резервные карты новостей
  for (const id of p.news) {
    if (id === 'marketing' && !E.reserveBlock(p, id) && once('play' + id)) return { a: 'play', id };
    if ((id === 'subsidy' || id === 'fastbuild') && !E.reserveBlock(p, id) && p.cash > 150 + st.reserve && once('play' + id)) return { a: 'play', id };
    if (id === 'softloan' && (st.loanBuy || st.loanBuild) && p.cash < 300 && once('play' + id)) return { a: 'play', id };
  }
  if (p.soft > 0 && (st.loanBuy || st.loanBuild) && once('soft' + p.soft)) return { a: 'softloan' };
  // 4) стройка: лучший прирост дохода на вложенный рубль
  if (st.build > 0 && !p.ext) {
    const nextPh = E.ECO[s.eco.next].ph;
    const cand = E.ENT_POS.filter((x) => E.canBuild(p, x)).map((x) => {
      const c = C[x], l = s.props[x].level, cost = E.costOf(p, x);
      const gain = (c.rev[l + 1] - c.rev[l]) * mult() - c.upkeep + (c.fee[l + 1] - c.fee[l]) * mult() * 0.35 * (st.hot && st.hot.includes(x) ? 1 + (S().players.length - 1) * 1.5 : 1);
      return [x, gain / cost, cost];
    }).filter((v) => v[1] * remainingQuarters(p) * st.build > 0.25).sort((a, b) => b[1] - a[1]);
    for (const [x, roi, cost] of cand) {
      const borrowOK = st.loanBuild;
      const room = p.cash - cost - st.reserve;
      if (room >= 0 || (borrowOK && E.afford(p, cost) && E.canBorrow(p) * 100 + room >= 0 && nextPh !== 'Кризис')) {
        if (once('b' + x)) return { a: 'build', pos: x, credit: true };
      }
    }
  }
  // 5) кредит про запас под покупки — у тех, кто скупает в долг, и не перед кризисом
  if (st.loanBuy && st.reserve <= 20 && p.cash < 200 && E.canBorrow(p) > 0 && E.ECO[s.eco.next].ph !== 'Кризис' && once('borrow')) return { a: 'borrow' };
  // 6) гасим кредиты, если денег много или впереди кризис
  const crisis = E.ECO[s.eco.next].ph === 'Кризис' || E.ph().r >= 15;
  if (p.loans.length && p.cash - E.repayCost(p) >= st.reserve + (crisis ? 0 : 300) && (!(st.loanBuy && st.reserve <= 20) || crisis) && once('repay' + p.loans.length)) return { a: 'repay' };
  return { a: 'end' };
}

// действие вне хода: соперник может дойти до моего предприятия одной из оставшихся карт — поднимаем уровень или выкупаем из залога
function reactFor(q, st) {
  const s = S(), a = s.players[s.active]; if (q.id === a.id || q.bankrupt || q.react || E.reactWhy(q)) return null;
  const hand = [2, 3, 4, 5, 6, 7, 8, 9].filter((n) => !a.discard.includes(n));   // рука соперника вычисляется по открытому сбросу
  let best = null;
  for (const n of hand) { const to = (a.pos + n) % 40, ps = s.props[to]; if (!ps || ps.owner !== q.id || C[to].t !== 'ent') continue;
    const p1 = 1 / hand.length * (s.blind ? 2 : 1);
    if (ps.mort) { const c = E.c10(C[to].price * 0.6); if (q.cash - c >= st.reserve) { const v = p1 * C[to].fee[0]; if (!best || v > best.v) best = { v, act: { a: 'react', kind: 'unmortgage', pos: to } }; } continue; }
    if (st.build > 0 && !E.buildWhy(Object.assign({}, q, { built: {} }), to) && q.cash - E.buildCost(to) >= st.reserve) {
      const v = p1 * (C[to].fee[ps.level + 1] - C[to].fee[ps.level]); if (!best || v > best.v) best = { v, act: { a: 'react', kind: 'build', pos: to, credit: true } }; }
    if (q.news.includes('marketing') && q.marketing < 0) { const v = p1 * E.fee(to, a); if (!best || v > best.v) best = { v, act: { a: 'react', kind: 'marketing', pos: to } }; }
  }
  return best && best.v >= 10 ? best.act : null;
}

// ---------------- партия ----------------
function playGame(keys, seed, market, rounds, onStep) {
  const st = keys.map((k) => STRATS[k]); GKEYS = keys;
  E.newGame({ players: keys.map((k, i) => ({ name: STRATS[k].name + ' ' + (i + 1) })), rounds, seed, market, sanation: SAN, taxCheck: TAXC, blind: arg('classic', false) === false, ecoCycle: !arg('ecodeck', false), credit: CREDIT, base: BASE, logFee: arg('logfee', false) ? [0].concat(String(arg('logfee')).split('/').map(Number)) : undefined, utilK: arg('utilk', false) ? +arg('utilk') : undefined, phaseSpan: arg('phasespan', false) ? String(arg('phasespan')).split('-').map(Number) : undefined, refillAt: arg('refill', false) !== false ? +arg('refill') : undefined, cards: arg('cards', false) ? String(arg('cards')).split(',').map(Number) : undefined });
  if (arg('nobonus', false)) S().players.forEach((p) => { p.cash = 1500; p.start = 1500; p.led = {}; });
  if (arg('bonus', false)) { const bb = String(arg('bonus')).split('/').map(Number); S().players.forEach((p, i) => { p.cash = p.start = 1500 + (bb[i] || 0); p.led = {}; }); }   // --bonus 0/0/25/50 — свой стартовый бонус мест
  turnMemo.key = '';
  let steps = 0, fails = 0;
  const stat = { market: 0, privat: 0, lots: 0, moves: 0, feeMoves: 0 };
  let forced = null;
  while (!S().over && steps < 6000) {
    steps++;
    if (!NOREACT && S().stage === 'card') for (const q of S().players) { if (arg('reactseat', false) !== false && q.id !== +arg('reactseat')) continue; const ra = reactFor(q, st[q.id]); if (ra && !E.perform(q.id, ra)) stat.react = (stat.react || 0) + 1; }
    const pid = E.who();
    // опыт «цена одной Налоговой проверки» (FORCE30=раунд, FORCE30ON=1): в начале хода игрока 0 на 2-й половине круга — откинуть его на 20 клеток по текущему правилу; без FORCE30ON — та же точка, но без проверки (контроль)
    if (process.env.FORCE30 && !forced && S().stage === 'card' && pid === 0 && S().round >= +process.env.FORCE30 && S().players[0].pos >= 20) { forced = { r: S().round };
      if (process.env.FORCE30ON) { const q = S().players[0];
        if (TAXC === 'choice') { const t = E.taxPAmt(q), left = S().rounds - S().round, go = 0.5 * Math.max(0, E.quarterCalc(q).net) * Math.min(1, left / 7);
          if (t + 0.28 * go < go && q.cash - t >= st[0].reserve) { q.cash -= t; q.led.taxP = (q.led.taxP || 0) - t; forced.pay = t; forced.skip = 1; } else q.pos -= 20; }
        else { q.pos -= 20; if (TAXC === 'old') { if (q.cash - 100 >= st[0].reserve) { q.cash -= 100; q.led.audit = (q.led.audit || 0) - 100; forced.fine = 1; } else forced.skip = 1; } } } }
    if (forced && forced.skip && S().stage === 'card' && pid === 0) { forced.skip = 0; S().stage = 'free'; E.perform(0, { a: 'end' }); continue; }
    let a = decide(pid, st[pid], keys[pid]);
    const before = onStep ? JSON.stringify(S()) : null;
    let r = E.perform(pid, a);
    if (onStep && !r) onStep(before, pid, a);
    if (r && FAILLOG) FAILLOG[a.a + ': ' + r] = (FAILLOG[a.a + ': ' + r] || 0) + 1;
    if (r) {   // запасной ход: если решение не прошло — самое безопасное действие
      fails++;
      for (const b of [{ a: 'pass' }, { a: 'end' }, { a: 'decline' }, { a: 'skip' }, { a: 'bizSkip' }, { a: 'auditSkip' }, { a: 'restructure' }, { a: 'confirm' }]) {
        if (!E.perform(pid, b)) { r = ''; break; }
      }
      if (r) {
        if (S().stage === 'card') { const h = S().players[pid].hand; E.perform(pid, S().blind && h.length > 1 ? { a: 'pair', cards: [h[0], h[1]] } : { a: 'card', n: h[0] }); }
        else if (S().stage === 'biz') { const f = E.ENT_POS.find((x) => S().props[x].owner < 0); E.perform(pid, { a: 'bizAuction', pos: f }); }
        else if (S().stage === 'privat') { const f = E.ENT_POS.find((x) => S().props[x].owner < 0); E.perform(pid, { a: 'privat', pos: f }); }
        else throw new Error('Бот застрял: ' + S().stage + ' ' + JSON.stringify(a) + ' → ' + r);
      }
    }
    if (a.a === 'privat') stat.privat++;
    if (!r && a.a === 'confirm') { stat.moves++; const q = S().players[pid], h = E.holderOf(q.pos); if (h >= 0 && h !== pid && E.fee(q.pos, q) > 0) stat.feeMoves++; }
  }
  if (!S().over) throw new Error('партия не закончилась за 6000 шагов');
  stat.market = S().mkN || 0;
  const res = S().result;
  return { winner: res[0].id, worth: S().players.map((p) => E.netWorth(p)), bankrupt: S().players.map((p) => p.bankrupt), steps, fails, stat, forced };
}

// ---------------- серии и отчёт ----------------
function series(n, games, market, rounds, seed0, pick) {
  const agg = {}; KEYS.forEach((k) => agg[k] = { games: 0, wins: 0, worth: 0, bankrupt: 0 });
  const seat = Array.from({ length: n }, () => ({ games: 0, wins: 0 }));
  let steps = 0, fails = 0, mk = 0, pv = 0, mv = 0, fm = 0, rc = 0;
  for (let g = 0; g < games; g++) {
    const keys = pick ? pick(g) : shuffle(KEYS.slice()).slice(0, n);
    const r = playGame(keys, (seed0 + g * 7919) >>> 0, market, rounds);
    keys.forEach((k, i) => { const a = agg[k]; a.lv = (a.lv || 0) + E.PROPS.filter((x) => S().props[x].owner === i).reduce((t, x) => t + S().props[x].level, 0); a.pr = (a.pr || 0) + E.PROPS.filter((x) => S().props[x].owner === i).length; a.ln = (a.ln || 0) + S().players[i].loans.length; a.games++; a.worth += r.worth[i]; if (r.winner === i) a.wins++; if (r.bankrupt[i]) a.bankrupt++; seat[i].games++; if (r.winner === i) seat[i].wins++; });
    steps += r.steps; fails += r.fails; mk += r.stat.market; pv += r.stat.privat; mv += r.stat.moves; fm += r.stat.feeMoves; rc += r.stat.react || 0;
  }
  return { n, games, market, rounds, agg, seat, steps: steps / games, fails, market: mk / games, privat: pv / games, feeShare: fm / Math.max(1, mv), react: rc / games };
}
const pct = (x) => (100 * x).toFixed(1).replace('.', ',') + '%';
function print(R, title) {
  console.log('\n== ' + title + ' ==');
  console.log('Стратегия      партий  победы  (ожид.)  ср. капитал  банкротств');
  Object.entries(R.agg).filter(([, a]) => a.games).sort((a, b) => b[1].wins / b[1].games - a[1].wins / a[1].games).forEach(([k, a]) => {
    console.log(STRATS[k].name.padEnd(14) + String(a.games).padStart(7) + pct(a.wins / a.games).padStart(8) + ('(' + pct(1 / R.n) + ')').padStart(9) + String(Math.round(a.worth / a.games)).padStart(13) + pct(a.bankrupt / a.games).padStart(11) + (VERB ? '  имущ. ' + (a.pr / a.games).toFixed(1) + ', уровней ' + (a.lv / a.games).toFixed(1) + ', кредитов ' + (a.ln / a.games).toFixed(1) : ''));
  });
  console.log('Места за столом: ' + R.seat.map((s, i) => (i + 1) + '-й ' + pct(s.wins / s.games)).join(' · '));
  console.log('Шагов на партию ' + Math.round(R.steps) + ', рыночных событий за партию ' + R.market.toFixed(1).replace('.', ',') + ', приватизаций ' + R.privat.toFixed(2).replace('.', ',') + (R.fails ? ', запасных ходов ' + R.fails : '') + ', ходов с платой клиента ' + (100 * R.feeShare).toFixed(1).replace('.', ',') + '%, действий вне хода за партию ' + R.react.toFixed(1).replace('.', ','));
}

if (require.main !== module) { module.exports = { E, STRATS, playGame }; return; }
const t0 = Date.now(); const out = [];
if (arg('duel', false)) {
  const pairs = []; KEYS.forEach((a, i) => KEYS.slice(i + 1).forEach((b) => pairs.push([a, b])));
  console.log('Дуэли, ' + ROUNDS + ' раундов, ' + (MARKET ? 'с рыночными событиями' : 'без рыночных событий') + ', по ' + GAMES + ' партий на пару (места меняются)');
  for (const [a, b] of pairs) {
    const R = series(2, GAMES, MARKET, ROUNDS, SEED, (g) => (g % 2 ? [a, b] : [b, a]));
    console.log((STRATS[a].name + ' — ' + STRATS[b].name).padEnd(28) + pct(R.agg[a].wins / R.agg[a].games).padStart(7) + ' : ' + pct(R.agg[b].wins / R.agg[b].games));
    out.push(R);
  }
} else if (arg('compare', false)) {
  for (const n of PLAYERS) {
    const A = series(n, GAMES, false, ROUNDS, SEED); rs = SEED;   // тот же выбор стратегий и сиды
    const B = series(n, GAMES, true, ROUNDS, SEED); rs = SEED;
    print(A, n + ' игрока(ов), ' + ROUNDS + ' раундов — БЕЗ рыночных событий');
    print(B, n + ' игрока(ов), ' + ROUNDS + ' раундов — С рыночными событиями');
    console.log('Разница побед (с событиями − без): ' + Object.keys(A.agg).filter((k) => A.agg[k].games).map((k) => STRATS[k].name + ' ' + ((B.agg[k].wins / B.agg[k].games - A.agg[k].wins / A.agg[k].games) * 100).toFixed(1).replace('.', ',') + ' п. п.').join(' · '));
    out.push(A, B);
  }
} else {
  for (const n of PLAYERS) { const R = series(n, GAMES, MARKET, ROUNDS, SEED); print(R, n + ' игрока(ов), ' + ROUNDS + ' раундов, ' + (MARKET ? 'с рыночными событиями' : 'без рыночных событий')); out.push(R); }
}
if (FAILLOG) console.log(Object.entries(FAILLOG).sort((a, b) => b[1] - a[1]).slice(0, 12));
console.log('\nВремя: ' + ((Date.now() - t0) / 1000).toFixed(0) + ' с');
if (arg('json', false)) require('fs').writeFileSync(arg('json'), JSON.stringify(out, null, 1));
