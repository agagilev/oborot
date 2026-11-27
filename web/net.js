// Связь с хабом и зеркало партии — общее для телевизора и телефонов.
(function (root) {
"use strict";
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};
// Постоянный ключ устройства: по нему ведущий узнаёт «это снова Андрей», даже после перезагрузки телефона
// Песочница (sandbox.html): страница открыта во фрейме с ?sb — хаб живёт в родительском окне, ключ задан в адресе
const SBQ = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');   // в Node (тесты) location нет
const SB = SBQ.has('sb') && root.parent && root.parent !== root && (() => { try { return root.parent.SBX; } catch (e) { return null; } })();
// Облако (Cloudflare): страница открыта по https, партия живёт в «комнате» с кодом ?room=ABCD.
// Локальный хаб (компьютер, ESP32) — http и без кода, как раньше. Код из адреса понимают оба.
const ROOM = (SBQ.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const CLOUD = typeof location !== 'undefined' && (location.protocol === 'https:' || store.get('oborot-test-cloud') === '1');   // второе — для проверок на http
const ROOM_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // без 0/O и 1/I — чтобы не путать при наборе
const newRoom = () => Array.from({ length: 4 }, () => ROOM_ABC[Math.floor(Math.random() * ROOM_ABC.length)]).join('');
const withRoom = (path) => ROOM ? path + (path.includes('?') ? '&' : '?') + 'room=' + ROOM : path;
function deviceKey() {
  if (SB && SBQ.get('key')) return SBQ.get('key');
  let k = store.get('oborot-key');
  if (!k) { k = 'k' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); store.set('oborot-key', k); }
  return k;
}

// ---- изменения состояния: что поменялось между двумя версиями ----
const J = (x) => JSON.stringify(x === undefined ? null : x);
function diff(a, b) {
  const set = {}; let logAdd = [];
  const keys = (x, y) => [...new Set(Object.keys(x || {}).concat(Object.keys(y || {})))];
  const ch = (x, y, k) => J(x[k]) !== J(y[k]) || (k in x) !== (k in y);
  for (const k of keys(a, b)) if (k !== 'S' && k !== 'v' && ch(a, b, k)) set[k] = b[k] === undefined ? null : b[k];
  if (a.S && b.S) {
    for (const k of keys(a.S, b.S)) {
      if (k === 'players' || k === 'props' || k === 'log') continue;
      if (ch(a.S, b.S, k)) set['S.' + k] = b.S[k] === undefined ? null : b.S[k];
    }
    if (a.S.players.length !== b.S.players.length) set['S.players'] = b.S.players;
    else b.S.players.forEach((p, i) => { if (J(a.S.players[i]) !== J(p)) set['S.players.' + i] = p; });
    for (const pos in b.S.props) if (J(a.S.props[pos]) !== J(b.S.props[pos])) set['S.props.' + pos] = b.S.props[pos];
    const n0 = a.S.logN || 0, n1 = b.S.logN || 0;
    if (n1 < n0) set['S.log'] = b.S.log.slice(0, 40);   // ведущий отменил действие — журнал целиком
    else logAdd = b.S.log.filter((x) => x.n > n0);
  } else if (J(a.S) !== J(b.S)) set.S = b.S === undefined ? null : b.S;
  return { from: a.v, to: b.v, set, logAdd };
}
function applyDelta(G, d) {
  for (const path in d.set) {
    const ks = path.split('.'); let o = G;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = d.set[path];
  }
  if (d.logAdd && d.logAdd.length && G.S) G.S.log = d.logAdd.concat(G.S.log || []).slice(0, 150);
  G.v = d.to;
  return G;
}

// ---- соединение ----
// opts: {role:'host'|'player'|'view', name, onState(G), onMsg(m), onHost(isHost, m), onStatus(text, ok), onRoster(m)}
function Net(opts) {
  const key = deviceKey();
  let ws = null, retry = 0, pingT = null, connT = null, reT = null, lastPong = 0, rid = 0, pingAt = 0;
  const pend = {};               // rid → {resolve, t}
  const self = { key, G: null, connected: false, isHost: false, rtt: 0, room: ROOM, needRoom: !SB && CLOUD && !ROOM };
  const status = (t, ok) => opts.onStatus && opts.onStatus(t, ok);
  function send(o) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; }
  function drop(why) {
    clearInterval(pingT); clearTimeout(connT);
    if (ws) { ws.onopen = ws.onclose = ws.onmessage = ws.onerror = null; try { ws.close(); } catch (e) {} ws = null; }
    self.connected = false; self.isHost = false;
    const d = Math.min(3000, 300 * 2 ** retry++);
    status('нет связи — ' + why + ', повтор через ' + (d / 1000).toFixed(1) + ' с', false);
    for (const r in pend) { pend[r].resolve('Нет связи с хабом'); delete pend[r]; }
    clearTimeout(reT); reT = setTimeout(connect, d);
  }
  function connect() {
    clearTimeout(reT);
    if (self.needRoom) return status('нужен код комнаты', false);
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + withRoom('/ws');
    try { ws = SB ? SB.socket(root) : new WebSocket(url); } catch (e) { return drop('ошибка подключения'); }
    status('подключаюсь…', false);
    connT = setTimeout(() => drop('хаб не ответил за 5 с'), 5000);
    ws.onopen = () => {
      clearTimeout(connT); retry = 0; self.connected = true; status('есть связь', true);
      send({ t: 'hello', role: opts.role, key, name: opts.name ? opts.name() : '' });
      // пинг — всегда одна и та же строка: в облаке на неё отвечает сама платформа, не будя комнату
      const ping = () => { pingAt = Date.now(); if (ws && ws.readyState === 1) ws.send('{"t":"ping"}'); };
      lastPong = Date.now(); ping();
      clearInterval(pingT);
      pingT = setInterval(() => { if (Date.now() - lastPong > 6000) return drop('нет ответа 6 с'); ping(); }, 2000);
    };
    ws.onclose = (e) => drop('разрыв' + (e && e.code ? ' (' + e.code + ')' : ''));
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.t === 'pong') { lastPong = Date.now(); self.rtt = Date.now() - (m.ts || pingAt); return; }
      if (m.t === 'welcome') { if (m.hostBusy && opts.onHost) opts.onHost(false, m); return; }
      if (m.t === 'restore') { self.isHost = true; if (opts.onHost) opts.onHost(true, m); return; }
      if (m.t === 'state') { if (opts.role === 'host' && self.isHost) return; self.G = m.d; if (self.G) opts.onState && opts.onState(self.G, 'full'); return; }
      if (m.t === 'delta') {
        const d = m.d; if (!d) return;
        if (!self.G || self.G.v !== d.from) { if (self.G && d.to <= self.G.v) return; send({ t: 'sync' }); return; }
        applyDelta(self.G, d); opts.onState && opts.onState(self.G, 'delta'); return;
      }
      if (m.t === 'msg') { const d = m.d || {}; if (d.rid && pend[d.rid]) { clearTimeout(pend[d.rid].t); pend[d.rid].resolve(d.err || ''); delete pend[d.rid]; }
        opts.onMsg && opts.onMsg(d); return; }
      if (m.t === 'act') { opts.onAct && opts.onAct(m); return; }
      if (m.t === 'roster') { opts.onRoster && opts.onRoster(m); return; }
      if (m.t === 'err') { if (m.rid && pend[m.rid]) { clearTimeout(pend[m.rid].t); pend[m.rid].resolve(m.msg); delete pend[m.rid]; } else opts.onMsg && opts.onMsg({ err: m.msg }); }
    };
  }
  // действие игрока → ведущему; Promise с текстом ошибки ('' — принято)
  self.act = (d) => new Promise((resolve) => {
    const r = ++rid;
    if (!send({ t: 'act', rid: r, d })) return resolve('Нет связи с хабом');
    pend[r] = { resolve, t: setTimeout(() => { delete pend[r]; resolve('Ведущий не ответил — проверьте телевизор'); }, 6000) };
  });
  self.send = send;
  self.reconnect = () => { retry = 0; drop('переподключение'); };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState !== 1 || Date.now() - lastPong > 4000)) { retry = 0; drop('вернулись на страницу'); }
  });
  connect();
  return self;
}
const Net2 = { Net, diff, applyDelta, deviceKey, store, ROOM, CLOUD, newRoom, withRoom };
if (typeof module !== 'undefined' && module.exports) module.exports = Net2; else root.OborotNet = Net2;
})(this);
