# Add players from another sheet (any number of times) and change a player's number.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
LIST = "() => [...document.querySelectorAll('#poolList li')].map(l => l.querySelector('.sn').textContent.trim() + ':' + l.querySelector('b').firstChild.textContent.trim())"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append(str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Numbers Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        print('empty list: upload button:', await pa.inner_text('#poolUp'), '| add-from-sheet hidden:', not await pa.is_visible('#poolMore'))
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(1500)
        print('buttons now:', await pa.inner_text('#poolUp'), '|', await pa.inner_text('#poolMore'), '|', (await pa.inner_text('#poolLead'))[:80])
        l0 = await pa.evaluate(LIST); print('list:', len(l0), 'players, last:', l0[-1])
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        # sell no. 4 first, so we can see a sold player keep the sale when renumbered
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '4'); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await pa.wait_for_timeout(800)
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        name4 = [x for x in await pa.evaluate(LIST) if x.startswith('4:')][0].split(':', 1)[1]
        # add a sheet, twice
        async with pa.expect_file_chooser() as fc: await pa.click('#poolMore')
        await (await fc.value).set_files('/home/claude/test/sheet/extra.xlsx'); await pa.wait_for_timeout(1500)
        print('add 1:', await pa.inner_text('#poolMsg'))
        async with pa.expect_file_chooser() as fc: await pa.click('#poolMore')
        await (await fc.value).set_files('/home/claude/test/sheet/extra.xlsx'); await pa.wait_for_timeout(1500)
        print('add 2:', await pa.inner_text('#poolMsg'))
        l1 = await pa.evaluate(LIST); print('tail:', l1[-7:])
        last = int(l1[-1].split(':')[0])
        # move the last player to no. 5
        await pa.click(f"#poolList li:has(.sn:text-is('{last}')) button[data-edit]"); await pa.wait_for_timeout(300)
        print('dialog number:', await pa.input_value('#peSn'), '|', await pa.inner_text('#peSnNote'))
        await pa.fill('#peSn', '0'); await pa.click('#peSave'); await pa.wait_for_timeout(150); print('0:', await pa.inner_text('#peErr'))
        await pa.fill('#peSn', str(last + 5)); await pa.click('#peSave'); await pa.wait_for_timeout(150); print('too big:', await pa.inner_text('#peErr'))
        await pa.fill('#peSn', '5'); await pa.click('#peSave'); await pa.wait_for_timeout(1200)
        print('moved:', await pa.inner_text('#tip'))
        l2 = await pa.evaluate(LIST)
        print('now 4..8:', l2[3:8])
        print('old no. 5 is now 6:', l0[4].split(':', 1)[1] == l2[5].split(':', 1)[1], '| numbers still 1..N with no repeats:', [int(x.split(':')[0]) for x in l2] == sorted(set(int(x.split(':')[0]) for x in l2)))
        print('tail:', l2[-3:])
        # move no. 2 down to no. 10
        n2 = l2[1].split(':', 1)[1]
        await pa.click("#poolList li:has(.sn:text-is('2')) button[data-edit]"); await pa.wait_for_timeout(300)
        await pa.fill('#peSn', '10'); await pa.click('#peSave'); await pa.wait_for_timeout(1200)
        l3 = await pa.evaluate(LIST)
        print('2 → 10:', l3[1:10], '| no. 10 is', n2, ':', l3[9].endswith(n2))
        # the sold player kept the sale after moving one place
        row = [x for x in l3 if x.endswith(name4)]
        print('sold player', name4, 'is now', row[0].split(':')[0] if row else '?', '| still sold:', 'Red Strikers' in await pa.inner_text(f"#poolList li:has-text('{name4}')"))
        # add a player straight in at no. 1
        await pa.click('#poolAdd'); await pa.wait_for_timeout(300)
        print('new player default number:', await pa.input_value('#peSn'), '|', await pa.inner_text('#peSnNote'))
        await pa.fill('#peName', 'Captain Fresh'); await pa.fill('#peSn', '1'); await pa.click('#peSave'); await pa.wait_for_timeout(1200)
        print('added at 1:', await pa.inner_text('#tip'))
        l4 = await pa.evaluate(LIST); print('first 3:', l4[:3], '| count', len(l4))
        # bring by number uses the new numbers; the live sheet shows them
        await pa.click('#tab-bid'); await pa.fill('#snIn', '6'); await pa.click('#snForm button'); await pa.wait_for_timeout(600)
        print('bring no. 6 brings', await pa.inner_text('#cur .nm') if await pa.locator('#cur .nm').count() else (await pa.inner_text('#tp-bid'))[:60].replace('\n', ' '), '| expected', l4[5])
        S2 = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(S2)
        sh = await S2.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(2500)
        rows = await sh.evaluate("() => [...document.querySelectorAll('tr')].filter(t => t.querySelector('td.no')).slice(0, 6).map(t => t.querySelector('td.no').textContent.trim() + ':' + t.querySelector('b').textContent.trim())")
        print('live sheet first rows:', rows)
        print('on the block (brought as no. 6):', (await sh.inner_text('#sBlock'))[:60].replace('\n', ' '))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
