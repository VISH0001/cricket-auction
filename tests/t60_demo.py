# A demo auction in the real app (local copy), with the illustrated portraits as player photos, for home page screenshots.
import asyncio, os
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; URL = B + '/'; MOCK_CLOUD = False
OUT = '/home/claude/test/demo/'
IMG = '/home/claude/cricket-auction/img/players/'
async def ctx(b, w, h, dpr=1, scheme='light'):
    c = await b.new_context(viewport={'width':w, 'height':h}, device_scale_factor=dpr, color_scheme=scheme); await setup_routes(c)
    async def img(route): await route.fulfill(path=IMG + route.request.url.split('?')[0].rsplit('/', 1)[1], content_type='image/svg+xml')
    await c.route('https://cricket.paddleup.workers.dev/img/players/**', img)
    return c
TEAMS = [('Riverside Royals', '#e9b949'), ('Harbour Hawks', '#19a7a1'), ('Lakeview Lions', '#ef6c35'), ('Old Town Titans', '#8b5cf6')]
# serial, base, bids (team numbers, the last one wins), or None for unsold
SALES = [(4, 100, [2, 1, 3, 1]), (2, 80, [1, 2, 4, 2]), (3, 80, [4, 3, 2, 3, 1, 3]), (10, 60, [1, 4, 3, 4]), (6, 60, [1, 2, 1]),
         (7, 80, [3, 2, 4, 2, 1, 2, 3, 2]), (9, 60, [3, 1, 3]), (11, 60, None), (5, 80, [2, 1, 4, 1]), (8, 60, [1, 3, 2, 3]),
         (12, 60, [2, 4, 2]), (13, 80, [4, 1, 4]), (14, 60, [3, 2, 4]), (15, 60, [2, 1, 2]), (17, 40, [4]), (18, 40, [2, 4]), (19, 40, [2]), (20, 40, [1, 3]), (22, 40, [3, 4])]
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await ctx(b, 1440, 900, 2); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(1000)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.wait_for_timeout(100)
        await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1500)
        await pa.fill('#newName', 'Riverside Premier League'); await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        await pa.fill('#sTeams', '4'); await pa.wait_for_timeout(300)
        await pa.fill('#sPurse', '1000'); await pa.fill('#sInc', '20'); await pa.fill('#sUnit', 'pts')
        for i, (n, col) in enumerate(TEAMS):
            await pa.fill(f'#tn{i}', n); await pa.fill(f'#tc{i}', col)
        for i, k in enumerate(['royals', 'hawks', 'lions', 'titans']):
            async with pa.expect_file_chooser() as fc:
                await pa.click(f'#teamRows .trow:nth-child({i + 1}) [data-tlogo]')
            await (await fc.value).set_files(OUT + 'teams/' + k + '.png'); await pa.wait_for_timeout(900)
        await pa.set_input_files('#logoFile', OUT + 'rpl.png'); await pa.wait_for_timeout(1500)
        await pa.set_input_files('#poolFile', OUT + 'players.xlsx'); await pa.wait_for_timeout(1200)
        await pa.click('#startBtn'); await pa.wait_for_timeout(800)
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1500)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1000)
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        await pa.fill('#swIn', '0'); await pa.wait_for_timeout(300)
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1500)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        await pa.click('#auctBody button[data-auct=make]'); await pa.wait_for_timeout(1200)
        auct = await pa.inner_text('#auctBody .url')
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        print('links:', len(scr), len(caps), bool(sheet))
        async def bring(sn, base):
            await pa.fill('#pBase', str(base)); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(700)
        for sn, base, bids in SALES:
            await bring(sn, base)
            if bids is None:
                await pa.click('#unsoldBtn'); await pa.wait_for_timeout(900); continue
            for t in bids:
                await pa.click(f'button[data-team=t{t}]'); await pa.wait_for_timeout(250)
            await pa.wait_for_timeout(400); await pa.click('#soldBtn'); await pa.wait_for_timeout(900)
        await pa.wait_for_timeout(6500)   # let the last SOLD card clear
        # the screens, on their own devices
        V = await ctx(b, 1920, 1080, 1)
        sq = await V.new_page(); await sq.goto([u for u in scr if 'view=squads' in u][0]); await sq.wait_for_timeout(2500)
        await sq.screenshot(path=OUT + 'proj-squads.png')
        # the star player on the block, with a bidding war
        await bring(1, 100)
        bd = await V.new_page(); await bd.goto([u for u in scr if 'view=bidding' in u][0]); await bd.wait_for_timeout(1500)
        for t in [4, 2, 1, 4, 2, 4]:
            await pa.click(f'button[data-team=t{t}]'); await pa.wait_for_timeout(450)
        await bd.wait_for_timeout(1500)
        await bd.screenshot(path=OUT + 'proj-bidding.png')
        await pa.screenshot(path=OUT + 'panel.png')
        # a captain whose team isn't leading: the BID button is live
        P = await ctx(b, 390, 844, 3)
        cp = await P.new_page(); cp.on('pageerror', lambda e: errs.append('C:' + str(e)))
        await cp.goto(caps[1]); await cp.wait_for_timeout(2500)
        await cp.screenshot(path=OUT + 'captain.png')
        # the auctioneer's phone: SOLD is ready
        Au = await ctx(b, 390, 844, 3)
        ap = await Au.new_page(); ap.on('pageerror', lambda e: errs.append('AU:' + str(e)))
        await ap.goto(auct); await ap.wait_for_timeout(2500)
        await ap.screenshot(path=OUT + 'auctioneer.png')
        # the live sheet
        S = await ctx(b, 1280, 900, 2)
        sh = await S.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(3000)
        await sh.screenshot(path=OUT + 'sheet.png')
        Sp = await ctx(b, 390, 844, 3)
        shp = await Sp.new_page(); await shp.goto(sheet); await shp.wait_for_timeout(3000)
        await shp.screenshot(path=OUT + 'sheet-phone.png')
        # SOLD on the card
        await pa.click('#soldBtn'); await bd.wait_for_timeout(1400)
        await bd.screenshot(path=OUT + 'proj-sold.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
