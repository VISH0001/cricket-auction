import asyncio, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':1000}); await setup_routes(ctx)
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin='http://localhost:8765')
        errs=[]; page = await ctx.new_page(); page.on('pageerror', lambda e: errs.append('OWNER:'+str(e)))
        await page.goto(URL + 'app.html'); await page.wait_for_timeout(300)
        await page.fill('#aEmail','v@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        await page.fill('#newName','IISc Premier League'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        await page.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await page.wait_for_timeout(500)
        await page.click('#startBtn'); await page.fill('#swIn','0'); await page.wait_for_timeout(500)
        await page.click('#sheetLink button[data-sheet=make]'); await page.wait_for_timeout(500)
        await page.click('#sheetLink button[data-sheet=copy]'); await page.wait_for_timeout(200)
        url = await page.evaluate('navigator.clipboard.readText()'); print('sheet link:', url[:60]+'…')
        sh = await ctx.new_page(); sh.on('pageerror', lambda e: errs.append('SHEET:'+str(e))); await sh.goto(url); await sh.wait_for_timeout(700)
        print('before first sale:', (await sh.inner_text('#sChips')).replace('\n',' '))
        # sell / unsold a few, typed player too
        for i,(sn,act,tm) in enumerate([(3,'sold','t1'),(7,'sold','t2'),(12,'uns',None),(1,'sold','t3'),(20,'uns',None),(5,'sold','t1')]):
            await page.fill('#snIn', str(sn)); await page.click('#snForm button'); await page.wait_for_timeout(100)
            if act=='sold':
                await page.click(f'button[data-team={tm}]')
                if i==4: pass
                await page.click(f'button[data-team={"t4" if tm!="t4" else "t1"}]'); await page.click(f'button[data-team={tm}]'); await page.click('#soldBtn')
            else: await page.click('#unsoldBtn')
            await page.wait_for_timeout(120)
        await page.fill('#pName','Walk-in Player'); await page.fill('#pBase','100'); await page.click('#bringBtn'); await page.click('button[data-team=t2]'); await page.click('#soldBtn'); await page.wait_for_timeout(100)
        await page.fill('#snIn','9'); await page.click('#snForm button'); await page.click('button[data-team=t4]'); await sh.wait_for_timeout(800)
        print('chips:', (await sh.inner_text('#sChips')).replace('\n',' '))
        print('on block:', await sh.inner_text('#sBlock'))
        cls = await sh.evaluate("[...document.querySelectorAll('#sRows tr')].slice(0,13).map(r=>r.cells[0].textContent.trim()+':'+r.className)")
        print('row classes:', cls)
        print('last row (typed player):', (await sh.inner_text('#sRows tr:last-child')).replace('\n',' ').replace('\t',' '))
        await sh.screenshot(path='/home/claude/test/s-desktop.png', full_page=False)
        await sh.click('#sChips button[data-f=sold]'); await sh.wait_for_timeout(200)
        print('sold filter rows:', await sh.locator('#sRows tr').count())
        await sh.select_option('#sTeam', 't1'); await sh.wait_for_timeout(200)
        print('team t1 sold rows:', await sh.locator('#sRows tr').count())
        await sh.select_option('#sTeam', ''); await sh.click('#sChips button[data-f=all]'); await sh.fill('#sSearch','12'); await sh.wait_for_timeout(200)
        print('search "12":', (await sh.inner_text('#sRows')).replace('\n',' ').replace('\t',' ')[:80])
        await sh.fill('#sSearch','')
        # phone
        ph = await ctx.new_page(); await ph.set_viewport_size({'width':390,'height':844}); await ph.goto(url); await ph.wait_for_timeout(700)
        await ph.screenshot(path='/home/claude/test/s-phone.png')
        # captain page link
        await page.click('#capBody button[data-act=make]'); await page.wait_for_timeout(400)
        cu = (await page.locator('#capBody .url').all_inner_texts())[0]
        cp = await ctx.new_page(); await cp.goto(cu); await cp.wait_for_timeout(600)
        print('captain sheet link ok:', (await cp.get_attribute('#sheetLink','href')) == 'sheet.html#'+url.split('#')[1])
        # teams table
        print('teams:', (await sh.inner_text('#sTeams')).replace('\n',' | ').replace('\t',' '))
        print('errors:', errs); await b.close()
asyncio.run(main())
