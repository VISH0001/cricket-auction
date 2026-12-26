import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        c = await b.new_context(viewport={'width':390, 'height':844}, device_scale_factor=2, color_scheme='light', is_mobile=True, has_touch=True); await setup_routes(c)
        p = await c.new_page(); await p.goto(B + '/app.html'); await p.wait_for_timeout(1200)
        await p.fill('#aEmail', 'organiser@example.com'); await p.click('#sendBtn'); await p.wait_for_timeout(1500)
        await p.evaluate("document.getElementById('authMsg').classList.add('hide')")
        await p.fill('#aCode', '48'); await p.wait_for_timeout(300)
        await p.screenshot(path='/home/claude/guide/raw/signin-code.png')
        await b.close()
asyncio.run(main())
