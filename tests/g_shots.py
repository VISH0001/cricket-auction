# Screenshots for the How-to guide (bidstumps.in/guide): a demo auction in the real app on a local copy, with the
# illustrated portraits as player photos.
import asyncio, os
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
DEMO = '/home/claude/test/demo/'
OUT = '/home/claude/guide/raw/'; os.makedirs(OUT, exist_ok=True)
IMG = '/home/claude/cricket-auction/img/players/'
async def ctx(b, w, h, dpr=1, mobile=False):
    c = await b.new_context(viewport={'width':w, 'height':h}, device_scale_factor=dpr, color_scheme='light', is_mobile=mobile, has_touch=mobile); await setup_routes(c)
    async def img(route):
        svg = open(IMG + route.request.url.split('?')[0].rsplit('/', 1)[1]).read().replace('<svg ', '<svg width="1200" height="1200" ', 1)
        await route.fulfill(body=svg, content_type='image/svg+xml')
    await c.route('https://cricket.paddleup.workers.dev/img/players/**', img)
    return c
TEAMS = [('Riverside Royals', '#e9b949'), ('Harbour Hawks', '#19a7a1'), ('Lakeview Lions', '#ef6c35'), ('Old Town Titans', '#8b5cf6')]
SALES = [(4, 100, [2, 1, 3, 1]), (2, 80, [1, 2, 4, 2]), (3, 80, [4, 3, 2, 3, 1, 3]), (10, 60, [1, 4, 3, 4]), (6, 60, [1, 2, 1]),
         (7, 80, [3, 2, 4, 2, 1, 2, 3, 2]), (9, 60, [3, 1, 3]), (11, 60, None), (5, 80, [2, 1, 4, 1]), (8, 60, [1, 3, 2, 3]),
         (12, 60, [2, 4, 2]), (13, 80, [4, 1, 4])]
async def shot(p, name, sel=None, clip_h=None, full=False):
    await p.evaluate("() => { const a = document.getElementById('promoLink'); if (a) a.textContent = 'bidstumps.in'; }")
    if sel:
        el = p.locator(sel).first
        await el.scroll_into_view_if_needed(); await p.wait_for_timeout(200)
        if clip_h:
            bb = await el.bounding_box()
            await p.screenshot(path=OUT + name + '.png', clip={'x':bb['x'], 'y':bb['y'], 'width':bb['width'], 'height':min(bb['height'], clip_h)})
        else:
            await el.screenshot(path=OUT + name + '.png')
    else:
        await p.screenshot(path=OUT + name + '.png', full_page=full)
    print('shot', name)

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        # sign-in, on a phone
        Ph = await ctx(b, 390, 844, 2, True); pp = await Ph.new_page()
        await pp.goto(B + '/app.html'); await pp.wait_for_timeout(1200)
        await shot(pp, 'signin')
        await pp.fill('#aEmail', 'organiser@example.com'); await pp.click('#sendBtn'); await pp.wait_for_timeout(900)
        await pp.evaluate("document.getElementById('authMsg').classList.add('hide')")
        await shot(pp, 'signin-code')

        A = await ctx(b, 1280, 860, 2); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(1000)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1500)
        await pa.add_style_tag(content='#adminCard,#sharedCard{display:none!important}.tabs{position:static!important}')
        await pa.fill('#newName', 'Riverside Premier League'); await pa.wait_for_timeout(200)
        await shot(pa, 'myauctions')
        await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        await pa.fill('#sTeams', '4'); await pa.wait_for_timeout(300)
        await pa.fill('#sPurse', '1000'); await pa.fill('#sInc', '20'); await pa.fill('#sUnit', 'pts')
        for i, (n, col) in enumerate(TEAMS):
            await pa.fill(f'#tn{i}', n); await pa.fill(f'#tc{i}', col)
        for i, k in enumerate(['royals', 'hawks', 'lions', 'titans']):
            async with pa.expect_file_chooser() as fc:
                await pa.click(f'#teamRows .trow:nth-child({i + 1}) [data-tlogo]')
            await (await fc.value).set_files(DEMO + 'teams/' + k + '.png'); await pa.wait_for_timeout(900)
        await pa.set_input_files('#logoFile', DEMO + 'rpl.png'); await pa.wait_for_timeout(1500)
        await pa.evaluate("window.scrollTo(0,0)")
        await shot(pa, 'setup', '#setup .card:not(.restorehint):not(.hide)')
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000)
        # players list
        await pa.click('#tab-players'); await pa.wait_for_timeout(300)
        await pa.set_input_files('#poolFile', DEMO + 'players.xlsx'); await pa.wait_for_timeout(1500)
        await shot(pa, 'players', '#tp-players .card', clip_h=760)
        # Drive help opened
        opened = await pa.evaluate("() => { const d = document.querySelector('#tp-players details'); if (d) { d.open = true; return true; } return false; }")
        if opened:
            await shot(pa, 'drivehelp', '#tp-players details')
        # links: sheet, projector, captains, auctioneer
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1500)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1000)
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        await pa.fill('#swIn', '0'); await pa.wait_for_timeout(300)
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1500)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        await pa.click('#auctBody button[data-auct=make]'); await pa.wait_for_timeout(1200)
        auct = await pa.inner_text('#auctBody .url')
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        print('links:', len(scr), len(caps), bool(sheet), bool(auct))
        async def bring(sn, base):
            await pa.click('#tab-bid'); await pa.fill('#pBase', str(base)); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(700)
        for sn, base, bids in SALES:
            await bring(sn, base)
            if bids is None:
                await pa.click('#unsoldBtn'); await pa.wait_for_timeout(900); continue
            for t in bids:
                await pa.click(f'button[data-team=t{t}]'); await pa.wait_for_timeout(220)
            await pa.wait_for_timeout(300); await pa.click('#soldBtn'); await pa.wait_for_timeout(900)
        await pa.wait_for_timeout(6500)
        # squad rules, then the teams card and the purse change
        await pa.click('#tab-teams'); await pa.wait_for_timeout(300)
        await pa.fill('#swIn', '3'); await pa.press('#swIn', 'Tab')
        await pa.fill('#rMin', '7'); await pa.fill('#rMinPrice', '20'); await pa.fill('#rMax', '10'); await pa.wait_for_timeout(900)
        await shot(pa, 'teams', '#tp-teams .card')
        await pa.click('#pbEdit'); await pa.fill('#pbAmt', '1200'); await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(400)
        await shot(pa, 'purse', '#tp-teams .card')
        await pa.click('#pbConf [data-pb=no]'); await pa.click('#pbCancel'); await pa.wait_for_timeout(300)
        await shot(pa, 'squadrules', '#tp-teams .card:has(#rMin)')
        await shot(pa, 'bidrules', '#tp-teams .card:has(#aInc)')
        # projector tab, links tab
        await pa.click('#tab-proj'); await pa.wait_for_timeout(400); await pa.evaluate("window.scrollTo(0,0)")
        await shot(pa, 'projtab')
        await pa.click('#tab-links'); await pa.wait_for_timeout(400); await pa.evaluate("window.scrollTo(0,0)")
        await shot(pa, 'links')
        # the projector, on a TV / projector
        V = await ctx(b, 1600, 900, 1.2)
        sq = await V.new_page(); await sq.goto([u for u in scr if 'view=squads' in u][0]); await sq.wait_for_timeout(2500)
        await shot(sq, 'proj-squads')
        await bring(1, 100)
        bd = await V.new_page(); await bd.goto([u for u in scr if 'view=bidding' in u][0]); await bd.wait_for_timeout(1500)
        Pv = await ctx(b, 390, 844, 2, True)
        pv = await Pv.new_page(); await pv.goto([u for u in scr if 'view=bidding' in u][0]); await pv.wait_for_timeout(1500)
        for t in [4, 2, 1, 4, 2, 4]:
            await pa.click(f'button[data-team=t{t}]'); await pa.wait_for_timeout(450)
        await bd.wait_for_timeout(1500)
        await shot(bd, 'proj-bidding')
        await shot(pv, 'proj-phone')
        await pa.click('#tab-bid'); await pa.wait_for_timeout(300); await pa.evaluate("window.scrollTo(0,0)")
        await shot(pa, 'bidding')
        # captain (not leading) and auctioneer
        P = await ctx(b, 390, 844, 2, True)
        cp = await P.new_page(); cp.on('pageerror', lambda e: errs.append('C:' + str(e)))
        await cp.goto(caps[1]); await cp.wait_for_timeout(2500)
        await shot(cp, 'captain')
        Au = await ctx(b, 390, 844, 2, True)
        ap = await Au.new_page(); await ap.goto(auct); await ap.wait_for_timeout(2500)
        await shot(ap, 'auctioneer')
        # live sheet: computer, then phone squads and a photo opened
        S = await ctx(b, 1280, 860, 2)
        sh = await S.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(3000)
        await shot(sh, 'sheet')
        Sp = await ctx(b, 390, 844, 2, True)
        shp = await Sp.new_page(); await shp.goto(sheet); await shp.wait_for_timeout(3000)
        await shp.click('#vSquads'); await shp.wait_for_timeout(800)
        await shot(shp, 'sheet-squads')
        await shp.click('#vPlayers'); await shp.wait_for_timeout(600)
        await shp.locator('#sBlock .av[data-photo]').first.click(); await shp.wait_for_timeout(1500)
        await shot(shp, 'photo')
        # SOLD
        await pa.click('#soldBtn'); await bd.wait_for_timeout(1400)
        await shot(bd, 'proj-sold')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
