# Team logos: upload in setup, show everywhere, change a logo and rename a team during the auction.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
T = '/home/claude/test/demo/teams/'
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1400, 'height':900}); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); 
        await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1500)
        await pa.fill('#newName', 'Logo Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        await pa.fill('#sTeams', '4'); await pa.wait_for_timeout(300)
        for i, k in enumerate(['royals', 'hawks', 'lions', 'titans']):
            async with pa.expect_file_chooser() as fc:
                await pa.click(f'#teamRows .trow:nth-child({i + 1}) [data-tlogo]')
            await (await fc.value).set_files(T + k + '.png'); await pa.wait_for_timeout(900)
        print('setup: logos on team rows:', await pa.locator('#teamRows .tlpic img').count())
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.wait_for_timeout(800); await pa.fill('#swIn', '0')
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(900)
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1200)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '2'); await pa.click('#snForm button'); await pa.wait_for_timeout(600)
        print('panel bid buttons with logos:', await pa.locator('#bids button .tli').count())
        await pa.click('button[data-team=t2]'); await pa.wait_for_timeout(300); await pa.click('button[data-team=t3]'); await pa.wait_for_timeout(1000)
        V = await b.new_context(viewport={'width':1920, 'height':1080}); await setup_routes(V)
        pj = await V.new_page(); pj.on('pageerror', lambda e: errs.append('P:' + str(e))); await pj.goto([u for u in scr if 'view=bidding' in u][0]); await pj.wait_for_timeout(2500)
        print('projector: team boxes with logos:', await pj.locator('#pTeams .tli').count(), '| leader chip logo:', await pj.locator('#pBid .who .tli').count(), '| recent bid plates with logos:', await pj.locator('#pRecent .tli').count())
        await pj.screenshot(path='/home/claude/test/tl-proj.png')
        C = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(C)
        cp = await C.new_page(); cp.on('pageerror', lambda e: errs.append('C:' + str(e))); await cp.goto(caps[1]); await cp.wait_for_timeout(2500)
        print('captain: chip logo:', await cp.locator('#cTeam .tli').count(), '| BID button logo:', await cp.locator('#bidBtn .bico').count(), '| leader logo:', await cp.locator('.who .tli').count())
        await cp.screenshot(path='/home/claude/test/tl-captain.png')
        S = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(S)
        sh = await S.new_page(); sh.on('pageerror', lambda e: errs.append('S:' + str(e))); await sh.goto(sheet); await sh.wait_for_timeout(2500)
        await pa.click('#soldBtn'); await pa.wait_for_timeout(1800)
        print('sheet: team logos:', await sh.locator('.tlo').count())
        await pj.wait_for_timeout(500); print('SOLD plate logo:', await pj.locator('.res .plate .tli').count())
        await pj.screenshot(path='/home/claude/test/tl-sold.png')
        # during the auction: rename a team and change a logo on the Teams & rules tab
        await pa.click('#tab-teams'); await pa.wait_for_timeout(300)
        await pa.fill('#an1', 'Harbour Hawks XI'); await pa.wait_for_timeout(1500)
        async with pa.expect_file_chooser() as fc:
            await pa.click('#teamRowsA .trow:nth-child(1) [data-tlogo]')
        await (await fc.value).set_files(T + 'titans.png'); await pa.wait_for_timeout(1500)
        await pj.wait_for_timeout(800)
        print('renamed on projector:', 'Harbour Hawks XI' in await pj.inner_text('#pTeams'), '| on captain:', 'Harbour Hawks XI' in await cp.inner_text('#cTeam'), '| on sheet:', 'Harbour Hawks XI' in await sh.inner_text('body'))
        await pa.screenshot(path='/home/claude/test/tl-panel-teams.png')
        sq = await V.new_page(); await sq.goto([u for u in scr if 'view=squads' in u][0]); await sq.wait_for_timeout(2200)
        print('squads board header logos:', await sq.locator('.sqn .tli').count())
        await sq.screenshot(path='/home/claude/test/tl-squads.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
