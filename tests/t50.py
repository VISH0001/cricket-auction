# End to end on the local Cloudflare copy (wrangler dev): accounts, approvals, auction, projector, captain,
# auctioneer, sheet, reset/restore, signing back in with a code.
import asyncio, json, time
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'
MOCK_CLOUD = False
ADMIN = 'organiser@example.com'
async def newctx(b, w=1280, h=1000):
    c = await b.new_context(viewport={'width':w,'height':h}); await setup_routes(c); return c
async def signup(p, email):
    await p.fill('#aEmail', email); await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1200)
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await newctx(b); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:'+str(e)))
        await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(800)
        print('sign-in screen:', await pa.is_visible('#authView'))
        await pa.fill('#aEmail', ADMIN); await pa.click('#sendBtn'); await pa.wait_for_timeout(600)
        print('code step shown:', await pa.is_visible('#codeForm'))
        right = await devcode(pa)
        await pa.fill('#aCode', '000000' if right != '000000' else '111111'); await pa.wait_for_timeout(700)
        print('wrong code:', await pa.inner_text('#authMsg'))
        await pa.fill('#aCode', right); await pa.wait_for_timeout(1500)
        print('organiser signed in -> My auctions:', await pa.is_visible('#listView'), '| approvals card:', await pa.is_visible('#approvalCard'), '| bring-over card:', await pa.is_visible('#migCard'))
        # auction
        await pa.fill('#newName', 'Cloud Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1200)
        print('setup open:', await pa.is_visible('#setup'))
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(700)
        await pa.click('#startBtn'); await pa.fill('#swIn', '0'); await pa.wait_for_timeout(500)
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1500)
        urls = [x.strip() for x in await pa.locator('#capBody .url').all_inner_texts()]
        print('captain links:', len(urls), urls[0][:60] if urls else '')
        # projector in another tab (same account)
        pr = await A.new_page(); await pr.set_viewport_size({'width':1920,'height':1080}); pr.on('pageerror', lambda e: errs.append('PR:'+str(e)))
        await pr.goto(pa.url + '#projector'); await pr.wait_for_timeout(1500)
        print('projector shows:', await pr.is_visible('#proj'))
        # captain on another device
        B = await newctx(b, 390, 844); cb = await B.new_page(); cb.on('pageerror', lambda e: errs.append('CAP:'+str(e)))
        await cb.goto(urls[0]); await cb.wait_for_timeout(1500)
        print('captain page:', (await cb.inner_text('body')).strip().replace('\n',' ')[:80])
        await pa.fill('#snIn', '2'); await pa.click('#snForm button'); await cb.wait_for_timeout(1200)
        print('captain sees player:', (await cb.inner_text('#cPlayer')).replace('\n',' ')[:50])
        await cb.click('#bidBtn'); await cb.wait_for_timeout(1500)
        print('captain bid ->', (await cb.inner_text('#cCur')).replace('\n',' '), '| toast:', await cb.inner_text('#toast'))
        await pa.click('button[data-team=t2]'); await pr.wait_for_timeout(1000)
        print('projector bid:', (await pr.inner_text('#pBid')).replace('\n',' | '))
        print('captain now:', (await cb.inner_text('#cCur')).replace('\n',' '))
        # auctioneer phone
        await pa.click('#auctBody button[data-auct=make]'); await pa.wait_for_timeout(1200)
        aurl = (await pa.inner_text('#auctBody .url')).strip()
        C = await newctx(b, 390, 844); au = await C.new_page(); au.on('pageerror', lambda e: errs.append('AU:'+str(e)))
        await au.goto(aurl); await au.wait_for_timeout(1500)
        print('auctioneer button:', (await au.inner_text('#callBtn')).replace('\n',' '))
        await au.click('#callBtn'); await au.wait_for_timeout(1800)
        print('after auctioneer SOLD:', await au.inner_text('#toast'), '| panel sold list:', (await pa.inner_text('#soldList')).replace('\n',' ')[:60] if await pa.query_selector('#soldList') else '')
        # live sheet
        shref = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        sh = await C.new_page(); sh.on('pageerror', lambda e: errs.append('SH:'+str(e)))
        await sh.goto(shref); await sh.wait_for_timeout(2500)
        rows = (await sh.inner_text('#sRows')).split('\n')
        print('sheet rows:', len(rows), '| sold row:', [r for r in rows if r.startswith('2\t')])
        # reset and restore
        await pa.click('#resetBtn'); await pa.click('#resetBtn'); await pa.wait_for_timeout(1500)
        print('after reset: setup', await pa.is_visible('#setup'), '| restore box:', await pa.is_visible('#restoreHint'))
        await pa.click('#restoreHint button[data-restore]'); await pa.click('#restoreHint button[data-restore]'); await pa.wait_for_timeout(2500)
        print('after restore: auction', await pa.is_visible('#auction'), '| captain link works again:', end=' ')
        await cb.reload(); await cb.wait_for_timeout(1800)
        print((await cb.inner_text('body')).strip().replace('\n',' ')[:60])
        # second person: waits, gets approved, forgets password
        D = await newctx(b); pd = await D.new_page(); pd.on('pageerror', lambda e: errs.append('D:'+str(e)))
        await pd.goto(URL + 'app.html'); await pd.wait_for_timeout(800)
        await signup(pd, 'friend@x.com')
        print('new account sees:', (await pd.inner_text('#accBody')).replace('\n',' ')[:70])
        await pa.click('#homeBtn'); await pa.wait_for_timeout(1500)
        print('organiser card:', (await pa.inner_text('#apBody')).replace('\n',' | ')[:160])
        await pa.click('#apBody button[data-ap=ok]'); await pa.wait_for_timeout(1500)
        print('friend after approval -> My auctions:', await pd.is_visible('#listView'))
        await pd.click('#outBtn'); await pd.wait_for_timeout(700)
        await signup(pd, 'friend@x.com'); await pd.wait_for_timeout(1300)
        print('signs back in with a code:', await pd.is_visible('#listView'))
        print('friend cannot see organiser auctions:', await pd.locator('#aList .acard').count() == 0)
        # a link that never existed
        bad = await B.new_page(); await bad.goto(URL + 'captain.html#nonsenseToken123'); await bad.wait_for_timeout(1500)
        print('bad link:', (await bad.inner_text('body')).strip()[:70])
        await pa.screenshot(path='/home/claude/test/cf-list.png', full_page=True)
        print('errors:', errs)
        await b.close()
asyncio.run(main())
