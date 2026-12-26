# Look at the guide page on a phone and a laptop, check images load and links work.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        for name, (w, h, m) in {'laptop':(1440, 900, False), 'phone':(390, 844, True)}.items():
            c = await b.new_context(viewport={'width':w, 'height':h}, is_mobile=m, has_touch=m, device_scale_factor=2 if m else 1); await setup_routes(c)
            p = await c.new_page(); p.on('pageerror', lambda e: errs.append(str(e)))
            bad = []
            p.on('response', lambda r: bad.append(r.url) if r.status >= 400 and '127.0.0.1' in r.url else None)
            await p.goto(B + '/guide'); await p.wait_for_timeout(800)
            # load every lazy image
            await p.evaluate("document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading = 'eager')"); await p.wait_for_timeout(2500)
            info = await p.evaluate("""() => ({imgs: document.images.length, broken: [...document.images].filter(i => !i.complete || !i.naturalWidth).map(i => i.src),
              wide: document.documentElement.scrollWidth > innerWidth, toc: document.getElementById('tocBox').open,
              ids: [...document.querySelectorAll('.toc a')].map(a => a.getAttribute('href')).filter(h => !document.querySelector(h)),
              title: document.title})""")
            print(name, info, '| 4xx:', bad)
            await p.screenshot(path=f'/home/claude/test/g-{name}-top.png')
            await p.click('.toc a[href="#projector"]') if name == 'laptop' else None
            if name == 'phone':
                await p.click('#tocBox summary'); await p.wait_for_timeout(300); await p.click('.toc a[href="#captains"]')
            await p.wait_for_timeout(900)
            await p.screenshot(path=f'/home/claude/test/g-{name}-mid.png')
            await p.screenshot(path=f'/home/claude/test/g-{name}-full.png', full_page=True)
            print(name, 'on link:', await p.evaluate("(document.querySelector('.toc a.on')||{}).textContent"), '| toc folded after tap:', not await p.evaluate("document.getElementById('tocBox').open"))
        # home page links
        c = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(c); p = await c.new_page()
        await p.goto(B + '/'); await p.wait_for_timeout(800)
        print('home: hero guide button visible on phone:', await p.locator('.ctas a[href="guide.html"]').first.is_visible(), '| nav hidden on phone:', not await p.locator('.navguide').is_visible(), '| footer:', await p.locator('footer a[href="guide.html"]').count())
        await p.goto(B + '/app.html'); await p.wait_for_timeout(800)
        print('sign-in screen link:', await p.locator('#authView a[href="guide.html"]').count())
        print('errors:', errs)
        await b.close()
asyncio.run(main())
