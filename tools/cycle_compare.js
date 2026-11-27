// Сравнение вариантов карт движения: насколько неравномерно посещаются объекты и кому это выгодно.
//   node tools/cycle_compare.js [партий]
'use strict';
const path = require('path'), { execFileSync } = require('child_process');
const G = process.argv[2] || 2000;
const VARS = [
  ['До v1.3: играются все 8 карт (сумма 44)', ['--refill', '0']],
  ['v1.3: последняя карта цикла не играется', []],
  ['Карты 1,2,3,4,6,7,8,9 (сумма 40)', ['--refill', '0', '--cards', '1,2,3,4,6,7,8,9']],
];
for (const n of [3, 4]) for (const [name, extra] of VARS) {
  const out = execFileSync('node', [path.join(__dirname, 'cycle_stats.js'), G, n, n === 3 ? 32 : 24, ...extra], { encoding: 'utf8' });
  console.log(`\n### ${n} игрока · ${name}\n` + out.trim());
}
