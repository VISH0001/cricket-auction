# BidStumps look: home page and account pages in light and dark mode, auction keeps its own theme, Home link.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        for scheme in ['light', 'dark']:
            c = await b.new_context(viewport={'width':1280, 'height':800}, color_scheme=scheme); await setup_routes(c)
            p = await c.new_page(); p.on('pageerror', lambda e: errs.append(str(e)))
            await p.goto(B + '/'); await p.wait_for_timeout(1200)
            await p.screenshot(path=f'/home/claude/test/pu-home-{scheme}.png', full_page=True)
            await p.goto(B + '/app.html'); await p.wait_for_timeout(1500)
            await p.screenshot(path=f'/home/claude/test/pu-signin-{scheme}.png')
            if scheme == 'light':
                await p.fill('#aEmail', 'organiser@example.com'); await p.wait_for_timeout(100)
                await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1500)
            else:
                await p.fill('#aEmail', 'organiser@example.com'); await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1500)
            print(scheme, '| My auctions: brand header:', await p.is_visible('#brandL'), '| Home link:', await p.get_attribute('#siteHome', 'href'), await p.is_visible('#siteHome'), '| heading:', await p.inner_text('#listView .pagehead'))
            if scheme == 'light':
                await p.fill('#newName', 'Theme Cup'); await p.click('#newForm button'); await p.wait_for_timeout(1200)
                await p.click('#startBtn'); await p.wait_for_timeout(800); await p.click('#tab-proj'); await p.click('#tp-proj .sw:nth-child(3)'); await p.wait_for_timeout(500)
                print('  open auction: brand header hidden:', not await p.is_visible('#brandL'), '| title:', await p.inner_text('#tTitle'), '| header colour:', await p.evaluate("getComputedStyle(document.querySelector('.top')).backgroundColor"))
                await p.screenshot(path='/home/claude/test/pu-setup-themed.png')
                await p.click('#homeBtn'); await p.wait_for_timeout(1000)
                print('  back on My auctions: header is BidStumps again:', await p.is_visible('#brandL'), '| header bg image:', (await p.evaluate("getComputedStyle(document.querySelector('.top')).backgroundImage"))[:40])
            await p.screenshot(path=f'/home/claude/test/pu-list-{scheme}.png')
            await p.click('#siteHome'); await p.wait_for_timeout(900)
            print('  Home link ->', p.url.replace(B, ''), '| nav shows:', await p.eval_on_selector_all('.nav a.btn', "as => as.filter(a => getComputedStyle(a).display !== 'none').map(a => a.textContent.trim())"))
            await c.close()
        m = await b.new_context(viewport={'width':390, 'height':844}, device_scale_factor=2, color_scheme='dark'); await setup_routes(m)
        q = await m.new_page(); await q.goto(B + '/app.html'); await q.wait_for_timeout(1200)
        await q.fill('#aEmail', 'organiser@example.com'); await q.click('#sendBtn'); await q.fill('#aCode', await devcode(q)); await q.wait_for_timeout(1500)
        await q.screenshot(path='/home/claude/test/pu-list-phone-dark.png')
        print('icons:', [(await q.request.get(B + u)).status for u in ['/favicon.svg', '/logo.svg', '/apple-touch-icon.png']])
        print('errors:', errs)
        await b.close()
asyncio.run(main())
