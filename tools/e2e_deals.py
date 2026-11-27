"""Сквозная проверка этапа 3 в браузере: переговоры и торги кнопками на телефонах.

Хаб (эмулятор) + общий экран + 3 телефона. Партию доводим кнопками до момента, когда у активного
игрока есть имущество, затем:
  1) активный предлагает соседу продать предприятие, тот отвечает встречной суммой, активный принимает;
  2) неактивный игрок предлагает активному купить у него предприятие, активный отказывается;
  3) активный выставляет предприятие на торги, остальные торгуются кнопками.
Запуск из папки проекта: python tools/e2e_deals.py data   (нужен playwright)
"""
import asyncio, os, random, subprocess, sys
from playwright.async_api import async_playwright

DATA = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8139
URL = f'http://localhost:{PORT}/'
SAVE = '/tmp/e2e_deals.json'
SHOTS = os.environ.get('OBOROT_SHOTS', '/tmp')
fails = []


def ok(c, m):
    print(('  ✓ ' if c else '  ✗ ') + m)
    if not c:
        fails.append(m)


async def wait(page, js, timeout=8000):
    await page.wait_for_function(js, timeout=timeout)


async def main():
    if os.path.exists(SAVE):
        os.remove(SAVE)
    hub = subprocess.Popen([sys.executable, os.path.join(HERE, 'hub_emulator.py'), '--port', str(PORT), '--data', DATA, '--save', SAVE],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1.2)
    errors = []
    async with async_playwright() as pw:
        br = await pw.chromium.launch(**({'executable_path': os.environ['OBOROT_CHROME']} if os.environ.get('OBOROT_CHROME') else {}))
        tv = await (await br.new_context(viewport={'width': 1600, 'height': 900})).new_page()
        tv.on('pageerror', lambda e: errors.append('tv: ' + str(e)))
        await tv.goto(URL + 'tv.html'); await wait(tv, "window.TV && TV.G && TV.G.mode==='lobby'")
        ph = []
        for i, nm in enumerate(['Андрей', 'Валя', 'Миша']):
            p = await (await br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True)).new_page()
            p.on('pageerror', lambda e, i=i: errors.append(f'phone{i}: {e}'))
            await p.goto(URL + 'phone.html'); await wait(p, "window.PH && PH.G && PH.G.mode==='lobby'")
            await p.fill('input', nm); await p.locator('.cpick').nth(i).click()
            await p.get_by_role('button', name='Сесть за стол').click(); await wait(p, "PH.G.seats.some(s=>s.key===PH.key)")
            ph.append(p)
        await wait(tv, "TV.G.seats.length===3")
        await tv.select_option('select', '24'); await tv.get_by_role('button', name='Начать партию').click()
        for p in ph:
            await wait(p, "PH.G && PH.G.mode==='game'")
        random.seed(3)

        async def step():   # один шаг партии кнопками (как в e2e.py, но всегда покупаем)
            G = await tv.evaluate('TV.G'); S = G['S']; who = await tv.evaluate('Oborot.who()'); p = ph[who]
            await wait(p, f"PH.G && PH.G.v==={G['v']}")
            st = S['stage']; me = S['players'][who]
            if S.get('due') and who == S['active']:
                for name in ['Заплатить', 'Взять 100', 'Реструктуризация', 'Объявить банкротство']:
                    b = p.locator('button', has_text=name).first
                    if await b.count() and await b.is_enabled():
                        await b.click(); break
            elif st == 'card':
                if S.get('blind') and len(me['hand']) > 1:
                    for n in random.sample(me['hand'], 2):
                        await p.locator('.mc', has_text=str(n)).first.click()
                    await p.locator('button', has_text='Отдать').first.click()
                else:
                    await p.locator('.mc', has_text=str(random.choice(me['hand']))).first.click()
            elif st == 'blind':
                await p.locator('.mc.back').nth(random.randrange(2)).click()
            elif st == 'confirm':
                await p.get_by_role('button', name='Фишка здесь — подтверждаю').click()
            elif st == 'buy':
                b = p.get_by_role('button', name='Купить за')
                await (b if await b.is_enabled() else p.get_by_role('button', name='Отказаться — на аукцион')).click()
            elif st == 'auction':
                await p.get_by_role('button', name='Пас').click()
            elif st == 'news':
                await p.locator('button.news').first.click()
            elif st == 'audit':
                await p.get_by_role('button', name='Заплатить 100 и ходить').click()
            elif st == 'taxcheck':
                await p.locator('.opt', has_text='Аудит').locator('button').click()
            elif st == 'san':
                await p.locator('button:not([disabled])', has_text='Отдать').first.click()
            elif st == 'privat':
                await p.locator('.opt button').first.click()
            elif st == 'free':
                await p.get_by_role('button', name='Завершить ход').click()
            else:
                await p.evaluate("PH.g({a: PH.G.S.stage==='biz' ? 'bizSkip' : 'skip'})")
            await wait(tv, f"TV.G.v>{G['v']}", 5000)

        async def until(js, limit=400):
            for _ in range(limit):
                if await tv.evaluate(js):
                    return True
                await step()
            return False

        # ---- 1. предложение → встречная сумма → принять ----
        cond = "(()=>{const S=TV.G.S;return S.stage==='free'&&!(S.due||[]).length&&Oborot.PROPS.some(x=>S.props[x].owner===S.active&&!S.props[x].mort)&&S.players.some(q=>q.id!==S.active&&q.cash>=60)})()"
        ok(await until(cond), 'партия дошла до свободных действий игрока с имуществом')
        A = await tv.evaluate('TV.G.S.active'); a = ph[A]
        B = await tv.evaluate("(()=>{const S=TV.G.S;return S.players.filter(q=>q.id!==S.active).sort((x,y)=>y.cash-x.cash)[0].id})()"); b = ph[B]
        deal = a.locator('.card', has_text='Сделки')
        await deal.locator('select').nth(0).select_option(str(B))
        await deal.locator('select').nth(1).select_option('sell')
        pos = int(await deal.locator('select').nth(2).input_value())
        await deal.locator('input').first.fill('50')
        await deal.get_by_role('button', name='Отправить предложение').click()
        await wait(tv, f"TV.G.S.offer && TV.G.S.offer.to==={B}")
        ok(True, 'активный игрок предложил сделку кнопками на телефоне')
        await wait(b, "PH.G.S.offer && document.querySelector('.offer')")
        await b.screenshot(path=os.path.join(SHOTS, 's3_offer_in.png'))
        await b.locator('.offer input').fill('60'); await b.get_by_role('button', name='Предложить свою').click()
        await wait(tv, f"TV.G.S.offer && TV.G.S.offer.sum===60 && TV.G.S.offer.wait==={A}")
        ok(True, 'партнёр ответил встречной суммой 60')
        cA, cB = await tv.evaluate(f"[TV.G.S.players[{A}].cash, TV.G.S.players[{B}].cash]")
        await wait(a, "document.querySelector('.offer') && /другую сумму/.test(document.querySelector('.offer').textContent)")
        await a.locator('.offer').get_by_role('button', name='Принять').click()
        await wait(tv, "!TV.G.S.offer")
        owner, cA2, cB2 = await tv.evaluate(f"[TV.G.S.props[{pos}].owner, TV.G.S.players[{A}].cash, TV.G.S.players[{B}].cash]")
        ok(owner == B and cA2 == cA + 60 and cB2 == cB - 60, f'сделка прошла: предприятие у партнёра, деньги {cA}→{cA2}, {cB}→{cB2}')

        # ---- 2. неактивный предлагает активному, тот отказывается ----
        await wait(b, "PH.G && !PH.G.S.offer")
        deal = b.locator('.card', has_text='Сделки')
        await deal.locator('select').nth(1).select_option('sell')
        await deal.locator('input').first.fill('10')
        await deal.get_by_role('button', name='Отправить предложение').click()
        await wait(tv, f"TV.G.S.offer && TV.G.S.offer.from==={B} && TV.G.S.offer.to==={A}")
        ok(True, 'игрок не в свой ход предложил сделку активному')
        await wait(a, "document.querySelector('.offer')")
        await a.locator('.offer').get_by_role('button', name='Отказаться').click()
        await wait(tv, "!TV.G.S.offer")
        ok(await tv.evaluate(f"TV.G.S.props[{pos}].owner==={B}"), 'отказ — ничего не изменилось')

        # ---- 3. торги ----
        has = await until("(()=>{const S=TV.G.S;return S.stage==='free'&&!(S.due||[]).length&&!S.offer&&Oborot.PROPS.some(x=>S.props[x].owner===S.active&&!Oborot.lockedByHolding(x))})()")
        ok(has, 'дошли до хода игрока, которому есть что выставить на торги')
        if has:
            A = await tv.evaluate('TV.G.S.active'); a = ph[A]; await wait(a, f"PH.G.v===({await tv.evaluate('TV.G.v')})")
            await a.screenshot(path=os.path.join(SHOTS, 's3_phone_free.png'), full_page=True)
            lotc = a.locator('.card', has_text='Выставить на торги')
            lpos = int(await lotc.locator('select').last.input_value())
            await lotc.locator('input').last.fill('40')
            await a.get_by_role('button', name='Выставить на торги').click()
            await wait(tv, "TV.G.S.stage==='auction' && TV.G.S.auc.seller>=0")
            ok(await tv.evaluate("TV.G.S.auc.start===40"), 'торги начались со стартом = минимальной цене 40')
            await tv.screenshot(path=os.path.join(SHOTS, 's3_tv_lot.png'))
            first = True
            for _ in range(10):
                if await tv.evaluate("TV.G.S.stage!=='auction'"):
                    break
                w = await tv.evaluate('Oborot.who()'); q = ph[w]
                v = await tv.evaluate('TV.G.v'); await wait(q, f'PH.G.v==={v}')
                if first:
                    bb = q.locator('button', has_text='Ставка').first
                    if await bb.is_enabled():
                        await q.screenshot(path=os.path.join(SHOTS, 's3_phone_bid.png'))
                        await bb.click(); first = False
                    else:
                        await q.get_by_role('button', name='Пас').click()
                else:
                    await q.get_by_role('button', name='Пас').click()
                await wait(tv, f'TV.G.v>{v}')
            o2 = await tv.evaluate(f"TV.G.S.props[{lpos}].owner")
            ok(o2 != A, f'по итогам торгов предприятие перешло другому игроку (владелец {o2})')
        led = await tv.evaluate("TV.G.S.players.every(p=>Object.values(p.led||{}).reduce((a,b)=>a+b,0)===p.cash-p.start)")
        ok(led, 'учёт денег сходится у всех')
        ok(not errors, 'ошибок JavaScript нет' + ('' if not errors else ': ' + '; '.join(errors[:3])))
        await br.close()
    hub.kill()
    print('ИТОГ:', 'всё прошло' if not fails else f'{len(fails)} проблем')
    sys.exit(1 if fails else 0)

asyncio.run(main())
