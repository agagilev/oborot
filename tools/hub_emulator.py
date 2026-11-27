"""Хаб «Оборота» на компьютере (Windows, macOS, Linux): тот же протокол, что в прошивке ESP32 (src/main.cpp).

Можно играть без платы: компьютер раздаёт страницы, держит связь с телефонами и хранит партию.
Проще всего — двойной щелчок по «Запуск Оборот.bat» в папке hub.
Вручную:  pip install aiohttp
          python tools/hub_emulator.py --open
Телефоны в той же сети открывают адрес, который скрипт напечатает при запуске.
"""
import argparse, asyncio, json, os, re, socket, subprocess, sys, time, webbrowser
from aiohttp import web, WSMsgType

MAX_MSG = 32 * 1024


class Hub:
    def __init__(self, save_path):
        self.peers = {}          # ws -> {"role", "name", "key"}
        self.host = None         # ws ведущего
        self.state = None        # JSON-строка состояния
        self.seq = 0
        self.save_path = save_path
        self.cnt = dict(inn=0, out=0, connects=0, disconnects=0, too_big=0, bad=0)
        self.dirty = False
        self.load()

    # ---------- сохранение ----------
    def load(self):
        try:
            with open(self.save_path, encoding="utf-8") as f:
                d = json.load(f)
            self.seq = d.get("seq", 0)
            self.state = json.dumps(d["d"], ensure_ascii=False) if d.get("d") is not None else None
            print(f"Загружена сохранённая партия: состояние №{self.seq}")
        except FileNotFoundError:
            pass

    def save(self):
        if not self.dirty:
            return
        self.dirty = False
        tmp = self.save_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write('{"seq":%d,"d":%s}' % (self.seq, self.state or "null"))
        os.replace(tmp, self.save_path)

    # ---------- отправка ----------
    async def send(self, ws, s):
        if ws.closed:
            return
        try:
            await ws.send_str(s)
            self.cnt["out"] += 1
        except Exception:
            pass

    async def send_all(self, s):
        await asyncio.gather(*(self.send(w, s) for w in list(self.peers)))

    def state_msg(self, t):
        return '{"t":"%s","seq":%d,"d":%s}' % (t, self.seq, self.state or "null")

    async def roster(self):
        lst = [{"role": p["role"], "name": p["name"], "key": p["key"]} for p in self.peers.values()]
        await self.send_all(json.dumps({"t": "roster", "host": self.host is not None, "list": lst}, ensure_ascii=False))

    async def reply(self, ws, obj):
        await self.send(ws, json.dumps(obj, ensure_ascii=False))

    async def make_host(self, ws):
        self.host = ws
        self.peers[ws]["role"] = "host"
        await self.send(ws, self.state_msg("restore"))

    # ---------- разбор ----------
    async def handle(self, ws, raw):
        self.cnt["inn"] += 1
        try:
            doc = json.loads(raw)
        except ValueError:
            self.cnt["bad"] += 1
            return
        t = doc.get("t", "")
        if t == "ping":
            return await self.reply(ws, {"t": "pong", "ts": doc.get("ts")})
        if t == "hello":
            p = self.peers[ws]
            p["key"], p["name"] = doc.get("key", ""), doc.get("name", "")
            want = doc.get("role", "player")
            log(f"{ws._oborot_ip}: {'общий экран' if want == 'host' else 'телефон'} {p['name'] or ''} представился")
            p["role"] = "view" if want == "host" else want
            if want == "host" and self.host is None:
                await self.reply(ws, {"t": "welcome", "role": "host", "seq": self.seq})
                await self.make_host(ws)
            else:
                w = {"t": "welcome", "role": p["role"], "seq": self.seq}
                if want == "host":
                    w["hostBusy"] = True
                await self.reply(ws, w)
                if self.state:
                    await self.send(ws, self.state_msg("state"))
            return await self.roster()
        if t == "sync":
            if self.state:
                await self.send(ws, self.state_msg("state"))
            return
        if t == "claim":
            if self.host is None:
                await self.make_host(ws)
                return await self.roster()
            return await self.reply(ws, {"t": "err", "msg": "Ведущий уже есть"})
        if t == "act":
            rid = doc.get("rid", 0)
            if self.host is None:
                return await self.reply(ws, {"t": "err", "rid": rid, "msg": "Нет ведущего: откройте игру на телевизоре или нажмите «Стать ведущим»"})
            p = self.peers[ws]
            doc["from"], doc["name"] = p["key"], p["name"]
            return await self.send(self.host, json.dumps(doc, ensure_ascii=False))
        if ws is not self.host:
            return await self.reply(ws, {"t": "err", "rid": doc.get("rid", 0), "msg": "Только ведущий"})
        if t == "state":
            self.state = json.dumps(doc.get("d"), ensure_ascii=False)
            self.seq += 1
            self.dirty = True
            if doc.get("q"):
                return
            return await self.send_all(self.state_msg("state"))
        if t == "cast":
            s = json.dumps({"t": "delta", "d": doc.get("d")}, ensure_ascii=False)
            await asyncio.gather(*(self.send(w, s) for w in list(self.peers) if w is not self.host))
            return
        if t == "to":
            s = json.dumps({"t": "msg", "d": doc.get("d")}, ensure_ascii=False)
            for w, p in list(self.peers.items()):
                if p["key"] == doc.get("key"):
                    await self.send(w, s)
            return
        if t == "reset":
            self.state, self.seq, self.dirty = None, 0, True
            return await self.send_all(self.state_msg("state"))

    async def ws_handler(self, request):
        # compress=False: без сжатия кадров (permessage-deflate). У Safari с ним бывают обрывы,
        # а наши сообщения и так маленькие. Прошивка ESP32 сжатие тоже не использует.
        ws = web.WebSocketResponse(heartbeat=None, max_msg_size=MAX_MSG, compress=False)
        ip = request.remote or "?"
        try:
            await ws.prepare(request)
        except Exception as e:
            log(f"{ip}: не удалось открыть соединение игры — {type(e).__name__} {e}")
            raise
        ws._oborot_ip = ip
        log(f"{ip}: подключился ({len(self.peers) + 1} на связи)")
        self.cnt["connects"] += 1
        self.peers[ws] = {"role": "player", "name": "", "key": ""}
        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    await self.handle(ws, msg.data)
                elif msg.type == WSMsgType.ERROR:
                    if "too big" in str(ws.exception()).lower():
                        self.cnt["too_big"] += 1
                    break
        finally:
            log(f"{ip}: отключился ({len(self.peers) - 1} на связи)")
            self.cnt["disconnects"] += 1
            self.peers.pop(ws, None)
            if ws is self.host:
                self.host = None
            await self.roster()
        return ws


def log(m):
    print(time.strftime("%H:%M:%S"), m, flush=True)


@web.middleware
async def access_log(request, handler):   # видно, какие страницы запрашивают телефоны
    if request.path not in ("/ws", "/diag", "/info"):
        log(f"{request.remote}: открыл {request.path}")
    return await handler(request)


def local_ips():
    """Все адреса этого компьютера в локальных сетях — лучший первым.

    Windows часто держит виртуальные адаптеры (WSL, Docker, Hyper-V) с адресами 172.17–172.31.x.x:
    телефоны в них не попадут. Первым идёт адрес, через который компьютер выходит в интернет —
    это и есть Wi-Fi или кабель домашней сети; виртуальные — в конец списка.
    """
    found = []
    for target in ("8.8.8.8", "1.1.1.1", "10.255.255.255"):   # пакет не отправляется: только выбор маршрута
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect((target, 80))
            found.append(s.getsockname()[0])
            s.close()
        except Exception:
            pass
    try:
        found += [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
    except Exception:
        pass
    uniq = []
    for ip in found:
        if ip not in uniq and not ip.startswith(("127.", "169.254.", "0.")):
            uniq.append(ip)

    def virtual(ip):
        a = ip.split(".")
        return a[0] == "172" and 16 <= int(a[1]) <= 31 or ip.startswith("192.168.56.")   # WSL/Docker/Hyper-V, VirtualBox

    order = {ip: i for i, ip in enumerate(uniq)}
    uniq.sort(key=lambda ip: (virtual(ip), not ip.startswith("192.168."), order[ip]))
    return uniq or ["127.0.0.1"]


def local_ip():
    return local_ips()[0]


# ---------- сеть компьютера: адаптеры, имя Wi-Fi, профиль брандмауэра (Windows) ----------
# Всё — без прав администратора: PowerShell только читает. Переключить профиль «Общедоступная» → «Частная»
# хаб не может (нужны права администратора), поэтому лишь открывает нужное окно настроек Windows.
PS_NET = r"""
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$a=@(Get-NetAdapter | Select-Object Name,InterfaceDescription,Status,Virtual,PhysicalMediaType,ifIndex)
$i=@(Get-NetIPAddress -AddressFamily IPv4 | Select-Object InterfaceAlias,InterfaceIndex,IPAddress)
$p=@(Get-NetConnectionProfile | Select-Object InterfaceAlias,InterfaceIndex,Name,@{n='Cat';e={"$($_.NetworkCategory)"}})
$w=(netsh wlan show interfaces) -join "`n"
[pscustomobject]@{a=$a;ip=$i;p=$p;w=$w} | ConvertTo-Json -Depth 4 -Compress
"""
VIRTUAL_RE = re.compile(r"virtual|hyper-v|vethernet|wsl|vmware|virtualbox|tap-|tap |wireguard|tailscale|zerotier|openvpn|vpn|loopback|"
                        r"bluetooth|npcap|docker|radmin|hamachi|fortinet|anyconnect|pangp|wintun", re.I)
WIFI_RE = re.compile(r"wi-?fi|wireless|wlan|802\.11|беспровод", re.I)


def parse_windows_net(raw):
    """Разбор ответа PS_NET → (интерфейсы, имя Wi-Fi). Вынесено отдельно, чтобы проверять на образцах без Windows."""
    d = json.loads(raw) if isinstance(raw, str) else raw
    lst = lambda x: x if isinstance(x, list) else ([x] if x else [])
    ads = {a.get("ifIndex"): a for a in lst(d.get("a"))}
    prof = {p.get("InterfaceIndex"): p for p in lst(d.get("p"))}
    m = re.search(r"^\s*SSID\s*:\s*(.+?)\s*$", d.get("w") or "", re.M)   # «SSID» не переводится; BSSID не совпадёт
    ssid = m.group(1) if m else ""
    out = []
    for ip in lst(d.get("ip")):
        addr = ip.get("IPAddress") or ""
        if not addr or addr.startswith(("127.", "169.254.")):
            continue
        a = ads.get(ip.get("InterfaceIndex"), {})
        if a and str(a.get("Status", "")).lower() not in ("up", "1"):
            continue
        name = a.get("Name") or ip.get("InterfaceAlias") or ""
        desc = a.get("InterfaceDescription") or ""
        wifi = bool(re.search(r"802\.11|wireless", str(a.get("PhysicalMediaType") or ""), re.I) or WIFI_RE.search(name + " " + desc))
        virt = bool(a.get("Virtual")) or bool(VIRTUAL_RE.search(name + " " + desc))
        p = prof.get(ip.get("InterfaceIndex"), {})
        cat = {"0": "Public", "1": "Private", "2": "DomainAuthenticated"}.get(str(p.get("Cat")), p.get("Cat") or "")
        out.append({"ip": addr, "name": name, "desc": desc, "wifi": wifi and not virt, "virtual": virt,
                    "category": cat, "profile": p.get("Name") or "", "ssid": ssid if wifi and not virt else ""})
    out.sort(key=lambda x: (x["virtual"], not x["wifi"], not x["ip"].startswith("192.168.")))
    return out, ssid


class NetInfo:
    """Сеть компьютера с кэшем: PowerShell отвечает 1–3 секунды, спрашиваем не чаще раза в 15 секунд."""

    def __init__(self, cfg_path):
        self.cfg_path = cfg_path
        self.cfg = {}
        try:
            with open(cfg_path, encoding="utf-8") as f:
                self.cfg = json.load(f)
        except (FileNotFoundError, ValueError):
            pass
        self.ifaces, self.ssid, self.at = [], "", 0.0

    def save_cfg(self):
        with open(self.cfg_path, "w", encoding="utf-8") as f:
            json.dump(self.cfg, f, ensure_ascii=False, indent=1)

    def _scan(self):
        if sys.platform == "win32":
            try:
                r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", PS_NET],
                                   capture_output=True, timeout=10, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                ifs, ssid = parse_windows_net(r.stdout.decode("utf-8", "replace"))
                if ifs:
                    return ifs, ssid
            except Exception as e:
                log(f"Не удалось прочитать настройки сети Windows ({type(e).__name__}) — беру адреса попроще")
        # macOS, Linux или Windows без PowerShell: только адреса, без имени сети
        return [{"ip": ip, "name": "", "desc": "", "wifi": False, "virtual": False, "category": "", "profile": "", "ssid": ""}
                for ip in local_ips() if ip != "127.0.0.1"], ""

    async def scan(self, fresh=False):
        if fresh or time.time() - self.at > 15:
            self.ifaces, self.ssid = await asyncio.to_thread(self._scan)
            self.at = time.time()
        return self.ifaces

    def chosen_ip(self, forced=""):
        """Адрес для телефонов: --ip из командной строки → ручной адрес → выбранный в карточке «Сеть» → лучший найденный."""
        ips = [x["ip"] for x in self.ifaces]
        for ip in (forced, self.cfg.get("manualIp", ""), self.cfg.get("ip", "")):
            if ip and (ip in ips or ip in (forced, self.cfg.get("manualIp"))):
                return ip
        return ips[0] if ips else local_ip()

    def current(self, forced=""):
        ip = self.chosen_ip(forced)
        cur = next((x for x in self.ifaces if x["ip"] == ip), {})
        return ip, cur


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=0, help="0 — сам выберет: 80, а если занят — 8080")
    ap.add_argument("--open", action="store_true", help="сразу открыть общий экран в браузере этого компьютера")
    ap.add_argument("--ip", default="", help="адрес этого компьютера для телефонов, если хаб выбрал не тот (например 192.168.0.105)")
    ap.add_argument("--data", default=os.path.join(os.path.dirname(__file__), "..", "data"))
    ap.add_argument("--save", default="game.json")
    a = ap.parse_args()
    hub = Hub(a.save)
    # комнаты (?room=ABCD) — как в облачной версии: у каждой своя партия в room-ABCD.json рядом с сохранением.
    # Без кода — обычная партия в partiya.json, всё как раньше.
    ROOMS = {"": hub}

    def hub_for(request):
        room = re.sub(r"[^A-Z0-9]", "", (request.query.get("room") or "").upper())[:8]
        if room not in ROOMS:
            ROOMS[room] = Hub(os.path.join(os.path.dirname(os.path.abspath(a.save)), f"room-{room}.json"))
        return ROOMS[room]

    async def ws_route(request):
        return await hub_for(request).ws_handler(request)
    URL = ""
    URLS = []
    app = web.Application(middlewares=[access_log])
    app.router.add_get("/ws", ws_route)

    async def diag(_):
        return web.json_response(dict(clients=len(hub.peers), host=hub.host is not None, seq=hub.seq,
                                      stateBytes=len(hub.state or ""), **hub.cnt))

    async def state(_):
        return web.Response(text=hub.state_msg("state"), content_type="application/json")

    # как serveStatic в прошивке: есть файл — отдаём его, нет — отдаём сжатый .gz с Content-Encoding
    TYPES = {".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json"}

    async def static(request):
        name = request.match_info.get("name") or "index.html"
        if "/" in name or "\\" in name or name.startswith("."):
            raise web.HTTPNotFound()
        p = os.path.join(a.data, name)
        ctype = TYPES.get(os.path.splitext(name)[1], "application/octet-stream") + "; charset=utf-8"
        hdr = {"Cache-Control": "no-cache"}
        if os.path.isfile(p):
            return web.Response(body=open(p, "rb").read(), headers={**hdr, "Content-Type": ctype})
        if os.path.isfile(p + ".gz"):
            return web.Response(body=open(p + ".gz", "rb").read(), headers={**hdr, "Content-Type": ctype, "Content-Encoding": "gzip"})
        raise web.HTTPNotFound()

    NET = NetInfo(os.path.join(os.path.dirname(os.path.abspath(a.save)), "hub_config.json"))

    def url_of(ip):
        return f"http://{ip}" + ("" if port == 80 else f":{port}") + "/"

    async def info(request):   # адрес для телефонов и сеть компьютера (общий экран на этом же компьютере открыт как localhost)
        ifs = await NET.scan(fresh=request.query.get("fresh") == "1")
        ip, cur = NET.current(a.ip)
        URLS[:] = [url_of(ip)] + [url_of(x["ip"]) for x in ifs if x["ip"] != ip]
        phones = sum(1 for p in hub_for(request).peers.values() if p["role"] == "player" and p["key"])
        return web.json_response({"url": URLS[0], "urls": URLS, "ip": ip, "wifiName": NET.cfg.get("label") or cur.get("ssid") or ("" if cur else NET.ssid),   # выбран кабель/VPN — имя Wi-Fi не показываем
                                  
                                  "wifiAuto": cur.get("ssid") or NET.ssid, "label": NET.cfg.get("label", ""), "category": cur.get("category", ""),
                                  "iface": cur.get("name", ""), "interfaces": ifs, "connectedPhones": phones, "manualIp": NET.cfg.get("manualIp", ""),
                                  "forcedIp": a.ip, "windows": sys.platform == "win32", "pc": True})

    def local_only(request):   # настраивать сеть можно только с самого компьютера-хаба, не с телефона
        if request.remote not in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
            raise web.HTTPForbidden(text="Настройки сети меняются только на компьютере, где запущен хаб")

    async def api_network(request):   # выбрать адрес / задать вручную / подписать сеть — запоминается в hub_config.json
        local_only(request)
        try:
            d = await request.json()
        except Exception:
            raise web.HTTPBadRequest(text="Нужен JSON")
        for k in ("ip", "manualIp", "label"):
            if k in d:
                v = str(d[k] or "").strip()[:64]
                if k != "label" and v and not re.fullmatch(r"\d{1,3}(\.\d{1,3}){3}", v):
                    raise web.HTTPBadRequest(text="Адрес вида 192.168.0.105")
                if v:
                    NET.cfg[k] = v
                else:
                    NET.cfg.pop(k, None)
        NET.save_cfg()
        log("Настройки сети сохранены: " + (", ".join(f"{k}={v}" for k, v in NET.cfg.items()) or "по умолчанию"))
        return await info(request)

    async def api_open(request):   # открыть окно Windows: список Wi-Fi или параметры сети (там «Частная сеть»)
        local_only(request)
        what = request.query.get("what", "wifi")
        target = {"wifi": "ms-availablenetworks:", "profile": "ms-settings:network-status"}.get(what, "ms-settings:network-status")
        if sys.platform != "win32":
            return web.json_response({"ok": False, "msg": "Это окно есть только в Windows"})
        try:
            os.startfile(target)
            return web.json_response({"ok": True})
        except Exception as e:
            return web.json_response({"ok": False, "msg": str(e)})

    app.router.add_get("/info", info)
    app.router.add_post("/api/network", api_network)
    app.router.add_post("/api/open", api_open)
    app.router.add_get("/diag", diag)
    app.router.add_get("/state.json", state)
    app.router.add_get("/", static)
    app.router.add_get("/{name}", static)
    runner = web.AppRunner(app)
    await runner.setup()
    port = None
    for p in ([a.port] if a.port else [80, 8080, 8081]):
        try:
            await web.TCPSite(runner, "0.0.0.0", p).start(); port = p; break
        except OSError:
            print(f"Порт {p} занят другой программой, пробую следующий")
    if port is None:
        print("Не удалось занять порт. Закройте другой запущенный хаб или укажите --port 8090"); return
    ifs = await NET.scan()
    ip, cur = NET.current(a.ip)
    URLS[:] = [url_of(ip)] + [url_of(x["ip"]) for x in ifs if x["ip"] != ip]
    URL = URLS[0]
    print()
    print("  ОБОРОТ — хаб запущен")
    print(f"  Телефонам открыть:   {URL}")
    print(f"  Общий экран:         {URL}tv.html")
    wifi = NET.cfg.get("label") or cur.get("ssid") or ("" if cur else NET.ssid)
    if wifi:
        print(f"  Сеть Wi-Fi:          {wifi}" + (f"  ({cur.get('name')})" if cur.get("name") else ""))
    if cur.get("category") == "Public":
        print("  ⚠ Windows считает эту сеть «Общедоступной» — брандмауэр может не пускать телефоны.")
        print("    Параметры → Сеть и Интернет → Wi-Fi → эта сеть → «Частная сеть». Кнопка есть в карточке «Сеть» на общем экране.")
    if len(URLS) > 1:
        print("  Другие адреса этого компьютера (если первый не открывается):", ", ".join(URLS[1:]))
        print("  Выбрать нужный: карточка «Сеть» на общем экране — выбор запоминается")
    print(f"  Партия сохраняется в {os.path.abspath(a.save)}")
    print("  Остановить — закрыть это окно или Ctrl+C. Партия не потеряется.")
    print()
    if sys.platform == "win32":   # не давать ноутбуку уснуть, пока идёт игра (экран гаснуть может)
        try:
            import ctypes
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)
        except Exception:
            pass
        print("  Если Windows спросит про брандмауэр — разрешите доступ в ЧАСТНЫХ сетях, иначе телефоны не подключатся.")
    if a.open:
        webbrowser.open(f"http://localhost:{port}/tv.html")
    while True:
        await asyncio.sleep(3)
        for h in list(ROOMS.values()):
            h.save()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
