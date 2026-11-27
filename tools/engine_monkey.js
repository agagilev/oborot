// Случайные партии через движок: на каждом шаге — случайное допустимое (и иногда недопустимое) действие.
// Проверяет инварианты, отсутствие исключений, неизменность состояния при отказе и что партия доходит до конца.
// Запуск из папки hub: node tools/engine_monkey.js data/engine.js [партий]
const E = require(require('path').resolve(process.argv[2]));
const GAMES = +(process.argv[3] || 300);
let mr = 12345; const R = (n) => { mr = (mr * 1103515245 + 12345) >>> 0; return (mr >>> 8) % n; };
const pick = (a) => a[R(a.length)];
const viol = []; const V = (g, S, m) => { if (viol.length < 40) viol.push('партия ' + g + ', р' + S.round + ' ' + S.stage + ': ' + m); };
const STAGES = ['card', 'blind', 'confirm', 'audit', 'act', 'buy', 'auction', 'news', 'biz', 'free', 'pickfree', 'pickmine', 'privat', 'san', 'taxcheck', 'over'];
const stats = { san: 0, sanPicks: 0, offers: 0, accepted: 0, counters: 0, lots: 0, lotSold: 0, privat: 0, market: 0 };

function check(g, S) {
  const n = S.players.length;
  if (!STAGES.includes(S.stage)) V(g, S, 'неизвестная стадия');
  if (S.round > S.rounds) V(g, S, 'раунд больше длины партии');
  for (const p of S.players) {
    if (!Number.isFinite(p.cash) || Math.round(p.cash) !== p.cash) V(g, S, p.name + ': наличные ' + p.cash);
    if (p.cash < 0) V(g, S, p.name + ': отрицательные наличные ' + p.cash);
    if (!p.bankrupt) { const all = p.hand.concat(p.discard).sort((a, b) => a - b).join(','); if (all !== '2,3,4,5,6,7,8,9') V(g, S, p.name + ': карты ' + all); }
    if (p.news.length > 2) V(g, S, p.name + ': резерв ' + p.news.length);
  }
  let gold = 0;
  for (const pos in S.props) { const s = S.props[pos], c = E.CELLS[pos];
    if (!(s.owner >= -1 && s.owner < n)) V(g, S, c.n + ': владелец ' + s.owner);
    if (s.owner >= 0 && S.players[s.owner].bankrupt) V(g, S, c.n + ': у банкрота');
    if (s.level > 0 && s.mort) V(g, S, c.n + ': залог с уровнями');
    if (s.level === 3) gold++; }
  if (gold > 18) V(g, S, 'холдингов > 18');
  const held = S.players.reduce((a, p) => a + p.news.length, 0);
  if (S.feed.length + S.newsDeck.length + S.newsDisc.length + held + (S.mkCards || []).length !== (S.deckN || E.NEWS_DECK.length)) V(g, S, 'карт новостей не ' + (S.deckN || E.NEWS_DECK.length));
  if (S.feed.some((i) => E.NEWS[i].t === 2)) V(g, S, 'рыночное событие осталось лежать в ленте');
  if (S.offer) { const o = S.offer; if (o.from === o.to || ![o.from, o.to].includes(o.wait) || S.players[o.from].bankrupt || S.players[o.to].bankrupt) V(g, S, 'неверное предложение ' + JSON.stringify(o));
    if (![o.from, o.to].includes(S.active)) V(g, S, 'предложение без активного игрока'); }
  if (S.auc && S.auc.seller >= 0 && S.auc.leader === S.auc.seller) V(g, S, 'продавец ставит на своих торгах');
  if (S.stage === 'privat' && !E.ENT_POS.some((x) => S.props[x].owner < 0)) V(g, S, 'приватизация без свободных предприятий');
  if (S.stage === 'confirm' && !S.pend) V(g, S, 'confirm без выбранной карты');
  if (S.stage === 'blind' && (!S.pair || S.pair.by === S.active || S.players[S.pair.by].bankrupt || S.pair.c.some((n) => !S.players[S.active].hand.includes(n)))) V(g, S, 'неверная пара карт ' + JSON.stringify(S.pair));
  if (S.stage !== 'blind' && S.pair) V(g, S, 'пара карт осталась вне выбора');
  if (S.stage === 'san' && (!S.san || !S.san.need.length || S.san.need.some((i) => S.players[i].bankrupt || !E.sanObjs(S.players[i]).length && S.san.pick[i] === undefined))) V(g, S, 'неверная санация ' + JSON.stringify(S.san));
  if (S.stage !== 'san' && S.san) V(g, S, 'санация осталась вне своей стадии');
  // учёт денег: сумма всех статей = изменение наличных с начала партии
  for (const p of S.players) { const sum = Object.values(p.led || {}).reduce((a, b) => a + b, 0);
    if (sum !== p.cash - p.start) V(g, S, p.name + ': учёт ' + sum + ' ≠ изменение наличных ' + (p.cash - p.start)); }
  if ((S.due || []).some((d) => d.pid !== S.active)) V(g, S, 'долг не у активного игрока');
}

function candidates(S, p) {
  const st = S.stage, out = [];
  if (E.dueOf(p).length) {   // нехватка денег: добрать и заплатить
    const mine = E.PROPS.filter((x) => S.props[x].owner === p.id);
    out.push({ a: 'settle' }, { a: 'settle' }, { a: 'restructure' }, { a: 'borrow' }, { a: 'borrow' });
    mine.forEach((x) => out.push({ a: 'mortgage', pos: x }, { a: 'sell', pos: x }));
    if (st === 'auction') out.push({ a: 'pass' });
    if (mine.length && R(8) === 0) out.push({ a: 'lot', pos: pick(mine), min: 10 + R(20) * 10 });
    if (R(10) === 0) out.push({ a: 'end' }, { a: 'buy' });
    return out;
  }
  if (st === 'san') {   // санация: выбирают все сразу — в любом порядке, с передумыванием и мусором
    S.san.need.forEach((i) => { const xs = E.sanObjs(S.players[i]); out.push({ who: i, a: 'sanPick', pos: pick(xs) }, { who: i, a: 'sanPick', pos: pick(xs) }); });
    out.push({ who: R(S.players.length), a: 'sanPick', pos: pick(E.PROPS) }, { a: 'end' });
    return out; }
  if (st === 'audit') out.push({ a: 'auditPay' }, { a: 'auditSkip' });
  if (st === 'taxcheck') out.push({ a: 'taxGo' }, { a: 'taxPay' }, { a: 'taxPay' });
  if (st === 'card') { p.hand.forEach((n) => out.push({ a: 'card', n }));
    for (let i = 0; i < 4; i++) out.push({ a: 'pair', cards: [pick(p.hand), pick(p.hand)] });
    if (R(20) === 0) out.push({ a: 'pair', cards: [p.hand[0]] }, { a: 'pair', cards: [1, 2] }); if (!p.reserveUsed) p.discard.forEach((n) => out.push({ a: 'reserveCard', n })); }
  if ((st === 'card' || st === 'blind') && R(3) === 0) { const q = pick(S.players); const mine = E.PROPS.filter((x) => S.props[x].owner === q.id);
    out.push({ a: 'react', kind: pick(['build', 'build', 'unmortgage', 'marketing', 'zzz']), pos: mine.length && R(5) ? pick(mine) : pick(E.PROPS), card: R(4) ? undefined : 'subsidy', who: q.id }); }
  if (st === 'blind') { out.push({ a: 'blind', i: 0 }, { a: 'blind', i: 1 }, { a: 'blind', i: 1 }, { a: 'blind', i: 0 });
    if (R(6) === 0) out.push({ a: 'unpair', who: S.active }, { a: 'blind', i: 2 }, { a: 'unpair' }); }
  if (st === 'confirm') out.push({ a: 'confirm' }, { a: 'confirm' }, { a: 'confirm' }, { a: 'back' });
  if (st === 'buy') out.push({ a: 'buy' }, { a: 'buy', credit: true }, { a: 'decline' });
  if (st === 'auction') out.push({ a: 'bid', step: 10 }, { a: 'bid', step: 50 }, { a: 'pass' }, { a: 'pass' });
  if (st === 'news') out.push({ a: 'news', k: R(3) });
  if (st === 'biz') { const free = E.ENT_POS.filter((x) => S.props[x].owner < 0); if (!free.length) out.push({ a: 'bizSkip' }); else out.push({ a: 'bizBuy', pos: pick(free) }, { a: 'bizBuy', pos: pick(free), credit: true }, { a: 'bizAuction', pos: pick(free) }); }
  if (st === 'pickfree') { const free = E.ENT_POS.filter((x) => S.props[x].owner < 0); free.forEach((x) => out.push({ a: 'pickFree', pos: x }, { a: 'pickFree', pos: x, credit: true })); out.push({ a: 'skip' }); }
  if (st === 'privat') { E.ENT_POS.filter((x) => S.props[x].owner < 0).forEach((x) => out.push({ a: 'privat', pos: x })); out.push({ a: 'privat', pos: 0 }); }
  if (st === 'pickmine') { E.ENT_POS.filter((x) => S.props[x].owner === p.id).forEach((x) => out.push({ a: 'pickMine', pos: x })); out.push({ a: 'skip' }); }
  if (st === 'free') {
    const mine = E.PROPS.filter((x) => S.props[x].owner === p.id);
    mine.forEach((x) => out.push({ a: 'build', pos: x }, { a: 'build', pos: x, credit: true }, { a: 'mortgage', pos: x }, { a: 'unmortgage', pos: x }, { a: 'sell', pos: x }));
    out.push({ a: 'borrow' }, { a: 'repay' }, { a: 'refi' }, { a: 'softloan' });
    p.news.forEach((id) => out.push({ a: 'play', id }));
    if (mine.length && R(6) === 0) out.push({ a: 'lot', pos: pick(mine), min: 10 + R(30) * 10 });
    S.contracts.filter((c) => c.kind === 'opt' && c.b === p.id).forEach((c) => out.push({ a: 'exercise', cid: c.id }));
    for (let i = 0; i < 6; i++) out.push({ a: 'end' });
  }
  // переговоры: предлагает активный или кто-то другой (тогда — активному)
  const others = S.players.filter((q) => q.id !== p.id && !q.bankrupt);
  if (others.length && R(5) === 0 && !S.offer) { const q = pick(others); const kind = pick(Object.keys(E.OFFER_KINDS));
    const [from, to] = R(3) === 0 ? [q, p] : [p, q];
    const pool = E.PROPS.filter((x) => S.props[x].owner === (E.OFFER_MINE[kind] ? from.id : to.id));
    if (pool.length) out.push({ who: from.id, a: 'offer', kind, to: to.id, pos: pick(pool), sum: R(40) * 10, term: kind.startsWith('opt') ? S.round + R(6) : R(4), pct: pick([25, 50]), strike: 100 + R(30) * 10 }); }
  if (S.offer) { const o = S.offer; out.push({ who: o.wait, a: 'offerAccept' }, { who: o.wait, a: 'offerAccept' }, { who: o.wait, a: 'offerReject' }, { who: o.wait, a: 'offerCounter', sum: R(40) * 10 }, { who: o.wait === o.from ? o.to : o.from, a: 'offerCancel' }); }
  // мусор: чужие и несуществующие действия — должны отклоняться без изменений
  if (R(10) === 0) out.push(pick([{ a: 'buy' }, { a: 'card', n: 1 }, { a: 'end' }, { a: 'zzz' }, { a: 'build', pos: 0 }, { a: 'confirm' }]));
  return out;
}

let steps = 0, rejected = 0, finished = 0, bankr = 0, maxSteps = 0, dues = 0, restr = 0;
const t0 = Date.now();
for (let g = 1; g <= GAMES; g++) {
  const n = 2 + R(4);
  const S0 = E.newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'И' + i })), rounds: pick([8, 16, 24]), seed: g, blind: R(4) > 0 });
  let S = S0, k = 0;
  while (!S.over && k < 20000) {
    k++; steps++;
    const pid = E.who(); const p = S.players[pid];
    const c = candidates(S, p); const a = pick(c);
    // иногда — действие от чужого игрока
    let from = R(15) === 0 ? R(n) : pid;
    if (a.who !== undefined) { from = a.who; delete a.who; }
    const before = JSON.stringify(S);
    let r;
    try { r = E.perform(from, a); } catch (e) { V(g, S, 'исключение на ' + JSON.stringify(a) + ': ' + e.stack.split('\n').slice(0, 3).join(' | ')); break; }
    if (r) { rejected++; if (JSON.stringify(S) !== before) V(g, S, 'отказ «' + r + '», но состояние изменилось: ' + JSON.stringify(a)); }
    else if (JSON.stringify(S) === before) V(g, S, 'действие принято, но ничего не изменилось: ' + JSON.stringify(a));
    // сохранение и загрузка — как после перезапуска ведущего
    if (k % 50 === 0) { S = E.load(JSON.parse(JSON.stringify(S))); }
    if (!r && a.a === 'settle') dues++;
    if (!r && a.a === 'offer') stats.offers++; if (!r && a.a === 'offerAccept') stats.accepted++; if (!r && a.a === 'offerCounter') stats.counters++;
    if (!r && a.a === 'lot') stats.lots++; if (!r && a.a === 'privat') stats.privat++;
    if (!r) { const n0 = JSON.parse(before).logN || 0; const fresh = S.log.filter((x) => x.n > n0);
      stats.market += fresh.filter((x) => x.t.startsWith('📢')).length; stats.lotSold += fresh.filter((x) => x.t.includes('покупает на торгах')).length; }
    if (!r && a.a === 'restructure') restr++;
    if (!r && a.a === 'sanPick') { stats.sanPicks++; if (S.stage !== 'san') stats.san++; }
    check(g, S);
  }
  maxSteps = Math.max(maxSteps, k);
  if (S.over) finished++; else V(g, S, 'партия не закончилась за ' + k + ' шагов');
  bankr += S.players.filter((p) => p.bankrupt).length;
}
console.log('Санаций: ' + stats.san + ', выборов: ' + stats.sanPicks);
console.log('Переговоры: предложений ' + stats.offers + ', принято ' + stats.accepted + ', встречных ' + stats.counters + ' · торги: ' + stats.lots + ', продано ' + stats.lotSold + ' · рыночных событий ' + stats.market + ', приватизаций ' + stats.privat);
console.log(`Партий: ${GAMES}, доиграно: ${finished}, шагов: ${steps} (макс. в партии ${maxSteps}), отказов: ${rejected}, оплачено нехваток: ${dues}, реструктуризаций и банкротств по нехватке: ${restr}, банкротств: ${bankr}, ${((Date.now() - t0) / 1000).toFixed(1)} с`);
if (viol.length) { console.log('НАРУШЕНИЯ:'); viol.forEach((v) => console.log('  ' + v)); process.exit(1); }
console.log('Нарушений нет');
