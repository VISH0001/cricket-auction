# Live players sheet, once the auction is finished: the last result stops showing at the top. While players are
# still to come, the top shows the player on the block, or the last result between players (as before). Once every
# player on the list has been sold or marked unsold, the top is empty (the rows and squads still show every sale).
# Undo of the final sale puts the player back on the block, shown at the top again. Checked on a laptop-sized and a phone-sized sheet.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
TOP = "() => { const b = document.getElementById('sBlock'); return b.classList.contains('hide') ? '(nothing)' : (b.querySelector('.lot-who small') || {}).textContent + ' ' + (b.querySelector('.lot-who h2') || {}).textContent; }"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append(str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Finals Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/four.xlsx'); await pa.wait_for_timeout(1200)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        S = await b.new_context(viewport={'width':1280, 'height':800}); await setup_routes(S); ps = await S.new_page(); ps.on('pageerror', lambda e: errs.append(str(e)))
        P = await b.new_context(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True); await setup_routes(P); pp = await P.new_page(); pp.on('pageerror', lambda e: errs.append(str(e)))
        await ps.goto(sheet); await pp.goto(sheet); await ps.wait_for_timeout(2500)
        async def top(label):
            await ps.wait_for_timeout(1500)
            print(f'[{label}] laptop top: {await ps.evaluate(TOP)} | phone top: {await pp.evaluate(TOP)}')
        await top('before any player')
        await pa.click('#tab-bid')
        async def up(sn): await pa.fill('#pBase', '100'); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        await up(1); await top('no. 1 on the block')
        await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await top('no. 1 sold, 3 to come')
        await up(2); await pa.click('#unsoldBtn'); await top('no. 2 unsold, 2 to come')
        await up(3); await pa.click('button[data-team=t2]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await top('no. 3 sold, 1 to come')
        await up(4); await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await top('no. 4 sold: every player presented')
        print('rows still show the final sale:', await ps.evaluate("() => [...document.querySelectorAll('#sRows tr, #playersView tr')].some(tr => /Vivaan Das/.test(tr.textContent) && /100/.test(tr.textContent))"))
        await ps.reload(); await ps.wait_for_timeout(2500); await top('sheet reopened after the end')
        pa.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pa.click('#undoSaleBtn'); await pa.wait_for_timeout(800); await top('Undo the final sale: back on the block')
        await pa.click('#soldBtn'); await top('final player sold again')
        # opening the auction on the control panel sends the sheet its state straight away (a finished auction from
        # before this change catches up as soon as it's opened)
        pushes = []
        pa.on('request', lambda r: pushes.append(r.url) if '/api/sheet/' in r.url and r.url.endswith('/push') else None)
        aurl = pa.url
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(1500); n0 = len(pushes)
        await pa.goto(aurl); await pa.wait_for_timeout(2500)
        print('sheet sent its state on opening the auction:', len(pushes) > n0, '| top still empty:', await ps.evaluate(TOP))
        await pp.screenshot(path='/tmp/t76-phone.png'); await ps.screenshot(path='/tmp/t76-laptop.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
