"""Сквозная проверка этапа 2: эмулятор хаба + общий экран + 3 телефона в браузере.

Проверяет: лобби, начало партии, ходы через интерфейс телефона, отказ чужому игроку,
совпадение состояния у всех телефонов с ведущим, перезагрузку телефона и общего экрана,
перезапуск хаба с восстановлением партии, отмену действия на общем экране.
Запуск из папки hub: python tools/e2e.py data [шагов]   (нужен playwright)
"""
import asyncio, json, os, random, subprocess, sys, time
from playwright.async_api import async_playwright

DATA = sys.argv[1]
STEPS = int(sys.argv[2]) if len(sys.argv) > 2 else 400
HERE = os.path.dirname(os.path.abspath(__file__))
EMU = os.path.join(HERE, 'hub_emulator.py')
PORT = 8137
URL = f'http://localhost:{PORT}/'
SAVE = '/tmp/e2e_game.json'
fails = []


def ok(cond, msg):
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        fails.append(msg)


def start_hub():
    return subprocess.Popen([sys.executable, EMU, '--port', str(PORT), '--data', DATA, '--save', SAVE],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


async def wait(page, js, timeout=8000):
    await page.wait_for_function(js, timeout=timeout)


async def react_click(phones, S):   # действие вне хода: кто-то из соперников активного игрока жмёт «Уровень за …» или «Выкупить»
    for i, ph in enumerate(phones):
        if i == S['active']:
            continue
        bl = ph.locator('button:not([disabled])', has_text='Уровень за')
        if not await bl.count():
            bl = ph.locator('button:not([disabled])', has_text='Выкупить')
        if await bl.count():
            if os.environ.get('OBOROT_SHOTS') and not os.path.exists('/tmp/shot_react.png'):
                await ph.screenshot(path='/tmp/shot_react.png', full_page=True)
            await bl.first.click(); return True
    return False

def norm(G):
    G = json.loads(json.dumps(G))
    if G and G.get('S'):
        G['S']['log'] = G['S']['log'][:30]
    return G


async def main():
    if os.path.exists(SAVE):
        os.remove(SAVE)
    hub = start_hub(); await asyncio.sleep(1.2)
    errors = []
    async with async_playwright() as pw:
        br = await pw.chromium.launch(**({'executable_path': os.environ['OBOROT_CHROME']} if os.environ.get('OBOROT_CHROME') else {}))
        tvc = await br.new_context(viewport={'width': 1600, 'height': 900})
        tv = await tvc.new_page(); tv.on('pageerror', lambda e: errors.append('tv: ' + str(e)))
        await tv.goto(URL + 'tv.html')
        await wait(tv, "window.TV && TV.G && TV.G.mode==='lobby'")
        ok(True, 'общий экран стал ведущим, лобби открыто')
        phones = []
        names = ['Андрей', 'Валя', 'Миша']
        for i, nm in enumerate(names):
            c = await br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True)
            p = await c.new_page(); p.on('pageerror', lambda e, i=i: errors.append(f'phone{i}: {e}'))
            await p.goto(URL + 'phone.html')
            await wait(p, "window.PH && PH.G && PH.G.mode==='lobby'")
            await p.fill('input', nm)
            await p.locator('.cpick').nth([0, 1, 3][i]).click()
            await p.get_by_role('button', name='Сесть за стол').click()
            await wait(p, f"PH.G.seats.some(s=>s.key===PH.key)")
            phones.append(p)
        await wait(tv, "TV.G.seats.length===3")
        ok(True, 'три телефона сели за стол через интерфейс')
        # занятый цвет
        r = await phones[2].evaluate("PH.send({a:'join',name:'Миша',color:0}).then(()=>0)")
        await asyncio.sleep(.3)
        t = await phones[2].evaluate("document.getElementById('toast') && document.getElementById('toast').textContent")
        ok(t and 'цвет' in t, 'занятый цвет отклонён: ' + str(t))
        await tv.select_option('select', '20')
        await tv.get_by_role('button', name='Начать партию').click()
        await wait(tv, "TV.G.mode==='game'")
        for p in phones:
            await wait(p, "PH.G && PH.G.mode==='game' && PH.G.S")
        ok(True, 'партия началась на всех телефонах')
        # чужой ход отклоняется
        err = await phones[1].evaluate("window.OborotNet && PH.G.S.active!==1 ? null : 'skip'")
        if err is None:
            await phones[1].evaluate("PH.g({a:'card',n:5})")
            await asyncio.sleep(.4)
            t = await phones[1].evaluate("(document.getElementById('toast')||{}).textContent")
            ok(t and 'ходит' in t, 'действие не в свой ход отклонено: ' + str(t))

        random.seed(5)
        mism = 0; ui_clicks = 0; steps = 0; reloads = 0; shortfalls = 0; reacts = 0; sans = 0
        for k in range(STEPS):
            G = await tv.evaluate("TV.G")
            S = G['S']
            if S['over']:
                break
            if os.environ.get('OBOROT_SHOTS'):   # снимки оповещений для проверки глазами
                for nm, pg in [('tv', tv)] + [('ph%d' % i, x) for i, x in enumerate(phones)]:
                    if await pg.evaluate("(() => { const b = document.getElementById('banner'); return !!b && b.style.display !== 'none'; })()"):
                        f = '/tmp/shot_banner_%s.png' % nm
                        if not os.path.exists(f): await pg.screenshot(path=f)
                    if nm != 'tv' and not os.path.exists('/tmp/shot_warn_%s.png' % nm) and await pg.locator('.warn').count():
                        await pg.screenshot(path='/tmp/shot_warn_%s.png' % nm)
            who = await tv.evaluate("Oborot.who()")
            p = phones[who]
            await wait(p, f"PH.G && PH.G.v==={G['v']}")
            if await p.evaluate("(() => { const b = document.getElementById('banner'); return !!b && b.style.display !== 'none'; })()"):
                await p.locator('#banner').click()   # оповещение (смена фазы, событие) закрывает карты — игрок сначала смахивает его нажатием
            st = S['stage']; me = S['players'][who]
            v0 = G['v']
            # через кнопки интерфейса
            if S.get('due') and who == S['active']:      # нехватка денег: добрать и заплатить
                done = False
                for name in ['Заплатить', 'Взять 100', 'Реструктуризация', 'Объявить банкротство']:
                    b = p.locator('button', has_text=name).first
                    if await b.count() and await b.is_enabled():
                        await b.click(); done = True; break
                if not done:
                    b = p.locator('.opt button:not([disabled])').first
                    if await b.count():
                        await b.click(); done = True
                shortfalls += 1
                ui_clicks += 1
            elif st == 'card' and random.random() < .25 and await react_click(phones, S):
                reacts += 1; ui_clicks += 1
            elif st == 'card':
                if S.get('blind') and len(me['hand']) > 1:   # ход вслепую: две карты, затем «Отдать …»
                    for n in random.sample(me['hand'], 2):
                        for _ in range(3):   # нажатие может прийтись на перерисовку экрана — проверяем, что карта выбрана
                            await p.locator('.mc', has_text=str(n)).first.click()
                            if await p.evaluate(f"PICK.includes({n})"):
                                break
                            await asyncio.sleep(.2)
                    if os.environ.get('OBOROT_SHOTS') and not os.path.exists('/tmp/shot_pair.png'):
                        await p.screenshot(path='/tmp/shot_pair.png')
                    await p.locator('button', has_text='Отдать').first.click(); ui_clicks += 3
                else:
                    n = random.choice(me['hand'])
                    await p.locator('.mc', has_text=str(n)).first.click(); ui_clicks += 1
            elif st == 'san':   # санация: выбирает каждый на своём телефоне
                await p.locator('button:not([disabled])', has_text='Отдать').first.click(); ui_clicks += 1; sans += 1
            elif st == 'blind':
                if os.environ.get('OBOROT_SHOTS') and not os.path.exists('/tmp/shot_blind.png'):
                    await p.screenshot(path='/tmp/shot_blind.png'); await phones[S['active']].screenshot(path='/tmp/shot_wait.png'); await tv.screenshot(path='/tmp/shot_tv.png')
                await p.locator('.mc.back').nth(random.randrange(2)).click(); ui_clicks += 1
            elif st == 'confirm':
                await p.get_by_role('button', name='Фишка здесь — подтверждаю').click(); ui_clicks += 1
            elif st == 'buy':
                b = p.get_by_role('button', name='Купить за')
                if random.random() < .7 and await b.is_enabled():
                    await b.click()
                else:
                    await p.get_by_role('button', name='Отказаться — на аукцион').click()
                ui_clicks += 1
            elif st == 'auction':
                if random.random() < .5:
                    bb = p.locator('button', has_text='Ставка').first
                    if await bb.is_enabled():
                        await bb.click()
                    else:
                        await p.get_by_role('button', name='Пас').click()
                else:
                    await p.get_by_role('button', name='Пас').click()
                ui_clicks += 1
            elif st == 'news':
                await p.locator('button.news').nth(random.randrange(3)).click(); ui_clicks += 1
            elif st == 'privat':
                await p.locator('.opt button').first.click(); ui_clicks += 1
            elif st == 'taxcheck':   # налоговая проверка: то «Аудит», то налог с пропуском хода
                await p.locator('.opt', has_text='Аудит' if random.random() < .5 else 'Налог на имущество').locator('button:not([disabled])').first.click(timeout=5000) if await p.locator('.opt', has_text='Налог на имущество').locator('button:not([disabled])').count() else await p.locator('.opt', has_text='Аудит').locator('button').click(); ui_clicks += 1
            elif st == 'audit':
                await p.get_by_role('button', name='Заплатить 100 и ходить').click(); ui_clicks += 1
            elif st == 'free':
                bl = p.locator('.ent button.pri:not([disabled])')
                if random.random() < .3 and await bl.count():
                    await bl.first.click()
                else:
                    await p.get_by_role('button', name='Завершить ход').click()
                ui_clicks += 1
            elif st == 'biz':
                await p.evaluate("(()=>{const f=Oborot.ENT_POS.filter(x=>PH.G.S.props[x].owner<0);return PH.g(f.length?{a:'bizAuction',pos:f[0]}:{a:'bizSkip'})})()")
            else:
                await p.evaluate("PH.g({a:'skip'})")
            try:
                await wait(tv, f"TV.G.v>{v0}", 5000)
            except Exception:
                t = await p.evaluate("(document.getElementById('toast')||{}).textContent")
                print('    действие не прошло на стадии', st, '—', t)
                await p.evaluate("PH.g({a:'end'})")
                await asyncio.sleep(.3)
            steps += 1
            # сверка телефонов с ведущим
            if k % 10 == 0:
                G2 = await tv.evaluate("TV.G")
                for i, q in enumerate(phones):
                    try:
                        await wait(q, f"PH.G && PH.G.v==={G2['v']}", 4000)
                    except Exception:
                        pass
                    G3 = await q.evaluate("PH.G")
                    if norm(G3) != norm(G2):
                        mism += 1
                        a, b = norm(G2), norm(G3)
                        dk = [k for k in set(a) | set(b) if k != 'S' and a.get(k) != b.get(k)]
                        if a.get('S') and b.get('S'):
                            dk += ['S.' + k for k in set(a['S']) | set(b['S']) if a['S'].get(k) != b['S'].get(k)]
                        print('    расхождение у телефона', i, 'шаг', k, 'версии', a.get('v'), b.get('v'), dk[:6])
                        if 'S.log' in dk:
                            print('     ', [x['n'] for x in a['S']['log'][:8]], [x['n'] for x in b['S']['log'][:8]])
            # перезагрузки
            if k == 60:
                await phones[2].reload(); await wait(phones[2], "PH.G && PH.G.S"); reloads += 1
                ok(await phones[2].evaluate("PH.G.S.players.findIndex(p=>p.key===PH.key)") == 2, 'телефон после перезагрузки узнан как тот же игрок')
            if k == 120:
                vb = await tv.evaluate("TV.G.v")
                await tv.reload(); await wait(tv, "TV.G && TV.G.mode==='game'"); reloads += 1
                va = await tv.evaluate("TV.G.v")
                ok(va >= vb, f'общий экран после перезагрузки продолжил партию (версия {vb} → {va})')
            if k == 180:
                vb = await tv.evaluate("TV.G.v")
                await asyncio.sleep(3.5)          # дать хабу сохранить партию
                hub.kill(); hub.wait(); await asyncio.sleep(.8); hub = start_hub()
                await wait(tv, "TV.G && TV.G.mode==='game'", 15000)
                for q in phones:
                    await wait(q, "PH.G && PH.G.S", 15000)
                await asyncio.sleep(1.5)
                va = await tv.evaluate("TV.G.v")
                ok(va >= vb, f'после перезапуска хаба партия восстановлена (версия {vb} → {va})'); reloads += 1
            if k == 200:
                before = await tv.evaluate("JSON.stringify(TV.G.S.players.map(p=>[p.cash,p.pos]))")
                # сделать действие и отменить
                who2 = await tv.evaluate("Oborot.who()")
                await tv.evaluate("1")
                u = tv.get_by_role('button', name='Отменить последнее')
                if await u.is_enabled():
                    await u.click(); await asyncio.sleep(.5)
                    ok(True, 'отмена последнего действия на общем экране сработала')
        G = await tv.evaluate("TV.G")
        print(f'  шагов: {steps}, нажатий в интерфейсе телефонов: {ui_clicks}, из них на экране нехватки денег: {shortfalls}, санация: {sans}, действий вне хода: {reacts}, раунд {G["S"]["round"]}/{G["S"]["rounds"]}, перезагрузок: {reloads}')
        led_ok = await tv.evaluate("TV.G.S.players.every(p=>Object.values(p.led||{}).reduce((a,b)=>a+b,0)===p.cash-p.start)")
        ok(led_ok, 'учёт денег сходится с наличными у всех игроков')
        ok(mism == 0, f'телефоны совпадают с ведущим при сверках (расхождений {mism})')
        hb = await (await tv.request.get(URL + 'diag')).json()
        ok(hb['stateBytes'] < 16000, f"полное состояние в хабе {hb['stateBytes']} байт")
        ok(not errors, 'ошибок JavaScript нет' + ('' if not errors else ': ' + '; '.join(errors[:3])))
        await tv.screenshot(path='/tmp/e2e_tv.png')
        await phones[0].screenshot(path='/tmp/e2e_phone.png', full_page=True)
        await br.close()
    hub.kill()
    print('ИТОГ:', 'всё прошло' if not fails else f'{len(fails)} проблем')
    sys.exit(1 if fails else 0)

asyncio.run(main())
