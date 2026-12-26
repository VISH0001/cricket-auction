# Purse per team changed during the auction (checks, confirm, everywhere, undo), and the projector links on phones:
# upright (stacked, squads as one list), sideways (fits the short screen), laptop unchanged.
# Run against wrangler dev (DEV_SHOW_CODE, CODE_RESEND_WAIT 2).
import asyncio
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}); await setup_routes(A); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Purse Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1200)
        await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1000)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        scr = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
        # sell one player to Red Strikers for 300
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '2'); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        for t in ['t1', 't2', 't1', 't2', 't1']: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(200)
        await pa.click('#soldBtn'); await pa.wait_for_timeout(1500)
        C = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(C)
        cp = await C.new_page(); cp.on('pageerror', lambda e: errs.append('C:' + str(e))); await cp.goto(caps[0]); await cp.wait_for_timeout(2500)
        S2 = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(S2)
        sh = await S2.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(2500)
        P = await b.new_context(viewport={'width':1440, 'height':900}); await setup_routes(P)
        pj = await P.new_page(); await pj.goto([u for u in scr if 'view=bidding' in u][0]); await pj.wait_for_timeout(2500)
        capTxt = lambda: cp.inner_text('body')

        # ---------- purse per team ----------
        await pa.click('#tab-teams'); await pa.wait_for_timeout(300)
        print('purse shown:', await pa.inner_text('#pbNow'), '| form hidden:', not await pa.is_visible('#pbForm'))
        await pa.click('#pbEdit'); await pa.wait_for_timeout(200)
        print('form open, prefilled:', await pa.input_value('#pbAmt'), '| focused:', await pa.evaluate('document.activeElement.id'))
        await pa.fill('#pbAmt', '200'); await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(200)
        print('too low:', await pa.inner_text('#pbErr'))
        await pa.fill('#pbAmt', '10000'); await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(200)
        print('same:', await pa.inner_text('#pbErr'))
        await pa.fill('#pbAmt', '12000'); await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(300)
        print('confirm:', (await pa.inner_text('#pbConf')).replace('\n', ' | ')[:260])
        await pa.screenshot(path='/home/claude/test/s67-confirm.png')
        await pa.click('#pbConf [data-pb=no]'); await pa.wait_for_timeout(300)
        print('cancel -> unchanged:', await pa.inner_text('#pbNow'), '| form back:', await pa.is_visible('#pbForm'))
        await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(300); await pa.click('#pbConf [data-pb=yes]'); await pa.wait_for_timeout(2000)
        print('changed:', await pa.inner_text('#pbNow'), '| tip:', await pa.inner_text('#tip'))
        print('header:', await pa.inner_text('#tSub'))
        print('team table:', (await pa.inner_text('#teamTbl')).replace('\n', ' | ').replace('\t', ' ')[:160])
        print('log:', (await pa.inner_text('#purseLog')).replace('\n', ' | '))
        print('captain (Red Strikers) purse left 11,700:', '11,700' in await capTxt())
        print('live sheet 11,700:', '11,700' in await sh.inner_text('body'), '| projector 11,700:', '11,700' in await pj.inner_text('#pTeams'))
        # add to purse still counts on top
        await pa.click('#addPurseBtn'); await pa.fill('#pfAmt', '500'); await pa.click('#purseForm button[type=submit]'); await pa.wait_for_timeout(1200)
        await pa.click('#pbEdit'); await pa.fill('#pbAmt', '11000'); await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(300)
        print('confirm after a top-up:', (await pa.inner_text('#pbConf')).split('\n')[2][:80] if '\n' in await pa.inner_text('#pbConf') else await pa.inner_text('#pbConf'))
        await pa.click('#pbConf [data-pb=yes]'); await pa.wait_for_timeout(1500)
        print('Red Strikers left = 11000 + 500 - 300:', '11,200' in await pa.inner_text('#teamTbl'))
        # a team leading the current bid can't be left unable to pay it
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '3'); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        for t in ['t2', 't3'] * 8 + ['t2']: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(120)
        await pa.click('#tab-teams'); await pa.click('#pbEdit'); await pa.fill('#pbAmt', '300'); await pa.click('#pbForm button[type=submit]'); await pa.wait_for_timeout(200)
        print('leading team check:', await pa.inner_text('#pbErr'))
        await pa.click('#pbCancel')
        # undo the last purse-per-team change (11,000 -> back to 12,000)
        await pa.click('#purseLog .pl:first-of-type button[data-undo]'); await pa.wait_for_timeout(1200)
        print('undo:', await pa.inner_text('#pbNow'), '| tip:', await pa.inner_text('#tip'))
        # the change survives a reload
        await pa.reload(); await pa.wait_for_timeout(2000); await pa.click('#tab-teams')
        print('after reload:', await pa.inner_text('#pbNow'))

        # ---------- projector links on phones ----------
        await pa.click('#tab-bid'); await pa.click('#soldBtn'); await pa.wait_for_timeout(5500) # finish the open player
        res = {}
        for name, (w, h) in {'portrait':(390, 844), 'landscape':(844, 390), 'laptop':(1440, 900)}.items():
            X = await b.new_context(viewport={'width':w, 'height':h}, is_mobile=name != 'laptop', has_touch=name != 'laptop'); await setup_routes(X)
            pages = {}
            for href in scr:
                v = href.split('view=')[1]; p = await X.new_page(); p.on('pageerror', lambda e: errs.append(name + ':' + str(e))); await p.goto(href); pages[v] = p
            res[name] = pages
        await asyncio.sleep(3)
        for name, pages in res.items():
            p = pages['squads']
            cls = await p.evaluate("document.getElementById('proj').className")
            info = await p.evaluate("""() => { const sq = document.getElementById('sq'); return {cards: sq ? sq.children.length : 0, flow: !!(sq && sq.classList.contains('flow')), wide: document.getElementById('proj').scrollWidth > innerWidth + 1}; }""")
            print(f'{name} squads: mode classes [{cls.replace("hide","").strip()}] | team cards {info["cards"]} of 4 | one list: {info["flow"]} | sideways overflow: {info["wide"]}')
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '5'); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        for t in ['t1', 't3', 't1', 't4']: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(250)
        await asyncio.sleep(2.5)
        for name, pages in res.items():
            p = pages['bidding']
            m = await p.evaluate("""() => { const r = s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };
              const teams = r('#pTeams'), bid = r('#pBid'), rb = r('#pRecent'), nm = r('.nm'), top = r('.pTop');
              const shown = [...document.querySelectorAll('#pRecent li')].filter(li => getComputedStyle(li).display !== 'none').length;
              const cut = [...document.querySelectorAll('#pRecent li span, #pTeams .tn')].some(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).webkitLineClamp === 'none');
              return {topH: Math.round(top.height), bidFits: bid.bottom <= teams.top + 1 || getComputedStyle(document.getElementById('proj')).overflowY === 'auto',
                listFits: !rb || rb.bottom <= teams.top + 1 || getComputedStyle(document.getElementById('proj')).overflowY === 'auto', nameTop: nm.top >= top.bottom - 1, shown, cut,
                wide: document.getElementById('proj').scrollWidth > innerWidth + 1}; }""")
            print(f'{name} bidding: title bar {m["topH"]}px | bid box fits: {m["bidFits"]} | bids list fits: {m["listFits"]} | name below title: {m["nameTop"]} | bids shown {m["shown"]} | names cut: {m["cut"]} | sideways overflow: {m["wide"]}')
            await p.screenshot(path=f'/home/claude/test/s67-{name}-bidding.png')
        await pa.click('#soldBtn'); await asyncio.sleep(1.5)
        for name, pages in res.items():
            p = pages['bidding']
            plate = await p.evaluate("() => { const e = document.querySelector('.res .plate'); return e ? Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize)) : -1; }")
            print(f'{name} SOLD plate lines (1 = no break): {plate}')
            await p.screenshot(path=f'/home/claude/test/s67-{name}-sold.png')
        # turning a phone: upright -> sideways switches layout
        p = res['portrait']['auto']
        await p.set_viewport_size({'width':844, 'height':390}); await p.wait_for_timeout(600)
        print('rotate to sideways:', await p.evaluate("document.getElementById('proj').className.replace('hide','').trim()"))
        await p.set_viewport_size({'width':390, 'height':844}); await p.wait_for_timeout(600)
        print('rotate back:', await p.evaluate("document.getElementById('proj').className.replace('hide','').trim()"))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
