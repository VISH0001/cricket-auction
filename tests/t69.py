# Edit, add and remove players, fix a sale, squad order, and the Excel / PDF exports.
# Run against wrangler dev (DEV_SHOW_CODE, CODE_RESEND_WAIT 2).
import asyncio, os, re
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
OUT = '/home/claude/test/out69/'; os.makedirs(OUT, exist_ok=True)

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}, accept_downloads=True); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Edit Cup 2027'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.fill('#sPurse', '1000'); await pa.fill('#sUnit', '₹'); await pa.wait_for_timeout(300)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(900)
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1200)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        async def bring(sn, base=100):
            await pa.click('#tab-bid'); await pa.fill('#pBase', str(base)); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        async def bids(seq):
            for t in seq: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(150)
        # sales: no.2 to t1 for 300; no.4 to t1 for 100; no.5 to t1 for 500; no.3 unsold; a typed-in player to t2 for 150
        await bring(2); await bids(['t1', 't2', 't1', 't2', 't1']); await pa.click('#soldBtn'); await pa.wait_for_timeout(700)
        await bring(4); await bids(['t1']); await pa.click('#soldBtn'); await pa.wait_for_timeout(700)
        await bring(5); await bids(['t2', 't1'] * 4); await pa.click('#soldBtn'); await pa.wait_for_timeout(700)
        await bring(3); await pa.click('#unsoldBtn'); await pa.wait_for_timeout(700)
        await pa.click('#tab-bid'); await pa.fill('#pName', 'Guest Star'); await pa.fill('#pBase', '100')
        await pa.click('#bringBtn')
        await pa.wait_for_timeout(600); await bids(['t2', 't3', 't2']); await pa.click('#soldBtn'); await pa.wait_for_timeout(1500)
        print('sold log:', (await pa.inner_text('#soldLog')).replace('\n', ' | ').replace('\t', ' ')[:200])
        name2 = await pa.evaluate("() => { const li = [...document.querySelectorAll('#poolList li')].find(l => l.querySelector('.sn').textContent.trim() === '2'); return li.querySelector('b').firstChild.textContent.trim(); }")
        print('player no. 2 is', name2)
        C = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(C)
        c3 = await C.new_page(); await c3.goto(caps[2]); await c3.wait_for_timeout(2500)
        S2 = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(S2)
        sh = await S2.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(2500)

        # ---- edit a sold player: details, team and price ----
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        row2 = "#poolList li:has(.sn:text-is('2'))"
        await pa.click(f'{row2} button[data-edit]'); await pa.wait_for_timeout(300)
        print('dialog:', await pa.inner_text('#pDlgH'), '|', await pa.inner_text('#pDlgSub'), '| sale shown:', await pa.is_visible('#peSale'), '| team/price:', await pa.input_value('#peTeam'), await pa.input_value('#pePrice'))
        print('remove disabled for sold:', await pa.is_disabled('#peRemove'), '|', await pa.inner_text('#peRemoveNote'))
        await pa.fill('#peName', ''); await pa.click('#peSave'); await pa.wait_for_timeout(150)
        print('empty name:', await pa.inner_text('#peErr'))
        await pa.fill('#peName', 'Rohit S. Sharma'); await pa.fill('#pePhoto', 'drive.google.com/abc'); await pa.click('#peSave'); await pa.wait_for_timeout(150)
        print('bad photo link:', await pa.inner_text('#peErr'))
        await pa.fill('#pePhoto', ''); await pa.select_option('#peTeam', 't3'); await pa.fill('#pePrice', '5000'); await pa.click('#peSave'); await pa.wait_for_timeout(150)
        print('too dear:', await pa.inner_text('#peErr'))
        await pa.fill('#pePrice', '12.5'); await pa.click('#peSave'); await pa.wait_for_timeout(150)
        print('not whole:', await pa.inner_text('#peErr'))
        await pa.fill('#pePrice', '350'); await pa.fill('#peDetails', 'Opener, right-hand bat'); await pa.fill('#peUnavail', 'Not available 20 Jan'); await pa.fill('#peRole', 'Batter')
        await pa.screenshot(path=OUT + 'dialog.png')
        await pa.click('#peSave'); await pa.wait_for_timeout(1500)
        print('saved:', not await pa.evaluate("document.getElementById('pDlg').open"), '| tip:', await pa.inner_text('#tip'))
        print('row now:', (await pa.inner_text(row2)).replace('\n', ' | '))
        print('sold log:', (await pa.inner_text('#soldLog')).split('\n')[0:8])
        await c3.wait_for_timeout(1000); await sh.wait_for_timeout(800)
        print('team 3 captain sees the buy:', 'Rohit S. Sharma' in await c3.inner_text('#sList'))
        print('live sheet shows the new name and details:', 'Rohit S. Sharma' in await sh.inner_text('body'), 'Opener, right-hand bat' in await sh.inner_text('body'))

        # ---- remove an unsold player, then put back ----
        row3 = "#poolList li:has(.sn:text-is('3'))"
        name3 = (await pa.inner_text(f'{row3} b')).split('\n')[0]
        n0 = await pa.locator('#poolList li').count()
        await pa.click(f'{row3} button[data-edit]'); await pa.wait_for_timeout(300)
        await pa.click('#peRemove'); await pa.wait_for_timeout(150)
        print('remove armed:', await pa.inner_text('#peRemove'))
        await pa.click('#peRemove'); await pa.wait_for_timeout(1300)
        print('removed:', await pa.locator('#poolList li').count() == n0 - 1, '| tip:', await pa.inner_text('#tip'))
        print('removed list:', await pa.is_visible('#removedBox'), await pa.inner_text('#removedSum'))
        print('unsold log empty of them:', name3 not in await pa.inner_text('#unsoldLog'))
        await sh.wait_for_timeout(1000)
        print('live sheet: one fewer', name3, ':', await sh.evaluate(f"() => [...document.querySelectorAll('tr')].filter(t => t.innerText.includes('{name3}')).length"))
        # re-upload keeps them out
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(1500)
        print('re-upload:', await pa.inner_text('#poolMsg'))
        print('re-upload: no. 2 takes the sheet’s details but keeps the sale:', (await pa.inner_text(row2)).replace('\n', ' | '), '| sold log:', [l for l in (await pa.inner_text('#soldLog')).split('\n') if 'Golden' in l])
        await pa.click('#removedBox summary'); await pa.click('#removedList button[data-putback]'); await pa.wait_for_timeout(1200)
        print('put back:', await pa.inner_text('#tip'), '| removed box hidden:', not await pa.is_visible('#removedBox'))

        # ---- cancel a sale ----
        # (the re-upload brought back the sheet's name for no. 2; their sale stays)
        await pa.click(f'{row2} button[data-edit]'); await pa.wait_for_timeout(300)
        await pa.click('#peCancelSale'); await pa.wait_for_timeout(150); await pa.click('#peCancelSale'); await pa.wait_for_timeout(1300)
        print('sale cancelled:', await pa.inner_text('#tip'))
        print('no. 2 back to auction (Bring button):', await pa.locator(f'{row2} button[data-bring]').count() == 1)

        # ---- add a player ----
        await pa.click('#poolAdd'); await pa.wait_for_timeout(300)
        print('add dialog:', await pa.inner_text('#pDlgH'), '|', await pa.inner_text('#pDlgSub'))
        await pa.fill('#peName', 'New Kid'); await pa.fill('#peRole', 'Bowler'); await pa.fill('#peDetails', 'Left-arm spin'); await pa.click('#peSave'); await pa.wait_for_timeout(1300)
        print('added:', await pa.inner_text('#tip'))
        await sh.wait_for_timeout(1000)
        print('live sheet lists New Kid:', 'New Kid' in await sh.inner_text('body'))

        # ---- typed-in player: change price, then cancel (goes to unsold) ----
        await pa.click("#soldLog li:has-text('Guest Star') button[data-edit]"); await pa.wait_for_timeout(300)
        print('typed-in dialog:', await pa.inner_text('#pDlgSub'), '| details hidden:', not await pa.is_visible('#peDetails'), '| remove hidden:', not await pa.is_visible('#peRemove'))
        await pa.fill('#pePrice', '200'); await pa.click('#peSave'); await pa.wait_for_timeout(1200)
        print('guest price:', 'Guest Star' in await pa.inner_text('#soldLog') and '₹200' in (await pa.inner_text('#soldLog')))

        # ---- squad order ----
        await pa.click('#tab-proj'); await pa.wait_for_timeout(300)
        print('order default:', await pa.inner_text('#soSeg button.on'), '|', await pa.inner_text('#soNote'))
        P = await b.new_context(viewport={'width':1600, 'height':900}); await setup_routes(P)
        pj = await P.new_page(); await pj.goto([u for u in scr if 'view=squads' in u][0]); await pj.wait_for_timeout(2500)
        t1 = lambda pg: pg.evaluate("() => [...document.querySelectorAll('#sq .sqt')][0].querySelectorAll('.sql li b').length ? [...[...document.querySelectorAll('#sq .sqt')][0].querySelectorAll('.sql li b')].map(b => b.textContent) : []")
        print('projector Team 1 prices (most expensive first):', await t1(pj))
        await sh.click('#vSquads'); await sh.wait_for_timeout(600)
        sq1 = lambda: sh.evaluate("() => [...document.querySelectorAll('#squadsView .sq')][0].innerText.match(/₹[\\d,]+/g)")
        print('sheet Team 1 (most expensive first):', await sq1())
        await pa.click('#soSeg button[data-so=bought]'); await pa.wait_for_timeout(1800)
        print('projector Team 1 (order bought):', await t1(pj))
        print('sheet Team 1 (order bought):', await sq1())
        C1 = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(C1)
        c1 = await C1.new_page(); await c1.goto(caps[0]); await c1.wait_for_timeout(2500)
        print('captain 1 squad (order bought):', re.findall(r'₹[\d,]+', await c1.inner_text('#sList')))

        # ---- exports ----
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        async with pa.expect_download() as dl:
            await pa.click('#expXlsx')
        d = await dl.value; await d.save_as(OUT + 'export.xlsx'); print('excel file:', d.suggested_filename, '| msg:', await pa.inner_text('#expMsg'))
        await pa.click('#soSeg button[data-so=price]') if await pa.locator('#soSeg button[data-so=price]').is_visible() else None
        async with pa.expect_download(timeout=30000) as dl:
            await pa.click('#expPdf')
        d = await dl.value; await d.save_as(OUT + 'export.pdf'); print('pdf file:', d.suggested_filename, '| msg:', await pa.inner_text('#expMsg'))
        await pa.screenshot(path=OUT + 'players-tab.png', full_page=True)
        print('errors:', errs)
        await b.close()
asyncio.run(main())
