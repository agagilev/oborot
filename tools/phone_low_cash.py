"""Телефоны при нехватке наличных: покупка, стройка и действие вне хода «в кредит».

Ловит падение отрисовки телефона (пустой экран), когда наличных меньше цены.
Запуск из папки проекта: python tools/phone_low_cash.py data   (нужны playwright и node)
"""
import asyncio, json, os, subprocess, sys
from playwright.async_api import async_playwright

DATA = sys.argv[1] if len(sys.argv) > 1 else 'data'
HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8141
URL = f'http://localhost:{PORT}/'
SAVE = '/tmp/low_cash_game.json'
KEYS = ['klow0', 'klow1', 'klow2']
fails = []


def ok(cond, msg):
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        fails.append(msg)


# партия: у всех по предприятию и по 20 наличных; первый игрок стоит на свободном предприятии, ему не хватает 50
JS = r"""
const E = require(process.argv[1]);
const S = E.newGame({ players: %s.map((k, i) => ({ name: 'Игрок ' + (i + 1), key: k, color: i })), rounds: 24, seed: 5 });
const P = E.ENT_POS;
[0, 1, 2].forEach((i) => { S.props[P[i]].owner = i; S.players[i].cash = 20; });
const p = S.players[0]; p.pos = P[5]; p.cash = E.CELLS[P[5]].price - 50; S.active = 0; S.stage = 'buy'; S.pend = null; S.pair = null;
process.stdout.write(JSON.stringify({ seq: 1, d: { v: 1, mode: 'game', rounds: 24, seats: S.players.map((x) => ({ key: x.key, name: x.name, color: x.color })), S, note: '' } }));
""" % json.dumps(KEYS)


async def main():
    eng = os.path.abspath(os.path.join(HERE, '..', 'build', 'engine.js'))
    save = subprocess.run(['node', '-e', JS, eng], capture_output=True, text=True, check=True).stdout
    open(SAVE, 'w', encoding='utf-8').write(save)
    hub = subprocess.Popen([sys.executable, os.path.join(HERE, 'hub_emulator.py'), '--port', str(PORT), '--data', DATA, '--save', SAVE],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    errors = []
    try:
        await asyncio.sleep(1.2)
        async with async_playwright() as pw:
            br = await pw.chromium.launch(**({'executable_path': os.environ['OBOROT_CHROME']} if os.environ.get('OBOROT_CHROME') else {}))
            tv = await (await br.new_context(viewport={'width': 1600, 'height': 900})).new_page()
            tv.on('pageerror', lambda e: errors.append('tv: ' + str(e)))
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
            await asyncio.sleep(.5)
            b = phones[0].locator('button', has_text='в кредит').first
            ok(await b.count() > 0, 'покупка: на телефоне есть кнопка «Купить … в кредит»')
            await b.click()
            await tv.wait_for_function("TV.G.S.stage==='free'", timeout=8000)
            ok(await tv.evaluate("TV.G.S.players[0].loans.length") > 0, 'покупка в кредит прошла, жетоны выданы')
            await asyncio.sleep(.5)
            ok(await phones[0].locator('button', has_text='в кредит').count() > 0, 'стройка: кнопки «Строить … в кредит» на месте')
            await phones[0].get_by_role('button', name='Завершить ход').click()
            await tv.wait_for_function("TV.G.S.active===1", timeout=8000)
            await asyncio.sleep(.5)
            ok(await phones[2].locator('button', has_text='в кредит').count() > 0, 'вне хода: кнопка «Уровень … в кредит» на месте')
            ok(not await phones[2].locator('text=Ошибка экрана телефона').count(), 'экран телефона не упал')
            await br.close()
    finally:
        hub.kill()
    ok(not errors, 'ошибок в браузере нет' + ('' if not errors else ': ' + '; '.join(errors[:3])))
    print('ИТОГ:', 'всё в порядке' if not fails else f'ошибок {len(fails)}')
    sys.exit(1 if fails else 0)


asyncio.run(main())
