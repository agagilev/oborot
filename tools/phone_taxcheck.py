"""Налоговая проверка: на телефоне выбор «Аудит» или «налог на имущество и пропуск хода».

Запуск из папки проекта: python tools/phone_taxcheck.py data   (нужны playwright и node)
"""
import asyncio, json, os, subprocess, sys
from playwright.async_api import async_playwright

DATA = sys.argv[1] if len(sys.argv) > 1 else 'data'
HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8145
URL = f'http://localhost:{PORT}/'
SAVE = '/tmp/tax_game.json'
KEYS = ['ktax0', 'ktax1']
fails = []


def ok(cond, msg):
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        fails.append(msg)


# партия: первый игрок стоит на «Налоговой проверке» — выбор; у него предприятие с уровнем (налог 30)
JS = r"""
const E = require(process.argv[1]);
const S = E.newGame({ players: %s.map((k, i) => ({ name: 'Игрок ' + (i + 1), key: k, color: i })), rounds: 24, seed: 9 });
S.props[1].owner = 0; S.props[1].level = 1; const p = S.players[0]; p.pos = 30; S.active = 0; S.stage = 'taxcheck'; S.pend = null; S.pair = null;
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
            await tv.goto(URL + 'tv.html')
            await tv.wait_for_function("window.TV && TV.G && TV.G.S", timeout=8000)
            c = await br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True)
            await c.add_init_script(f"localStorage.setItem('oborot-key','{KEYS[0]}')")
            ph = await c.new_page(); ph.on('pageerror', lambda e: errors.append(f'phone: {e}'))
            await ph.goto(URL + 'phone.html'); await ph.wait_for_function("window.PH && PH.G && PH.G.S", timeout=8000)
            await asyncio.sleep(.4)
            ok(await ph.locator('.opt', has_text='Перейти на «Аудит»').count() == 1 and await ph.locator('.opt', has_text='Налог на имущество 30 и пропуск хода').count() == 1, 'телефон: два варианта — «Аудит» и «налог 30 и пропуск хода»')
            ok(await tv.locator('text=на налоговой проверке').count() >= 1, 'общий экран: «на налоговой проверке: …»')
            ok(await tv.locator('text=На «Аудит» или налог + пропуск хода').count() == 1, 'угловая клетка поля подписана по новому правилу')
            if os.environ.get('OBOROT_SHOTS'):
                await ph.screenshot(path='/tmp/shot_tax_phone.png')
            await ph.locator('.opt', has_text='Налог на имущество').locator('button').click()
            await tv.wait_for_function("TV.G.S.stage==='free'", timeout=8000)
            S = await tv.evaluate("TV.G.S")
            ok(S['players'][0]['pos'] == 30 and S['players'][0].get('skipMove') and S['players'][0]['led'].get('taxP') == -30, 'налог 30 уплачен, фишка на месте, следующий ход будет пропущен')
            await br.close()
    finally:
        hub.kill()
    ok(not errors, 'ошибок в браузере нет' + ('' if not errors else ': ' + '; '.join(errors[:3])))
    print('ИТОГ:', 'всё в порядке' if not fails else f'ошибок {len(fails)}')
    sys.exit(1 if fails else 0)


asyncio.run(main())
