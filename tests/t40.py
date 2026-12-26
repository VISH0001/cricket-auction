import asyncio, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
DB = "JSON.parse(localStorage.getItem('mockDb')||'{}')"
async def db(page): return json.loads(await page.evaluate(f"JSON.stringify({DB})"))
def auc(d): return [v for k, v in d.items() if '/auctions/' in k and not v.get('backup')][0]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':1000}); await setup_routes(ctx)
        errs=[]; page = await ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL + 'app.html'); await page.wait_for_timeout(300)
        await page.fill('#aEmail','v@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        await page.fill('#newName','IISc Premier League'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        await page.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await page.wait_for_timeout(400)
        await page.click('#startBtn'); await page.fill('#swIn','0'); await page.wait_for_timeout(300)
        await page.click('button[data-act=make]'); await page.wait_for_timeout(500)
        S = auc(await db(page)); live = S['liveId']
        cap = await ctx.new_page(); cap.on('pageerror', lambda e: errs.append('CAP:'+str(e)))
        await cap.goto(URL + 'captain.html#' + S['links']['t1']); await cap.wait_for_timeout(600)
        # sell a few players so the sold list has some size
        for sn, t in [(1,'t2'),(3,'t3'),(4,'t4'),(5,'t2')]:
            await page.fill('#snIn', str(sn)); await page.click('#snForm button'); await page.wait_for_timeout(200)
            await page.click(f'button[data-team={t}]'); await page.wait_for_timeout(150); await page.click('#soldBtn'); await page.wait_for_timeout(200)
        await page.fill('#snIn','2'); await page.click('#snForm button'); await page.wait_for_timeout(500)
        print('fresh player, captain sees:', (await cap.inner_text('#cCur')).replace('\n',' '))
        w0 = await page.evaluate("JSON.stringify(window.__wpath)"); r0 = await cap.evaluate("JSON.stringify(window.__reads)")
        for t in ['t2','t3','t4','t2','t3']:
            await page.click(f'button[data-team={t}]'); await cap.wait_for_timeout(300)
        w1 = await page.evaluate("JSON.stringify(window.__wpath)"); r1 = await cap.evaluate("JSON.stringify(window.__reads)")
        print('writes before/after 5 bids:', w0, '->', w1)
        print('captain reads before/after:', r0, '->', r1)
        print('captain sees:', (await cap.inner_text('#cCur')).replace('\n',' '), '| button:', await cap.inner_text('#bidBtn'))
        d = await db(page)
        print('sizes: live copy', len(json.dumps(d[f'live/{live}'])), 'bytes | bid copy', len(json.dumps(d[f'live/{live}_bid'])), 'bytes')
        # captain bids through the page
        await cap.click('#bidBtn'); await cap.wait_for_timeout(800)
        print('captain bid accepted:', (await cap.inner_text('#cCur')).replace('\n',' '), '| toast:', await cap.inner_text('#toast'))
        # a panel-only change doesn't rewrite the captains' copy
        w2 = json.loads(await page.evaluate("JSON.stringify(window.__wpath)"))
        await page.click('#tsUp'); await page.wait_for_timeout(300)
        w3 = json.loads(await page.evaluate("JSON.stringify(window.__wpath)"))
        print('text-size change -> live copy writes +', w3.get('live/ID',0) - w2.get('live/ID',0), '| auction saves +', w3.get('auction',0) - w2.get('auction',0))
        await page.click('#soldBtn'); await cap.wait_for_timeout(600)
        print('after SOLD, captain:', (await cap.inner_text('#cPlayer')).replace('\n',' ')[:60], '| toast:', await cap.inner_text('#toast'))
        # undo the sale: player back with his bid
        await page.click('#undoSaleBtn'); await cap.wait_for_timeout(700)
        print('after undo sale, captain:', (await cap.inner_text('#cCur')).replace('\n',' '))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
