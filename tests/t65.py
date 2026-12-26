# Live sheet: the player on the block with the trail of bids, the last result between players, and the Squads view.
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
OUT = '/home/claude/test/demo/'
IMG = '/home/claude/cricket-auction/img/players/'
T = '/home/claude/test/demo/teams/'
async def ctx(b, w, h, dpr=1):
    c = await b.new_context(viewport={'width':w, 'height':h}, device_scale_factor=dpr); await setup_routes(c)
    async def img(route): await route.fulfill(path=IMG + route.request.url.split('?')[0].rsplit('/', 1)[1], content_type='image/svg+xml')
    await c.route('https://cricket.paddleup.workers.dev/img/players/**', img)
    return c
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await ctx(b, 1400, 900); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1500)
        await pa.fill('#newName', 'Riverside Premier League'); await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        await pa.fill('#sTeams', '4'); await pa.wait_for_timeout(300)
        for i, k in enumerate(['royals', 'hawks', 'lions', 'titans']):
            async with pa.expect_file_chooser() as fc:
                await pa.click(f'#teamRows .trow:nth-child({i + 1}) [data-tlogo]')
            await (await fc.value).set_files(T + k + '.png'); await pa.wait_for_timeout(700)
        await pa.click('#startBtn'); await pa.wait_for_timeout(800); await pa.fill('#swIn', '0')
        await pa.click('#tab-players'); await pa.set_input_files('#poolFile', OUT + 'players.xlsx'); await pa.wait_for_timeout(1200)
        await pa.click('#tab-teams'); await pa.fill('#rMax', '11'); await pa.fill('#rMin', '8'); await pa.fill('#rMinPrice', '100'); await pa.wait_for_timeout(800)
        await pa.click('#tab-links'); await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        S = await ctx(b, 1280, 900); sh = await S.new_page(); sh.on('pageerror', lambda e: errs.append('S:' + str(e)))
        await sh.goto(sheet); await sh.wait_for_timeout(2500)
        print('before any player: card hidden:', not await sh.is_visible('#sBlock'), '| view switch:', await sh.inner_text('.views'))
        # bring up a player, then a bidding war
        await pa.click('#tab-bid'); await pa.fill('#snIn', '3'); await pa.click('#snForm button'); await pa.wait_for_timeout(1200)
        print('on the block, no bids:', (await sh.inner_text('#sBlock')).replace('\n', ' | '))
        for t in ['t2', 't1', 't2', 't3', 't1']:
            await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(450)
        await sh.wait_for_timeout(900)
        print('card:', (await sh.inner_text('#sBlock .lot-main')).replace('\n', ' | '))
        print('trail:', (await sh.inner_text('#sBlock .bids')).replace('\n', ' '))
        print('trail chips:', await sh.locator('#sBlock .bp').count(), '| latest marked:', await sh.locator('#sBlock .bp.top').count(), '| logos in trail:', await sh.locator('#sBlock .bp img').count())
        print('card height px:', await sh.evaluate("Math.round(document.getElementById('sBlock').getBoundingClientRect().height)"))
        await sh.screenshot(path='/home/claude/test/s65-bidding.png')
        # undo last bid: trail shortens
        await pa.click('#undoBidBtn'); await pa.wait_for_timeout(1200)
        print('after undo bid, trail chips:', await sh.locator('#sBlock .bp').count())
        await pa.click('button[data-team=t4]'); await pa.wait_for_timeout(500)
        await pa.click('#soldBtn'); await pa.wait_for_timeout(1800)
        print('after SOLD card:', (await sh.inner_text('#sBlock .lot-main')).replace('\n', ' | '), '| class:', await sh.get_attribute('#sBlock', 'class'))
        print('sold trail:', (await sh.inner_text('#sBlock .bids')).replace('\n', ' '))
        # undo the sale: trail comes back on the block
        await pa.click('#undoSaleBtn'); await pa.wait_for_timeout(1500)
        print('after undo sale: on the block again:', 'On the block' in await sh.inner_text('#sBlock'), '| trail chips:', await sh.locator('#sBlock .bp').count())
        await pa.click('#undoBidBtn'); await pa.wait_for_timeout(800)
        print('undo bid still steps back: trail chips:', await sh.locator('#sBlock .bp').count())
        await pa.click('#soldBtn'); await pa.wait_for_timeout(1500)
        # a few more sales across teams, and an unsold
        for sn, bids in [('5', ['t1', 't2']), ('7', ['t3']), ('9', ['t1']), ('11', ['t2', 't4', 't2'])]:
            await pa.fill('#snIn', sn); await pa.click('#snForm button'); await pa.wait_for_timeout(700)
            for t in bids:
                await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(350)
            await pa.click('#soldBtn'); await pa.wait_for_timeout(1000)
        await pa.fill('#snIn', '13'); await pa.click('#snForm button'); await pa.wait_for_timeout(700)
        await pa.click('#unsoldBtn'); await pa.wait_for_timeout(1500)
        print('after UNSOLD card:', (await sh.inner_text('#sBlock .lot-main')).replace('\n', ' | '), '| trail shown:', await sh.locator('#sBlock .bids').count())
        await pa.fill('#snIn', '15'); await pa.click('#snForm button'); await pa.wait_for_timeout(500); await pa.click('button[data-team=t3]'); await pa.wait_for_timeout(1200)
        # squads view
        await sh.click('#vSquads'); await sh.wait_for_timeout(500)
        print('squads: cards:', await sh.locator('.sq').count(), '| players list hidden:', not await sh.is_visible('#playersView'), '| teams table hidden:', not await sh.is_visible('#teamsSec'), '| live card still shown:', await sh.is_visible('#sBlock'))
        for i in range(4):
            print('  ', (await sh.locator('.sq').nth(i).inner_text()).replace('\n', ' | ')[:200])
        print('photos in squads:', await sh.locator('.sq li .av img').count(), '| logos:', await sh.locator('.sq-h .lg img').count())
        await sh.screenshot(path='/home/claude/test/s65-squads.png', full_page=True)
        await sh.reload(); await sh.wait_for_timeout(2500)
        print('view remembered after reload:', await sh.get_attribute('#vSquads', 'aria-selected'))
        P = await ctx(b, 390, 844, 2); pp = await P.new_page(); await pp.goto(sheet); await pp.wait_for_timeout(2500)
        await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(400); await pa.click('button[data-team=t2]'); await pa.wait_for_timeout(1200)
        print('phone card height px:', await pp.evaluate("Math.round(document.getElementById('sBlock').getBoundingClientRect().height)"))
        await pp.screenshot(path='/home/claude/test/s65-phone.png')
        await pp.click('#vSquads'); await pp.wait_for_timeout(500); await pp.screenshot(path='/home/claude/test/s65-phone-squads.png', full_page=True)
        await sh.click('#vPlayers'); await sh.wait_for_timeout(400)
        print('back to players: list shown:', await sh.is_visible('#playersView'))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
