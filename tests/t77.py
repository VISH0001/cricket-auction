# End auction and Reopen. Ending (two taps; not while a player is on the block): the control panel keeps only the
# Players tab (Edit for details, without sale changes or removing; Excel and PDF), an "Auction ended" card with the
# live sheet link and Reopen; the public projector link and the signed-in projector say the auction has ended and
# show nothing of it; captains' and the auctioneer's pages say it has ended, with a button to the live sheet; the
# live sheet stays open and says "Auction completed" (laptop and phone); My auctions says Ended, with no projector
# button. Reopen puts everything back, and bidding from a captain's phone works again.
# Run against wrangler dev (DEV_SHOW_CODE, CODE_RESEND_WAIT 2).
import asyncio, os
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
OUT = '/home/claude/test/out77/'; os.makedirs(OUT, exist_ok=True)
VIS = "id => { const e = document.getElementById(id); return !!e && !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length); }"
TOP = "() => { const b = document.getElementById('sBlock'); return b.classList.contains('hide') ? '(nothing)' : (b.querySelector('.lot-who small') || {}).textContent + ' / ' + (b.querySelector('.lot-who h2') || {}).textContent + ' / ' + (b.querySelector('.lot-who p') || {}).textContent; }"

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}, accept_downloads=True); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Finals Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/four.xlsx'); await pa.wait_for_timeout(1200)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#tab-proj'); await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(900)
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        await pa.click('#tab-links'); await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1200)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        await pa.click('button[data-auct=make]'); await pa.wait_for_timeout(1000)
        auct = await pa.get_attribute('#auctBody a.btnlink', 'href')
        if await pa.locator('#sheetLink button[data-sheet=make]').count(): await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        aurl = pa.url
        async def up(sn): await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        await up(1); await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(200); await pa.click('#soldBtn'); await pa.wait_for_timeout(600)
        await up(2); await pa.click('#unsoldBtn'); await pa.wait_for_timeout(600)

        # the pages that follow the auction
        S = await b.new_context(viewport={'width':1280, 'height':800}); await setup_routes(S); ps = await S.new_page(); ps.on('pageerror', lambda e: errs.append('sheet:' + str(e)))
        P = await b.new_context(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True); await setup_routes(P)
        pp = await P.new_page(); pp.on('pageerror', lambda e: errs.append('sheet phone:' + str(e)))
        pc = await P.new_page(); pc.on('pageerror', lambda e: errs.append('captain:' + str(e)))
        pu = await P.new_page(); pu.on('pageerror', lambda e: errs.append('auctioneer:' + str(e)))
        await ps.goto(sheet); await pp.goto(sheet); await pc.goto(caps[1]); await pu.goto(auct)
        T = await b.new_context(viewport={'width':1280, 'height':720}); await setup_routes(T); pt = await T.new_page(); pt.on('pageerror', lambda e: errs.append('projector link:' + str(e)))
        await pt.goto(scr[0])
        pj = await A.new_page(); pj.on('pageerror', lambda e: errs.append('own projector:' + str(e)))
        await pj.goto(aurl + '#projector')
        await ps.wait_for_timeout(3000)
        print('before: sheet badge:', await ps.inner_text('#sUpd'), '| captain bid screen:', await pc.evaluate(VIS, 'bidScreen'), '| projector stage:', (await pt.inner_text('#stage'))[:40].replace('\n', ' '))

        # ---- End: not while a player is on the block ----
        await pa.click('#tab-bid')
        print('End card on Bidding tab:', await pa.evaluate(VIS, 'endCard'), '| button:', await pa.inner_text('#endBtn'), '| disabled:', await pa.is_disabled('#endBtn'))
        await up(3)
        print('player on the block: End disabled:', await pa.is_disabled('#endBtn'), '|', await pa.inner_text('#endWhy'))
        await pa.click('#pullBtn'); await pa.wait_for_timeout(400)
        print('taken off the block: End disabled:', await pa.is_disabled('#endBtn'), '| note shown:', await pa.evaluate(VIS, 'endWhy'))
        await pa.click('#endBtn'); await pa.wait_for_timeout(200)
        print('first tap:', await pa.inner_text('#endBtn'), '| still live:', await pa.evaluate(VIS, 'tabBar'))
        await pa.wait_for_timeout(4300)
        print('after 4 s it disarms:', await pa.inner_text('#endBtn'))
        await pa.click('#endBtn'); await pa.wait_for_timeout(200); await pa.click('#endBtn'); await pa.wait_for_timeout(2500)

        # ---- the control panel once ended ----
        vis = {k: await pa.evaluate(VIS, k) for k in ['endedCard', 'tabBar', 'tp-bid', 'tp-teams', 'tp-players', 'tp-proj', 'tp-links', 'exportCard', 'openProj', 'projHere', 'poolUp', 'poolAdd', 'poolMore']}
        print('ended panel:', vis)
        print('subtitle:', await pa.inner_text('#tSub'))
        print('ended card:', (await pa.inner_text('#endedCard')).replace('\n', ' | ')[:400])
        print('sheet link on the card:', await pa.get_attribute('#endSheet a.btnlink', 'href') == sheet)
        print('pool lead:', await pa.inner_text('#poolLead'))
        print('pool info:', await pa.inner_text('#poolInfo'))
        print('Bring buttons:', await pa.locator('#poolList button[data-bring]').count(), '| tags:', await pa.eval_on_selector_all('#poolList .tag', 'ts => ts.map(t => t.textContent)'))
        # edit a sold player's details: no sale or remove in the dialog
        row1 = "#poolList li:has(.sn:text-is('1'))"
        await pa.click(f'{row1} button[data-edit]'); await pa.wait_for_timeout(300)
        print('edit sold player: sale shown:', await pa.is_visible('#peSale'), '| remove shown:', await pa.is_visible('#peRemove'), '| number shown:', await pa.is_visible('#peSnBox'))
        await pa.fill('#peDetails', 'Captain, left-arm spin'); await pa.click('#peSave'); await pa.wait_for_timeout(1200)
        print('tip:', await pa.inner_text('#tip'))
        row4 = "#poolList li:has(.sn:text-is('4'))"
        await pa.click(f'{row4} button[data-edit]'); await pa.wait_for_timeout(300)
        print('edit not-auctioned player: remove shown:', await pa.is_visible('#peRemove'), '| sub:', await pa.inner_text('#pDlgSub'))
        await pa.click('#peClose'); await pa.wait_for_timeout(200)
        # exports still work
        async with pa.expect_download() as dl: await pa.click('#expPdf')
        d = await dl.value; await d.save_as(OUT + 'ended.pdf'); print('PDF:', d.suggested_filename, os.path.getsize(OUT + 'ended.pdf') > 2000)
        async with pa.expect_download() as dl: await pa.click('#expXlsx')
        d = await dl.value; await d.save_as(OUT + 'ended.xlsx'); print('Excel:', d.suggested_filename, os.path.getsize(OUT + 'ended.xlsx') > 1000)
        await pa.screenshot(path=OUT + 'panel-ended.png', full_page=True)

        # ---- the other pages ----
        await ps.wait_for_timeout(2500)
        print('sheet laptop: badge:', await ps.inner_text('#sUpd'), '| top:', await ps.evaluate(TOP))
        print('sheet chips:', (await ps.inner_text('#sChips')).replace('\n', ' '))
        print('sheet shows the new details:', 'left-arm spin' in await ps.inner_text('#sRows'))
        print('sheet phone: badge:', await pp.inner_text('#sUpd'), '| top:', await pp.evaluate(TOP))
        await pp.click('#vSquads'); await pp.wait_for_timeout(400)
        print('sheet phone squads: top:', await pp.evaluate(TOP), '| squads shown:', await pp.evaluate(VIS, 'squadsView'))
        await pp.screenshot(path=OUT + 'sheet-phone-ended.png', full_page=True); await ps.screenshot(path=OUT + 'sheet-laptop-ended.png')
        await pp.click('#vPlayers')
        print('captain: msg:', await pc.inner_text('#msgText'), '| sheet button:', await pc.evaluate(VIS, 'msgSheet'), await pc.get_attribute('#msgSheet', 'href'), '| bid screen:', await pc.evaluate(VIS, 'bidScreen'))
        await pc.screenshot(path=OUT + 'captain-ended.png')
        print('auctioneer: msg:', await pu.inner_text('#msgText'), '| sheet button:', await pu.evaluate(VIS, 'msgSheet'), '| button screen:', await pu.evaluate(VIS, 'callScreen'))
        print('public projector:', (await pt.inner_text('#stage')).replace('\n', ' | '), '| teams strip:', await pt.evaluate(VIS, 'pTeams'))
        await pt.screenshot(path=OUT + 'projector-ended.png')
        print('own projector:', (await pj.inner_text('#stage')).replace('\n', ' | '), '| teams strip:', await pj.evaluate(VIS, 'pTeams'))
        # a projector link opened after the end
        pt2 = await T.new_page(); await pt2.goto(scr[1]); await pt2.wait_for_timeout(2500)
        print('squads link opened after the end:', (await pt2.inner_text('#stage')).replace('\n', ' | ')[:80])
        # the copy behind the projector links holds nothing of the auction now
        print('projector copy has no teams or sales:', await pt2.evaluate("() => !document.querySelector('#sq, .pt, .pc')"))
        # a captain page opened after the end
        pc2 = await P.new_page(); await pc2.goto(caps[0]); await pc2.wait_for_timeout(2500)
        print('captain link opened after the end:', await pc2.inner_text('#msgText'))

        # ---- My auctions ----
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(1800)
        card = pa.locator('#aList .acard').first
        print('My auctions:', (await card.inner_text()).replace('\n', ' | ')[:160], '| projector button:', await card.locator('button[data-proj]').count())

        # ---- phone-sized control panel, ended ----
        Q = await b.new_context(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True); await setup_routes(Q); pq = await Q.new_page(); pq.on('pageerror', lambda e: errs.append('phone panel:' + str(e)))
        await pq.goto(B + '/app.html'); await pq.wait_for_timeout(900)
        await pq.fill('#aEmail', 'organiser@example.com'); await pq.click('#sendBtn'); await pq.fill('#aCode', await devcode(pq)); await pq.wait_for_timeout(1800)
        await pq.goto(aurl); await pq.wait_for_timeout(2000)
        print('phone panel: ended card:', await pq.evaluate(VIS, 'endedCard'), '| tabs:', await pq.evaluate(VIS, 'tabBar'), '| players:', await pq.evaluate(VIS, 'tp-players'),
              '| overflow:', await pq.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1"))
        await pq.screenshot(path=OUT + 'panel-phone-ended.png')

        # ---- Reopen ----
        await pa.goto(aurl); await pa.wait_for_timeout(2000)
        await pa.click('button[data-endact=reopen]'); await pa.wait_for_timeout(200)
        print('reopen first tap:', await pa.inner_text('button[data-endact=reopen]'))
        await pa.click('button[data-endact=reopen]'); await pa.wait_for_timeout(2500)
        print('reopened: tabs:', await pa.evaluate(VIS, 'tabBar'), '| bidding tab:', await pa.evaluate(VIS, 'tp-bid'), '| ended card:', await pa.evaluate(VIS, 'endedCard'), '| subtitle:', await pa.inner_text('#tSub'))
        print('reopened: phone panel follows:', not await pq.evaluate(VIS, 'endedCard'), await pq.evaluate(VIS, 'tabBar'))
        print('reopened: sheet badge:', await ps.inner_text('#sUpd'), '| top:', await ps.evaluate(TOP), '| chips:', (await ps.inner_text('#sChips')).replace('\n', ' '))
        print('reopened: captain bid screen:', await pc.evaluate(VIS, 'bidScreen'), '| msg:', await pc.evaluate(VIS, 'msg'))
        print('reopened: auctioneer:', await pu.evaluate(VIS, 'callScreen'))
        print('reopened: projector link:', (await pt.inner_text('#stage')).replace('\n', ' | ')[:80], '| teams strip:', await pt.evaluate(VIS, 'pTeams'))
        await up(4); await pc.wait_for_timeout(1500)
        await pc.click('#bidBtn'); await pa.wait_for_timeout(2000)
        print('captain bid after reopen:', (await pa.inner_text('#liveB')).replace('\n', ' '))
        print('projector link shows the player:', 'Player no. 4' in await pt.inner_text('#stage'))
        await pa.click('#soldBtn'); await pa.wait_for_timeout(800)
        print('sold after reopen:', len(await pa.eval_on_selector_all('#soldLog li', 'ls => ls')))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
