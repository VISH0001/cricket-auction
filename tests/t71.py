# Live sheet bids as team-coloured plates (top to bottom, newest first), a player's bids on tap, and team-colour
# strength settings for the sheet bids and the projector squads board.
import asyncio, re
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
DEMO = '/home/claude/test/demo/'; IMG = '/home/claude/cricket-auction/img/players/'
async def ctx(b, w, h, dpr=1, mobile=False):
    c = await b.new_context(viewport={'width':w, 'height':h}, device_scale_factor=dpr, is_mobile=mobile, has_touch=mobile); await setup_routes(c)
    async def img(route):
        svg = open(IMG + route.request.url.split('?')[0].rsplit('/', 1)[1]).read().replace('<svg ', '<svg width="1200" height="1200" ', 1)
        await route.fulfill(body=svg, content_type='image/svg+xml')
    await c.route('https://cricket.paddleup.workers.dev/img/players/**', img)
    return c
PLATES = "() => [...document.querySelectorAll('#sBlock .bp')].map(p => [p.querySelector('.tn').textContent, p.querySelector('b').textContent, (p.querySelector('em')||{}).textContent || '', getComputedStyle(p).backgroundColor, getComputedStyle(p).color])"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await ctx(b, 1300, 900); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Colour Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.fill('#sTeams', '4'); await pa.fill('#sPurse', '2000'); await pa.fill('#sInc', '20')
        for i, (n, col) in enumerate([('Riverside Royals', '#e9b949'), ('Harbour Hawks', '#19a7a1'), ('Lakeview Lions', '#ef6c35'), ('Old Town Titans', '#8b5cf6')]):
            await pa.fill(f'#tn{i}', n); await pa.fill(f'#tc{i}', col)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#tab-players'); await pa.set_input_files('#poolFile', DEMO + 'players.xlsx'); await pa.wait_for_timeout(1500)
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(900)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        async def bring(sn, base=100):
            await pa.click('#tab-bid'); await pa.fill('#pBase', str(base)); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        async def bids(seq):
            for t in seq: await pa.click(f'button[data-team=t{t}]'); await pa.wait_for_timeout(140)
        # a long bidding war, sold; then one unsold; then a player on the block with 8 bids
        await bring(2); await bids([1, 2, 1, 3, 4, 3, 2, 1, 2, 4, 1]); await pa.click('#soldBtn'); await pa.wait_for_timeout(800)
        await bring(3); await bids([2, 3, 2]); await pa.click('#soldBtn'); await pa.wait_for_timeout(800)
        await bring(4); await pa.click('#unsoldBtn'); await pa.wait_for_timeout(800)
        await bring(5); await bids([4, 1, 4, 2, 3, 2, 1, 4])
        await pa.wait_for_timeout(6500)
        P = await ctx(b, 390, 844, 2, True); ph = await P.new_page(); ph.on('pageerror', lambda e: errs.append('P:' + str(e)))
        await ph.goto(sheet); await ph.wait_for_timeout(3000)
        pl = await ph.evaluate(PLATES)
        print('phone plates (newest first):', [p[:3] for p in pl])
        print('  top plate colour at 30%:', pl[0][3], 'text', pl[0][4])
        print('  vertical (each plate below the last):', await ph.evaluate("() => { const p = [...document.querySelectorAll('#sBlock .bp')].map(x => x.getBoundingClientRect()); return p.every((r, i) => !i || r.top >= p[i-1].bottom - 1); }"))
        print('  no sideways scrolling:', await ph.evaluate("() => { const b = document.querySelector('#sBlock .bids'); return b.scrollWidth <= b.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth; }"))
        print('  more button:', await ph.inner_text('#sBlock .more'), '| base:', await ph.inner_text('#sBlock .base'))
        await ph.screenshot(path='/home/claude/test/s71-phone-lot.png')
        await ph.click('#sBlock .more'); await ph.wait_for_timeout(300)
        print('  after Show all:', len(await ph.evaluate(PLATES)), 'plates |', await ph.inner_text('#sBlock .more'))
        # a new bid comes in: it goes on top
        await pa.click('button[data-team=t3]'); await ph.wait_for_timeout(1500)
        pl2 = await ph.evaluate(PLATES); print('  new bid on top:', pl2[0][:3], '| still open:', len(pl2))
        # tap the sold player's name: their bids
        await ph.click("tr[data-h]:has(td.no:text-is('2')) td.nm b"); await ph.wait_for_timeout(500)
        print('history:', await ph.inner_text('#histH'), '|', await ph.inner_text('#histSub'))
        hp = await ph.evaluate("() => [...document.querySelectorAll('#hist .bp')].map(p => p.querySelector('.tn').textContent + ' ' + p.querySelector('b').textContent + ' ' + ((p.querySelector('em')||{}).textContent||''))")
        print('  plates:', len(hp), hp[:3], '... last:', hp[-1], '| base:', await ph.inner_text('#hist .base'))
        await ph.screenshot(path='/home/claude/test/s71-phone-hist.png')
        url = ph.url; await ph.go_back(); await ph.wait_for_timeout(400)
        print('  Back closes it, stays on the sheet:', not await ph.evaluate("document.getElementById('hist').open"), ph.url == url)
        await ph.click("tr[data-h]:has(td.no:text-is('4')) td.nm b"); await ph.wait_for_timeout(400)
        print('unsold:', await ph.inner_text('#histSub'), '|', await ph.inner_text('#histBody'))
        await ph.click('#histX'); await ph.wait_for_timeout(300)
        await ph.click("tr[data-h]:has(td.no:text-is('9')) td.nm b"); await ph.wait_for_timeout(400)
        print('yet to come:', await ph.inner_text('#histSub'), '|', await ph.inner_text('#histBody'))
        await ph.mouse.click(10, 10); await ph.wait_for_timeout(300)
        print('tap outside closes:', not await ph.evaluate("document.getElementById('hist').open"))
        # the photo still opens the photo, not the bids
        await ph.click("tr[data-h]:has(td.no:text-is('2')) .av[data-photo]"); await ph.wait_for_timeout(600)
        print('photo tap -> photo:', not (await ph.get_attribute('#pv', 'class')).count('hide'), '| bids box:', await ph.evaluate("document.getElementById('hist').open"))
        await ph.click('#pvX'); await ph.wait_for_timeout(300)
        # squads: tap a player
        await ph.click('#vSquads'); await ph.wait_for_timeout(500)
        await ph.locator('#squadsView li[data-h] .nm').first.click(); await ph.wait_for_timeout(400)
        print('squad tap:', await ph.inner_text('#histH'), '|', await ph.inner_text('#histSub'))
        await ph.click('#histX'); await ph.click('#vPlayers'); await ph.wait_for_timeout(300)
        # laptop: bids beside the player
        L = await ctx(b, 1440, 900); pl_ = await L.new_page(); await pl_.goto(sheet); await pl_.wait_for_timeout(3000)
        side = await pl_.evaluate("() => { const m = document.querySelector('#sBlock .lot-main').getBoundingClientRect(), b = document.querySelector('#sBlock .bids').getBoundingClientRect(); return b.left >= m.right - 1 && b.top < m.bottom; }")
        print('laptop: bids beside the player:', side)
        await pl_.screenshot(path='/home/claude/test/s71-laptop-lot.png')
        # strength: sheet bids
        await pa.click('#tab-proj'); await pa.wait_for_timeout(300)
        print('settings:', await pa.inner_text('#sqTintVal'), await pa.inner_text('#bidTintVal'))
        await pa.evaluate("() => { const e = document.getElementById('bidTint'); e.value = 100; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); }"); await ph.wait_for_timeout(1800)
        p100 = await ph.evaluate(PLATES); print('bids at 100%:', p100[0][3], 'text', p100[0][4], '|', await pa.inner_text('#bidTintVal'))
        await ph.screenshot(path='/home/claude/test/s71-phone-lot100.png')
        await pa.evaluate("() => { const e = document.getElementById('bidTint'); e.value = 0; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); }"); await ph.wait_for_timeout(1800)
        p0 = await ph.evaluate(PLATES); print('bids off:', p0[0][3], 'text', p0[0][4], '|', await pa.inner_text('#bidTintVal'))
        # strength: projector squads board
        V = await ctx(b, 1600, 900); pj = await V.new_page(); await pj.goto([u for u in scr if 'view=squads' in u][0]); await pj.wait_for_timeout(2500)
        card = "() => { const c = document.querySelector('#sq .sqt'); return [c.className, getComputedStyle(c).backgroundColor, getComputedStyle(c).color]; }"
        print('projector squads at 30%:', await pj.evaluate(card))
        await pj.screenshot(path='/home/claude/test/s71-proj-30.png')
        await pa.evaluate("() => { const e = document.getElementById('sqTint'); e.value = 80; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); }"); await pj.wait_for_timeout(2000)
        print('projector squads at 80%:', await pj.evaluate(card))
        await pj.screenshot(path='/home/claude/test/s71-proj-80.png')
        await pa.evaluate("() => { const e = document.getElementById('sqTint'); e.value = 0; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); }"); await pj.wait_for_timeout(2000)
        print('projector squads off:', await pj.evaluate(card))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
