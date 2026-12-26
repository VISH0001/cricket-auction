# Bid cooldown for everyone: after any bid, no captain can bid until it has passed.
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
        await pa.fill('#newName', 'Cool Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#tab-teams'); await pa.fill('#cdIn', '3'); await pa.wait_for_timeout(500)
        print('cooldown text:', await pa.inner_text('.cdrow span'))
        await pa.click('#tab-links'); await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1200)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        cps = []
        for i in range(3):
            C = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(C)
            p = await C.new_page(); p.on('pageerror', lambda e: errs.append('C:' + str(e))); await p.goto(caps[i]); await p.wait_for_timeout(1500); cps.append(p)
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#pName', 'Test Player'); await pa.click('#bringBtn'); await pa.wait_for_timeout(1800)
        st = lambda p: p.evaluate("() => [document.getElementById('bidBtn').className, document.getElementById('cStatus').textContent]")
        print('before any bid: t2', await st(cps[1]))
        await cps[0].click('#bidBtn'); await pa.wait_for_timeout(1200)
        print('t1 bid:', (await pa.evaluate("() => document.getElementById('bidAct').innerText")).replace('\n', ' / '), '| lead on panel:', await pa.evaluate("document.querySelector('button[data-team].lead') && document.querySelector('button[data-team].lead').dataset.team"))
        print('right after: t2', await st(cps[1]), '| t3', await st(cps[2]))
        # t2 sends a bid anyway, straight to the database, inside the cooldown: refused
        sent = await cps[1].evaluate("() => { document.getElementById('bidBtn').className = 'bid live'; document.getElementById('bidBtn').click(); return document.getElementById('cStatus').textContent; }"); print('t2 forced a bid:', sent); await pa.wait_for_timeout(1200)
        log = await pa.evaluate("() => document.getElementById('bidAct').innerText")
        print('panel log:', log)
        print('still t1 leading:', await pa.evaluate("document.querySelector('button[data-team].lead').dataset.team"))
        await pa.wait_for_timeout(3200)
        print('after the cooldown: t2', await st(cps[1]))
        await cps[1].click('#bidBtn'); await pa.wait_for_timeout(1500)
        print('t2 bid accepted after cooldown:', await pa.evaluate("document.querySelector('button[data-team].lead').dataset.team"))
        print('now t1 waits too:', await st(cps[0]))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
