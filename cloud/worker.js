// Облачный хаб «Оборота» для Cloudflare Workers: тот же протокол, что tools/hub_emulator.py и прошивка ESP32.
//
// Каждая партия — «комната» с кодом из букв (ABCD). Комната — Durable Object: держит WebSocket-соединения
// общего экрана и телефонов, пересылает сообщения и хранит партию. Правила по-прежнему считает браузер
// общего экрана (ведущий), сервер ничего не решает за игроков.
//
// Бесплатный план: соединения «спят» между сообщениями (WebSocket Hibernation), а пинги телефонов
// отвечаются автоответом без пробуждения комнаты — время работы не тратится.
// Страницы (папка web/) раздаёт тот же Worker как статические файлы — см. wrangler.jsonc в корне проекта.

const ROOM_RE = /^[A-Z0-9]{4,8}$/;
const MAX_MSG = 256 * 1024;          // состояние партии — десятки КБ; больше — явно мусор
const CHUNK = 40000;                  // символов в одной записи хранилища (лимит значения — 128 КиБ)
const PING = '{"t":"ping"}', PONG = '{"t":"pong"}';

const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const roomOf = (url) => (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname === '/info' || url.pathname === '/diag') {
      const room = roomOf(url);
      if (!ROOM_RE.test(room)) {
        if (url.pathname === '/info') return json({ cloud: true, room: '', url: url.origin + '/', urls: [url.origin + '/'] });
        return new Response('Нужен код комнаты: ?room=ABCD', { status: 400 });
      }
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
    }
    // engine.js в web/ — исходник с заглушкой __ENT__: подставляем данные предприятий из ent.json,
    // как это делает tools/build_web.py для ПК-хаба и ESP32 (отдельная сборка для облака не нужна)
    if (url.pathname === '/engine.js') {
      const get = (p) => env.ASSETS.fetch(new Request(new URL(p, url.origin)));
      const [e, j] = await Promise.all([get('/engine.js'), get('/ent.json')]);
      if (!e.ok || !j.ok) return new Response('engine.js или ent.json не найден', { status: 500 });
      const body = (await e.text()).replace('__ENT__', (await j.text()).trim());
      return new Response(body, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }
    // голый адрес сайта → главная страница (html_handling "none" сам её не подставляет)
    if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html' + url.search, url.origin), request));
    return env.ASSETS.fetch(request);
  },
};

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env;
    this.state = null; this.seq = 0; this.cnt = { inn: 0, out: 0, connects: 0 };
    // пинг телефона каждые 2 с — отвечает сама платформа, комната не просыпается
    if (typeof WebSocketRequestResponsePair !== 'undefined') ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    ctx.blockConcurrencyWhile(() => this.load());
  }

  // ---------- хранилище: состояние режется на куски по CHUNK символов ----------
  async load() {
    const head = await this.ctx.storage.get(['seq', 'n']);
    this.seq = head.get('seq') || 0;
    const n = head.get('n') || 0;
    if (!n) { this.state = null; return; }
    const keys = Array.from({ length: n }, (_, i) => 'st:' + i);
    const parts = await this.ctx.storage.get(keys);
    this.state = keys.map((k) => parts.get(k) || '').join('') || null;
  }

  async save() {
    const s = this.state || '', n = s ? Math.ceil(s.length / CHUNK) : 0;
    const rec = { seq: this.seq, n };
    for (let i = 0; i < n; i++) rec['st:' + i] = s.slice(i * CHUNK, (i + 1) * CHUNK);
    const old = (await this.ctx.storage.get('n')) || 0;
    await this.ctx.storage.put(rec);
    if (old > n) await this.ctx.storage.delete(Array.from({ length: old - n }, (_, i) => 'st:' + (n + i)));
  }

  // ---------- соединения ----------
  peers() { return this.ctx.getWebSockets().filter((w) => w.readyState === undefined || w.readyState === 1); }   // закрывающиеся — не в счёт
  att(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }
  setAtt(ws, a) { ws.serializeAttachment(a); }
  host() { return this.peers().find((w) => this.att(w).role === 'host') || null; }

  send(ws, s) { try { ws.send(s); this.cnt.out++; } catch (e) {} }
  sendAll(s, except) { for (const w of this.peers()) if (w !== except) this.send(w, s); }
  stateMsg(t) { return '{"t":"' + t + '","seq":' + this.seq + ',"d":' + (this.state || 'null') + '}'; }
  reply(ws, o) { this.send(ws, JSON.stringify(o)); }
  roster() {
    const list = this.peers().map((w) => { const a = this.att(w); return { role: a.role || 'player', name: a.name || '', key: a.key || '' }; });
    this.sendAll(JSON.stringify({ t: 'roster', host: !!this.host(), list }));
  }
  makeHost(ws) { const a = this.att(ws); a.role = 'host'; this.setAtt(ws, a); this.send(ws, this.stateMsg('restore')); }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/info') {
      const phones = this.peers().filter((w) => { const a = this.att(w); return a.role === 'player' && a.key; }).length;
      return json({ cloud: true, room: roomOf(url), url: url.origin + '/', urls: [url.origin + '/'], connectedPhones: phones, host: !!this.host(), seq: this.seq, used: !!this.state });
    }
    if (url.pathname === '/diag') return json({ clients: this.peers().length, host: !!this.host(), seq: this.seq, stateBytes: (this.state || '').length, ...this.cnt });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Нужно WebSocket-соединение', { status: 426 });
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    this.setAtt(server, { role: 'player', name: '', key: '', ip: request.headers.get('CF-Connecting-IP') || '' });
    this.cnt.connects++;
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    this.cnt.inn++;
    if (typeof raw !== 'string' || raw.length > MAX_MSG) return;
    if (raw === PING) return this.send(ws, PONG);   // если автоответ недоступен
    let doc; try { doc = JSON.parse(raw); } catch (e) { return; }
    const t = doc.t || '';
    if (t === 'ping') return this.reply(ws, { t: 'pong', ts: doc.ts });
    if (t === 'hello') {
      const a = this.att(ws); a.key = String(doc.key || '').slice(0, 40); a.name = String(doc.name || '').slice(0, 40);
      const want = doc.role || 'player';
      a.role = want === 'host' ? 'view' : (want === 'view' ? 'view' : 'player'); this.setAtt(ws, a);
      if (want === 'host' && !this.host()) { this.reply(ws, { t: 'welcome', role: 'host', seq: this.seq }); this.makeHost(ws); }
      else {
        const w = { t: 'welcome', role: a.role, seq: this.seq }; if (want === 'host') w.hostBusy = true;
        this.reply(ws, w); if (this.state) this.send(ws, this.stateMsg('state'));
      }
      return this.roster();
    }
    if (t === 'sync') { if (this.state) this.send(ws, this.stateMsg('state')); return; }
    if (t === 'claim') {
      if (!this.host()) { this.makeHost(ws); return this.roster(); }
      return this.reply(ws, { t: 'err', msg: 'Ведущий уже есть' });
    }
    if (t === 'act') {
      const h = this.host();
      if (!h) return this.reply(ws, { t: 'err', rid: doc.rid || 0, msg: 'Нет ведущего: откройте общий экран или нажмите «Стать ведущим»' });
      const a = this.att(ws); doc.from = a.key; doc.name = a.name;
      return this.send(h, JSON.stringify(doc));
    }
    if (ws !== this.host()) return this.reply(ws, { t: 'err', rid: doc.rid || 0, msg: 'Только ведущий' });
    if (t === 'state') {
      this.state = JSON.stringify(doc.d === undefined ? null : doc.d); this.seq++;
      await this.save();   // сразу: спящая комната теряет память, сохранение не должно ждать
      if (doc.q) return;
      return this.sendAll(this.stateMsg('state'));
    }
    if (t === 'cast') { const s = JSON.stringify({ t: 'delta', d: doc.d }); return this.sendAll(s, ws); }
    if (t === 'to') {
      const s = JSON.stringify({ t: 'msg', d: doc.d });
      for (const w of this.peers()) if (this.att(w).key === doc.key) this.send(w, s);
      return;
    }
    if (t === 'reset') { this.state = null; this.seq = 0; await this.save(); return this.sendAll(this.stateMsg('state')); }
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code === 1005 ? 1000 : code, reason); } catch (e) {}
    this.roster();
  }

  async webSocketError(ws) { this.roster(); }
}
