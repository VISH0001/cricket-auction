import asyncio, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':1100}); await setup_routes(ctx)
        errs=[]; page = await ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL + 'app.html'); await page.wait_for_timeout(300)
        await page.fill('#aEmail','v@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        await page.fill('#newName','Rules test'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        await page.fill('#sPurse','100'); await page.fill('#sInc','1'); await page.fill('#sUnit','cr')
        print('rules note:', await page.inner_text('#rulesNote'))
        await page.click('#startBtn'); await page.fill('#swIn','0'); await page.wait_for_timeout(400)
        await page.fill('#rMin','20'); await page.fill('#rMinPrice','1'); await page.wait_for_timeout(700)
        print('rules card moved to auction screen:', await page.is_visible('#auction #rulesCard'))
        await page.click('#capBody button[data-act=make]'); await page.wait_for_timeout(400)
        urls = await page.locator('#capBody .url').all_inner_texts()
        c2 = await ctx.new_page(); await c2.set_viewport_size({'width':390,'height':844}); c2.on('pageerror', lambda e: errs.append('C2:'+str(e))); await c2.goto(urls[1])
        c3 = await ctx.new_page(); await c3.set_viewport_size({'width':390,'height':844}); await c3.goto(urls[2]); await c3.wait_for_timeout(500)
        print('captain 2 header:', await c2.inner_text('#cPurse'), '|', await c2.inner_text('#cMax'))
        await page.fill('#pName','Star Player'); await page.fill('#pBase','80'); await page.click('#bringBtn'); await page.wait_for_timeout(150)
        await page.click('button[data-team=t1]'); await page.wait_for_timeout(100)   # t1 bids 80
        await page.click('button[data-team=t2]'); await page.wait_for_timeout(100)   # t2 bids 81
        print('t1 button now (next 82):', (await page.inner_text('button[data-team=t1]')).replace('\n',' · '), '| disabled:', await page.is_disabled('button[data-team=t1]'))
        await c3.wait_for_timeout(500)
        print('captain 3:', await c3.inner_text('#cStatus'), '| button:', await c3.get_attribute('#bidBtn','class'))
        # a forged bid over the max straight into the database: the control panel must refuse it
        k = await page.evaluate("(()=>{const d=JSON.parse(localStorage.mockDb);const a=Object.keys(d).find(x=>x.includes('/auctions/'));return {live:d[a].liveId, pkey:d[a].current.k, tok:d[a].links.t3}})()")
        await page.evaluate(f"""(()=>{{const d=JSON.parse(localStorage.mockDb);d['live/{k['live']}/bids/forged']={{team:'t3',token:'{k['tok']}',amt:82,pkey:'{k['pkey']}',at:Date.now()}};localStorage.mockDb=JSON.stringify(d);window.dispatchEvent(new StorageEvent('storage',{{key:'mockDb'}}))}})()""")
        await c3.evaluate("localStorage.mockDb = localStorage.mockDb")  # nudge
        await page.wait_for_timeout(900)
        print('activity:', (await page.inner_text('#bidAct')).replace('\n',' | ')[:200])
        print('live box:', (await page.inner_text('#liveB')).replace('\n',' '))
        await page.click('#soldBtn'); await page.wait_for_timeout(200)
        print('after t2 buys at 81 -> teams:', (await page.inner_text('#teamTbl tr:nth-child(2)')).replace('\n',' ').replace('\t',' '))
        await c2.wait_for_timeout(400); print('captain 2 header now:', await c2.inner_text('#cPurse'), '|', await c2.inner_text('#cMax'))
        # stop team 3
        await page.click('#teamTbl button[data-stop=t3]'); await page.wait_for_timeout(200)
        await page.fill('#pName','Next'); await page.fill('#pBase','1'); await page.click('#bringBtn'); await page.wait_for_timeout(300); await c3.wait_for_timeout(400)
        print('t3 stopped -> button:', (await page.inner_text('button[data-team=t3]')).replace('\n',' · '), '| captain 3:', await c3.inner_text('#cStatus'))
        pr = await ctx.new_page(); await pr.set_viewport_size({'width':1920,'height':1080}); await pr.goto(page.url+'#projector'); await pr.wait_for_timeout(700)
        print('projector strip:', [x.replace('\n',' ') for x in await pr.locator('.pt').all_inner_texts()])
        await pr.screenshot(path='/home/claude/test/y-proj.png')
        # max players 1 -> t2 is full
        await page.fill('#rMax','1'); await page.wait_for_timeout(700)
        print('max 1 -> t2 button:', (await page.inner_text('button[data-team=t2]')).replace('\n',' · '), '| captain 2:', await c2.inner_text('#cStatus'))
        lid = k['live']; sh = await ctx.new_page(); await sh.goto(URL+'sheet.html#'+lid); await sh.wait_for_timeout(600)
        print('sheet teams:', (await sh.inner_text('#sTeams')).replace('\n',' | ').replace('\t',' '))
        await page.screenshot(path='/home/claude/test/y-ctl.png', full_page=True)
        print('errors:', errs); await b.close()
asyncio.run(main())
