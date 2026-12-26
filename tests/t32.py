import asyncio, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])

DB = "JSON.parse(localStorage.getItem('mockDb')||'{}')"

async def db(page):
    return json.loads(await page.evaluate(f"JSON.stringify({DB})"))

def auctions(d):
    return {k.split('/')[-1]: v for k, v in d.items() if '/auctions/' in k}

async def sell(page, sn, team, unsold=False):
    await page.fill('#snIn', str(sn)); await page.click('#snForm button'); await page.wait_for_timeout(250)
    if unsold:
        await page.click('#unsoldBtn')
    else:
        await page.click(f'button[data-team={team}]'); await page.wait_for_timeout(150)
        await page.click('#soldBtn')
    await page.wait_for_timeout(250)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':1000}); await setup_routes(ctx)
        errs = []; page = await ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL + 'app.html'); await page.wait_for_timeout(300)
        await page.fill('#aEmail','v@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        await page.fill('#newName','IISc Premier League'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        await page.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await page.wait_for_timeout(400)
        await page.click('#startBtn'); await page.fill('#swIn','0'); await page.wait_for_timeout(300)
        await page.click('button[data-act=make]'); await page.wait_for_timeout(400)
        await sell(page, 1, 't1'); await sell(page, 2, 't2'); await sell(page, 3, None, unsold=True)
        d = await db(page); A = auctions(d); aid = list(A)[0]; orig = A[aid]
        links = orig['links']; print('before reset: sold', len(orig['sold']), 'unsold', len(orig['unsold']), 'links', len(links))
        print('capLinks active before:', all(('capLinks/'+t) in d for t in links.values()))

        # --- reset (two taps)
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(500)
        d = await db(page); A = auctions(d)
        copies = {k: v for k, v in A.items() if v.get('backup')}
        print('after reset: docs', len(A), '| copies', len(copies))
        cid, c = next(iter(copies.items()))
        print('copy keeps: sold', len(c['sold']), 'unsold', len(c['unsold']), 'links same', c['links'] == links, '| backupOf ok', c['backupOf'] == aid, '| keep', c['keep'], '| expires in days', round((c['expiresAt'] - c['backupAt']) / 86400000, 2))
        print('original reset: phase', A[aid]['phase'], 'sold', len(A[aid]['sold']), 'links', A[aid].get('links'), 'liveId kept', A[aid].get('liveId') == orig['liveId'])
        print('capLinks revoked:', not any(('capLinks/'+t) in d for t in links.values()))
        print('toast:', (await page.text_content('#toast') if await page.query_selector('#toast') else '')[:120])
        print('restore banner visible:', await page.is_visible('#restoreHint'), '|', (await page.text_content('#restoreHint')).strip()[:110])
        await page.screenshot(path='/home/claude/test/r-banner.png')

        # captain link now inactive
        cap = await ctx.new_page(); cap.on('pageerror', lambda e: errs.append('CAP:'+str(e)))
        tok = links['t1']
        await cap.goto(URL + 'captain.html#' + tok); await cap.wait_for_timeout(600)
        print('captain page after reset:', (await cap.inner_text('body')).strip()[:90].replace('\n', ' '))

        # --- list view shows copy
        await page.click('#homeBtn'); await page.wait_for_timeout(400)
        print('main list cards:', await page.locator('#aList .acard').count(), '| copies card visible:', await page.is_visible('#backupCard'))
        print('copy row:', (await page.text_content('#bList')).strip().replace('\n', ' ')[:200])
        await page.screenshot(path='/home/claude/test/r-list.png', full_page=True)

        # --- restore from list (two taps)
        await page.click(f'#bList button[data-restore="{cid}"]'); await page.wait_for_timeout(150)
        print('armed text:', await page.text_content(f'#bList button[data-restore="{cid}"]'))
        await page.click(f'#bList button[data-restore="{cid}"]'); await page.wait_for_timeout(700)
        d = await db(page); A = auctions(d)
        print('after restore: docs', len(A), '| phase', A[aid]['phase'], '| sold', len(A[aid]['sold']), '| unsold', len(A[aid]['unsold']), '| links same', A[aid].get('links') == links, '| url has aid', aid in page.url)
        print('capLinks back:', all(d.get('capLinks/'+t, {}).get('liveId') == orig['liveId'] for t in links.values()))
        print('control shows auction:', await page.is_visible('#auction'), '| sold list:', (await page.text_content('#soldList') or '').strip()[:60].replace('\n',' ') if await page.query_selector('#soldList') else '')
        await cap.reload(); await cap.wait_for_timeout(800)
        print('captain page after restore:', (await cap.inner_text('body')).strip()[:90].replace('\n', ' '))

        # --- reset again, restore from the banner
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(500)
        await page.click('#restoreHint button[data-restore]'); await page.wait_for_timeout(100)
        print('banner armed:', await page.text_content('#restoreHint button[data-restore]'))
        await page.click('#restoreHint button[data-restore]'); await page.wait_for_timeout(700)
        d = await db(page); A = auctions(d)
        print('banner restore: phase', A[aid]['phase'], 'sold', len(A[aid]['sold']), '| copies left', sum(1 for v in A.values() if v.get('backup')), '| banner hidden', not await page.is_visible('#restoreHint'))

        # --- reset again, restore banner shows, then start + reset with nothing sold saves no copy
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(400)
        await page.click('#startBtn'); await page.wait_for_timeout(300)
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(400)
        d = await db(page); A = auctions(d)
        print('copies after resetting an auction with sales, then one with nothing sold:', sum(1 for v in A.values() if v.get('backup')))
        # hide button
        await page.click('#restoreHint button[data-hide]'); await page.wait_for_timeout(200)
        print('hide works:', not await page.is_visible('#restoreHint'))
        w1 = await page.evaluate('window.__writes||0'); await page.wait_for_timeout(1500); w2 = await page.evaluate('window.__writes||0')
        print('writes while idle (should be 0):', w2 - w1, '| copies now', sum(1 for v in auctions(await db(page)).values() if v.get('backup')))

        # --- expiry: make the copy 8 days old, reload, it's gone
        await page.evaluate("""(()=>{const d=JSON.parse(localStorage.getItem('mockDb'));for(const k in d){if(d[k].backup){d[k].backupAt-=8*864e5;d[k].expiresAt=Date.now()-864e5;}}localStorage.setItem('mockDb',JSON.stringify(d));})()""")
        print('step: expiry set'); await cap.close()
        await page.click('#homeBtn'); print('step: home'); await page.wait_for_timeout(300); await page.reload(); print('step: reloaded'); await page.wait_for_timeout(700)
        d = await db(page); A = auctions(d)
        print('expired copy deleted on load:', sum(1 for v in A.values() if v.get('backup')) == 0, '| copies card hidden:', not await page.is_visible('#backupCard'))

        # --- finished auction: all players presented -> copy kept forever
        await page.fill('#newName','Tiny Cup'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        csv = 'S.No,Name,Details,Role\n1,Asha,,Batter\n2,Ravi,,Bowler\n3,Kiran,,All-rounder\n'
        open('/home/claude/test/tiny.csv','w').write(csv)
        await page.set_input_files('#poolFile', '/home/claude/test/tiny.csv'); await page.wait_for_timeout(400)
        await page.click('#startBtn'); await page.fill('#swIn','0'); await page.wait_for_timeout(300)
        await sell(page, 1, 't1'); await sell(page, 2, 't2'); await sell(page, 3, None, unsold=True)
        await page.click('#resetBtn'); await page.click('#resetBtn'); await page.wait_for_timeout(500)
        d = await db(page); A = auctions(d)
        fin = [v for v in A.values() if v.get('backup')]
        print('finished copy: count', len(fin), '| keep', fin[0]['keep'], '| expiresAt', fin[0]['expiresAt'])
        # pretend it's 30 days old -> still kept
        await page.evaluate("""(()=>{const d=JSON.parse(localStorage.getItem('mockDb'));for(const k in d){if(d[k].backup){d[k].backupAt-=30*864e5;}}localStorage.setItem('mockDb',JSON.stringify(d));})()""")
        await page.click('#homeBtn'); await page.reload(); await page.wait_for_timeout(700)
        print('finished copy row:', (await page.text_content('#bList')).strip().replace('\n',' ')[:160])
        # manual delete (two taps)
        fid = await page.get_attribute('#bList button[data-del]', 'data-del')
        await page.click('#bList button[data-del]'); await page.wait_for_timeout(100)
        print('delete armed:', await page.text_content('#bList button[data-del]'))
        await page.click('#bList button[data-del]'); await page.wait_for_timeout(400)
        d = await db(page); A = auctions(d)
        print('deleted manually:', fid not in A, '| main auctions still there:', sum(1 for v in A.values() if not v.get('backup')))
        tiny = [v for v in A.values() if v.get('name') == 'Tiny Cup'][0]
        print('logo/links untouched for Tiny Cup: liveId', bool(tiny.get('liveId')))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
