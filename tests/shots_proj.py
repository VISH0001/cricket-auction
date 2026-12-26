# Screenshots of the public projector links on phone (portrait, landscape) and laptop.
import asyncio, sys, os
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'; MOCK_CLOUD = False
OUT = os.environ.get('PJOUT', '/tmp/pj')
NT = os.environ.get('PJTEAMS', '6')
T = '/home/claude/test/demo/teams/'
SIZES = {'portrait':(390, 844), 'landscape':(844, 390), 'laptop':(1440, 900)}
async def main():
    import os; os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1400, 'height':900}); await setup_routes(A); pa = await A.new_page()
        await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(800)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1500)
        await pa.fill('#newName', 'Premier League 2027'); await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        await pa.fill('#sTeams', NT); await pa.wait_for_timeout(300)
        for i, k in enumerate(['royals', 'hawks', 'lions', 'titans']):
            async with pa.expect_file_chooser() as fc:
                await pa.click(f'#teamRows .trow:nth-child({i + 1}) [data-tlogo]')
            await (await fc.value).set_files(T + k + '.png'); await pa.wait_for_timeout(700)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.wait_for_timeout(800); await pa.fill('#swIn', '0')
        await pa.set_input_files('#logoFile', '/home/claude/test/sheet/logo.png'); await pa.wait_for_timeout(1000)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1000)
        hrefs = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        # a few sales so the squads have players
        for sn, bids in [(2, ['t1', 't2', 't1']), (5, ['t3', 't4']), (7, ['t2', 't5', 't2', 't6']), (9, ['t1'])]:
            await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
            for t in bids: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(200)
            await pa.click('#soldBtn'); await pa.wait_for_timeout(5500)
        pages = {}
        for name, (w, h) in SIZES.items():
            C = await b.new_context(viewport={'width':w, 'height':h}, is_mobile=name != 'laptop', has_touch=name != 'laptop', device_scale_factor=2 if name != 'laptop' else 1); await setup_routes(C)
            for href in hrefs:
                v = href.split('view=')[1]
                p = await C.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); await p.goto(href); pages[(name, v)] = p
        await asyncio.sleep(3)
        for (name, v), p in pages.items():
            if v == 'squads': await p.screenshot(path=f'{OUT}/{name}-squads.png')
        # a player up with bids
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '12'); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        for t in ['t1', 't3', 't1', 't4']: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(250)
        await asyncio.sleep(2.5)
        for (name, v), p in pages.items():
            if v == 'bidding': await p.screenshot(path=f'{OUT}/{name}-bidding.png')
        await pa.click('#soldBtn'); await asyncio.sleep(1.8)
        for (name, v), p in pages.items():
            if v == 'bidding': await p.screenshot(path=f'{OUT}/{name}-sold.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
