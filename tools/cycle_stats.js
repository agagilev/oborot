'use strict';
const { E, playGame } = require('./sim.js');
const [GAMES, N, ROUNDS] = [+process.argv[2], +process.argv[3], +process.argv[4]];
const C = E.CELLS, land = new Array(40).fill(0), feeAt = new Array(40).fill(0);
const pool = ['buyer', 'developer', 'industry', 'cautious', 'logist', 'creditor'];
let rs = 11; const rnd = () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; };
let q = 0, sameCell = 0, cycEnds = 0, wins = {}, seen = {};
const seat = new Array(N).fill(0);
for (let g = 0; g < GAMES; g++) {
  const keys = pool.slice().sort(() => rnd() - 0.5).slice(0, N);
  const endsAt = {};
  playGame(keys, 9000 + g * 17, true, ROUNDS, (before, pid, a) => {
    if (a.a !== 'confirm') return;
    const S = E.state, p = S.players[pid], B = JSON.parse(before);
    land[p.pos]++;
    const paid = -(((p.led || {}).feeOut || 0) - ((B.players[pid].led || {}).feeOut || 0));
    if (paid > 0) feeAt[p.pos] += paid;
    if (p.hand.length === (S.refillAt === undefined ? 1 : S.refillAt)) { cycEnds++; const k = S.round + ':' + p.pos; endsAt[k] = (endsAt[k] || 0) + 1; }
  });
  for (const k in endsAt) if (endsAt[k] > 1) sameCell += endsAt[k];
  const S = E.state; S.players.forEach((p, i) => { q += (p.led.mgmt || 0) / 100; seen[keys[i]] = (seen[keys[i]] || 0) + 1; });
  wins[keys[S.result[0].id]] = (wins[keys[S.result[0].id]] || 0) + 1; seat[S.result[0].id]++;
}
const props = E.PROPS.map((x) => land[x] / GAMES), avg = props.reduce((a, b) => a + b, 0) / props.length;
const top = E.PROPS.map((x) => [x, land[x] / GAMES]).sort((a, b) => b[1] - a[1]).slice(0, 4);
const feeTot = feeAt.reduce((a, b) => a + b, 0), feeTop = E.PROPS.map((x) => feeAt[x]).sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0);
const pc = (x) => (100 * x).toFixed(1) + '%';
console.log('попаданий на объект за партию: среднее ' + avg.toFixed(2) + ', самые посещаемые: ' + top.map(([x, v]) => C[x].n + ' ' + v.toFixed(2)).join(', '));
console.log('разброс посещений объектов (макс/среднее): ' + (top[0][1] / avg).toFixed(2) + ' · доля платы клиентов на 4 самых «доходных» клетках: ' + pc(feeTop / feeTot));
console.log('концов цикла «все на одной клетке в один раунд»: ' + pc(sameCell / cycEnds) + ' · отчётных периодов на игрока: ' + (q / GAMES / N).toFixed(2));
console.log('победы мест: ' + seat.map((v, i) => (i + 1) + '-й ' + pc(v / GAMES)).join(' · '));
console.log('победы стратегий: ' + Object.keys(seen).sort((a, b) => wins[b] / seen[b] - wins[a] / seen[a]).map((k) => require('./sim.js').STRATS[k].name + ' ' + pc((wins[k] || 0) / seen[k])).join(' · '));
