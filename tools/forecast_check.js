// Прогноз отчётного периода на телефоне против факта (3 колонки: «Сейчас», «С раунда N», «Финал»)
// Сверка: прогноз на телефоне (quarterCalc в начале хода и в момент хода) против фактического отчётного периода
process.argv = ['n', 's'];
const { E, STRATS, playGame } = require('./sim.js'); const K = Object.keys(STRATS);
const parse = (t) => { const m = t.match(/квартал ([+−])([\d\s ]+) =/); return m ? (m[1] === '−' ? -1 : 1) * +m[2].replace(/\D/g, '') : null; };
const st = { n: 0, sameTurnDiff: 0, startDiff: 0, phaseChanged: 0, final: 0, finalDiff: 0, ex: [] };
const perf = E.perform; let snap = {};
E.perform = function (pid, a) {
  const S = E.state;
  if (S.stage === 'card' && S.active === pid && !snap[pid + ':' + S.round]) { const p = S.players[pid]; snap[pid + ':' + S.round] = { q: E.quarterCalc(p, false).net, eco: S.eco.now }; }
  let pre = null; if (a.a === 'confirm' && S.pend) { const p = S.players[S.active]; pre = { q: E.quarterCalc(p, false), cash: p.cash, eco: S.eco.now, logN: S.logN, r: S.round, pid: S.active }; }
  const res = perf.call(this, pid, a);
  if (pre && !res) { const S2 = E.state; const ent = S2.log.filter((l) => l.n > pre.logN && l.t.startsWith('📊 ' + S2.players[pre.pid].name + ':'));
    for (const l of ent) { const act = parse(l.t); if (act === null) continue; st.n++;
      if (act !== pre.q.net) { st.sameTurnDiff++; if (st.ex.length < 6) st.ex.push({ r: pre.r, fc: pre.q.net, act, t: l.t }); }
      const s0 = snap[pre.pid + ':' + pre.r]; if (s0) { if (s0.q !== act) st.startDiff++; } } }
  return res;
};
for (let g = 0; g < 400; g++) { snap = {}; const keys = [0, 1, 2, 3].map((i) => K[(g + i * 2) % K.length]); playGame(keys, 300 + g * 7919, true, 24);
  // финальный отчётный период: прогноз (как на телефоне в последнем раунде) против факта
}
console.log('отчётных периодов', st.n, '| прогноз в момент хода ≠ факт:', st.sameTurnDiff, '| прогноз в начале хода ≠ факт:', st.startDiff);
st.ex.forEach((x) => console.log(x));

const st2 = { n: 0, diff: 0, ex: [], fin: 0, finDiff: 0, finEx: [] };
const perf2 = E.perform;
E.perform = function (pid, a) {
  const S = E.state; let pre = null;
  if (a.a === 'end' && S.round < S.rounds) { const nx = E.ECO[S.eco.next]; pre = { r: S.round, h: S.eco.hist.length, nx, q: S.players.map((p) => p.bankrupt ? null : E.quarterCalc(p, false, nx.ph, nx)) }; }
  let fin = null; if (a.a === 'end' && S.round === S.rounds) fin = S.players.map((p) => p.bankrupt ? null : { q: E.quarterCalc(p, true).net, logN: S.logN });   // колонка «Финал» на телефоне
  const res = perf2.call(this, pid, a);
  const S2 = E.state;
  if (pre && !res && S2.eco.hist.length > pre.h) /* фаза сменилась (длина фазы 3–6 раундов) */ S2.players.forEach((p, i) => { if (!pre.q[i]) return; const now = E.quarterCalc(p, false); st2.n++;
    if (now.net !== pre.q[i].net) { st2.diff++; if (st2.ex.length < 8) st2.ex.push({ card: pre.nx.n, прогноз: pre.q[i].net, факт: now.net, проц_прогноз: pre.q[i].interest, проц_факт: now.interest, надб: [pre.q[i].premium, now.premium] }); } });
  if (fin && !res && S2.over) S2.players.forEach((p, i) => { if (!fin[i]) return; const ent = S2.log.filter((l) => l.n > fin[i].logN && l.t.startsWith('📊 ' + p.name + ':')); const l = ent[ent.length - 1]; if (!l) return;
    const m = l.t.match(/квартал ([+−])([\d\s ]+) =/); const act = (m[1] === '−' ? -1 : 1) * +m[2].replace(/\D/g, ''); st2.fin++; if (act !== fin[i].q) { st2.finDiff++; if (st2.finEx.length < 3) st2.finEx.push({ прогноз: fin[i].q, факт: act, t: l.t.slice(0, 120) }); } });
  return res;
};
for (let g = 0; g < 400; g++) { snap = {}; const keys = [0, 1, 2, 3].map((i) => K[(g + i * 2) % K.length]); playGame(keys, 300 + g * 7919, true, 24); }
console.log('расчёт на карту «Прогноз» против расчёта сразу после смены фазы:', st2.n, 'сравнений, расхождений', st2.diff); st2.ex.forEach((x) => console.log(x));
console.log('финальный отчётный период: прогноз в последнем раунде против факта:', st2.fin, 'сравнений, расхождений', st2.finDiff); st2.finEx.forEach((x) => console.log(x));

console.log('всего: «Сейчас» ≠ факт', st.sameTurnDiff + st.startDiff, '· «С раунда N»', st2.diff, '· «Финал»', st2.finDiff);
if (st.sameTurnDiff || st.startDiff || st2.diff || st2.finDiff) { console.log('ИТОГ: есть расхождения'); process.exit(1); } else console.log('ИТОГ: прогноз совпадает с фактом');
