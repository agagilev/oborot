// Сколько даёт знание «концы цикла предопределены»: один игрок — «знаток» (скупает и застраивает клетки конца цикла),
// контроль — тот же игрок с той же стратегией без этого знания, на тех же раздачах.
//   node tools/hot_check.js [партий] [игроков] [раундов] [--refill 0 — правило до v1.3]
'use strict';
const { E, STRATS, playGame } = require('./sim.js');
const [G, N, R] = [+(process.argv[2] || 2000), +(process.argv[3] || 3), +(process.argv[4] || 32)];
const HOT = R >= 32 ? [8, 12, 16] : [8, 12];
const base = ['developer', 'industry', 'creditor', 'buyer', 'logist'];
base.forEach((k) => { STRATS['hot_' + k] = Object.assign({}, STRATS[k], { name: STRATS[k].name + '+знаток', hot: HOT, hotK: +(process.env.HOTK || 2.2) }); });
let rs = 5; const rnd = () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; };
const res = {}; base.forEach((k) => res[k] = { n: 0, plain: 0, know: 0, own: 0 });
const pool = ['buyer', 'developer', 'industry', 'cautious', 'logist', 'creditor'];
for (let g = 0; g < G; g++) {
  const k = base[g % base.length], seat = g % N;
  const others = pool.filter((x) => x !== k).sort(() => rnd() - 0.5).slice(0, N - 1);
  const keys = others.slice(); keys.splice(seat, 0, k);
  const seed = 4242 + g * 13;
  playGame(keys, seed, true, R); const w1 = E.state.result[0].id === seat;
  const kk = keys.slice(); kk[seat] = 'hot_' + k;
  playGame(kk, seed, true, R); const w2 = E.state.result[0].id === seat;
  const own = HOT.filter((x) => E.state.props[x].owner === seat).length;
  const r = res[k]; r.n++; r.plain += w1; r.know += w2; r.own += own;
}
const pc = (x) => (100 * x).toFixed(1) + '%';
console.log(`${G} пар партий, ${N} игрока, ${R} раундов${E.state.refillAt ? ', последняя карта цикла не играется (v1.3)' : ', играются все 8 карт (до v1.3)'}; клетки конца цикла: ${HOT.map((x) => E.CELLS[x].n).join(', ')}`);
let a = 0, b = 0, n = 0;
for (const k of base) { const r = res[k]; a += r.plain; b += r.know; n += r.n;
  console.log('  ' + STRATS[k].name.padEnd(12) + ' без знания ' + pc(r.plain / r.n).padStart(6) + ' → со знанием ' + pc(r.know / r.n).padStart(6) + '  (владеет в среднем ' + (r.own / r.n).toFixed(1) + ' из ' + HOT.length + ')'); }
console.log('  ВСЕГО: ' + pc(a / n) + ' → ' + pc(b / n) + ', прибавка ' + ((b - a) / n * 100).toFixed(1) + ' п. п.');
