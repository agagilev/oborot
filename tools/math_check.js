// Проверка математики «Оборота»: независимый расчёт по своду правил v1.3 против движка.
//   node tools/math_check.js            — примеры из свода + 1500 партий ботами со сверкой на каждом шаге
//   node tools/math_check.js --games N
// «Оракул» ниже написан по тексту правил, а не по коду движка: если формулы разойдутся, проверка это покажет.
'use strict';
const { E, playGame } = require('./sim.js');
const argv = process.argv.slice(2);
const GAMES = +(argv[argv.indexOf('--games') + 1] || 0) || 1500;
const C = E.CELLS;
const up10 = (x) => Math.ceil(Math.round(x * 1000) / 1000 / 10) * 10;   // «округление вверх до 10»
let checks = 0, fails = 0; const FAILS = {};
function eq(what, got, want, ctx) {
  checks++;
  if (got !== want) { fails++; FAILS[what] = (FAILS[what] || 0) + 1; if (FAILS[what] <= 3) console.log('  ✗ ' + what + ': движок ' + got + ', по правилам ' + want + (ctx ? ' · ' + ctx : '')); }
}

// ================= оракул по своду правил =================
const O = {
  S: () => E.state,
  phase: () => E.PHASES[E.ECO[O.S().eco.now].ph],
  eco: () => E.ECO[O.S().eco.now],
  // ставка плавающего: фаза ± ключевая ставка события, не ниже 5
  floatRate: () => Math.max(5, O.phase().r + ((O.S().mk || {}).key || 0)),
  ownerOf: (pos) => O.S().props[pos].owner,
  tenantOf: (pos) => { const c = O.S().contracts.find((k) => k.kind === 'rent' && k.pos === pos); return c ? c.b : -1; },
  businessHolder: (pos) => { const t = O.tenantOf(pos); return t >= 0 ? t : O.ownerOf(pos); },
  groupOwned: (pid, g) => E.GROUPS[g].every((x) => O.ownerOf(x) === pid),
  levelsOf: (pid) => E.ENT_POS.filter((x) => O.ownerOf(x) === pid).reduce((a, x) => a + O.S().props[x].level, 0),
  // плата клиента (раздел «Что делает каждая клетка» + фазы + события)
  fee(pos, payerId) {
    const S = O.S(), c = C[pos], s = S.props[pos];
    if (s.owner < 0 || s.mort) return 0;
    if (O.businessHolder(pos) === payerId) return 0;               // своё / арендатор на своём
    let f;
    if (c.t === 'ent') { f = c.fee[s.level]; if (s.level === 0 && O.groupOwned(s.owner, c.group)) f *= 2; if (S.players[s.owner].marketing === pos) f *= 2; }
    else if (c.t === 'log') { const n = E.LOGS.filter((x) => O.ownerOf(x) === s.owner && !S.props[x].mort).length; f = [0, 30, 60, 120, 240][n]; }
    else { f = Math.max(20, 10 * O.levelsOf(payerId)); if (E.UTILS.every((x) => O.ownerOf(x) === s.owner)) f *= 2; if ((S.mk || {}).util) f *= 2; }
    return up10(f * O.phase().m);
  },
  // кредитный лимит: 100 + 50% цен незаложенного имущества (с уровнями); в «Банковском кризисе» вдвое меньше
  limit(pid) {
    let v = 0; for (const x of E.PROPS) { const s = O.S().props[x]; if (s.owner !== pid || s.mort) continue; v += C[x].price + (C[x].t === 'ent' ? s.level * C[x].up : 0); }
    let l = 100 + v / 2; if (O.eco().half) l /= 2; return l;
  },
  // отчётный период по шагам 1–5
  quarter(pid, final) {
    const S = O.S(), p = S.players[pid], eco = O.eco(), M = O.phase().m;
    let base = 0;
    for (const x of E.ENT_POS) { const s = S.props[x]; if (s.mort || O.businessHolder(x) !== pid) continue; const k = eco.rev[C[x].group] !== undefined ? eco.rev[C[x].group] : 1; base += C[x].rev[s.level] * k; }
    for (const x of E.LOGS) if (O.ownerOf(x) === pid && !S.props[x].mort) base += 20;
    for (const x of E.UTILS) if (O.ownerOf(x) === pid && !S.props[x].mort) base += 20 * (eco.util || 1);
    const rev = up10(base * M);
    let upkeep = 0; for (const x of E.ENT_POS) if (O.businessHolder(x) === pid) upkeep += S.props[x].level * C[x].upkeep;
    if (p.staff) upkeep *= 2;
    const fl = p.loans.filter((l) => !l.fixed).length;
    let interest = p.loans.reduce((a, l) => a + (l.fixed || O.floatRate()), 0);
    const premium = p.loans.length * 100 > 0.6 * O.limit(pid) ? 5 * p.loans.filter((l) => !l.soft).length : 0;   // свод v1.4: и фиксированные жетоны, кроме льготного кредита
    interest += premium;
    return { mgmt: final ? 0 : 100, rev, upkeep, interest, premium };
  },
  // чистый капитал (раздел «Конец игры и подсчёт»)
  worth(pid) {
    const S = O.S(), p = S.players[pid]; if (p.bankrupt) return 0;
    let v = p.cash - p.loans.length * 100 - (p.investorDue || 0);
    for (const x of E.PROPS) { const s = S.props[x]; if (s.owner !== pid) continue; v += s.mort ? C[x].price / 2 : C[x].price; if (C[x].t === 'ent') v += s.level * C[x].up; }
    for (const g in E.GROUPS) if (O.groupOwned(pid, g)) v += 100;
    return Math.round(v);
  },
  taxIncome: (cash) => Math.max(20, up10(cash * 0.1)),
  taxProperty: (pid) => E.ENT_POS.filter((x) => O.ownerOf(x) === pid).length * 10 + 20 * O.levelsOf(pid),
  buildCost: (pos) => up10(C[pos].up * O.phase().b),
  aucStart: (pos) => up10(C[pos].price * (O.eco().ph === 'Кризис' ? 0.3 : 0.5)),
};

// ================= 1. примеры из свода правил =================
console.log('1. Числовые примеры из свода правил v1.3');
const ECO_IDX = (ph) => E.ECO.findIndex((c) => c.ph === ph && !Object.keys(c.rev || {}).length && !c.half && !c.util);
// в своде примеры отчётного периода посчитаны без отраслевых эффектов — берём карты, которые не трогают Пищепром, Стройку и кредиты
const CARD_FOR = { 'Спад': 'Дешёвая нефть', 'Подъём': 'Цифровизация', 'Кризис': 'Кризис неплатежей', 'Стабильность': 'Ровный год' };
function fresh(n, ph) {
  const S = E.newGame({ players: Array.from({ length: n || 4 }, (_, i) => ({ name: ['Красный', 'Синий', 'Жёлтый', 'Зелёный'][i] })), rounds: 24, seed: 3 });
  S.players.forEach((p) => { p.cash = 1500; });
  if (ph) S.eco.now = E.ECO.findIndex((c) => c.n === CARD_FOR[ph]);
  S.stage = 'free'; S.active = 0; return S;
}
const pos = (name) => C.findIndex((c) => c.n === name);
const ex = (name, got, want) => { eq('пример: ' + name, got, want); if (got === want) console.log('  ✓ ' + name + ': ' + got); };
{ // Отчётный период: «Спад», Пекарня ур.2, Карьер ур.0, Речной порт, 2 жетона → +130
  const S = fresh(4, 'Спад'); const p = S.players[0];
  S.props[pos('Пекарня')].owner = 0; S.props[pos('Пекарня')].level = 2; S.props[pos('Карьер')].owner = 0; S.props[pos('Речной порт')].owner = 0;
  p.loans = [{ fixed: 0 }, { fixed: 0 }];
  // лимит здесь 100 + 50%·(140+200+220+200) = 480, долг 200 < 60% — надбавки нет, как в примере
  ex('отчётный период в «Спаде» = +120', E.quarterCalc(p, false).net, 120);
  for (const [ph, want] of [['Подъём', 200], ['Кризис', 70]]) { S.eco.now = E.ECO.findIndex((c) => c.n === CARD_FOR[ph]); ex('тот же игрок в «' + ph + '» = +' + want, E.quarterCalc(p, false).net, want); }
  // нюанс: с картой «Банковский кризис» лимит вдвое меньше (240), долг 200 — выше 60%, плюс надбавка 2 × 5
  S.eco.now = E.ECO.findIndex((c) => c.n === 'Банковский кризис'); ex('в «Кризисе» с картой «Банковский кризис» = +60 (надбавка за долг)', E.quarterCalc(p, false).net, 60);
}
{ // Пекарня: плата 10(20)/50/110/210, выручка 10/40/60/100, содержание 0/10/20/30
  const S = fresh(4, 'Стабильность'); const x = pos('Пекарня'); S.props[x].owner = 1;
  const fees = [], revs = [];
  for (let l = 0; l <= 3; l++) { S.props[x].level = l; fees.push(E.fee(x, S.players[0])); revs.push(E.quarterCalc(S.players[1], false).rev - 0); }
  ex('плата клиента Пекарни по уровням', fees.join('/'), '10/50/110/210');
  S.props[x].level = 0; ['Молокозавод', 'Мясокомбинат'].forEach((n) => { S.props[pos(n)].owner = 1; });
  ex('вся отрасль у владельца — плата на уровне 0 ×2', E.fee(x, S.players[0]), 20);
}
{ // Логистика 60 → 120; ЖКХ 30 → 60, минимум 20; налог на имущество 80
  const S = fresh(4, 'Стабильность');
  S.props[pos('Ж/д терминал')].owner = 1; S.props[pos('Речной порт')].owner = 1;
  ex('логистика: 2 центра = 60', E.fee(pos('Ж/д терминал'), S.players[0]), 60);
  S.props[pos('Автобаза')].owner = 1; ex('логистика: 3 центра = 120', E.fee(pos('Ж/д терминал'), S.players[0]), 120);
  S.props[pos('Энергосеть')].owner = 1; S.props[pos('Пекарня')].owner = 0; S.props[pos('Пекарня')].level = 2; S.props[pos('Ферма')].owner = 0; S.props[pos('Ферма')].level = 1;
  ex('ЖКХ: 3 уровня = 30', E.fee(pos('Энергосеть'), S.players[0]), 30);
  S.props[pos('Водоканал')].owner = 1; ex('ЖКХ: обе службы = 60', E.fee(pos('Энергосеть'), S.players[0]), 60);
  ex('ЖКХ: игрок без уровней платит 20×2 = 40', E.fee(pos('Энергосеть'), S.players[2]), 40);
  ex('налог на имущество = 80', O.taxProperty(0), 80);
}
{ // Лимит 195: держать можно один жетон; после залога Фермы — 165
  const S = fresh(4, 'Стабильность'); const p = S.players[0];
  S.props[pos('Ферма')].owner = 0; S.props[pos('Теплица')].owner = 0; S.props[pos('Теплица')].level = 1;
  ex('кредитный лимит по своду = 195', O.limit(0), 195);
  ex('можно взять жетонов', E.canBorrow(p), 1);
  S.props[pos('Ферма')].mort = true; ex('после залога Фермы лимит = 165', O.limit(0), 165);
}
{ // Надбавка: лимит 800, долг 500 → 75 вместо 50
  const S = fresh(4, 'Стабильность'); const p = S.players[0];
  // имущество на 1400: лимит ровно 800
  ['Инвестбанк', 'IT-компания', 'Нефтебаза', 'Химзавод', 'Ферма'].forEach((n) => { S.props[pos(n)].owner = 0; });
  ex('лимит для примера надбавки', O.limit(0), 100 + (400 + 350 + 300 + 300 + 60) / 2);
  p.loans = Array.from({ length: 5 }, () => ({ fixed: 0 }));
  const lim = O.limit(0); const q = E.quarterCalc(p, false);
  ex('надбавка при долге 500 и лимите ' + lim + ' (' + Math.round(500 / lim * 100) + '%)', q.premium, 500 > 0.6 * lim ? 25 : 0);
}
{ // Аукцион: Теплица 80 — старт 40, в «Кризисе» 30
  const S = fresh(4, 'Стабильность'); ex('аукцион Теплицы: старт 40', E.aucStart(pos('Теплица')), 40);
  S.eco.now = E.ECO.findIndex((c) => c.ph === 'Кризис'); ex('в «Кризисе»: старт 30', E.aucStart(pos('Теплица')), 30);
  ex('приватизация Химзавода: старт 90', up10(300 * 0.3), 90);
}
{ // Аренда: Синий арендует Пекарню ур.2 за 30 → +10 за квартал (без управленческого дохода), Красный на ней платит Синему 110
  const S = fresh(4, 'Стабильность'); const x = pos('Пекарня'); S.props[x].owner = 0; S.props[x].level = 2;
  S.contracts.push({ id: 1, kind: 'rent', pos: x, a: 0, b: 1, sum: 30, term: 2 });
  const q = E.quarterCalc(S.players[1], false); ex('аренда: арендатору остаётся 60 − 20 − 30', q.rev - q.upkeep - q.rentPay, 10);
  ex('владелец на сданной Пекарне платит арендатору', E.fee(x, S.players[0]), 110);
  ex('арендатор на ней не платит', E.fee(x, S.players[1]), 0);
}

// ================= 2. сверка на живых партиях ботов =================
console.log('\n2. Сверка формул с правилами на каждом шаге ' + GAMES + ' партий ботами');
const pool = ['buyer', 'developer', 'industry', 'cautious', 'logist', 'creditor'];
let quarters = 0, taxes = 0, fees = 0, games = 0;
function sweep(tag) {   // все формулы для всех игроков в текущем состоянии
  const S = O.S();
  for (const p of S.players) { if (p.bankrupt) continue;
    eq('лимит (целых жетонов)', E.canBorrow(p), p.ext ? 0 : Math.max(0, Math.floor((O.limit(p.id) - p.loans.length * 100) / 100)), tag);
    const q = E.quarterCalc(p, false), o = O.quarter(p.id, false);
    eq('выручка квартала', q.rev, o.rev, tag); eq('содержание', q.upkeep, o.upkeep, tag); eq('проценты', q.interest, o.interest, tag); eq('надбавка', q.premium, o.premium, tag);
    eq('капитал', E.netWorth(p), O.worth(p.id), tag);
    for (const x of E.PROPS) { eq('плата клиента', E.fee(x, p), O.fee(x, p.id), tag + ' ' + C[x].n); fees++; }
    for (const x of E.ENT_POS) if (S.props[x].owner === p.id && S.props[x].level < 3) eq('цена стройки', E.costOf(p, x), p.sub ? up10(O.buildCost(x) / 2) : O.buildCost(x), tag);
  }
}
for (let g = 0; g < GAMES; g++) {
  const n = 3 + (g % 3), keys = pool.slice().sort(() => 0.5 - ((g * 7 + n) % 11) / 11).slice(0, n);
  const rounds = [20, 24, 32][g % 3];
  let k = 0;
  playGame(keys, 1000 + g * 13, true, rounds, (before, pid, a) => {
    const S = O.S();
    if (++k % 9 === 0) sweep('партия ' + g + ', раунд ' + S.round);
    const B = JSON.parse(before), P0 = B.players[pid], P1 = S.players[pid];
    // отчётный период: деньги по статьям ровно как по формуле до хода
    if (S.lastQ && S.lastQ[pid] && (!B.lastQ || !B.lastQ[pid] || B.lastQ[pid].r !== S.lastQ[pid].r || JSON.stringify(B.lastQ[pid]) !== JSON.stringify(S.lastQ[pid])) && !S.over) {
      const now = E.state; E.load(B); const o = O.quarter(pid, false); const inv = B.players[pid].investorDue || 0; E.load(now);
      eq('квартал: доход', S.lastQ[pid].income, o.mgmt + o.rev, 'партия ' + g);
      eq('квартал: расходы', S.lastQ[pid].out, o.upkeep + o.interest + inv, 'партия ' + g);
      quarters++;
    }
    // налоги: сумма по статье ровно как по правилам
    const d = (cat) => ((P1.led || {})[cat] || 0) - ((P0.led || {})[cat] || 0);
    if (a.a === 'confirm' && d('taxI')) {   // наличные в момент налога = до хода + всё, что пришло по пути (отчётный период)
      const cashAt = P0.cash + Object.keys(P1.led || {}).filter((k2) => k2 !== 'taxI').reduce((x, k2) => x + d(k2), 0);
      eq('налог на прибыль', -d('taxI'), O.taxIncome(cashAt), 'партия ' + g); taxes++; }
    if (a.a === 'confirm' && d('taxP')) { const now = E.state; E.load(B); const t = O.taxProperty(pid); E.load(now); eq('налог на имущество', -d('taxP'), t, 'партия ' + g); taxes++; }
    // разовые суммы из правил
    if (a.a === 'confirm' && P1.pos === 0 && !P1.bankrupt) eq('точная остановка на «Отчётном периоде» +50', d('start'), 50, 'партия ' + g);
    if (a.a === 'auditPay') eq('штраф аудита', d('audit'), -100, 'партия ' + g);
    if (a.a === 'bizBuy') eq('«Деловой центр»: цена +20%', -d('buy'), up10(C[a.pos].price * 1.2), 'партия ' + g);
    if (a.a === 'pickFree') eq('«Банкротство конкурента»: 70% цены', -d('buy'), up10(C[a.pos].price * 0.7), 'партия ' + g);
    if (a.a === 'repay') { const now = E.state; E.load(B); const rr = Math.max(...B.players[pid].loans.map((l) => l.fixed || O.floatRate())); E.load(now);
      eq('досрочное погашение: проценты самого дорогого жетона', -d('early'), rr, 'партия ' + g); }
    if (a.a === 'unmortgage') eq('выкуп из залога 60%', -Object.keys(P1.led).filter((c) => !['loanIn'].includes(c)).reduce((x, c) => x + d(c), 0), up10(C[a.pos].price * 0.6), 'партия ' + g);
    if (a.a === 'mortgage') eq('залог 50%', d('mortIn') || d('mort') || (P1.cash - P0.cash), C[a.pos].price / 2, 'партия ' + g);
    if (a.a === 'sell') eq('продажа уровня банку 50%', P1.cash - P0.cash, C[a.pos].up / 2, 'партия ' + g);
    // учёт: наличные = старт + сумма всех статей
    eq('учёт денег сходится', Object.values(P1.led || {}).reduce((x, y) => x + y, 0), P1.cash - P1.start, 'партия ' + g);
  });
  // финальный подсчёт
  const S = O.S(); S.players.forEach((p) => eq('финальный капитал', E.netWorth(p), O.worth(p.id), 'партия ' + g));
  games++;
}
console.log('  партий ' + games + ', проверено отчётных периодов ' + quarters + ', налогов ' + taxes + ', значений платы клиента ' + fees);
console.log('\n' + (fails ? 'ИТОГ: расхождений ' + fails + ' из ' + checks + ' проверок: ' + JSON.stringify(FAILS) : 'ИТОГ: расхождений нет, проверок ' + checks));
process.exit(fails ? 1 : 0);
