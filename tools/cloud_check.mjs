// Проверка облачного хаба (cloud/worker.js) без Cloudflare: макет API Durable Objects.
// Запуск из папки проекта:  node tools/cloud_check.mjs
// Проверяет протокол (тот же, что у tools/hub_emulator.py), хранение партии кусками и «засыпание» комнаты:
// после сна объект создаётся заново и должен поднять партию и роли подключений из хранилища.

class MockWS {
  constructor() { this.sent = []; this.attJson = null; this.readyState = 1; }
  send(s) { if (this.readyState !== 1) throw new Error('closed'); this.sent.push(s); }
  serializeAttachment(a) { this.attJson = JSON.stringify(a); }
  deserializeAttachment() { return this.attJson ? JSON.parse(this.attJson) : null; }
  close() { this.readyState = 3; }
  msgs() { return this.sent.map((s) => JSON.parse(s)); }
  last(t) { return this.msgs().filter((m) => m.t === t).pop(); }
}
globalThis.WebSocketPair = function () { const c = new MockWS(), s = new MockWS(); this[0] = c; this[1] = s; };
globalThis.Response = class { constructor(body, init) { this.body = body; this.status = (init || {}).status || 200; this.webSocket = (init || {}).webSocket; }
  async json() { return JSON.parse(this.body); } async text() { return String(this.body); } };

class MockStorage {
  constructor() { this.m = new Map(); this.puts = 0; }
  async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) r.set(x, this.m.get(x)); return r; } return this.m.get(k); }
  async put(k, v) { this.puts++; if (typeof k === 'object') { const n = Object.keys(k).length; if (n > 128) throw new Error('>128 ключей'); for (const [a, b] of Object.entries(k)) { if (typeof b === 'string' && Buffer.byteLength(b) > 131072) throw new Error('значение больше 128 КиБ'); this.m.set(a, b); } } else this.m.set(k, v); }
  async delete(k) { for (const x of [].concat(k)) this.m.delete(x); }
}
const mkCtx = (storage, sockets) => ({ storage, list: sockets, acceptWebSocket(ws) { this.list.push(ws); }, getWebSockets() { return this.list; },
  setWebSocketAutoResponse() {}, blockConcurrencyWhile(fn) { this.ready = fn(); return this.ready; } });

const { Room, default: worker } = await import('../cloud/worker.js');
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

const storage = new MockStorage(), sockets = [];
let ctx = mkCtx(storage, sockets), room = new Room(ctx, {}); await ctx.ready;
const connect = async () => { const r = await room.fetch(new Request('https://oborot.example.workers.dev/ws?room=ABCD', { headers: { Upgrade: 'websocket' } }));
  return { res: r, ws: sockets[sockets.length - 1] }; };
const say = (ws, o) => room.webSocketMessage(ws, typeof o === 'string' ? o : JSON.stringify(o));

const tv = (await connect()).ws;
await say(tv, { t: 'hello', role: 'host', key: 'ktv', name: '' });
ok(tv.last('welcome').role === 'host' && tv.last('restore') && tv.last('restore').d === null, 'общий экран стал ведущим, пустая комната');
const { res, ws: ph } = await connect();
ok(res.status === 101 && res.webSocket, 'телефон подключился (101 Switching Protocols)');
await say(ph, { t: 'hello', role: 'player', key: 'kph', name: 'Андрей' });
ok(ph.last('welcome').role === 'player' && tv.last('roster').list.length === 2, 'телефон представился, список устройств у ведущего');
await say(ph, '{"t":"ping"}'); ok(ph.last('pong') !== undefined, 'пинг без автоответа — ответ «pong»');

await say(ph, { t: 'act', rid: 7, d: { a: 'join' } });
const fw = tv.last('act'); ok(fw && fw.from === 'kph' && fw.name === 'Андрей' && fw.rid === 7, 'действие телефона ушло ведущему с ключом и именем');
await say(ph, { t: 'state', d: { x: 1 } }); ok(ph.last('err').msg === 'Только ведущий', 'телефон не может подменить партию');

const big = { mode: 'game', S: { log: Array.from({ length: 3000 }, (_, i) => ({ r: i, t: 'Запись журнала №' + i + ' — кириллица' })) } };
await say(tv, { t: 'state', d: big });
const st = ph.last('state'); ok(st && st.seq === 1 && st.d.S.log.length === 3000, 'партия разослана: состояние №1, ' + JSON.stringify(big).length + ' символов');
ok(storage.m.get('n') > 1 && storage.m.get('seq') === 1, 'большое состояние сохранено кусками: ' + storage.m.get('n'));
await say(tv, { t: 'cast', d: { from: 1, to: 2, set: {} } });
ok(ph.last('delta') && !tv.last('delta'), 'изменение (cast) ушло телефонам, не ведущему');
await say(tv, { t: 'to', key: 'kph', d: { rid: 7, err: '' } }); ok(ph.last('msg').d.rid === 7, 'личное сообщение — нужному телефону');

// --- «сон»: объект пересоздаётся, память пуста; соединения и их метки остаются у платформы ---
ctx = mkCtx(storage, sockets); room = new Room(ctx, {}); await ctx.ready;
ok(room.seq === 1 && JSON.parse(room.state).S.log.length === 3000, 'после сна партия поднята из хранилища');
ph.sent = []; await say(ph, { t: 'act', rid: 8, d: { a: 'x' } });
ok(tv.last('act').rid === 8, 'после сна ведущий узнан по метке соединения — действия идут ему');
await say(ph, { t: 'sync' }); ok(ph.last('state').seq === 1, 'телефон переспросил партию после сна');
await say(tv, { t: 'state', d: { mode: 'game', S: { log: [] } }, q: 1 });
ok(storage.m.get('n') === 1 && !storage.m.has('st:1') && !ph.msgs().some((m) => m.t === 'state' && m.seq === 2), 'маленькое состояние: лишние куски удалены; «тихое» — без рассылки');

// --- ведущий ушёл ---
tv.close(); await room.webSocketClose(tv, 1001, 'ушёл');
ok(ph.last('roster').host === false, 'ведущий отключился — телефоны знают');
await say(ph, { t: 'act', rid: 9, d: {} }); ok(/Нет ведущего/.test(ph.last('err').msg), 'без ведущего — понятная ошибка');
const tv2 = (await connect()).ws; await say(tv2, { t: 'hello', role: 'host', key: 'ktv' });
ok(tv2.last('restore').seq === 2, 'общий экран переоткрыли — снова ведущий, партия восстановлена');
const v = (await connect()).ws; await say(v, { t: 'hello', role: 'host', key: 'kv' });
ok(v.last('welcome').hostBusy && v.last('state'), 'второй общий экран — только показ');
const info = await (await room.fetch(new Request('https://oborot.example.workers.dev/info?room=ABCD'))).json();
ok(info.cloud && info.room === 'ABCD' && info.connectedPhones === 1 && info.used, '/info комнаты: облако, код, телефоны на связи');

// --- маршрутизация Worker ---
const calls = [];
const env = { ROOMS: { idFromName: (n) => ({ n }), get: (id) => ({ fetch: async (r) => { calls.push(id.n); return new Response('room', {}); } }) },
  ASSETS: { fetch: async () => new Response('asset', {}) } };
const W = (p) => worker.fetch(new Request('https://oborot.example.workers.dev' + p), env);
ok((await (await W('/ws?room=abcd')).text()) === 'room' && calls.pop() === 'ABCD', 'код комнаты без учёта регистра → комната ABCD');
ok((await W('/ws')).status === 400 && (await W('/ws?room=AB')).status === 400, 'без кода или с коротким кодом — отказ');
ok((await (await W('/info')).json()).cloud === true, '/info без кода — признак облака для страниц');
ok((await (await W('/tv.html')).text()) === 'asset', 'остальное — файлы страниц');
console.log('ИТОГ:', fails ? 'ошибок ' + fails : 'всё в порядке');
process.exit(fails ? 1 : 0);
