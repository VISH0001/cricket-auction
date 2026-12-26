import asyncio, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
DB = "JSON.parse(localStorage.getItem('mockDb')||'{}')"
async def db(page): return json.loads(await page.evaluate(f"JSON.stringify({DB})"))
def auc(d): return [v for k, v in d.items() if '/auctions/' in k and not v.get('backup')][0]
async def state(a):
    return (await a.inner_text('#callBtn')).replace('\n', ' '), await a.get_attribute('#callBtn', 'class'), await a.inner_text('#aStatus')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':1000}); await setup_routes(ctx)
        await ctx.route('https://drive.google.com/thumbnail**', lambda r: r.fulfill(path='/home/claude/test/sheet/face.jpg', content_type='image/jpeg'))
        await ctx.route('https://lh3.googleusercontent.com/**', lambda r: r.fulfill(path='/home/claude/test/sheet/face.jpg', content_type='image/jpeg'))
        errs=[]; page = await ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL + 'app.html'); await page.wait_for_timeout(300)
        await page.fill('#aEmail','v@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        await page.fill('#newName','IISc Premier League'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        await page.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await page.wait_for_timeout(400)
        await page.click('#startBtn'); await page.fill('#swIn','2'); await page.wait_for_timeout(300)
        print('auct card before:', (await page.inner_text('#auctBody')).strip())
        await page.click('#auctBody button[data-auct=make]'); await page.wait_for_timeout(400)
        d = await db(page); S = auc(d); tok = S['auctLink']
        print('link made:', bool(tok), '| capLinks doc:', d.get('capLinks/'+tok), '| row:', (await page.inner_text('#auctBody')).replace('\n',' ')[:120])
        a = await ctx.new_page(); await a.set_viewport_size({'width':390,'height':844}); a.on('pageerror', lambda e: errs.append('A:'+str(e)))
        await a.goto(URL + 'auctioneer.html#' + tok); await a.wait_for_timeout(700)
        print('no player:', await state(a))
        await page.fill('#snIn','3'); await page.click('#snForm button'); await a.wait_for_timeout(600)
        print('player, no bids:', await state(a))
        await a.screenshot(path='/home/claude/test/v-unsold.png')
        await a.click('#callBtn'); await a.wait_for_timeout(900)
        S = auc(await db(page))
        print('after UNSOLD press: current', S['current'], '| unsold', [x['name'] for x in S['unsold']], '| toast:', await a.inner_text('#toast'))
        print('panel log:', (await page.inner_text('#bidAct')).replace('\n',' | ')[:200])
        # SOLD with the wait
        await page.fill('#snIn','4'); await page.click('#snForm button'); await a.wait_for_timeout(500)
        await page.click('button[data-team=t2]'); await a.wait_for_timeout(400)
        print('right after a bid:', await state(a))
        await a.screenshot(path='/home/claude/test/v-lock.png')
        await a.click('#callBtn', force=True); await a.wait_for_timeout(300)
        print('tap while locked does nothing: current still', auc(await db(page))['current']['name'])
        await a.wait_for_timeout(2000)
        print('after the wait:', await state(a))
        await a.screenshot(path='/home/claude/test/v-sold.png')
        await a.click('#callBtn'); await a.wait_for_timeout(900)
        S = auc(await db(page))
        print('after SOLD press: sold', [(x['name'], x['team'], x['price']) for x in S['sold']], '| toast:', await a.inner_text('#toast'))
        print('idle text:', (await a.inner_text('#aPlayer')).replace('\n',' '))
        await a.screenshot(path='/home/claude/test/v-after.png')
        # stale SOLD (a new bid came in meanwhile): send directly with old amount
        await page.fill('#swIn','0'); await page.fill('#snIn','6'); await page.click('#snForm button'); await page.wait_for_timeout(300)
        await page.click('button[data-team=t1]'); await page.wait_for_timeout(200)
        c = auc(await db(page))['current']; live = auc(await db(page))['liveId']
        await page.click('button[data-team=t3]'); await page.wait_for_timeout(200)
        await a.evaluate(f"""import('./mock/firebase-firestore.js').catch(()=>null)""")
        await a.evaluate(f"""(()=>{{const d=JSON.parse(localStorage.getItem('mockDb'));d['live/{live}/bids/x1']={{team:'auct',token:'{tok}',amt:{c['bid']},pkey:'{c['k']}',at:Date.now()}};localStorage.setItem('mockDb',JSON.stringify(d));}})()""")
        await page.wait_for_timeout(600)
        S = auc(await db(page))
        print('stale SOLD ignored: still on block', S['current'] and S['current']['name'], '| log:', (await page.inner_text('#bidAct')).split('\n')[1][:120])
        # new link: old stops
        await page.click('#auctBody button[data-auct=renew]'); await page.click('#auctBody button[data-auct=renew]'); await page.wait_for_timeout(400)
        d = await db(page); S = auc(d)
        print('new link differs:', S['auctLink'] != tok, '| old capLinks gone:', ('capLinks/'+tok) not in d)
        await a.reload(); await a.wait_for_timeout(600)
        print('old link page:', (await a.inner_text('body')).strip()[:90])
        tok2 = S['auctLink']
        # reset revokes; restore brings back
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(500)
        d = await db(page); print('after reset, auct link revoked:', ('capLinks/'+tok2) not in d)
        await page.click('#restoreHint button[data-restore]'); await page.click('#restoreHint button[data-restore]'); await page.wait_for_timeout(800)
        d = await db(page); print('after restore, auct link back:', d.get('capLinks/'+tok2, {}).get('team'))
        await a.goto(URL + 'auctioneer.html#' + tok2); await a.wait_for_timeout(700)
        print('restored link works:', await state(a))
        # light theme look
        await page.click('#auction [data-theme=bright]'); await a.wait_for_timeout(500)
        await a.screenshot(path='/home/claude/test/v-light.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
