"""Коды комнат (облачная версия) — проверка в браузере на ПК-хабе, который тоже понимает ?room=.

Запуск из папки проекта: python tools/room_check.py data   (нужен playwright)
Облако (https) изображается меткой oborot-test-cloud в памяти браузера.
"""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright

DATA = sys.argv[1] if len(sys.argv) > 1 else 'data'
HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8147
URL = f'http://localhost:{PORT}/'
SAVE = '/tmp/room_check/partiya.json'
fails = []


def ok(c, m):
    print(('  ✓ ' if c else '  ✗ ') + m)
    if not c:
        fails.append(m)


async def main():
    os.makedirs(os.path.dirname(SAVE), exist_ok=True)
    for f in os.listdir(os.path.dirname(SAVE)):
        os.remove(os.path.join(os.path.dirname(SAVE), f))
    hub = subprocess.Popen([sys.executable, os.path.join(HERE, 'hub_emulator.py'), '--port', str(PORT), '--data', DATA, '--save', SAVE],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    errors = []
    try:
        await asyncio.sleep(1.2)
        async with async_playwright() as pw:
            br = await pw.chromium.launch(**({'executable_path': os.environ['OBOROT_CHROME']} if os.environ.get('OBOROT_CHROME') else {}))

            async def page(w=1400, h=900, cloud=True, mobile=False):
                c = await br.new_context(viewport={'width': w, 'height': h}, is_mobile=mobile)
                if cloud:
                    await c.add_init_script("localStorage.setItem('oborot-test-cloud','1')")
                p = await c.new_page(); p.on('pageerror', lambda e: errors.append(str(e)))
                return p

            tv = await page()
            await tv.goto(URL + 'tv.html'); await tv.wait_for_url('**/tv.html?room=*', timeout=8000)
            room = tv.url.split('room=')[1]
            ok(len(room) == 4 and room.isalnum() and room.isupper(), 'облако: общий экран без кода сам завёл комнату ' + room)
            await tv.wait_for_function("window.TV && TV.G && TV.G.mode==='lobby'", timeout=8000)
            ok(await tv.locator('text=Код комнаты: ' + room).count() == 1, 'в лобби крупно: «Код комнаты: ' + room + '»')
            ok((await tv.evaluate("phoneUrl()")).endswith('/phone.html?room=' + room), 'QR-код ведёт на phone.html?room=' + room)

            ph = await page(390, 844, mobile=True)
            await ph.goto(URL + 'phone.html'); await asyncio.sleep(.8)
            ok(await ph.locator('text=Код комнаты').count() >= 1, 'телефон без кода — просит код комнаты')
            await ph.fill('input', room.lower()); await ph.get_by_role('button', name='Войти').click()
            await ph.wait_for_url('**/phone.html?room=' + room, timeout=8000)
            await ph.wait_for_function("window.PH && PH.G && PH.G.mode==='lobby'", timeout=8000)
            await ph.fill('input', 'Андрей'); await ph.locator('.cpick').first.click()
            await ph.get_by_role('button', name='Сесть за стол').click()
            await tv.wait_for_function("TV.G.seats.length===1", timeout=8000)
            ok(True, 'код в нижнем регистре принят; игрок сел за стол в своей комнате')

            tv2 = await page()
            await tv2.goto(URL + 'tv.html?room=ZZZZ'); await tv2.wait_for_function("window.TV && TV.G && TV.G.mode==='lobby'", timeout=8000)
            ok(await tv2.evaluate("TV.G.seats.length") == 0, 'другая комната — своя партия, чужих игроков нет')
            local = await page(cloud=False)
            await local.goto(URL + 'tv.html'); await local.wait_for_function("window.TV && TV.G && TV.G.mode==='lobby'", timeout=8000)
            ok('room=' not in local.url and await local.evaluate("TV.G.seats.length") == 0, 'обычный ПК-хаб без кода — как раньше')

            idx = await page(390, 844, mobile=True)
            await idx.goto(URL + 'index.html'); await asyncio.sleep(.3)
            ok(await idx.locator('text=Создать партию').is_visible() and await idx.input_value('#code') == '', 'главная в облаке: «Создать партию» и вход по коду')
            ph2 = await page(390, 844, mobile=True)
            await ph2.goto(URL + 'phone.html?room=' + room); await ph2.wait_for_function("window.PH && PH.G", timeout=8000)
            await ph2.goto(URL + 'index.html'); await asyncio.sleep(.3)
            ok(await ph2.input_value('#code') == room and await ph2.locator('text=Продолжить партию ' + room).count() == 1, 'главная помнит последнюю комнату')

            # общий экран закрыли и открыли ту же ссылку — партия на месте
            await tv.close(); tv3 = await page()
            await tv3.goto(URL + 'tv.html?room=' + room); await tv3.wait_for_function("window.TV && TV.G && TV.G.seats && TV.G.seats.length===1", timeout=8000)
            ok(True, 'общий экран переоткрыт по той же ссылке — игрок за столом на месте')
            await br.close()
    finally:
        hub.kill()
    ok(not errors, 'ошибок в браузере нет' + ('' if not errors else ': ' + '; '.join(errors[:3])))
    print('ИТОГ:', 'всё в порядке' if not fails else f'ошибок {len(fails)}')
    sys.exit(1 if fails else 0)


asyncio.run(main())
