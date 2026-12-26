# Control panel tabs: Bidding, Teams & rules, Players, Projector, Links (wrangler dev).
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'; MOCK_CLOUD = False
async def vis(p, sels):
    return {s: await p.is_visible(s) for s in sels}
async def cards(p):
    return await p.evaluate("[...document.querySelectorAll('#auction .tpanel:not(.hide) .card h2')].filter(h => h.offsetParent).map(h => h.textContent)")
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        c = await b.new_context(viewport={'width':1280,'height':900}); await setup_routes(c)
        p = await c.new_page(); errs = []; p.on('pageerror', lambda e: errs.append(str(e)))
        await p.goto(URL + 'app.html'); await p.wait_for_timeout(800)
        await p.fill('#aEmail', 'organiser@example.com'); await p.wait_for_timeout(100)
        await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1500)
        await p.fill('#newName', 'Tabs Cup'); await p.click('#newForm button'); await p.wait_for_timeout(1200)
        await p.click('#startBtn'); await p.wait_for_timeout(800)
        await p.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await p.wait_for_timeout(800)
        await p.click('#tab-links'); await p.click('#sheetLink button[data-sheet=make]'); await p.wait_for_timeout(1200)
        sel = await p.eval_on_selector_all('#tabBar button', "bs => bs.map(b => b.textContent + (b.getAttribute('aria-selected') === 'true' ? '*' : ''))")
        print('tabs:', sel)
        for t in ['bid', 'teams', 'players', 'proj', 'links']:
            await p.click(f'#tab-{t}'); await p.wait_for_timeout(250)
            print(f'  {t}:', await cards(p))
        print('sheet link on Links tab:', await p.is_visible('#sheetCard #sheetLink a.btnlink'), '| players card sheet row hidden:', not await p.is_visible('#sheetRow'))
        await p.screenshot(path='/home/claude/test/tabs-links.png')
        # remembered after reload
        await p.reload(); await p.wait_for_timeout(1800)
        print('after reload, selected:', await p.eval_on_selector('#tabBar [aria-selected=true]', 'b => b.textContent'))
        # keyboard: arrow right wraps to Bidding
        await p.focus('#tab-links'); await p.keyboard.press('ArrowRight'); await p.wait_for_timeout(200)
        print('arrow right from Links ->', await p.eval_on_selector('#tabBar [aria-selected=true]', 'b => b.textContent'), '| focused:', await p.evaluate('document.activeElement.id'))
        # bring a player from the Players tab: jumps to Bidding
        await p.evaluate("window.scrollTo(0, 1200)")
        await p.click('#tab-players'); await p.wait_for_timeout(200)
        await p.click('#poolList button[data-bring]'); await p.wait_for_timeout(800)
        print('after Bring on Players tab ->', await p.eval_on_selector('#tabBar [aria-selected=true]', 'b => b.textContent'), '| player on block:', (await p.inner_text('#liveP')).split('\n')[0], '| scrolled to tabs:', await p.evaluate('scrollY < 400'))
        # sticky tab bar while scrolling
        await p.click('#tab-teams'); await p.evaluate("window.scrollTo(0, 900)"); await p.wait_for_timeout(200)
        print('tab bar sticks at top when scrolled:', await p.evaluate("Math.round(document.getElementById('tabBar').getBoundingClientRect().top)"))
        await p.evaluate("window.scrollTo(0, 0)")
        await p.screenshot(path='/home/claude/test/tabs-teams.png', full_page=True)
        await p.click('#tab-bid'); await p.wait_for_timeout(200)
        await p.screenshot(path='/home/claude/test/tabs-bid.png')
        # phone
        m = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2); await setup_routes(m)
        q = await m.new_page(); q.on('pageerror', lambda e: errs.append('M:' + str(e)))
        await q.goto(URL + 'app.html'); await q.wait_for_timeout(800)
        await q.fill('#aEmail', 'organiser@example.com'); await q.click('#sendBtn'); await q.fill('#aCode', await devcode(q)); await q.wait_for_timeout(1500)
        await q.click('#listView button[data-open]'); await q.wait_for_timeout(1500)
        print('phone: tab bar scrolls sideways:', await q.evaluate("(() => { const t = document.getElementById('tabBar'); return t.scrollWidth > t.clientWidth; })()"))
        await q.screenshot(path='/home/claude/test/tabs-phone-bid.png')
        await q.click('#tab-proj'); await q.wait_for_timeout(300)
        print('phone: Projector tab visible in bar after select:', await q.evaluate("(() => { const t = document.getElementById('tabBar').getBoundingClientRect(), b = document.getElementById('tab-proj').getBoundingClientRect(); return b.left >= t.left - 1 && b.right <= t.right + 1; })()"))
        await q.click('#tab-links'); await q.wait_for_timeout(300)
        await q.screenshot(path='/home/claude/test/tabs-phone-links.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
