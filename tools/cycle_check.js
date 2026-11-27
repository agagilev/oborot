// Проверка гипотезы «конец цикла карт предопределён»: 8 карт = 44 шага, поэтому после каждого цикла
// фишка сдвигается ровно на +4 от старта: клетки 4, 8, 12, 16, 20… Насколько часто сюда попадают и даёт ли владение ими преимущество?
//   node tools/cycle_check.js [партий] [игроков] [раундов]
'use strict';
const { E, playGame } = require('./sim.js');
const [GAMES, N, ROUNDS] = [+(process.argv[2] || 3000), +(process.argv[3] || 3), +(process.argv[4] || 32)];
const C = E.CELLS;
const land = new Array(40).fill(0), landEnd = new Array(40).fill(0);
const own = {}, ownWin = {}; let games = 0, ends = 0, endsOnGrid = 0;
const pool = ['buyer', 'developer', 'industry', 'cautious', 'logist', 'creditor'];
let rs = 7; const rnd = () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; };
for (let g = 0; g < GAMES; g++) {
  const keys = pool.slice().sort(() => rnd() - 0.5).slice(0, N);
  playGame(keys, 5000 + g * 31, true, ROUNDS, (before, pid, a) => {
    if (a.a !== 'confirm') return;
    const S = E.state, p = S.players[pid];
    land[p.pos]++;
    if (p.hand.length === (E.state.refillAt === undefined ? 1 : E.state.refillAt)) { landEnd[p.pos]++; ends++; if (p.pos % 4 === 0) endsOnGrid++; }   // последняя карта цикла сыграна
  });
  const S = E.state, w = S.result[0].id;
  for (const x of E.PROPS) { const o = S.props[x].owner; if (o < 0) continue; own[x] = (own[x] || 0) + 1; if (o === w) ownWin[x] = (ownWin[x] || 0) + 1; }
  games++;
}
const tot = land.reduce((a, b) => a + b, 0);
console.log(`${GAMES} партий, ${N} игрока, ${ROUNDS} раундов`);
console.log('\nКуда фишка встаёт последней картой цикла (доля от ' + ends + ' концов цикла):');
landEnd.map((v, i) => [i, v]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 10)
  .forEach(([i, v]) => console.log('  ' + String(i).padStart(2) + ' ' + C[i].n.padEnd(22) + (100 * v / ends).toFixed(1).padStart(5) + '%'));
console.log('  на клетках 4, 8, 12… (кратных 4): ' + (100 * endsOnGrid / ends).toFixed(1) + '%');
console.log('\nПопадания на клетку за партию (все ходы), среднее по полю ' + (tot / 40 / games).toFixed(2) + ':');
const rows = land.map((v, i) => [i, v / games]).sort((a, b) => b[1] - a[1]);
rows.slice(0, 12).forEach(([i, v]) => console.log('  ' + String(i).padStart(2) + ' ' + C[i].n.padEnd(22) + v.toFixed(2).padStart(6) + (i % 4 === 0 ? '  ← конец цикла' : '')));
console.log('  …реже всего: ' + rows.slice(-5).map(([i, v]) => C[i].n + ' ' + v.toFixed(2)).join(', '));
console.log('\nВладелец объекта в конце партии — как часто он победитель (ожидаемо ' + (100 / N).toFixed(1) + '% без связи):');
E.PROPS.map((x) => [x, (ownWin[x] || 0) / (own[x] || 1), own[x] || 0]).sort((a, b) => b[1] - a[1])
  .forEach(([x, r, n]) => console.log('  ' + String(x).padStart(2) + ' ' + C[x].n.padEnd(22) + (100 * r).toFixed(1).padStart(5) + '%' + (x % 4 === 0 ? '  ← конец цикла' : '')));
