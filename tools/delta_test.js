// Проверка: изменения (diff) + применение (applyDelta) дают на телефоне то же состояние, что у ведущего.
const path = require('path');
const E = require(path.resolve(process.argv[2], 'engine.js'));
const N = require(path.resolve(process.argv[2], 'net.js'));
let mr = 99; const R = (n) => { mr = (mr * 1103515245 + 12345) >>> 0; return (mr >>> 8) % n; };
const clone = (x) => JSON.parse(JSON.stringify(x));
const trim = (G) => { const g = clone(G); if (g.S) g.S.log = g.S.log.slice(0, 40); return g; };
let bad = 0, deltas = 0, bytes = 0, full = 0;
for (let g = 1; g <= 40; g++) {
  const n = 2 + R(4);
  const G = { v: 1, mode: 'game', seats: [], rounds: 16, S: E.newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'И' + i })), rounds: 16, seed: g }) };
  let prev = clone(G); let phone = trim(G);
  for (let k = 0; k < 3000 && !G.S.over; k++) {
    const S = G.S; const p = S.players[E.who()];
    const opts = { audit: [{ a: 'auditPay' }, { a: 'auditSkip' }], card: S.blind && p.hand.length > 1 ? [{ a: 'pair', cards: [p.hand[0], p.hand[p.hand.length - 1]] }, { a: 'pair', cards: [p.hand[1], p.hand[0]] }] : p.hand.map((n) => ({ a: 'card', n })), blind: [{ a: 'blind', i: 0 }, { a: 'blind', i: 1 }], confirm: [{ a: 'confirm' }],
      buy: [{ a: 'buy', credit: true }, { a: 'buy' }, { a: 'decline' }], auction: [{ a: 'bid', step: 10 }, { a: 'pass' }], news: [{ a: 'news', k: R(3) }],
      biz: [{ a: 'bizSkip' }].concat(E.ENT_POS.filter((x) => S.props[x].owner < 0).map((x) => ({ a: 'bizBuy', pos: x, credit: R(2) === 0 }))),
      pickfree: [{ a: 'skip' }], pickmine: [{ a: 'skip' }],
      free: [{ a: 'end' }, { a: 'end' }, { a: 'borrow' }].concat(E.ENT_POS.map((x) => ({ a: 'build', pos: x, credit: R(2) === 0 }))) }[S.stage] || [{ a: 'end' }];
    // этап 3: торги и переговоры
    if (S.stage === 'free') { const mine = E.PROPS.filter((x) => S.props[x].owner === p.id), q = S.players.find((x) => x.id !== p.id && !x.bankrupt);
      if (mine.length) opts.push({ a: 'lot', pos: mine[R(mine.length)], min: 50 });
      if (mine.length && q) opts.push({ a: 'offer', kind: 'sell', to: q.id, pos: mine[0], sum: 50 }); }
    if (S.stage === 'privat') opts.push(...E.ENT_POS.filter((x) => S.props[x].owner < 0).map((x) => ({ a: 'privat', pos: x })));
    let actor = p.id, act = opts[R(opts.length)];
    if (S.offer && R(2)) { actor = S.offer.wait; act = { a: R(3) ? 'offerAccept' : 'offerReject' }; }
    const r = E.perform(actor, act);
    if (r) continue;
    G.v++;
    const d = N.diff(prev, G); deltas++; bytes += JSON.stringify(d).length; full += JSON.stringify(trim(G)).length;
    N.applyDelta(phone, JSON.parse(JSON.stringify(d)));
    // сравнение без журнала (у телефона он короче), журнал — по последним 40 записям
    const a = clone(G), b = clone(phone); a.S.log = a.S.log.slice(0, 40); b.S.log = b.S.log.slice(0, 40);
    if (JSON.stringify(a) !== JSON.stringify(b)) { if (bad++ < 3) { console.log('расхождение, партия', g, 'шаг', k); for (const key in a.S) if (JSON.stringify(a.S[key]) !== JSON.stringify(b.S[key])) console.log('  S.' + key); } phone = trim(G); }
    prev = clone(G);
  }
}
console.log(`изменений: ${deltas}, средний размер изменения ${Math.round(bytes / deltas)} Б против полного состояния ${Math.round(full / deltas)} Б, расхождений: ${bad}`);
process.exit(bad ? 1 : 0);
