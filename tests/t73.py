# Removing a player closes the gap in the numbers; putting them back opens it again.
# Also: the range for Random player keeps the same players, the player on the block shows their new number,
# re-uploading the sheet keeps removed players out (nearest number when names repeat) with no gaps,
# and the live sheet follows. Run against wrangler dev (DEV_SHOW_CODE, CODE_RESEND_WAIT 2).
import asyncio, os, re
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
OUT = '/home/claude/test/out73/'; os.makedirs(OUT, exist_ok=True)

LIST = "() => [...document.querySelectorAll('#poolList li')].map(l => [Number(l.querySelector('.sn').textContent), l.querySelector('b').firstChild.textContent.trim()])"
SHEET = "() => [...document.querySelectorAll('tr')].map(t => t.querySelector('td.no')).filter(Boolean).map(td => Number(td.textContent))"

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Gap Cup 2027'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.fill('#sPurse', '1000'); await pa.wait_for_timeout(300)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        orig = await pa.evaluate(LIST); N = len(orig)
        print('loaded', N, 'players, numbered 1 to N:', [s for s, _ in orig] == list(range(1, N + 1)))
        async def bring(sn, base=100):
            await pa.click('#tab-bid'); await pa.fill('#pBase', str(base)); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(600)
        # sell no. 10, then put no. 8 on the block, and set the Random player range to 5–12
        await bring(10); await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await pa.wait_for_timeout(800)
        sold_name = orig[9][1]
        await bring(8); block_name = orig[7][1]
        await pa.fill('#rgFrom', '5'); await pa.fill('#rgTo', '12'); await pa.wait_for_timeout(800)
        S2 = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(S2)
        sh = await S2.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(2500)
        print('sheet before:', len(await sh.evaluate(SHEET)), 'rows | block:', (await sh.inner_text('.lot-who small')))

        async def remove(sn):
            await pa.click('#tab-players'); await pa.wait_for_timeout(200)
            await pa.click(f"#poolList li:has(.sn:text-is('{sn}')) button[data-edit]"); await pa.wait_for_timeout(300)
            note = await pa.inner_text('#peRemoveNote')
            await pa.click('#peRemove'); await pa.wait_for_timeout(150); await pa.click('#peRemove'); await pa.wait_for_timeout(1300)
            return note, await pa.inner_text('#tip')

        # ---- remove no. 5 ----
        note, t = await remove(5)
        print('dialog note:', note)
        print('tip:', t)
        now = await pa.evaluate(LIST)
        print('after removing no. 5:', len(now), 'players, numbered 1 to', len(now), 'with no gap:', [s for s, _ in now] == list(range(1, N)))
        print('old no. 6 is now no. 5:', now[4][1] == orig[5][1], '| last player is no.', now[-1][0], '(was', orig[-1][0], ')')
        print('order unchanged apart from the removed player:', [n for _, n in now] == [n for _, n in orig[:4] + orig[5:]])
        await pa.click('#removedBox summary'); await pa.wait_for_timeout(200)
        print('removed list shows its old number:', (await pa.inner_text('#removedList')).split('\n')[0:2])
        await pa.click('#tab-bid'); await pa.wait_for_timeout(300)
        print('range now', await pa.input_value('#rgFrom'), 'to', await pa.input_value('#rgTo'), '(same players as 5 to 12 before)')
        print('pick note:', await pa.inner_text('#pickRow .note'))
        await sh.wait_for_timeout(1200)
        sn_sheet = await sh.evaluate(SHEET)
        print('live sheet:', len(sn_sheet), 'rows, numbers 1 to', max(sn_sheet), 'no gap:', sorted(sn_sheet) == list(range(1, N)))
        print('live sheet block card:', await sh.inner_text('.lot-who small'), '| block player', block_name, 'was no. 8')
        print('sold player keeps the sale:', sold_name in await pa.inner_text('#soldLog'))

        # ---- remove no. 1 (a name that repeats in the sheet) ----
        dup = orig[0][1]
        print('no. 1 is', dup, '- rows with that name in the sheet:', [s for s, n in orig if n == dup][:4], '…')
        await remove(1)
        now = await pa.evaluate(LIST)
        print('after removing no. 1:', [s for s, _ in now] == list(range(1, N - 1)), '| first is now', now[0][1], '(was no. 2)')
        print('removed list:', (await pa.inner_text('#removedList')).replace('\n', ' | ')[:160])

        # ---- re-upload the same sheet: both stay out, numbers close up, sales and the block player kept ----
        await pa.click('#tab-players'); await pa.wait_for_timeout(200)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(1500)
        print('re-upload:', await pa.inner_text('#poolMsg'))
        re1 = await pa.evaluate(LIST)
        print('re-upload list same as before it:', re1 == now)
        print('the other', dup, 'rows are still in:', sum(1 for _, n in re1 if n == dup) == sum(1 for _, n in orig if n == dup) - 1)
        print('sold player still sold:', sold_name in await pa.inner_text('#soldLog'), '| no. 10 row:', (await pa.inner_text("#poolList li:has(.sn:text-is('8'))")).replace('\n', ' | '))

        # ---- put back no. 5 (now at 4, since no. 1 is out) ----
        await pa.click('#removedBox summary') if not await pa.is_visible('#removedList') else None
        await pa.click(f"#removedList li:has-text('{orig[4][1]}') button[data-putback]"); await pa.wait_for_timeout(1200)
        print('put back:', await pa.inner_text('#tip'))
        now = await pa.evaluate(LIST)
        print('numbers 1 to', len(now), 'no gap:', [s for s, _ in now] == list(range(1, N)), '| in its old place:', [n for _, n in now] == [n for _, n in orig[1:]])
        # ---- put back no. 1 ----
        await pa.click('#removedList button[data-putback]'); await pa.wait_for_timeout(1200)
        print('put back:', await pa.inner_text('#tip'))
        now = await pa.evaluate(LIST)
        print('list back exactly as uploaded:', now == orig, '| removed box hidden:', not await pa.is_visible('#removedBox'))
        await pa.click('#tab-bid'); await pa.wait_for_timeout(300)
        print('range back to', await pa.input_value('#rgFrom'), 'to', await pa.input_value('#rgTo'))
        await sh.wait_for_timeout(1200)
        print('live sheet block card:', await sh.inner_text('.lot-who small'))
        print('live sheet numbers 1 to N:', sorted(await sh.evaluate(SHEET)) == list(range(1, N + 1)))

        # ---- the last player: removing leaves nothing to shift; a new player then takes the next number ----
        await remove(N)
        print('remove the last:', await pa.inner_text('#tip'))
        await pa.click('#poolAdd'); await pa.wait_for_timeout(300)
        print('new player number offered:', await pa.input_value('#peSn'), '(should be', N, ')')
        await pa.fill('#peName', 'New Kid'); await pa.click('#peSave'); await pa.wait_for_timeout(1200)
        print('added:', await pa.inner_text('#tip'))
        await pa.click('#removedBox summary') if not await pa.is_visible('#removedList') else None
        await pa.click('#removedList button[data-putback]'); await pa.wait_for_timeout(1200)
        print('put back the last:', await pa.inner_text('#tip'))
        now = await pa.evaluate(LIST)
        print('numbers 1 to', N + 1, 'no gap:', [s for s, _ in now] == list(range(1, N + 2)), '| last two:', now[-2:])

        # ---- phone ----
        P = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(P); pp = await P.new_page(); pp.on('pageerror', lambda e: errs.append('P:' + str(e)))
        await pp.goto(B + '/app.html'); await pp.wait_for_timeout(900)
        await pp.fill('#aEmail', 'organiser@example.com'); await pp.click('#sendBtn'); await pp.fill('#aCode', await devcode(pp)); await pp.wait_for_timeout(1800)
        await pp.click('#aList button[data-open]'); await pp.wait_for_timeout(1500)
        await pp.click('#tab-players'); await pp.wait_for_timeout(300)
        await pp.click("#poolList li:has(.sn:text-is('3')) button[data-edit]"); await pp.wait_for_timeout(300)
        await pp.screenshot(path=OUT + 'phone-dialog.png')
        await pp.click('#peRemove'); await pp.wait_for_timeout(150); await pp.click('#peRemove'); await pp.wait_for_timeout(1300)
        await pp.screenshot(path=OUT + 'phone-tip.png')
        now = await pp.evaluate(LIST)
        print('phone: removed no. 3, no gap:', [s for s, _ in now] == list(range(1, N + 1)), '| tip:', await pp.inner_text('#tip'))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
