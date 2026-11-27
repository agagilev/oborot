// Общие кусочки интерфейса: цвета, поле, «что сейчас происходит».
(function (root) {
"use strict";
const E = root.Oborot;
const PCOL = ['#C8372D', '#2F6FD6', '#E3B21F', '#2E8B57', '#2B2B2B'];
const CNAME = ['Красный', 'Синий', 'Жёлтый', 'Зелёный', 'Чёрный'];
const GC = {'Агро':'#9DBB4A','Лес':'#2F6B4F','Пищепром':'#E8B04A','Торговля':'#D9542F','Стройка':'#8A6248','Металл':'#56636F','Энергохимия':'#2B58A0','Технологии':'#6C3FA6'};
const PHC = {'Подъём':'#2E8B57','Стабильность':'#56636F','Спад':'#D17A22','Кризис':'#C0392B'};
const fmt = E.fmt;
function el(t, c, x) { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; }
function btn(label, fn, cls) { const b = el('button', cls || '', label); b.onclick = fn; return b; }
function pos2rc(i) { if (i === 0) return [11, 11]; if (i < 10) return [11, 11 - i]; if (i === 10) return [11, 1];
  if (i < 20) return [11 - (i - 10), 1]; if (i === 20) return [1, 1]; if (i < 30) return [1, 1 + (i - 20)]; if (i === 30) return [1, 11]; return [1 + (i - 30), 11]; }
function cellColor(c) { if (c.t === 'ent') return GC[c.group]; if (c.t === 'log') return '#1B1F24'; if (c.t === 'util') return '#1E8C90'; return null; }
const col = (p) => PCOL[p.color === undefined ? p.id : p.color];
function tag(p) { const e = el('em', null, p.name); e.style.background = col(p); return e; }

// ---- поле в стиле печатного макета (текст везде прямо — экран смотрят с одной стороны) ----
const IC = {   // иконки 24×24, линией
  bank: '<path d="M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18M12 3l9 5H3z"/>',
  start: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20.5 3.5v5h-5"/>',
  audit: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>',
  goaudit: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
  news: '<rect x="3" y="5" width="15" height="15" rx="1"/><path d="M18 9h3v9a2 2 0 0 1-2 2M7 9h7M7 13h7M7 17h4"/>',
  biz: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V4h6v3M3 13h18"/>',
  tax: '<path d="M5 19 19 5"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  train: '<rect x="6" y="3" width="12" height="14" rx="3"/><path d="M6 10.5h12M9 21l1.5-4M15 21l-1.5-4"/>',
  ship: '<path d="M3 14.5 5 20h14l2-5.5zM6 14.5V9h12v5.5M12 9V4"/>',
  truck: '<path d="M2 6h11v10H2zM13 9.5h4l4 4V16h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  plane: '<path d="M2.5 12.5 21.5 4l-6 16-3.5-6.5z"/><path d="M12 13.5 21.5 4"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
};
const LOG_IC = { 'Ж/д терминал': 'train', 'Речной порт': 'ship', 'Автобаза': 'truck', 'Аэропорт-карго': 'plane' };
function icon(k) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.innerHTML = IC[k]; return s; }
const CORNER = {
  start: ['start', 'Отчётный период', 'Проход: закройте квартал · точно: +50'],
  audit: ['audit', 'Аудит', 'Просто посещение или штраф 100'],
  bank: ['bank', 'Банк', 'Фиксированная ставка «текущая − 5»'],
  goaudit: ['goaudit', 'Налоговая проверка', 'Отправляйтесь на «Аудит»'],
};
const SIDE = (i) => (i > 0 && i < 10 ? 'b' : i > 10 && i < 20 ? 'l' : i > 20 && i < 30 ? 't' : i > 30 ? 'r' : 'c');   // сторона поля
const nmEl = (n) => el('div', 'nm' + (n.split(/[\s-]/).some((w) => w.length > 10) ? ' long' : ''), n);
function boardEl(S, opts) {
  opts = opts || {};
  const b = el('div', 'board'); const actP = S.players[S.active];
  for (let i = 0; i < 40; i++) {
    const c = E.CELLS[i], [r, cl] = pos2rc(i), side = SIDE(i), s = S.props[i];
    const d = el('div', 'cell side-' + side + ' t-' + c.t);
    d.style.gridRow = r; d.style.gridColumn = cl; d.dataset.i = i; if (opts.sel === i) d.classList.add('sel');
    const color = cellColor(c);
    if (side === 'c') {   // угол
      const k = S.taxCheck === 'choice' && c.t === 'audit' ? ['audit', 'Аудит', 'Просто посещение'] : S.taxCheck === 'choice' && c.t === 'goaudit' ? ['goaudit', 'Налоговая проверка', 'На «Аудит» или налог + пропуск хода'] : CORNER[c.t]; d.append(icon(k[0])); d.append(el('div', 'cn', k[1])); d.append(el('div', 'cs', k[2]));
    } else {
      if (color) { const bd = el('div', 'band'); bd.style.background = color; bd.textContent = c.t === 'ent' ? c.group : c.t === 'log' ? 'Логистика' : 'ЖКХ'; d.append(bd); }
      const inn = el('div', 'in');
      if (c.t === 'ent') {
        inn.append(nmEl(c.n));
        if (s.owner < 0) { inn.append(el('div', 'sm', 'клиент ' + c.fee[0] + ' · выручка ' + c.rev[0])); inn.append(el('div', 'pr', fmt(c.price))); }
        else { inn.append(el('div', 'sm', s.mort ? 'в залоге' : ['без уровня', 'ур. 1', 'ур. 2', 'холдинг'][s.level]));
          const f = actP && s.owner !== actP.id && !s.mort ? E.fee(i, actP) : 0; inn.append(el('div', 'pr' + (f ? ' fee' : ''), f ? 'плата ' + fmt(f) : fmt(c.price))); }
      } else if (c.t === 'log' || c.t === 'util') {
        inn.append(icon(c.t === 'log' ? LOG_IC[c.n] || 'truck' : (c.n === 'Водоканал' ? 'drop' : 'zap'))); inn.append(nmEl(c.n));
        const f = s.owner >= 0 && actP && s.owner !== actP.id && !s.mort ? E.fee(i, actP) : 0;
        inn.append(el('div', 'pr' + (f ? ' fee' : ''), s.mort ? 'в залоге' : f ? 'плата ' + fmt(f) : fmt(c.price)));
      } else if (c.t === 'news') { inn.append(icon('news')); inn.append(el('div', 'nm', 'Новости')); inn.append(el('div', 'sm', '1 из 3 карт ленты')); }
      else if (c.t === 'biz') { inn.append(icon('biz')); inn.append(el('div', 'nm', 'Деловой центр')); inn.append(el('div', 'sm', 'свободное за +20% или аукцион')); }
      else if (c.t === 'taxI') { inn.append(icon('tax')); inn.append(el('div', 'nm', 'Налог на прибыль')); inn.append(el('div', 'sm', '10% наличных')); }
      else if (c.t === 'taxP') { inn.append(icon('tax')); inn.append(el('div', 'nm', 'Налог на имущество')); inn.append(el('div', 'sm', '10 / предпр. + 20 / ур.')); }
      else inn.append(nmEl(c.n));
      d.append(inn);
    }
    if (s && s.owner >= 0) { const o = el('div', 'own'); o.style.background = col(S.players[s.owner]); o.title = S.players[s.owner].name; d.append(o);
      if (s.level > 0) { const lv = el('div', 'lv'); for (let k = 0; k < s.level; k++) { const t = el('i'); if (k === 2) t.className = 'h'; lv.append(t); } d.append(lv); }
      if (s.mort) d.classList.add('mort'); }
    const toks = el('div', 'toks');
    S.players.forEach((p) => { if (!p.bankrupt && p.pos === i) { const t = el('div', 'tok'); t.style.background = col(p); t.title = p.name; toks.append(t); } });
    d.append(toks);
    if (actP && actP.pos === i && !S.over) d.classList.add('hot');
    if (S.pend && S.pend.to === i) d.classList.add('aim');
    b.append(d);
  }
  b.append(centerEl(S, opts));
  return b;
}
function ecoCardEl(c, label, sub) {   // карта экономики, как в печати
  const P = E.PHASES[c.ph], d = el('div', 'ecard');
  const h = el('div', 'eh'); h.style.background = PHC[c.ph]; h.append(el('div', 'ek', label)); h.append(el('div', 'ep', c.ph)); d.append(h);
  const t = el('div', 'et');
  [['Клиент и выручка', '×' + num(P.m)], ['Ставка за квартал', String(P.r)], ['Строительство', P.b === 1 ? 'по табл.' : (P.b > 1 ? '+' : '−') + Math.round(Math.abs(P.b - 1) * 100) + '%']].forEach(([a, v]) => { const r = el('div', 'er'); r.append(el('span', null, a)); r.append(el('b', null, v)); t.append(r); });
  d.append(t);
  const fx = ecoDesc(c).split(' · ').slice(c.ph === 'Кризис' ? 3 : 2).filter((x) => !/^стройка/.test(x));
  d.append(el('div', 'en', c.n)); d.append(el('div', 'ed', fx.length ? fx.join(', ').replace(/^./, (x) => x.toUpperCase()) : 'Без отраслевых эффектов'));
  if (sub) d.append(el('div', 'es', sub));
  return d;
}
function centerEl(S, opts) {
  const ctr = el('div', 'center');
  ctr.append(el('div', 'logo', 'ОБОРОТ')); ctr.append(el('div', 'slog', 'экономическая стратегия без кубиков'));
  // дорожка раундов: чёрные — смена фазы после них, кольцо — финиш, текущий выделен
  const tr = el('div', 'track'); tr.append(el('div', 'tl', 'Раунд ' + S.round + ' из ' + S.rounds));
  const row = el('div', 'tr'); row.style.setProperty('--n', Math.ceil(S.rounds / 2));
  for (let k = 1; k <= S.rounds; k++) { const n = el('span', 'rd' + (!S.eco.span && k % 4 === 0 && k < S.rounds ? ' ch' : '') + (k === S.rounds ? ' fin' : '') + (k < S.round ? ' past' : '') + (k === S.round && !S.over ? ' now' : ''), String(k)); row.append(n); }
  tr.append(row); ctr.append(tr);
  // фаза сейчас и прогноз — картами
  const e = E.eco(), nx = E.ECO[S.eco.next], pi = E.phaseInfo();
  const cards = el('div', 'ecards');
  cards.append(ecoCardEl(e, 'Сейчас', S.eco.span ? 'идёт ' + pi.n + '-й раунд фазы' : null));
  // момент смены заранее не известен: фаза длится 3–6 раундов; видно только, возможна ли смена со следующего раунда
  const left = 4 - ((S.round - 1) % 4);
  cards.append(ecoCardEl(nx, 'Прогноз', S.round >= S.rounds ? 'не наступит' : !S.eco.span ? (S.round + left <= S.rounds ? 'с раунда ' + (S.round + left) : 'не наступит')
    : pi.next === 'sure' ? 'со следующего раунда' : pi.next === 'maybe' ? 'возможна со след. раунда · 1 из ' + pi.left : 'когда — неизвестно'));
  if (S.eco.cycle) { const cy = el('div', 'cyc'); E.CYCLE.forEach((p, i) => { const t = el('span', p === e.ph ? 'on' : '', p); t.style.setProperty('--c', PHC[p]); cy.append(t); if (i < 3) cy.append(el('i', null, '→')); }); cards.append(cy); }
  ctr.append(cards);
  mkList(S).forEach((t) => ctr.append(el('div', 'mk', '📢 ' + t)));
  const lg = el('div', 'legend'); Object.keys(GC).forEach((g) => { const x = el('span'); const sw = el('i'); sw.style.background = GC[g]; x.append(sw); x.append(document.createTextNode(g)); lg.append(x); });
  [['Логистика', '#1B1F24'], ['ЖКХ', '#1E8C90']].forEach(([g, c]) => { const x = el('span'); const sw = el('i'); sw.style.background = c; x.append(sw); x.append(document.createTextNode(g)); lg.append(x); });
  ctr.append(lg);
  if (opts.center) ctr.append(opts.center);
  return ctr;
}

// Что происходит прямо сейчас — одной фразой (для телевизора и телефонов)
function nowEl(S) {
  const d = el('div', 'now');
  if (S.over) { const w = S.players[S.result[0].id]; d.append(document.createTextNode('Партия окончена. Победитель — ')); d.append(tag(w)); return d; }
  const p = S.players[S.active];
  const t = (s) => d.append(document.createTextNode(s));
  if ((S.due || []).length) {   // нехватка денег: пока не заплатит, игра ждёт
    const sum = S.due.reduce((a, x) => a + x.amount, 0);
    d.append(tag(p)); t(' добирает деньги на обязательный платёж ' + fmt(sum) + ' (' + S.due.map((x) => x.why).join(', ') + '). Наличных ' + fmt(p.cash));
    return d;
  }
  const c = E.CELLS[p.pos];
  switch (S.stage) {
    case 'san': { t('🏦 Кризис — санация: каждый, у кого больше двух объектов, отдаёт банку один (компенсация 50%). '); const wait = S.san.need.filter((i) => S.san.pick[i] === undefined);
      if (wait.length) { t('Выбирают: '); wait.forEach((i, k) => { if (k) t(', '); d.append(tag(S.players[i])); }); } break; }
    case 'audit': d.append(tag(p)); t(' на аудите: платит 100 и ходит или пропускает движение'); break;
    case 'taxcheck': d.append(tag(p)); t(' на налоговой проверке: переходит на «Аудит» или платит налог на имущество ' + fmt(E.taxPAmt(p)) + ' и пропускает следующий ход'); break;
    case 'card': d.append(tag(p)); t(S.blind && p.hand.length > 1 ? ' выбирает две карты движения — одну из них не глядя выберет ' + S.players[E.nextAlive(p.id)].name : ' выбирает карту движения'); break;
    case 'blind': d.append(tag(S.players[S.pair.by])); t(' вслепую выбирает, какой из двух карт пойдёт '); d.append(tag(p)); break;
    case 'confirm': d.append(tag(p)); t((S.pend.blind ? ' (карту выбрал ' + S.players[S.pend.by].name + ')' : '') + ' ходит картой ' + S.pend.n + ' → «' + E.CELLS[S.pend.to].n + '». Переставьте фишку и подтвердите на телефоне'); break;
    case 'buy': d.append(tag(p)); t(' на «' + c.n + '»: купить за ' + fmt(c.price) + ' или отказаться (тогда аукцион)'); break;
    case 'auction': { const a = S.auc, tp = S.players[a.turn];
      t('🔨 ' + (a.seller >= 0 ? 'Торги: ' + S.players[a.seller].name + ' продаёт' : 'Аукцион') + ' «' + E.CELLS[a.pos].n + '»: ' + (a.leader >= 0 ? 'ставка ' + fmt(a.bid) + ' — ' + S.players[a.leader].name : 'ставок нет, старт ' + fmt(a.start || E.aucStart(a.pos))) + '. Решает ');
      d.append(tag(tp)); break; }
    case 'privat': d.append(tag(p)); t(' выбирает, какое свободное предприятие банк выставит на приватизацию (старт 30% цены)'); break;
    case 'news': d.append(tag(p)); t(' берёт карту из ленты новостей'); break;
    case 'biz': d.append(tag(p)); t(' в деловом центре: купить свободное предприятие за +20% или выставить на аукцион'); break;
    case 'pickfree': d.append(tag(p)); t(' выбирает свободное предприятие за 70% цены'); break;
    case 'pickmine': d.append(tag(p)); t(' выбирает предприятие для маркетинговой кампании'); break;
    default: d.append(tag(p)); t(' — свободные действия: стройка, кредиты, залог, сделки. Затем «Завершить ход»');
  }
  if (S.offer) { const o = S.offer; const b = el('div', 'offerline'); b.append(document.createTextNode('🤝 Переговоры: '));
    b.append(tag(S.players[o.from])); b.append(document.createTextNode(' → ')); b.append(tag(S.players[o.to]));
    b.append(document.createTextNode(' — ' + E.offerText(o) + '. Ждём ответа ' + S.players[o.wait].name)); d.append(b); }
  return d;
}
// Действующие рыночные события (до смены фазы)
function mkList(S) {
  const m = S.mk || {}, out = [];
  if (m.key > 0) out.push('ключевая ставка +' + m.key + ': плавающие кредиты ' + E.rate() + '%');
  if (m.key < 0) out.push('ключевая ставка −' + (-m.key) + ': плавающие кредиты ' + E.rate() + '%');
  if (m.taxFree) out.push('налоговые каникулы: налоги не взимаются');
  if (m.util) out.push('тарифы ЖКХ ×2');
  if (out.length) out[out.length - 1] += ' — до смены фазы';
  return out;
}
// Аукцион или торги: кто в игре, история ставок
function aucEl(S, me) {
  const a = S.auc; if (!a) return el('div');
  const w = el('div', 'auc');
  const c = E.CELLS[a.pos];
  w.append(el('div', 'sec', (a.seller >= 0 ? 'Торги: ' + S.players[a.seller].name + ' продаёт ' : 'Аукцион: ') + c.n));
  w.append(el('div', 'muted', 'Цена по карточке ' + fmt(c.price) + ' · старт ' + fmt(a.start || E.aucStart(a.pos)) + (a.seller >= 0 ? ' — минимальная цена продавца' : a.why ? ' — ' + a.why : '')));
  const lst = el('div', 'auclist');
  S.players.forEach((p) => { if (p.bankrupt) return;
    let st = 'в игре';
    if (p.id === a.seller) st = 'продавец'; else if (p.ext) st = 'не участвует (внешнее управление)';
    else if (p.id === a.leader) st = 'лидер: ' + fmt(a.bid); else if (a.out.includes(p.id)) st = 'пас';
    const r = el('div', 'row' + (p.id === a.turn ? ' turn' : '')); const dot = el('span', 'dot'); dot.style.background = col(p); r.append(dot);
    r.append(el('span', null, p.name + (p.id === me ? ' (вы)' : ''))); const sp = el('span'); sp.style.flex = '1'; r.append(sp);
    r.append(el('b', null, p.id === a.turn ? '← ставит' : st)); lst.append(r); });
  w.append(lst);
  const h = (a.hist || []).slice(-6).reverse();
  if (h.length) w.append(el('div', 'muted', 'Ставки: ' + h.map((x) => S.players[x.p].name + (x.pass ? ' — пас' : ' ' + fmt(x.b))).join(' · ')));
  return w;
}
// ---- отчёты ----
const GNAME = { operating: 'Операционная деятельность', investing: 'Инвестиции', financing: 'Кредиты и финансирование' };
const sgn = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v));
// Таблица движения денег по статьям: led — {статья: сумма}
function ledTable(led) {
  const t = el('table', 't'); let total = 0;
  for (const g of ['operating', 'investing', 'financing']) {
    const rows = E.GROUP_OF[g].filter((k) => led[k]);
    const sub = rows.reduce((a, k) => a + led[k], 0); total += sub;
    if (!rows.length) continue;
    const h = el('tr'); const th = el('th', null, GNAME[g]); h.append(th); h.append(el('th', 'n', sgn(sub))); t.append(h);
    rows.sort((a, b) => Math.abs(led[b]) - Math.abs(led[a])).forEach((k) => { const tr = el('tr'); tr.append(el('td', null, E.CAT[k] || k)); tr.append(el('td', 'n', sgn(led[k]))); t.append(tr); });
  }
  const f = el('tr'); const a = el('th', null, 'Изменение наличных'); f.append(a); f.append(el('th', 'n', sgn(total))); t.append(f);
  return t;
}
// Окупаемость предприятий игрока: вложено (покупка + уровни − проданные уровни) и принесло (выручка + плата клиентов + продажа)
function paybackTable(S, p) {
  const t = el('table', 't'); t.innerHTML = '<tr><th>Предприятие</th><th class="n">Вложено</th><th class="n">Принесло</th><th class="n">Итог</th></tr>';
  const rows = Object.entries(p.pst || {}).map(([pos, e]) => ({ pos: +pos, inv: e.inv, inc: e.inc, net: e.inc - e.inv })).filter((r) => r.inv || r.inc).sort((a, b) => b.net - a.net);
  if (!rows.length) { const tr = el('tr'); const td = el('td', 'muted', 'Пока нечего считать'); td.colSpan = 4; tr.append(td); t.append(tr); return t; }
  rows.forEach((r) => { const tr = el('tr'); const own = S.props[r.pos] && S.props[r.pos].owner === p.id;
    tr.append(el('td', null, E.CELLS[r.pos].n + (own ? '' : ' (продано)') + (r.net >= 0 ? ' ✓' : '')));
    tr.append(el('td', 'n', fmt(r.inv))); tr.append(el('td', 'n', fmt(r.inc))); tr.append(el('td', 'n', sgn(r.net))); t.append(tr); });
  return t;
}
// Капитал игроков по раундам — линии
function worthChart(S, w, h) {
  w = w || 640; h = h || 240; const H = S.hist || []; if (H.length < 2) return el('div', 'muted', 'График появится после пары раундов');
  const all = H.flatMap((x) => x.w), max = Math.max(...all, 1), min = Math.min(0, ...all);
  const X = (i) => 40 + (w - 50) * i / (H.length - 1), Y = (v) => h - 24 - (h - 34) * (v - min) / (max - min || 1);
  let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" role="img" aria-label="Капитал игроков по раундам" style="font-size:11px">';
  [0, .5, 1].forEach((f) => { const v = min + (max - min) * f; svg += '<line x1="40" x2="' + (w - 10) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#ddd"/><text x="36" y="' + (Y(v) + 4) + '" text-anchor="end" fill="#5E6670">' + fmt(v) + '</text>'; });
  svg += '<text x="40" y="' + (h - 6) + '" fill="#5E6670">р' + H[0].r + '</text><text x="' + (w - 10) + '" y="' + (h - 6) + '" text-anchor="end" fill="#5E6670">р' + H[H.length - 1].r + '</text>';
  S.players.forEach((p, k) => { const pts = H.map((x, i) => X(i) + ',' + Y(x.w[k])).join(' ');
    svg += '<polyline points="' + pts + '" fill="none" stroke="' + col(p) + '" stroke-width="3" stroke-linejoin="round"/>';
  });
  svg += '</svg>'; const d = el('div'); d.innerHTML = svg;
  const lg = el('div', 'row'); lg.style.fontSize = '13px';   // легенда: подписи у концов линий налезали друг на друга
  S.players.forEach((p, k) => { const s2 = el('span', 'row'); s2.style.gap = '5px'; const dot = el('span', 'dot'); dot.style.background = col(p); s2.append(dot);
    s2.append(document.createTextNode(p.name + ' ' + fmt(H[H.length - 1].w[k]))); lg.append(s2); });
  d.append(lg); return d;
}
let toastT = null;
function toast(msg, bad) { let d = document.getElementById('toast'); if (!d) { d = el('div', 'toast'); d.id = 'toast'; document.body.append(d); }
  d.className = 'toast' + (bad ? ' bad' : ''); d.textContent = msg; d.style.display = ''; clearTimeout(toastT); toastT = setTimeout(() => { d.style.display = 'none'; }, bad ? 4500 : 2500); }
// ---- оповещения: смена фазы, рыночные события, новый цикл карт ----
const GEN = { 'Агро': 'Агро', 'Лес': 'Леса', 'Пищепром': 'Пищепрома', 'Торговля': 'Торговли', 'Стройка': 'Стройки', 'Металл': 'Металла', 'Энергохимия': 'Энергохимии', 'Технологии': 'Технологий' };
const num = (v) => String(v).replace('.', ',');
function ecoDesc(c) {   // что меняет карта экономики — одной строкой
  const P = E.PHASES[c.ph], t = ['доход ×' + num(P.m), 'ставка ' + P.r];
  if (P.b !== 1) t.push('стройка ' + (P.b > 1 ? '+' : '−') + Math.round(Math.abs(P.b - 1) * 100) + '%');
  if (c.ph === 'Кризис') t.push('аукционы с 30% цены');
  Object.keys(c.rev || {}).forEach((g) => t.push('выручка ' + (GEN[g] || g) + ' ' + (c.rev[g] ? '×' + num(c.rev[g]) : '0')));
  if (c.half) t.push('кредитные лимиты вдвое меньше'); if (c.util) t.push('ЖКХ ×' + c.util);
  return t.join(' · ');
}
const SEEN = {};
function newEvents(S, key) {   // события, которых этот экран ещё не показывал; при первой загрузке старые не повторяем
  const n = S.evN || 0; if (SEEN[key] === undefined || SEEN[key] > n) { SEEN[key] = n; return []; }
  const out = (S.evs || []).filter((e) => e.n > SEEN[key]); SEEN[key] = n; return out;
}
let bannerT = null;
function banner(title, lines, color, ms) {   // крупная плашка поверх экрана; нажатие закрывает
  let d = document.getElementById('banner'); if (!d) { d = el('div', 'banner'); d.id = 'banner'; d.onclick = () => { d.style.display = 'none'; }; document.body.append(d); }
  d.innerHTML = ''; d.style.borderColor = color || 'var(--ink)'; const h = el('div', 'bt', title); if (color) h.style.background = color; d.append(h);
  lines.filter(Boolean).forEach((t) => d.append(el('div', 'bl', t))); d.style.display = '';
  clearTimeout(bannerT); bannerT = setTimeout(() => { d.style.display = 'none'; }, ms || 7000);
}
function phaseBanner(S, e, me) {   // смена фазы: общая часть + (на телефоне) что это значит лично для игрока
  const c = E.ECO[e.i], pr = e.prev >= 0 ? E.ECO[e.prev] : null, lines = [ecoDesc(c)];
  if (e.ended && e.ended.length) lines.push('Перестали действовать: ' + e.ended.join(', '));
  if (me && !me.bankrupt && pr) { const q1 = E.quarterCalc(me, false, pr.ph, pr), q2 = E.quarterCalc(me, false);
    lines.push('Ваш отчётный период: было ' + sgn(q1.net) + ', стало ' + sgn(q2.net) + (q2.interest !== q1.interest ? ' (проценты ' + fmt(q1.interest) + ' → ' + fmt(q2.interest) + ')' : '')); }
  if (S.stage === 'san' && S.san && S.round === e.r) lines.push(me && S.san.need.includes(me.id) ? '🏦 Санация: выберите объект, который отдадите банку (компенсация 50%) — ниже на экране' : '🏦 Санация: игроки с тремя и больше объектами отдают банку по одному');
  banner('Раунд ' + e.r + ' · ' + c.ph + ' «' + c.n + '»', lines, PHC[c.ph], 9000);
}
function sanBanner(S, e, me) {   // итог санации: кто что отдал банку — объекты теперь свободны
  const lines = e.list.map((x) => S.players[x.pid].name + ' — «' + E.CELLS[x.pos].n + '»' + (x.comp ? ', компенсация ' + fmt(x.comp) : ', без компенсации (был в залоге)'));
  lines.push('Эти объекты теперь свободны — их можно купить, встав на клетку');
  banner('🏦 Санация: банк забрал ' + e.list.length + ' ' + (e.list.length === 1 ? 'объект' : e.list.length < 5 ? 'объекта' : 'объектов'), lines, PHC['Кризис'], 12000);
}
function mkBanner(S, e, me) {
  const c = E.NEWS.find((x) => x.id === e.id), by = S.players[e.by], lines = [c.d, 'Карту открыл ' + by.name + (e.id === 'privat' ? '' : ' · действует до смены фазы')];
  if (me && !me.bankrupt) {
    const fl = me.loans.filter((l) => !l.fixed).length;
    if ((e.id === 'rateUp' || e.id === 'rateDown') && fl) lines.push('Ваши плавающие кредиты (' + fl + '): ставка теперь ' + E.rate());
    if (e.id === 'utilIndex') { const u = E.UTILS.filter((x) => S.props[x].owner === me.id).length; lines.push(u ? 'Ваши ЖКХ (' + u + ') берут вдвое больше' : 'Энергосеть и Водоканал на время дороже — обходите их'); }
    if (e.id === 'taxHoliday') lines.push('Клетки налогов сейчас бесплатны');
  }
  banner('📢 Общая новость · ' + c.n, lines, '#8a4b00', 8000);
}
// сыгранные карты движения игрока (сброс открыт, как на столе); то, что в руке, не показываем
function playedEl(p) {
  const d = el('div', 'played'); const ds = p.discard.slice().sort((a, b) => a - b);
  d.append(el('span', 'muted', ds.length ? 'Сыграны:' : 'Сыгранных карт нет — начало цикла'));
  ds.forEach((n) => { const c = el('span', 'pc', String(n)); c.style.borderColor = col(p); d.append(c); });
  return d;
}
root.UI = { playedEl, ecoDesc, newEvents, banner, phaseBanner, mkBanner, sanBanner, PCOL, CNAME, GC, PHC, fmt, el, btn, boardEl, nowEl, toast, col, tag, ledTable, paybackTable, worthChart, sgn, mkList, aucEl, playedEl };
})(this);
