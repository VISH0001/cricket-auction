# Public projector links (Auto / Squads / Bidding) and photos on the live sheet, on wrangler dev.
import asyncio, json, time
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'
MOCK_CLOUD = False
ADMIN = 'organiser@example.com'
async def newctx(b, w=1280, h=1000):
    c = await b.new_context(viewport={'width':w,'height':h}); await setup_routes(c); return c
async def txt(p, sel):
    try: return (await p.inner_text(sel)).replace('\n', ' | ')
    except Exception as e: return 'ERR ' + str(e)[:60]
async def kind(p):
    return await p.evaluate("() => document.querySelector('#stage .pc') ? (document.querySelector('#stage .pc.done') ? 'result' : 'bidding') : document.querySelector('#sq') ? 'squads' : document.querySelector('#stage .idle') ? 'idle: ' + document.querySelector('#stage .idle').innerText.replace(/\\n/g,' ') : 'other'")
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await newctx(b); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:'+str(e)))
        await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(800)
        await pa.fill('#aEmail', ADMIN); await pa.wait_for_timeout(100)
        await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1500)
        await pa.fill('#newName', 'Screen Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.fill('#swIn', '0'); await pa.wait_for_timeout(600)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1000)
        hrefs = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        print('links:', hrefs)
        await pa.set_input_files('#logoFile', '/home/claude/test/sheet/logo.png'); await pa.wait_for_timeout(1200)
        # three viewers, not signed in, on their own devices
        V = await newctx(b, 1920, 1080)
        scr = {}
        for h in hrefs:
            v = h.split('view=')[1]
            p = await V.new_page(); p.on('pageerror', lambda e, v=v: errs.append(v+':'+str(e)))
            await p.goto(h); scr[v] = p
        await asyncio.sleep(2.5)
        for v, p in scr.items():
            print(f'[setup] {v}:', await kind(p), '| top:', await txt(p, '.pTop'), '| logo shown:', await p.is_visible('#proj .pTop .logob'), '| back button hidden:', not await p.is_visible('#backBtn'))
        print('viewer is signed out (no auth screen):', not await scr['auto'].is_visible('#authView'))
        # start and bring a player
        print('links card moved to auction page:', await pa.is_visible('#scrHostAuction #scrCard'))
        await pa.fill('#snIn', '3'); await pa.click('#snForm button'); await pa.wait_for_timeout(1500)
        for v, p in scr.items(): print(f'[player up] {v}:', await kind(p))
        await pa.click('button[data-team=t2]'); await pa.wait_for_timeout(400); await pa.click('button[data-team=t3]'); await pa.wait_for_timeout(1200)
        print('[bids] auto bid box:', await txt(scr['auto'], '#pBid'), '| recent:', await txt(scr['auto'], '#pRecent'))
        print('[bids] bidding bid box:', await txt(scr['bidding'], '#pBid'))
        await scr['auto'].screenshot(path='/home/claude/test/pub-auto-bidding.png')
        await pa.click('#soldBtn'); await pa.wait_for_timeout(1300)
        print('[sold] auto:', await kind(scr['auto']), await txt(scr['auto'], '#pBid'), '| bidding:', await kind(scr['bidding']), '| squads:', await kind(scr['squads']))
        print('[sold] squads-only link shows the new row highlighted:', await scr['squads'].evaluate("!!document.querySelector('#sq li.new')"), '| no SOLD stamp:', not await scr['squads'].evaluate("!!document.querySelector('#stage .flash, #stage .stamp')"))
        sq = await txt(scr['squads'], '#sq')
        print('[sold] squads board has the player:', 'Arjun' in sq, '|', sq[:120])
        await asyncio.sleep(6.5)
        for v, p in scr.items(): print(f'[between players] {v}:', await kind(p))
        await scr['bidding'].screenshot(path='/home/claude/test/pub-bidding-idle.png')
        # the panel's own "Projector shows" setting doesn't change the public links
        await pa.click('#pvSeg button[data-pv=squads]'); await pa.wait_for_timeout(300)
        await pa.fill('#snIn', '5'); await pa.click('#snForm button'); await pa.wait_for_timeout(1500)
        print('[panel set to Squads, player up] auto:', await kind(scr['auto']), '| bidding:', await kind(scr['bidding']), '| squads:', await kind(scr['squads']))
        # text size follows the panel
        await pa.click('#tsUp'); await pa.click('#tsUp'); await pa.wait_for_timeout(1000)
        print('team text size on public screen:', await scr['auto'].evaluate("getComputedStyle(document.getElementById('pTeams')).getPropertyValue('--ts')"))
        # new links: old ones stop
        await pa.click('button[data-scr=renew]'); print('arm:', await txt(pa, 'button[data-scr=renew]')); await pa.click('button[data-scr=renew]'); await pa.wait_for_timeout(1500)
        new = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        print('new links differ:', new[0] != hrefs[0])
        print('[old link] auto:', await kind(scr['auto']))
        p2 = await V.new_page(); p2.on('pageerror', lambda e: errs.append('new:'+str(e)))
        await p2.goto(new[1]); await asyncio.sleep(2)
        print('[new link] squads:', await kind(p2))
        # reset keeps the links; restore brings the auction back
        await pa.click('#resetBtn'); await pa.click('#resetBtn'); await pa.wait_for_timeout(1800)
        print('[after reset] new squads link:', await kind(p2), '|', await txt(p2, '#pStat'))
        await pa.click('#restoreHint button[data-restore]'); await pa.click('#restoreHint button[data-restore]'); await pa.wait_for_timeout(2500)
        print('[after restore] new squads link:', await kind(p2), '| has Arjun:', 'Arjun' in await txt(p2, '#sq'))
        # bad / incomplete link
        p3 = await V.new_page(); await p3.goto(URL + 'app.html?screen=abc'); await asyncio.sleep(1)
        print('[incomplete link]:', await kind(p3))
        p4 = await V.new_page(); await p4.goto(URL + 'app.html?screen=doesnotexist123&view=auto'); await asyncio.sleep(2)
        print('[unknown link]:', await kind(p4))
        # sheet with photos
        if await pa.query_selector('#sheetLink button[data-sheet=make]'):
            await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(2500)
        shref = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        P = await newctx(b, 1280, 900); sh = await P.new_page(); sh.on('pageerror', lambda e: errs.append('SH:'+str(e)))
        await sh.goto(shref); await sh.wait_for_timeout(3000)
        n_av = await sh.locator('#sRows .av').count(); n_img = await sh.locator('#sRows .av img').count()
        size = await sh.evaluate("(() => { const a = document.querySelector('#sRows .av'); const r = a.getBoundingClientRect(); return [r.width, r.height]; })()")
        print('sheet: avatars', n_av, '| with photo link', n_img, '| size', size, '| first initials', await sh.get_attribute('#sRows .av', 'data-i'))
        await sh.screenshot(path='/home/claude/test/pub-sheet.png')
        import base64
        face = 'data:image/jpeg;base64,' + base64.b64encode(open('/home/claude/test/sheet/face.jpg','rb').read()).decode()
        await sh.evaluate("f => document.querySelectorAll('#sRows .av').forEach((a, i) => { if (i < 4) a.innerHTML = '<img class=ph src=\"' + f + '\">'; })", face)
        await sh.wait_for_timeout(300)
        await sh.screenshot(path='/home/claude/test/pub-sheet-face.png', clip={'x':50,'y':380,'width':700,'height':270})
        M = await newctx(b, 390, 844); sm = await M.new_page(); await sm.goto(shref); await sm.wait_for_timeout(2500)
        size = await sm.evaluate("(() => { const a = document.querySelector('#sRows .av'); const r = a.getBoundingClientRect(); return [r.width, r.height]; })()")
        print('sheet on phone: avatar size', size)
        await sm.screenshot(path='/home/claude/test/pub-sheet-phone.png')
        print('page errors:', errs)
        await b.close()
asyncio.run(main())
