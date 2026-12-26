import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for name, (w, h, m) in {'laptop':(1300, 900, False), 'phone':(390, 844, True)}.items():
            A = await b.new_context(viewport={'width':w, 'height':h}, is_mobile=m, has_touch=m, device_scale_factor=2 if m else 1); await setup_routes(A); pa = await A.new_page()
            await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
            await pa.fill('#aEmail', f'{name}@x.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
            await pa.fill('#newName', 'Look Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
            await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
            await pa.click('#tab-players'); await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(1500)
            await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '2'); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
            await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await pa.wait_for_timeout(800)
            await pa.click('#tab-players'); await pa.wait_for_timeout(400); await pa.evaluate('scrollTo(0,0)')
            await pa.screenshot(path=f'/home/claude/test/sp-{name}.png', full_page=True)
            await pa.click("#poolList li:has(.sn:text-is('2')) button[data-edit]"); await pa.wait_for_timeout(500)
            await pa.screenshot(path=f'/home/claude/test/sp-{name}-dlg.png')
        await b.close()
asyncio.run(main())
