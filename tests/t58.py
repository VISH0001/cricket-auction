# Home page: looks, the projector replica animation, signed-in buttons, old links, sign-up link.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        c = await b.new_context(viewport={'width':1440, 'height':900}); await setup_routes(c)
        p = await c.new_page(); p.on('pageerror', lambda e: errs.append(str(e)))
        await p.goto(B + '/'); await p.wait_for_timeout(1200)
        await p.screenshot(path='/home/claude/test/home-hero.png')
        seen = set(); stamp = False
        for _ in range(16):
            seen.add(await p.inner_text('#dBid')); stamp = stamp or await p.evaluate("document.getElementById('dStamp').classList.contains('on')")
            await p.wait_for_timeout(600)
        print('replica bids seen:', sorted(seen, key=int), '| SOLD stamp shown:', stamp)
        await p.screenshot(path='/home/claude/test/home-full.png', full_page=True)
        print('signed out buttons:', await p.eval_on_selector_all('.nav a.btn', "as => as.filter(a => !a.hidden).map(a => a.textContent.trim())"))
        await p.click('.hero .btn.go'); await p.wait_for_timeout(1500)
        print('Create free account ->', p.url, '| heading:', await p.inner_text('#authH'), '| old line gone:', not await p.is_visible('#authNote'))
        await p.screenshot(path='/home/claude/test/home-signup.png')
        # old links still open the app
        for u in ['/?screen=doesnotexist123&view=auto', '/?a=someid', '/#projector']:
            q = await c.new_page(); await q.goto(B + u); await q.wait_for_timeout(1200)
            print(f'  {u} ->', q.url.replace(B, '')); await q.close()
        # signed in on this device: "Open my auctions"
        await p.goto(B + '/'); await p.evaluate("localStorage.setItem('ca_session', 'x')"); await p.reload(); await p.wait_for_timeout(500)
        print('signed in buttons:', await p.eval_on_selector_all('.nav a.btn', "as => as.filter(a => !a.hidden).map(a => a.textContent.trim())"))
        # phone
        m = await b.new_context(viewport={'width':390, 'height':844}, device_scale_factor=2); await setup_routes(m)
        q = await m.new_page(); q.on('pageerror', lambda e: errs.append('M:' + str(e)))
        await q.goto(B + '/'); await q.wait_for_timeout(1500)
        print('phone: no sideways scroll:', await q.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        await q.screenshot(path='/home/claude/test/home-phone-hero.png')
        await q.screenshot(path='/home/claude/test/home-phone-full.png', full_page=True)
        # reduced motion: still frame
        r = await b.new_context(viewport={'width':1280, 'height':800}, reduced_motion='reduce'); await setup_routes(r)
        q = await r.new_page(); await q.goto(B + '/'); await q.wait_for_timeout(2500)
        print('reduced motion: still SOLD frame:', await q.evaluate("document.getElementById('dStamp').classList.contains('on')"), await q.inner_text('#dBid'))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
