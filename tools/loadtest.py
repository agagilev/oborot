"""Нагрузочный тест хаба «Оборота»: изображает телевизор-ведущего и несколько телефонов.

Запуск (на ноутбуке в той же сети, что и ESP32):
    pip install aiohttp
    python loadtest.py --url http://192.168.1.50 --players 6 --minutes 30

Что проверяет:
  * задержку «ход игрока → новое состояние у него на экране»;
  * пинг до хаба;
  * обрывы связи и пропуски состояний (номер состояния должен идти без дыр);
  * память ESP32 по /diag — не должна таять со временем.
Критерии прохождения напечатаны в конце.
"""
import argparse, asyncio, json, random, statistics, time
import aiohttp


def pct(a, p):
    if not a:
        return 0
    s = sorted(a)
    return s[min(len(s) - 1, int(len(s) * p))]


class Stats:
    def __init__(self):
        self.lat, self.rtt = [], []
        self.timeouts = self.drops = self.gaps = self.errors = self.acts = self.states = 0
        self.kill = 0


class Client:
    def __init__(self, url, role, name, st, args):
        self.url, self.role, self.name, self.st, self.a = url, role, name, st, args
        self.key = "%s-%04x" % (role, random.getrandbits(16))
        self.seq = None
        self.pend = {}
        self.rid = 0
        self.ws = None
        self.stop = False
        self.killed = False
        self.ok = False          # хоть раз подключился
        self.last_err = ""

    async def run(self, session):
        while not self.stop:
            try:
                ws = await asyncio.wait_for(
                    session.ws_connect(self.url, heartbeat=None, max_msg_size=64 * 1024, compress=0), timeout=5)
                async with ws:
                    self.ws = ws
                    if not self.ok:
                        self.ok = True
                        print(f"  ✓ {self.name}: подключён")
                    self.seq = None
                    await ws.send_str(json.dumps({"t": "hello", "role": self.role, "key": self.key, "name": self.name}))
                    tasks = [asyncio.create_task(self.pinger())]
                    if self.role == "player":
                        tasks.append(asyncio.create_task(self.actor()))
                    try:
                        async for msg in ws:
                            if msg.type != aiohttp.WSMsgType.TEXT:
                                break
                            await self.on(json.loads(msg.data))
                    finally:
                        for t in tasks:
                            t.cancel()
                if not self.stop and not self.killed:
                    self.st.drops += 1
                    print(f"  ! {self.name}: связь оборвалась, переподключаюсь")
            except Exception as e:
                if not self.stop:
                    err = "нет ответа хаба за 5 с" if isinstance(e, asyncio.TimeoutError) else f"{type(e).__name__} {e}"
                    if self.ok:
                        self.st.drops += 1
                    if err != self.last_err:
                        print(f"  ! {self.name}: {err}")
                        self.last_err = err
            self.killed = False
            if not self.stop:
                await asyncio.sleep(1)

    async def pinger(self):
        while True:
            await asyncio.sleep(2)
            await self.ws.send_str(json.dumps({"t": "ping", "ts": time.time() * 1000}))

    async def actor(self):
        await asyncio.sleep(random.random() * 2)
        while True:
            await asyncio.sleep(random.expovariate(self.a.rate))
            self.rid += 1
            self.pend[self.rid] = time.time()
            self.st.acts += 1
            await self.ws.send_str(json.dumps({"t": "act", "rid": self.rid, "d": {"n": self.rid}}))
            now = time.time()
            for r, t0 in list(self.pend.items()):
                if now - t0 > 5:
                    self.st.timeouts += 1
                    del self.pend[r]

    async def on(self, m):
        t = m.get("t")
        if t == "pong":
            self.st.rtt.append(time.time() * 1000 - m["ts"])
        elif t == "state":
            self.st.states += 1
            if self.seq is not None and m["seq"] > self.seq + 1:
                self.st.gaps += m["seq"] - self.seq - 1
            self.seq = m["seq"]
            d = m.get("d") or {}
            if d.get("from") == self.key and d.get("rid") in self.pend:
                self.st.lat.append((time.time() - self.pend.pop(d["rid"])) * 1000)
        elif t == "act" and self.role == "host":
            pad = "x" * max(0, self.a.kb * 1024 - 120)
            await self.ws.send_str(json.dumps({"t": "state", "d": {"from": m.get("from"), "rid": m.get("rid"), "pad": pad}}))
        elif t == "restore":
            self.seq = m["seq"]
        elif t == "err":
            self.st.errors += 1


async def diag(session, base):
    try:
        async with session.get(base + "/diag", timeout=aiohttp.ClientTimeout(total=3)) as r:
            return await r.json()
    except Exception:
        return None


async def main():
    ap = argparse.ArgumentParser(description="Нагрузочный тест хаба «Оборота»")
    ap.add_argument("--url", required=True, help="адрес хаба, например http://192.168.1.50 или http://localhost:8080")
    ap.add_argument("--players", type=int, default=6, help="сколько телефонов изображать")
    ap.add_argument("--views", type=int, default=1, help="сколько дополнительных экранов")
    ap.add_argument("--minutes", type=float, default=30)
    ap.add_argument("--rate", type=float, default=0.5, help="ходов в секунду на телефон (в игре ~0.05)")
    ap.add_argument("--kb", type=int, default=6, help="размер состояния партии, КБ")
    ap.add_argument("--no-host", action="store_true", help="ведущий уже открыт на телевизоре — не изображать его")
    ap.add_argument("--kill-every", type=float, default=60, help="раз в N секунд рвать связь случайному телефону (проверка восстановления); 0 — не рвать")
    a = ap.parse_args()
    base = a.url.rstrip("/")
    wsurl = base.replace("http://", "ws://").replace("https://", "wss://") + "/ws"
    st = Stats()
    clients = []
    if not a.no_host:
        clients.append(Client(wsurl, "host", "Ведущий-тест", st, a))
    clients += [Client(wsurl, "player", f"Игрок-{i + 1}", st, a) for i in range(a.players)]
    clients += [Client(wsurl, "view", f"Экран-{i + 1}", st, a) for i in range(a.views)]
    print(f"Тест: {a.players} телефонов + {a.views} экран(ов){'' if a.no_host else ' + ведущий'}, "
          f"{a.rate} хода/с на телефон, состояние {a.kb} КБ, {a.minutes} мин")
    async with aiohttp.ClientSession() as session:
        d0 = await diag(session, base)
        if d0:
            print(f"Хаб до теста: свободно памяти {d0.get('heap', '—')}, минимум {d0.get('minHeap', '—')}")
        tasks = [asyncio.create_task(c.run(session)) for c in clients]
        await asyncio.sleep(6)
        n_ok = sum(c.ok for c in clients)
        print(f"Подключено {n_ok} из {len(clients)}" + ("" if n_ok == len(clients) else
              " — часть устройств не подключилась, смотрите строки с «!» выше"))
        if n_ok == 0:
            print("Ни одно подключение не прошло. Страница хаба открывается в браузере ноутбука? "
                  "Проверьте адрес и что ноутбук в той же сети.")
            for c in clients:
                c.stop = True
            return
        t_end = time.time() + a.minutes * 60
        t_rep = time.time() + 30
        t_kill = time.time() + a.kill_every if a.kill_every else float("inf")
        heaps = []
        while time.time() < t_end:
            await asyncio.sleep(1)
            if time.time() >= t_kill:
                t_kill = time.time() + a.kill_every
                victims = [c for c in clients if c.role == "player" and c.ws is not None and not c.ws.closed]
                if victims:
                    v = random.choice(victims)
                    v.killed = True
                    st.kill += 1
                    await v.ws.close()
            if time.time() >= t_rep:
                t_rep = time.time() + 30
                d = await diag(session, base)
                if d and "heap" in d:
                    heaps.append(d["heap"])
                print(f"  {int(a.minutes * 60 - (t_end - time.time()))} с: ходов {st.acts}, ход→ответ медиана {pct(st.lat, .5):.0f} мс, "
                      f"95% {pct(st.lat, .95):.0f} мс, пинг {pct(st.rtt, .5):.0f} мс, обрывов {st.drops}, пропусков {st.gaps}"
                      + (f", память хаба {d['heap']}" if d and 'heap' in d else ""))
        for c in clients:
            c.stop = True
            if c.ws is not None:
                await c.ws.close()
        await asyncio.gather(*tasks, return_exceptions=True)
        d1 = await diag(session, base)

    print("\n=== Итог ===")
    print(f"Ходов: {st.acts}, состояний получено: {st.states}")
    print(f"Ход → ответ: медиана {pct(st.lat, .5):.0f} мс, 95% {pct(st.lat, .95):.0f} мс, худший {max(st.lat or [0]):.0f} мс")
    print(f"Пинг: медиана {pct(st.rtt, .5):.0f} мс, 95% {pct(st.rtt, .95):.0f} мс")
    print(f"Без ответа дольше 5 с: {st.timeouts}; неожиданных обрывов: {st.drops}; пропущенных состояний: {st.gaps}; "
          f"ошибок хаба: {st.errors}; намеренных обрывов (проверка восстановления): {st.kill}")
    if d1 and "heap" in d1:
        print(f"Память хаба: сейчас {d1['heap']}, минимум за всё время {d1.get('minHeap')}, крупнейший блок {d1.get('maxBlock')}")
    checks = [
        ("медиана ход→ответ < 100 мс", pct(st.lat, .5) < 100),
        ("95% ходов быстрее 250 мс", pct(st.lat, .95) < 250),
        ("нет ходов без ответа", st.timeouts == 0),
        ("нет неожиданных обрывов", st.drops == 0),
        ("нет пропущенных состояний", st.gaps == 0),
    ]
    if len(heaps) >= 3:
        checks.append(("память хаба не тает (конец ≥ 90% начала)", heaps[-1] >= 0.9 * heaps[0]))
    print()
    for name, ok in checks:
        print(("  ✓ " if ok else "  ✗ ") + name)
    print("\nХАБ ГОТОВ К ИГРЕ" if all(ok for _, ok in checks) else "\nЕСТЬ ПРОБЛЕМЫ — см. отмеченные ✗")


if __name__ == "__main__":
    asyncio.run(main())
