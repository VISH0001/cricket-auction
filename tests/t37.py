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
        print('list view, list listener on:', await page.evaluate("window.__listen['users/uid_v_example_com/auctions']"))
        await page.fill('#newName','IISc Premier League'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        print('setup, list listener on:', await page.evaluate("window.__listen['users/uid_v_example_com/auctions']"))
        await page.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await page.wait_for_timeout(400)
        await page.click('#startBtn'); await page.fill('#swIn','0'); await page.wait_for_timeout(300)
        print('auction, list listener on:', await page.evaluate("window.__listen['users/uid_v_example_com/auctions']"))
        await page.click('button[data-act=make]'); await page.wait_for_timeout(400)
        S = auc(await db(page)); live = S['liveId']
        sh = await ctx.new_page(); sh.on('pageerror', lambda e: errs.append('SH:'+str(e)))
        await sh.goto(URL + 'sheet.html#' + live); await sh.wait_for_timeout(700)
        print('sheet listens to:', await sh.evaluate("JSON.stringify(window.__listen)"))
        cap = await ctx.new_page(); cap.on('pageerror', lambda e: errs.append('CAP:'+str(e)))
        await cap.goto(URL + 'captain.html#' + S['links']['t1']); await cap.wait_for_timeout(600)
        await page.fill('#snIn','2'); await page.click('#snForm button'); await page.wait_for_timeout(500)
        r0 = await sh.evaluate("JSON.stringify(window.__reads)"); c0 = await cap.evaluate("JSON.stringify(window.__reads)")
        board0 = (await db(page)).get(f'live/{live}_board')
        print('board doc: current', board0['current'], '| has bid fields:', 'bid' in json.dumps(board0['current']))
        print('sheet block:', await sh.inner_text('#sBlock'))
        for t in ['t2','t3','t4','t2','t3','t4','t2','t3']:
            await page.click(f'button[data-team={t}]'); await page.wait_for_timeout(250)
        r1 = await sh.evaluate("JSON.stringify(window.__reads)"); c1 = await cap.evaluate("JSON.stringify(window.__reads)")
        print('8 bids -> sheet reads before/after:', r0, r1)
        print('8 bids -> captain reads before/after:', c0, c1)
        print('board unchanged by bids:', (await db(page)).get(f'live/{live}_board') == board0)
        await page.click('#soldBtn'); await page.wait_for_timeout(600)
        print('after SOLD sheet reads:', await sh.evaluate("JSON.stringify(window.__reads)"))
        print('sheet shows sold row:', (await sh.inner_text('#sRows')).split('\n')[0:3], '| block hidden:', not await sh.is_visible('#sBlock'))
        # fallback: delete board doc -> sheet uses full live doc
        await page.evaluate(f"(()=>{{const d=JSON.parse(localStorage.getItem('mockDb'));delete d['live/{live}_board'];localStorage.setItem('mockDb',JSON.stringify(d));}})()")
        await sh.wait_for_timeout(500)
        print('fallback listens:', await sh.evaluate("JSON.stringify(window.__listen)"))
        await page.fill('#snIn','3'); await page.click('#snForm button'); await page.wait_for_timeout(600)
        print('board rewritten on next change:', (await db(page)).get(f'live/{live}_board', {}).get('current'), '| sheet listens:', await sh.evaluate("JSON.stringify(window.__listen)"))
        # whileVisible: hidden for > grace -> listener stops; visible again -> back
        res = await cap.evaluate("""(async()=>{
          const m = await import('./shared.js'); let on = 0, starts = 0;
          let hidden = false; Object.defineProperty(document, 'hidden', {configurable:true, get:()=>hidden});
          m.whileVisible(() => { on++; starts++; return () => on--; }, 150);
          hidden = true; document.dispatchEvent(new Event('visibilitychange'));
          await new Promise(r=>setTimeout(r,80)); const midway = on;
          await new Promise(r=>setTimeout(r,150)); const after = on;
          hidden = false; document.dispatchEvent(new Event('visibilitychange'));
          return {midway, after, back:on, starts};
        })()""")
        print('whileVisible:', res)
        # reset -> setup: list listener back
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(500)
        print('after reset (setup), list listener on:', await page.evaluate("window.__listen['users/uid_v_example_com/auctions']"), '| banner:', await page.is_visible('#restoreHint'))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
