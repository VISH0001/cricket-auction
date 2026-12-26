# Setup has only the tournament and teams; squad rules, players list, theme and links work from the control panel.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        c = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(c); p = await c.new_page(); p.on('pageerror', lambda e: errs.append(str(e)))
        await p.goto(B + '/app.html'); await p.wait_for_timeout(900)
        await p.fill('#aEmail', 'organiser@example.com'); 
        await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1500)
        await p.fill('#newName', 'Lean Cup'); await p.click('#newForm button'); await p.wait_for_timeout(1200)
        print('setup cards:', await p.evaluate("[...document.querySelectorAll('#setup .card h2')].filter(h => h.offsetParent).map(h => h.textContent)"))
        print('theme picker in setup:', await p.evaluate("!!document.querySelector('#setup [data-themes]')"), '| start button:', await p.inner_text('#startBtn'))
        await p.screenshot(path='/home/claude/test/lean-setup.png', full_page=True)
        await p.click('#startBtn'); await p.wait_for_timeout(1000)
        for t in ['teams', 'players', 'proj', 'links']:
            await p.click(f'#tab-{t}'); await p.wait_for_timeout(250)
            print(f'  {t}:', await p.evaluate("[...document.querySelectorAll('#auction .tpanel:not(.hide) .card h2')].filter(h => h.offsetParent).map(h => h.textContent)"))
        # players upload, squad rule, theme, links all work from the panel
        await p.click('#tab-players'); await p.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await p.wait_for_timeout(1000)
        print('players uploaded on the panel:', await p.inner_text('#poolInfo'))
        await p.click('#tab-teams'); await p.fill('#rMax', '11'); await p.wait_for_timeout(500)
        print('squad rule set:', await p.input_value('#rMax'))
        await p.click('#tab-proj'); await p.click('#tp-proj .sw:nth-child(4)'); await p.wait_for_timeout(500)
        await p.click('button[data-scr=make]'); await p.wait_for_timeout(800)
        print('projector links:', await p.locator('#scrBody a.btnlink').count())
        await p.click('#tab-links'); await p.click('#sheetLink button[data-sheet=make]'); await p.wait_for_timeout(1200)
        print('sheet link:', bool(await p.get_attribute('#sheetLink a.btnlink', 'href')))
        await p.click('#tab-bid'); await p.fill('#pBase', '100'); await p.fill('#snIn', '3'); await p.click('#snForm button'); await p.wait_for_timeout(800)
        print('player brought up from the uploaded list:', (await p.inner_text('#liveP')).split('\n')[0])
        print('errors:', errs)
        await b.close()
asyncio.run(main())
