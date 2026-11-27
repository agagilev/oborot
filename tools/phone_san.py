"""Санация в начале Кризиса: выбор на телефонах, выбор ведущим за игрока, оповещение об итоге.

Запуск из папки проекта: python tools/phone_san.py data   (нужны playwright и node)
"""
import asyncio, json, os, subprocess, sys
from playwright.async_api import async_playwright

DATA = sys.argv[1] if len(sys.argv) > 1 else 'data'
HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8143
URL = f'http://localhost:{PORT}/'
SAVE = '/tmp/san_game.json'
KEYS = ['ksan0', 'ksan1', 'ksan2']
fails = []


def ok(cond, msg):
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        fails.append(msg)


# партия: у первого и второго по 3 объекта, у третьего 2 (санация его не касается); следующий раунд — наверняка Кризис
JS = r"""
const E = require(process.argv[1]);
const S = E.newGame({ players: %s.map((k, i) => ({ name: 'Игрок ' + (i + 1), key: k, color: i })), rounds: 24, seed: 9 });
[1, 3, 5].forEach((x) => S.props[x].owner = 0); S.props[1].level = 2;
[6, 8, 12].forEach((x) => S.props[x].owner = 1);
[11, 13].forEach((x) => S.props[x].owner = 2);
S.eco.next = E.ECO.findIndex((c) => c.ph === 'Кризис'); S.eco.since = -10; S.round = 7; S.active = 2; S.stage = 'free'; S.pend = null; S.pair = null;
process.stdout.write(JSON.stringify({ seq: 1, d: { v: 1, mode: 'game', rounds: 24, seats: S.players.map((x) => ({ key: x.key, name: x.name, color: x.color })), S, note: '' } }));
""" % json.dumps(KEYS)


async def main():
    eng = os.path.abspath(os.path.join(HERE, '..', 'build', 'engine.js'))
    open(SAVE, 'w', encoding='utf-8').write(subprocess.run(['node', '-e', JS, eng], capture_output=True, text=True, check=True).stdout)
    hub = subprocess.Popen([sys.executable, os.path.join(HERE, 'hub_emulator.py'), '--port', str(PORT), '--data', DATA, '--save', SAVE],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    errors = []
    try:
        await asyncio.sleep(1.2)
        async with async_playwright() as pw:
            br = await pw.chromium.launch(**({'executable_path': os.environ['OBOROT_CHROME']} if os.environ.get('OBOROT_CHROME') else {}))
            tv = await (await br.new_context(viewport={'width': 1600, 'height': 900})).new_page()
            tv.on('pageerror', lambda e: errors.append('tv: ' + str(e)))
            tv.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            await tv.goto(URL + 'tv.html')
            await tv.wait_for_function("window.TV && TV.G && TV.G.S", timeout=8000)
            phones = []
            for i, k in enumerate(KEYS):
                c = await br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True)
                await c.add_init_script(f"localStorage.setItem('oborot-key','{k}')")
                ph = await c.new_page(); ph.on('pageerror', lambda e, i=i: errors.append(f'phone{i}: {e}'))
                await ph.goto(URL + 'phone.html'); phones.append(ph)
            for ph in phones:
                await ph.wait_for_function("window.PH && PH.G && PH.G.S", timeout=8000)
            # третий игрок завершает ход → новый раунд → Кризис → санация
            await phones[2].get_by_role('button', name='Завершить ход').click()
            await tv.wait_for_function("TV.G.S.stage==='san'", timeout=8000)
            await asyncio.sleep(.6)
            for ph in phones:   # оповещение о смене фазы закрываем, как игрок
                if await ph.locator('#banner:visible').count():
                    await ph.locator('#banner').click()
            if os.environ.get('OBOROT_SHOTS'):
                await phones[0].screenshot(path='/tmp/shot_san_phone.png'); await phones[2].screenshot(path='/tmp/shot_san_phone_free.png')
            ok(await tv.evaluate("JSON.stringify(TV.G.S.san.need)") == '[0,1]', 'Кризис — санация: участвуют двое с тремя объектами')
            ok(await phones[0].locator('text=Отдайте банку один объект').count() == 1, 'телефон участника: «Отдайте банку один объект»')
            ok(await phones[2].locator('text=Вас санация не касается').count() == 1, 'телефон с двумя объектами: санация не касается')
            await phones[0].locator('.opt', has_text='Ферма').locator('button').click()
            await tv.wait_for_function("TV.G.S.san && TV.G.S.san.pick[0]===1", timeout=8000)
            await asyncio.sleep(.4)
            ok(await phones[0].locator('text=Вы отдаёте «Ферма»').count() == 1, 'после выбора: «Вы отдаёте «Ферма»», можно передумать')
            ok(await tv.locator('text=✓ выбрал').count() == 1 and await tv.locator('text=Ферма').count() >= 1, 'общий экран: отметка «выбрал»')
            if os.environ.get('OBOROT_SHOTS'):
                await phones[0].screenshot(path='/tmp/shot_san_picked.png'); await tv.screenshot(path='/tmp/shot_san_tv.png')
            await tv.get_by_role('button', name='Выбрать за игрока').click()
            await tv.wait_for_function("TV.G.S.stage!=='san'", timeout=8000)
            S = await tv.evaluate("TV.G.S")
            ok(S['props']['1']['owner'] == -1 and S['players'][0]['led'].get('san') == 80, 'санация применена: Ферма свободна, компенсация 80')
            ok(sum(1 for x in S['props'].values() if x['owner'] == 1) == 2, 'ведущий выбрал за второго игрока — у него 2 объекта')
            await asyncio.sleep(.6)
            if os.environ.get('OBOROT_SHOTS'):
                await phones[0].screenshot(path='/tmp/shot_san_banner.png')
            ok(await phones[2].locator('#banner', has_text='Санация').count() == 1, 'оповещение «Санация: банк забрал…» на телефоне')
            ok(await tv.locator('#banner', has_text='Санация').count() == 1, 'то же оповещение на общем экране')
            ok(S['stage'] == 'card' and S['active'] == 0, 'игра продолжилась: ходит первый игрок')
            await br.close()
    finally:
        hub.kill()
    ok(not errors, 'ошибок в браузере нет' + ('' if not errors else ': ' + '; '.join(errors[:3])))
    print('ИТОГ:', 'всё в порядке' if not fails else f'ошибок {len(fails)}')
    sys.exit(1 if fails else 0)


asyncio.run(main())
