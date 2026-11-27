// Точечные проверки этапа 3: рыночные события, торги, переговоры с подтверждением.
// Запуск из папки проекта: node tools/stage3_test.js build/engine.js
const E = require(require('path').resolve(process.argv[2] || 'build/engine.js'));
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const NI = (id) => E.NEWS.findIndex((c) => c.id === id);
function game(n) {
  const S = E.newGame({ players: Array.from({ length: n || 3 }, (_, i) => ({ name: ['Красный', 'Синий', 'Жёлтый', 'Зелёный'][i] })), rounds: 24, seed: 7, blind: false, phaseSpan: false });   // старые проверки — с фазой ровно 4 раунда
  S.stage = 'free'; S.active = 0; return S;
}
const own = (S, pos, pid) => { S.props[pos].owner = pid; };
const P = (S, i) => S.players[i];
const before = (S) => JSON.stringify(S);

console.log('Колода и лента');
{ const S = game(); ok(E.NEWS_DECK.length === 30, 'в колоде новостей 30 карт (24 личные + 6 рыночных)');
  ok(S.feed.every((i) => E.NEWS[i].t !== 2), 'в начальной ленте нет рыночных событий'); }

console.log('Ключевая ставка');
{ const S = game(); const p = P(S, 0); p.loans = [{ fixed: 0 }, { fixed: 0 }, { fixed: 5 }];
  const r0 = E.rate(); S.newsDeck.unshift(NI('rateUp'), NI('goszakaz'));
  S.stage = 'news'; E.perform(0, { a: 'news', k: 0 });
  ok(E.rate() === r0 + 5, 'после «Повышения ключевой ставки» плавающая ставка ' + r0 + ' → ' + E.rate());
  ok(E.feed === undefined && S.feed.every((i) => E.NEWS[i].t !== 2), 'событие не осталось в ленте, на его место открыта обычная карта');
  ok(E.repayCost(p) === 100 + r0 + 5, 'досрочное погашение плавающего жетона — по новой ставке');
  const q = E.quarterCalc(p, false); ok(q.interest - q.premium === 2 * (r0 + 5) + 5, 'прогноз квартала: 2 плавающих по ' + (r0 + 5) + ' + фиксированный 5 = ' + q.interest);
  const nx = E.ECO[S.eco.next]; const q2 = E.quarterCalc(p, false, nx.ph, nx); ok(q2.interest - q2.premium === 2 * E.PHASES[nx.ph].r + 5, 'прогноз на следующую фазу — без ключевой ставки (она сбросится)');
  p.pos = 18; S.stage = 'card'; p.hand = [2, 3, 4, 5, 6, 7, 8, 9];
  E.perform(0, { a: 'card', n: 2 }); E.perform(0, { a: 'confirm' });   // на «Банк»: «текущая − 5»
  ok(p.atBank === Math.max(5, r0 + 5 - 5), 'клетка «Банк» считает от ставки с учётом события: ' + p.atBank);
  S.round = 4; S.stage = 'free'; S.active = 2; E.perform(2, { a: 'end' });
  ok(S.round === 5 && E.rate() === E.ph().r, 'со сменой фазы ключевая ставка возвращается к ставке фазы');
  ok(!S.mkCards.length && S.newsDisc.includes(NI('rateUp')), 'карта события лежала у маркера фазы и ушла в сброс со сменой фазы'); }
{ const S = game(); S.newsDeck.unshift(NI('rateDown'), NI('goszakaz')); S.stage = 'news'; E.perform(0, { a: 'news', k: 1 });
  ok(E.rate() === Math.max(5, E.ph().r - 5), '«Снижение ключевой ставки»: ' + E.rate()); }

{ const S = game(); const p = P(S, 0); p.loans = Array.from({ length: 6 }, () => ({ fixed: 0 }));
  const q = E.quarterCalc(p, true); ok(q.premium === 30 && q.mgmt === 0, 'финальный отчётный период: без управленческого дохода, но с надбавкой за долг (6 × 5 = 30)'); }
{ const S = game(); const p = P(S, 0); p.loans = [{ fixed: 0 }, { fixed: 10 }, { fixed: 10 }, { fixed: 5, soft: 1 }];
  const lim = E.limit(0); ok(E.debt(p) > 0.6 * lim, 'долг 400 выше 60% лимита ' + lim);
  ok(E.quarterCalc(p, false).premium === 15, 'надбавка — на плавающий и оба фиксированных на «Банке» (3 × 5), льготный кредит без надбавки'); }
{ const S = game(); const p = P(S, 0); p.soft = 1; S.stage = 'free'; E.perform(0, { a: 'softloan' }); ok(p.loans.length === 1 && p.loans[0].soft === 1 && p.loans[0].fixed === 5, 'льготный кредит помечен — на него надбавка не начисляется'); }
console.log('Налоговые каникулы и тарифы ЖКХ');
{ const S = game(); const p = P(S, 0); S.newsDeck.unshift(NI('taxHoliday'), NI('goszakaz')); S.stage = 'news'; E.perform(0, { a: 'news', k: 0 });
  own(S, 1, 0); S.props[1].level = 2; const c0 = p.cash; p.pos = 36; S.stage = 'card'; E.perform(0, { a: 'card', n: 2 }); E.perform(0, { a: 'confirm' });
  ok(p.pos === 38 && p.cash === c0, 'налог на имущество не взят'); }
{ const S = game(); const p = P(S, 1); own(S, 12, 0); own(S, 1, 1); S.props[1].level = 2;
  const f0 = E.fee(12, p); S.newsDeck.unshift(NI('utilIndex'), NI('goszakaz')); S.stage = 'news'; E.perform(0, { a: 'news', k: 0 });
  ok(E.fee(12, p) === f0 * 2, 'плата на Энергосети ' + f0 + ' → ' + E.fee(12, p)); }

console.log('Приватизация');
{ const S = game(); S.newsDeck.unshift(NI('privat'), NI('goszakaz')); S.stage = 'news';
  E.perform(0, { a: 'news', k: 2 });
  ok(S.stage === 'privat', 'после своей карты игрок выбирает предприятие для приватизации');
  ok(E.perform(1, { a: 'privat', pos: 1 }) !== '', 'выбирает только тот, кто открыл карту');
  ok(E.perform(0, { a: 'privat', pos: 5 }) !== '', 'логистику приватизировать нельзя — только предприятия');
  E.perform(0, { a: 'privat', pos: 39 });
  ok(S.stage === 'auction' && S.auc.start === E.c10(400 * .3), 'аукцион по Инвестбанку стартует с 30%: ' + (S.auc && S.auc.start));
  ok(S.auc.seller === -1 && S.auc.turn === 1, 'продаёт банк, первым ставит сосед слева');
  E.perform(1, { a: 'bid', step: 10 }); E.perform(2, { a: 'pass' }); E.perform(0, { a: 'pass' });
  ok(S.props[39].owner === 1 && S.stage === 'free', 'Синий купил за ' + E.c10(120) + ', ход вернулся к свободным действиям'); }
{ const S = game(); E.ENT_POS.forEach((x, i) => own(S, x, i % 3)); S.newsDeck.unshift(NI('privat'), NI('goszakaz')); S.stage = 'news'; E.perform(0, { a: 'news', k: 0 });
  ok(S.stage === 'free', 'если свободных предприятий нет — приватизация не проходит, игра идёт дальше'); }

console.log('Торги своим имуществом');
{ const S = game(); own(S, 9, 0); const p = P(S, 0), b = P(S, 2);
  ok(E.perform(0, { a: 'lot', pos: 11, min: 100 }) !== '', 'чужое на торги не выставить');
  E.perform(0, { a: 'lot', pos: 9, min: 150 });
  ok(S.stage === 'auction' && S.auc.start === 150 && S.auc.seller === 0, 'торги: старт = минимальная цена продавца 150');
  ok(E.who() === 1, 'продавец не участвует, первым ставит сосед');
  const c0 = p.cash, cb = b.cash;
  E.perform(1, { a: 'pass' }); E.perform(2, { a: 'bid', step: 10 });
  ok(S.props[9].owner === 2 && p.cash === c0 + 150 && b.cash === cb - 150, 'Жёлтый купил за 150, деньги получил продавец, а не банк');
  ok(Object.values(p.led).reduce((a, x) => a + x, 0) === p.cash - p.start, 'учёт денег продавца сходится'); }
{ const S = game(); own(S, 9, 0); E.perform(0, { a: 'lot', pos: 9, min: 500 }); E.perform(1, { a: 'pass' }); E.perform(2, { a: 'pass' });
  ok(S.props[9].owner === 0 && S.stage === 'free', 'нет ставок — предприятие остаётся у продавца'); }
{ const S = game(); [1, 3].forEach((x) => own(S, x, 0)); S.props[1].level = 3; S.props[3].level = 2;
  ok(/холдинг/.test(E.perform(0, { a: 'lot', pos: 3, min: 100 })), 'в отрасли с холдингом торги запрещены'); }

{ const S = game(); own(S, 9, 0); const p = P(S, 0); S.stage = 'buy'; p.pos = 11;
  S.due = [{ pid: 0, amount: p.cash + 50, to: -1, why: 'тест', cat: 'upkeep', cat2: '', pos: -1 }];
  ok(E.perform(0, { a: 'lot', pos: 9, min: 100 }) === '', 'при долге торги можно открыть и во время решения о покупке');
  E.perform(1, { a: 'bid', step: 10 }); E.perform(2, { a: 'pass' });
  ok(S.stage === 'buy' && S.props[9].owner === 1, 'после торгов игрок вернулся к решению о покупке'); }
console.log('Переговоры');
{ const S = game(); own(S, 9, 0); const p = P(S, 0), q = P(S, 1);
  ok(E.perform(0, { a: 'offer', kind: 'sell', to: 1, pos: 9, sum: 300 }) === '', 'Красный предлагает Синему купить Мебельную фабрику за 300');
  ok(S.props[9].owner === 0, 'пока партнёр не ответил, ничего не переходит');
  ok(E.perform(0, { a: 'offerAccept' }) !== '', 'сам себе принять нельзя');
  ok(E.perform(2, { a: 'offerAccept' }) !== '', 'посторонний принять не может');
  ok(E.perform(0, { a: 'offer', kind: 'sell', to: 2, pos: 9, sum: 100 }) !== '', 'второе предложение, пока висит первое, — нельзя');
  E.perform(1, { a: 'offerCounter', sum: 250 });
  ok(S.offer && S.offer.sum === 250 && S.offer.wait === 0, 'Синий предлагает 250 — теперь отвечает Красный');
  const c0 = p.cash, c1 = q.cash; E.perform(0, { a: 'offerAccept' });
  ok(S.props[9].owner === 1 && p.cash === c0 + 250 && q.cash === c1 - 250 && !S.offer, 'Красный принял: фабрика у Синего, 250 у Красного'); }
{ const S = game(); own(S, 9, 1); S.active = 0;
  ok(E.perform(2, { a: 'offer', kind: 'buy', to: 1, pos: 9, sum: 200 }) !== '', 'сделка двух игроков не в их ход — нельзя');
  ok(E.perform(1, { a: 'offer', kind: 'rentIn', to: 0, pos: 9, sum: 30 }) !== '', 'взять в аренду можно только чужое');
  ok(E.perform(1, { a: 'offer', kind: 'sell', to: 0, pos: 9, sum: 200 }) === '', 'Синий в ход Красного предлагает ему фабрику');
  E.perform(0, { a: 'offerReject' }); ok(!S.offer && S.props[9].owner === 1, 'Красный отказался — всё осталось как было');
  own(S, 11, 0); E.perform(1, { a: 'offer', kind: 'partBuy', to: 0, pos: 11, sum: 1 }); ok(!!S.offer, 'предложения бывают и о доле');
  E.perform(1, { a: 'offerCancel' }); ok(!S.offer, 'предложивший может отозвать'); }
{ const S = game(); own(S, 9, 0); E.perform(0, { a: 'offer', kind: 'sell', to: 1, pos: 9, sum: 300 }); S.active = 0; E.perform(0, { a: 'end' });
  ok(!S.offer, 'ход закончился — предложение снято'); }
{ const S = game(); own(S, 9, 0); own(S, 11, 1); const p = P(S, 0);
  S.due = [{ pid: 0, amount: p.cash + 100, to: 1, why: 'тест', cat: 'feeOut', cat2: 'feeIn', pos: 11 }];
  ok(/приносят/.test(E.perform(1, { a: 'offer', kind: 'sell', to: 0, pos: 11, sum: 50 })), 'при долге нельзя предлагать должнику покупку');
  ok(E.perform(1, { a: 'offer', kind: 'buy', to: 0, pos: 9, sum: 200 }) === '', 'при долге можно предложить должнику продать имущество');
  ok(E.perform(0, { a: 'offerAccept' }) === '' && p.cash >= 200, 'должник продал и может платить'); }
{ const S = game(); own(S, 9, 0); E.perform(0, { a: 'offer', kind: 'optSell', to: 1, pos: 9, sum: 40, strike: 200, term: 10 }); E.perform(1, { a: 'offerAccept' });
  const c = S.contracts.find((x) => x.kind === 'opt'); ok(c && c.a === 0 && c.b === 1 && c.strike === 200 && c.until === 10, 'продажа опциона: Синий может выкупить за 200 до раунда 10'); }

console.log('Цикл карт движения (v1.3)');
{ const S = game(); const p = P(S, 0); p.hand = [2, 7]; p.discard = [3, 4, 5, 6, 8, 9]; S.stage = 'card'; p.pos = 0;
  E.perform(0, { a: 'card', n: 2 }); E.perform(0, { a: 'confirm' });
  ok(p.hand.length === 1 && p.hand[0] === 7, 'сыграна предпоследняя карта, в руке осталась одна');
  S.stage = 'free'; E.perform(0, { a: 'end' }); S.active = 0; E.perform(0, { a: 'end' }); }
{ const S = game(); const p = P(S, 0); p.hand = [7]; p.discard = [2, 3, 4, 5, 6, 8, 9]; S.active = 2; S.stage = 'free'; E.perform(2, { a: 'end' });
  ok(S.active === 0 && p.hand.length === 8 && !p.discard.length, 'в начале хода с одной картой в руке возвращаются все 8 — последняя не играется'); }
console.log('Ход вслепую (v1.4)');
{ const S = E.newGame({ players: [{ name: 'Красный' }, { name: 'Синий' }, { name: 'Жёлтый' }], rounds: 24, seed: 11 }); const p = P(S, 0);
  ok(S.blind === true, 'в новой партии ход вслепую включён по умолчанию');
  ok(/две карты/.test(E.perform(0, { a: 'card', n: 5 })), 'одну карту сыграть нельзя — нужно предложить две');
  ok(E.perform(0, { a: 'pair', cards: [5, 5] }) !== '' && E.perform(0, { a: 'pair', cards: [5, 1] }) !== '', 'пара — только две разные карты из руки');
  ok(E.perform(0, { a: 'pair', cards: [3, 8] }) === '' && S.stage === 'blind' && E.who() === 1, 'Красный предложил 3 и 8 — выбирает следующий, Синий');
  ok(E.perform(0, { a: 'blind', i: 0 }) !== '' && E.perform(2, { a: 'blind', i: 0 }) !== '', 'выбирать может только Синий');
  ok(E.perform(0, { a: 'unpair' }) === '' && S.stage === 'card' && !S.pair, 'пока Синий не выбрал, Красный может забрать карты');
  E.perform(0, { a: 'pair', cards: [3, 8] }); const n = S.pair.c[1];
  ok(E.perform(1, { a: 'blind', i: 1 }) === '' && S.stage === 'confirm' && S.pend.n === n && S.pend.to === n, 'Синий выбрал — Красный ходит выбранной картой (' + n + ')');
  ok(E.perform(0, { a: 'back' }) !== '' && E.perform(0, { a: 'unpair' }) !== '', 'после выбора ход не отменить');
  E.perform(0, { a: 'confirm' }); ok(!p.hand.includes(n) && p.hand.includes(11 - n) && p.discard.includes(n), 'сыгранная карта ушла в сброс, вторая осталась в руке'); }
{ let same = 0; for (let sd = 1; sd <= 200; sd++) { const S = E.newGame({ players: [{}, {}], rounds: 24, seed: sd }); E.perform(0, { a: 'pair', cards: [2, 9] }); if (S.pair.c[0] === 2) same++; }
  ok(same > 70 && same < 130, 'порядок двух карт перемешан: первой лежит меньшая в ' + same + ' из 200 партий'); }
{ const S = E.newGame({ players: [{}, {}, {}, {}], rounds: 24, seed: 3 }); S.players[1].bankrupt = true;
  E.perform(0, { a: 'pair', cards: [2, 4] }); ok(S.pair.by === 2, 'выбывший пропускается: выбирает следующий из оставшихся'); }
{ const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 5 }); S.active = 2; S.stage = 'card'; E.perform(2, { a: 'pair', cards: [4, 6] });
  ok(S.pair.by === 0, 'за последним игроком выбирает первый'); }
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 5 }); const p = P(S, 0); p.hand = [4, 7]; p.discard = [2, 3, 5, 6, 8, 9];
  ok(E.perform(0, { a: 'pair', cards: [4, 7] }) === '', 'когда в руке две карты, на выбор уходят обе'); }
{ const S = E.load(JSON.parse(JSON.stringify(Object.assign(E.newGame({ players: [{}, {}], rounds: 24, seed: 5 }), { blind: undefined }))));
  ok(E.perform(0, { a: 'card', n: 5 }) === '', 'старые сохранения без признака играются по-старому'); }
console.log('Действие вне хода (v1.4)');
{ const S = E.newGame({ players: [{ name: 'Красный' }, { name: 'Синий' }, { name: 'Жёлтый' }], rounds: 24, seed: 11 }); const q = P(S, 1);
  own(S, 11, 1); own(S, 13, 1); S.props[13].mort = true; const c0 = q.cash;
  ok(E.perform(1, { a: 'react', kind: 'build', pos: 11 }) === '' && S.props[11].level === 1 && q.cash === c0 - E.buildCost(11) && q.react, 'Синий в ход Красного строит уровень на Пекарне за обычную цену ' + E.buildCost(11));
  ok(/уже использовано/.test(E.perform(1, { a: 'react', kind: 'unmortgage', pos: 13 })), 'второе действие вне хода в этом раунде — нельзя');
  ok(E.perform(2, { a: 'react', kind: 'build', pos: 11 }) !== '', 'чужое предприятие строить нельзя');
  ok(/свой ход/.test(E.perform(0, { a: 'react', kind: 'build', pos: 11 })), 'активный игрок действует как обычно, не «вне хода»');
  E.perform(0, { a: 'pair', cards: [2, 3] }); own(S, 1, 2);
  ok(E.perform(2, { a: 'react', kind: 'build', pos: 1 }) === '' && S.props[1].level === 1, 'пока Синий выбирает карту, Жёлтый тоже может действовать');
  E.perform(1, { a: 'blind', i: 0 });
  own(S, 3, 0); q.react = false;
  ok(/выбирает карты/.test(E.perform(1, { a: 'react', kind: 'unmortgage', pos: 13 })), 'после выбора карты окно закрыто');
  E.perform(0, { a: 'confirm' }); while (S.stage !== 'free' && S.stage !== 'over') { const st = S.stage; E.perform(E.who(), { buy: { a: 'decline' }, auction: { a: 'pass' }, news: { a: 'news', k: 0 } }[st] || { a: 'skip' }); if (S.stage === st) break; }
  S.stage = 'free'; E.perform(0, { a: 'end' }); q.react = true; S.stage = 'free'; E.perform(1, { a: 'end' });
  ok(S.active === 2 && q.react === true, 'право не возвращается до своего хода'); }
{ const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 4 }); const q = P(S, 1); own(S, 13, 1); S.props[13].mort = true; q.cash = 50;
  ok(/наличных/.test(E.perform(1, { a: 'react', kind: 'unmortgage', pos: 13 })) && !q.react, 'выкуп из залога — только наличными');
  q.cash = 500; ok(E.perform(1, { a: 'react', kind: 'unmortgage', pos: 13 }) === '' && !S.props[13].mort && q.cash === 500 - 90, 'выкуп Молокозавода вне хода за 60% цены = 90'); }
{ const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 4 }); const q = P(S, 2); own(S, 14, 2); q.news = ['marketing', 'subsidy']; const c0 = q.cash;
  ok(E.perform(2, { a: 'react', kind: 'marketing', pos: 14 }) === '' && q.marketing === 14 && !q.news.includes('marketing'), '«Маркетинговая кампания» из резерва вне хода');
  q.react = false; ok(E.perform(2, { a: 'react', kind: 'build', pos: 14, card: 'subsidy' }) === '' && q.cash === c0 - E.c10(E.buildCost(14) / 2) && !q.news.includes('subsidy') && S.props[14].level === 1, 'стройка вне хода по «Субсидии» — за полцены (' + E.c10(E.buildCost(14) / 2) + ')'); }
{ const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 4 }); const q = P(S, 1); own(S, 11, 1); q.react = true;
  S.active = 1; S.stage = 'free'; E.perform(1, { a: 'end' }); E.perform(2, { a: 'end' }); S.stage = 'free'; S.active = 0; E.perform(0, { a: 'end' });
  ok(S.active === 1 && q.react === false, 'в начале своего хода право на действие вне хода возвращается'); }
console.log('Цикл экономики (v1.4)');
{ const first = {}, ok1 = []; let seq = true;
  for (let sd = 1; sd <= 400; sd++) { const S = E.newGame({ players: [{}, {}, {}], rounds: 32, seed: sd , phaseSpan: false }); const f0 = E.ECO[S.eco.now].ph; first[f0] = (first[f0] || 0) + 1;
    let prev = S.eco.now; const used = [prev];
    for (let k = 0; k < 7; k++) { S.round = 4 * k + 4; S.stage = 'free'; S.active = 2; E.perform(2, { a: 'end' }); const cur = S.eco.now;
      if (E.ECO[cur].ph !== E.nextPhase(E.ECO[prev].ph)) seq = false; prev = cur; used.push(cur); }
    if (sd === 1) ok1.push(used.map((i) => E.ECO[i].ph).join(' → '));
    if (S.eco.hist.length !== 8 || S.eco.hist[7].r !== 29) seq = false; }
  ok(Object.keys(first).length === 4 && Object.values(first).every((v) => v > 70), 'стартовая фаза случайна: ' + JSON.stringify(first));
  ok(seq, 'дальше фазы идут циклом Подъём → Стабильность → Спад → Кризис, история фаз сохраняется (пример: ' + ok1[0] + ')'); }
{ const S = E.newGame({ players: [{}, {}], rounds: 32, seed: 9 , phaseSpan: false }); const seen = {};
  for (let k = 0; k < 7; k++) { S.round = 4 * k + 4; S.stage = 'free'; S.active = 1; E.perform(1, { a: 'end' }); }
  S.eco.hist.forEach((h) => { const c = E.ECO[h.i]; (seen[c.ph] = seen[c.ph] || []).push(c.n); });
  ok(Object.values(seen).every((a) => new Set(a).size === a.length), 'за два цикла карта внутри фазы не повторяется: ' + JSON.stringify(seen)); }
console.log('События для оповещений (v1.4)');
{ const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 21 , phaseSpan: false }); const n0 = S.evN || 0;
  S.mk = { key: 5 }; S.mkCards = [E.NEWS.findIndex((c) => c.id === 'rateUp')];
  S.round = 4; S.stage = 'free'; S.active = 2; const prev = S.eco.now; E.perform(2, { a: 'end' });
  const e = S.evs[S.evs.length - 1];
  ok(e && e.k === 'phase' && e.r === 5 && e.prev === prev && e.i === S.eco.now && e.ended[0] === 'Повышение ключевой ставки', 'смена фазы — событие с прошлой и новой картой и списком закончившихся рыночных событий');
  const p = S.players[0]; S.newsDeck.unshift(E.NEWS.findIndex((c) => c.id === 'taxHoliday'), E.NEWS.findIndex((c) => c.id === 'goszakaz')); S.stage = 'news'; S.active = 0; E.perform(0, { a: 'news', k: 0 });
  const m = S.evs[S.evs.length - 1]; ok(m.k === 'mk' && m.id === 'taxHoliday' && m.by === 0, 'рыночное событие — событие с тем, кто открыл карту');
  p.hand = [6]; p.discard = [2, 3, 4, 5, 7, 8, 9]; S.stage = 'free'; S.active = 2; E.perform(2, { a: 'end' });
  const c = S.evs[S.evs.length - 1]; ok(c.k === 'cycle' && c.pid === 0, 'новый цикл карт — событие игрока');
  ok(S.evN === n0 + 3 && S.evs.every((x, i) => !i || x.n > S.evs[i - 1].n), 'события пронумерованы по порядку'); }
console.log('Длина фазы 3–6 раундов (v1.4)');
{ const len = {}; let okInfo = true, sameCycle = true;
  for (let sd = 1; sd <= 600; sd++) { const S = E.newGame({ players: [{}, {}], rounds: 32, seed: sd }); let since = 1, prev = S.eco.now;
    for (let r = 1; r < 32; r++) { const pi = E.phaseInfo(); const k = r + 1 - since;
      if (pi.n !== r - since + 1 || pi.next !== (k >= 6 ? 'sure' : k >= 3 ? 'maybe' : 'no') || (pi.next === 'maybe' && pi.left !== 7 - k)) okInfo = false;
      S.round = r; S.stage = 'free'; S.active = 1; E.perform(1, { a: 'end' });
      if (S.eco.now !== prev) { len[S.round - since] = (len[S.round - since] || 0) + 1; if (E.ECO[S.eco.now].ph !== E.nextPhase(E.ECO[prev].ph)) sameCycle = false; since = S.round; prev = S.eco.now; } } }
  const tot = Object.values(len).reduce((a, b) => a + b, 0);
  ok(Object.keys(len).sort().join() === '3,4,5,6' && Object.values(len).every((v) => Math.abs(v / tot - 0.25) < 0.03), 'фаза длится 3, 4, 5 или 6 раундов, примерно поровну: ' + JSON.stringify(len));
  ok(sameCycle, 'порядок фаз — по-прежнему цикл');
  ok(okInfo, 'phaseInfo: раунд фазы, «возможна смена» с 3-го раунда (шанс 1 из 4, 3, 2), «наверняка» после 6-го'); }
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 5 }); ok(Array.isArray(S.eco.span) && S.eco.since === 1 && S.eco.len === undefined, 'новая партия — длина фазы 3–6, и срок смены нигде не хранится заранее'); }
console.log('Покупка сверх наличных — только по выбору «в кредит» (v1.4)');
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 8 }); const p = P(S, 0); p.pos = 13; S.stage = 'buy'; S.active = 0; p.cash = 60; const snap = JSON.stringify(S);
  const w = E.perform(0, { a: 'buy' });
  ok(/Не хватает наличных/.test(w) && JSON.stringify(S) === snap, 'без согласия на кредит покупка не проходит и ничего не меняет: «' + w.slice(0, 60) + '…»');
  ok(E.perform(0, { a: 'buy', credit: true }) === '' && S.props[13].owner === 0 && p.loans.length === 1 && p.cash === 20, 'с «в кредит» — покупка за 140: взят 1 жетон, осталось 20');
  own(S, 11, 0); S.stage = 'free'; p.cash = 30;
  ok(/Не хватает наличных/.test(E.perform(0, { a: 'build', pos: 11 })) && E.perform(0, { a: 'build', pos: 11, credit: true }) === '' && S.props[11].level === 1, 'стройка сверх наличных — так же, только по выбору «в кредит»');
  p.cash = 500; own(S, 14, 0); ok(E.perform(0, { a: 'build', pos: 14 }) === '' && p.loans.length === 2, 'когда наличных хватает, кредит не нужен и не берётся'); }
console.log('Санация в начале Кризиса (v1.4)');
{ // Ферма(1) ур.2, Теплица(3) заложена, Ж/д терминал(5); у второго — 2 объекта (освобождён); у третьего — вся Торговля с холдингом
  const crisisNext = (S) => { S.eco.next = E.ECO.findIndex((c) => c.ph === 'Кризис'); S.eco.since = S.round - 6; };   // смена наверняка в начале следующего раунда
  const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 21 }); ok(S.sanMode === 'all', 'новая партия — санация включена');
  own(S, 1, 0); S.props[1].level = 2; own(S, 3, 0); S.props[3].mort = true; own(S, 5, 0);
  own(S, 6, 1); own(S, 8, 1);
  [16, 18, 19].forEach((x) => { own(S, x, 2); S.props[x].level = 3; });
  crisisNext(S); S.round = 7; S.stage = 'free'; S.active = 2; const c0 = P(S, 0).cash;
  E.perform(2, { a: 'end' });
  ok(E.eco().ph === 'Кризис' && S.stage === 'san' && JSON.stringify(S.san.need) === '[0]', 'Кризис наступил — санация; отдаёт только игрок с 3+ объектами вне холдинга: ' + JSON.stringify(S.san && S.san.need));
  ok(JSON.stringify(E.sanObjs(P(S, 0)).sort((a, b) => a - b)) === '[1,3,5]' && E.sanObjs(P(S, 2)).length === 0, 'отдать можно любой объект, кроме отраслей с холдингом');
  ok(E.sanComp(1) === 80 && E.sanComp(3) === 0 && E.sanComp(5) === 100, 'компенсация: Ферма ур.2 — (60+2×50)/2 = 80; заложенная — 0; логистика — 100');
  ok(/Нельзя|нельзя/.test(E.perform(0, { a: 'sanPick', pos: 16 })) && /не касается/.test(E.perform(1, { a: 'sanPick', pos: 6 })), 'чужое или запрещённое отдать нельзя; освобождённого санация не касается');
  ok(/не время|Сейчас ходит/.test(E.perform(0, { a: 'end' }) + E.perform(0, { a: 'card', n: 2 })) && E.who() === 0, 'пока идёт санация, ходить нельзя; ждём того, кто ещё не выбрал');
  ok(E.sanAuto(P(S, 0)) === 5, 'автовыбор — Ж/д терминал: Ферма и Теплица — вся Агро, отдать их — ещё и потерять +100 за отрасль');
  ok(E.perform(0, { a: 'sanPick', pos: 1 }) === '' && S.stage === 'card' && S.active === 0 && !S.san, 'когда выбрали все — санация применяется, ход переходит к следующему игроку');
  ok(S.props[1].owner === -1 && S.props[1].level === 0 && P(S, 0).cash === c0 + 80 && P(S, 0).led.san === 80, 'Ферма свободна, уровни сняты, компенсация 80 зачислена по статье «санация»');
  ok(S.evs[S.evs.length - 1].k === 'san' && S.evs[S.evs.length - 1].list[0].pos === 1, 'событие для оповещения: кто что отдал'); }
{ // выбор можно менять, пока не выбрали все; одновременно двое
  const S = E.newGame({ players: [{}, {}, {}], rounds: 24, seed: 22 }); [1, 3, 5].forEach((x) => own(S, x, 0)); [6, 8, 9].forEach((x) => own(S, x, 1));
  S.stage = 'free'; ok(E.sanStart('free') && S.san.need.length === 2, 'песочница: санация вручную — двое участвуют');
  ok(E.perform(0, { a: 'sanPick', pos: 1 }) === '' && E.perform(0, { a: 'sanPick', pos: 5 }) === '' && S.san.pick[0] === 5 && S.stage === 'san', 'пока второй не выбрал, первый может передумать');
  ok(E.perform(1, { a: 'sanPick', pos: 9 }) === '' && S.stage === 'free' && S.props[5].owner === -1 && S.props[9].owner === -1 && S.props[1].owner === 0, 'выбрали оба — применено, вернулись в прежнюю стадию'); }
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 23, sanation: 'ent' }); [1, 3, 5, 12].forEach((x) => own(S, x, 0));
  ok(JSON.stringify(E.sanObjs(P(S, 0)).sort((a, b) => a - b)) === '[1,3]', 'вариант «ent» (для симулятора): логистику и ЖКХ отдавать нельзя');
  const S2 = E.newGame({ players: [{}, {}], rounds: 24, seed: 24, sanation: false }); [1, 3, 5].forEach((x) => own(S2, x, 0));
  S2.eco.next = E.ECO.findIndex((c) => c.ph === 'Кризис'); S2.eco.since = -10; S2.round = 7; S2.stage = 'free'; S2.active = 1; E.perform(1, { a: 'end' });
  ok(E.eco().ph === 'Кризис' && S2.stage === 'card' && !S2.san, 'sanation:false (и старые сохранения без поля) — Кризис без санации'); }
console.log('Налоговая проверка (v1.4): на «Аудит» или налог на имущество с пропуском хода');
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 31 }); ok(S.taxCheck === 'choice', 'новая партия — правило с выбором');
  own(S, 1, 0); S.props[1].level = 2; own(S, 5, 0);   // налог: 2 объекта… entCnt — предприятия; уровни 2
  const p = P(S, 0), tax = E.taxPAmt(p); ok(tax === 10 * E.entCnt(0) + 40, 'налог на имущество: 10 за предприятие + 20 за уровень = ' + tax);
  const go30 = (S, p) => { p.pos = 25; S.active = p.id; S.stage = 'card'; S.pair = null; S.blind = false; E.perform(p.id, { a: 'card', n: 5 }); if (S.stage === 'confirm') E.perform(p.id, { a: 'confirm' }); };
  go30(S, p);
  ok(p.pos === 30 && S.stage === 'taxcheck', 'встал на «Налоговую проверку» — выбор');
  ok(/после розыгрыша/.test(E.perform(0, { a: 'end' })), 'пока не выбрал, ход не завершить');
  const c0 = p.cash; ok(E.perform(0, { a: 'taxPay' }) === '' && p.cash === c0 - tax && p.pos === 30 && p.skipMove && S.stage === 'free', 'налог уплачен, остаётся на клетке 30, следующий ход пропустит');
  S.stage = 'free'; E.perform(0, { a: 'end' }); S.stage = 'free'; E.perform(1, { a: 'end' });
  ok(S.active === 0 && S.stage === 'free' && !p.skipMove && p.pos === 30, 'следующий ход — без движения (можно строить и завершить)');
  E.perform(0, { a: 'end' }); S.stage = 'free'; E.perform(1, { a: 'end' });
  ok(S.active === 0 && S.stage === 'card', 'ещё через ход — ходит как обычно'); }
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 32 }); const p = P(S, 0); own(S, 1, 0); p.pos = 30; S.active = 0; S.stage = 'taxcheck';
  ok(E.perform(0, { a: 'taxGo' }) === '' && p.pos === 10 && !p.audit && !p.skipMove && S.stage === 'free', 'выбрал «Аудит»: клетка 10, без штрафа и без пропуска');
  S.stage = 'free'; E.perform(0, { a: 'end' }); S.stage = 'free'; E.perform(1, { a: 'end' }); ok(S.active === 0 && S.stage === 'card', 'на следующем ходу ходит как обычно (не «под аудитом»)');
  p.cash = 5; S.stage = 'taxcheck'; ok(/Не хватает/.test(E.perform(0, { a: 'taxPay' })), 'не хватает наличных на налог — только «Аудит»'); }
{ const S = E.newGame({ players: [{}, {}], rounds: 24, seed: 33 }); S.mk = { taxFree: 1 }; const p = P(S, 0);
  const go30 = (S, p) => { p.pos = 25; S.active = p.id; S.stage = 'card'; S.pair = null; S.blind = false; E.perform(p.id, { a: 'card', n: 5 }); if (S.stage === 'confirm') E.perform(p.id, { a: 'confirm' }); };
  go30(S, p);
  ok(p.pos === 30 && S.stage === 'free', 'налоговые каникулы — проверка без последствий');
  const S2 = E.newGame({ players: [{}, {}], rounds: 24, seed: 34, taxCheck: 'old' }); const q = P(S2, 0); E.load(S2);
  go30(S2, q);
  ok(q.pos === 10 && q.audit, 'старые партии (без поля) — прежнее правило: «Аудит» и штраф или пропуск'); }
console.log('Финальный отчётный период');
{ const S = game(); const p = P(S, 0); p.loans = Array.from({ length: 6 }, () => ({ fixed: 0 }));
  const q = E.quarterCalc(p, true); ok(q.premium === 30 && q.mgmt === 0, 'в финале надбавка за долг берётся (' + q.premium + '), управленческого дохода нет'); }
console.log(fails ? 'ИТОГ: проблем ' + fails : 'ИТОГ: всё прошло');
process.exit(fails ? 1 : 0);
