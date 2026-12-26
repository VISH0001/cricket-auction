# Handing an auction to someone by email: the organiser transfers it, keeps managing it (Shared by you), the new
# owner signs in and runs it, captain links keep working, the owner removes the organiser's access, take back,
# step away, and nobody else can use any of it. Run against wrangler dev (DEV_SHOW_CODE, CODE_RESEND_WAIT 2).
import asyncio, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False
ADMIN = 'organiser@example.com'; OWNER = 'new.owner@x.com'

async def signin(b, errs, tag, email, w=1300, h=900):
    C = await b.new_context(viewport={'width':w, 'height':h}); await setup_routes(C)
    p = await C.new_page(); p.on('pageerror', lambda e: errs.append(tag + ':' + str(e)))
    await p.goto(B + '/app.html'); await p.wait_for_timeout(900)
    await p.fill('#aEmail', email); await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1800)
    return p

async def new_auction(p, name, start=True):
    await p.fill('#newName', name); await p.click('#newForm button'); await p.wait_for_timeout(1300)
    aid = p.url.split('a=')[1].split('&')[0].split('#')[0]
    if start:
        await p.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await p.wait_for_timeout(800)
        await p.click('#startBtn'); await p.wait_for_timeout(1000); await p.fill('#swIn', '0')
    return aid

async def home(p):
    await p.goto(B + '/app.html'); await p.wait_for_timeout(1500)

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        pa = await signin(b, errs, 'A', ADMIN)
        aid = await new_auction(pa, 'Transfer Cup')
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        await pa.click('button[data-act=make]'); await pa.wait_for_timeout(1200)
        caps = await pa.eval_on_selector_all('#capBody .url', 'us => us.map(u => u.textContent)')
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        print('made: captain links', len(caps), '| sheet link', bool(sheet))

        # 1. My auctions -> Transfer -> organiser view, form focused
        await home(pa)
        print('Transfer button on own auction:', await pa.locator('#aList button[data-xfer]').count() >= 1, '| Shared by you hidden:', not await pa.is_visible('#sharedCard'))
        await pa.click(f'#aList button[data-xfer="{aid}"]'); await pa.wait_for_timeout(1800)
        print('organiser view at transfer form:', await pa.is_visible('#admWho'), '| focus:', await pa.evaluate('document.activeElement.id'))
        print('who card:', (await pa.inner_text('#admWho'))[:120].replace('\n', ' | '))
        await pa.click('#admXfer button[type=submit]'); await pa.wait_for_timeout(300)
        print('empty email:', await pa.inner_text('#admXferMsg'))
        await pa.fill('#admXferEmail', ADMIN.upper()); await pa.click('#admXfer button[type=submit]'); await pa.wait_for_timeout(300)
        print('own email (already there):', await pa.inner_text('#admXferMsg'))
        await pa.fill('#admXferEmail', ' New.Owner@X.com '); await pa.click('#admXfer button[type=submit]'); await pa.wait_for_timeout(400)
        print('confirm:', await pa.inner_text('#admConfirmH'), '|', await pa.inner_text('#admConfirmLead'))
        print('  items:', (await pa.inner_text('#admConfirmList')).replace('\n', ' | '))
        print('  yes button:', await pa.inner_text('#admConfirmYes'))
        await pa.screenshot(path='/home/claude/test/s66-confirm.png')
        await pa.click('#admConfirmNo'); await pa.wait_for_timeout(300)
        r = await pa.evaluate(f"fetch('/api/admin/auctions?uid='+'x',{{headers:{{Authorization:'Bearer '+localStorage.getItem('ca_session')}}}}).then(r=>r.status)")
        await pa.click('#admXfer button[type=submit]'); await pa.wait_for_timeout(300); await pa.click('#admConfirmYes'); await pa.wait_for_timeout(2500)
        print('after transfer tip:', await pa.inner_text('#tip'))
        print('now on:', await pa.inner_text('#admH'), '|', (await pa.inner_text('#admLead'))[:60])
        print('who card now:', (await pa.inner_text('#admWho'))[:150].replace('\n', ' | '))
        print('manage buttons:', await pa.locator('#admWho button[data-adm]').all_inner_texts())
        await pa.screenshot(path='/home/claude/test/s66-after.png', full_page=True)

        # 2. organiser's My auctions: gone from theirs, listed under Shared by you
        await home(pa)
        mine = await pa.inner_text('#aList')
        print('gone from Your auctions:', 'Transfer Cup' not in mine, '| Shared by you:', await pa.is_visible('#sharedCard'))
        print('  entry:', (await pa.inner_text('#sList')).replace('\n', ' | ')[:200])
        await pa.screenshot(path='/home/claude/test/s66-shared.png', full_page=True)

        # 3. the new owner signs in with a code and finds it
        po = await signin(b, errs, 'O', OWNER, 390, 844)
        print('owner list:', (await po.inner_text('#aList')).replace('\n', ' | ')[:200])
        await po.click('#aList button[data-open]'); await po.wait_for_timeout(1800)
        print('owner opened:', await po.is_visible('#auction'), await po.inner_text('#tTitle'), '| banner:', (await po.inner_text('#shareBar'))[:80].replace('\n', ' | '))
        await po.screenshot(path='/home/claude/test/s66-owner.png')
        await home(po)

        # 4. organiser opens it from Shared by you and runs it; captain link still works
        await pa.click('#sList button[data-sopen]'); await pa.wait_for_timeout(2200)
        print('organiser managing:', await pa.is_visible('#auction'), '| sub:', await pa.inner_text('#tSub'))
        print('  banner:', (await pa.inner_text('#shareBar'))[:90].replace('\n', ' | '), '| url has owner:', '&o=' in pa.url)
        await pa.screenshot(path='/home/claude/test/s66-managing.png')
        C = await b.new_context(viewport={'width':390, 'height':844}); await setup_routes(C)
        cp = await C.new_page(); cp.on('pageerror', lambda e: errs.append('C:' + str(e))); await cp.goto(caps[1]); await cp.wait_for_timeout(2500)
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '2'); await pa.click('#snForm button'); await pa.wait_for_timeout(1500)
        print('captain sees the player the organiser put up:', (await cp.inner_text('body'))[:0] == '' and await cp.is_enabled('#bidBtn'))
        await cp.click('#bidBtn'); await pa.wait_for_timeout(2500)
        lead = await pa.inner_text('#bids') if await pa.is_visible('#bids') else ''
        print('captain bid accepted by the organiser’s panel:', await pa.locator('#bids button.lead, #bids button[aria-pressed=true]').count() >= 1 or 'Lead' in await pa.inner_text('#tp-bid'))
        await pa.click('#soldBtn'); await pa.wait_for_timeout(1800)
        S2 = await b.new_context(viewport={'width':1280, 'height':900}); await setup_routes(S2)
        sh = await S2.new_page(); await sh.goto(sheet); await sh.wait_for_timeout(2500)
        print('live sheet after the sale (shows a sold player):', await sh.locator('tr.sold, .sold').count() >= 1)
        # the owner sees the organiser's sale
        await po.click('#aList button[data-open]'); await po.wait_for_timeout(1800)
        print('owner sees the sale:', '1 sold' in await po.inner_text('#tSub'))

        # 5. a normal account can't use any of it
        r = await po.evaluate(f"fetch('/api/admin/transfer',{{method:'POST',headers:{{Authorization:'Bearer '+localStorage.getItem('ca_session'),'Content-Type':'application/json'}},body:JSON.stringify({{uid:'x',id:'{aid}',email:'a@b.co'}})}}).then(r=>r.status)")
        r2 = await po.evaluate(f"Promise.all(['takeback','leave'].map(k=>fetch('/api/admin/'+k,{{method:'POST',headers:{{Authorization:'Bearer '+localStorage.getItem('ca_session')}},body:JSON.stringify({{uid:'x',id:'{aid}'}})}}).then(r=>r.status)))")
        print('owner refused on transfer/takeback/leave:', r, r2)

        # 6. the owner removes the organiser's access: the organiser's open panel stops at once
        await po.click('#shareBar button[data-share=remove]'); await po.wait_for_timeout(200)
        print('owner remove armed:', await po.inner_text('#shareBar button[data-share=remove]'))
        await po.click('#shareBar button[data-share=remove]'); await po.wait_for_timeout(2000)
        print('owner banner gone:', not await po.is_visible('#shareBar'), '| tip:', await po.inner_text('#tip'))
        print('organiser panel now:', await pa.is_visible('#missingView'), '|', await pa.inner_text('#missNote'))
        await pa.screenshot(path='/home/claude/test/s66-removed.png')
        await pa.reload(); await pa.wait_for_timeout(2000)
        print('reopening refused:', await pa.is_visible('#missingView'))
        # the owner still runs it
        await po.click('#tab-bid'); await po.fill('#snIn', '3'); await po.click('#snForm button'); await po.wait_for_timeout(1200)
        print('owner still runs it (player up):', 'Unsold' in await po.inner_text('#tp-bid') or await po.is_visible('#unsoldBtn'))
        await home(pa)
        print('Shared by you shows access removed:', 'removed your access' in await pa.inner_text('#sList'), '| buttons:', await pa.locator('#sList button').all_inner_texts())
        await pa.click('#sList button[data-sact]'); await pa.wait_for_timeout(200); await pa.click('#sList button[data-sact]'); await pa.wait_for_timeout(1800)
        print('removed from list:', await pa.locator('#sList .acard').count() == 0, '| msg:', await pa.inner_text('#sharedMsg'))

        # 7. take it back from Shared by you
        bid2 = await new_auction(pa, 'Back Cup', start=False)
        await home(pa)
        await pa.click(f'#aList button[data-xfer="{bid2}"]'); await pa.wait_for_timeout(1500)
        await pa.fill('#admXferEmail', OWNER); await pa.click('#admXfer button[type=submit]'); await pa.wait_for_timeout(300); await pa.click('#admConfirmYes'); await pa.wait_for_timeout(2500)
        await home(po); await po.wait_for_timeout(500)
        print('owner has Back Cup:', 'Back Cup' in await po.inner_text('#aList'))
        await home(pa)
        await pa.click(f'#sList button[data-sact="back:{bid2}"]'); await pa.wait_for_timeout(200)
        print('take back armed:', await pa.inner_text(f'#sList button[data-sact="back:{bid2}"]'))
        await pa.click(f'#sList button[data-sact="back:{bid2}"]'); await pa.wait_for_timeout(2500)
        print('taken back:', await pa.inner_text('#sharedMsg'), '| in Your auctions:', 'Back Cup' in await pa.inner_text('#aList'))
        await po.wait_for_timeout(800)
        print('gone from owner list:', 'Back Cup' not in await po.inner_text('#aList'))
        await pa.click(f'#aList button[data-open="{bid2}"]'); await pa.wait_for_timeout(1500)
        print('own again (no banner, no owner in url):', not await pa.is_visible('#shareBar'), '&o=' not in pa.url)

        # 8. step away from the auction page banner
        await home(pa)
        await pa.click(f'#aList button[data-xfer="{bid2}"]'); await pa.wait_for_timeout(1500)
        await pa.fill('#admXferEmail', 'third@x.com'); await pa.click('#admXfer button[type=submit]'); await pa.wait_for_timeout(300); await pa.click('#admConfirmYes'); await pa.wait_for_timeout(2500)
        await pa.click('#admWho button[data-adm=openm]'); await pa.wait_for_timeout(2000)
        print('managing third:', await pa.inner_text('#tSub'))
        await pa.click('#shareBar button[data-share=leave]'); await pa.wait_for_timeout(200); await pa.click('#shareBar button[data-share=leave]'); await pa.wait_for_timeout(2500)
        print('stepped away -> list:', await pa.is_visible('#listView'), '| tip:', await pa.inner_text('#tip'), '| shared list empty:', await pa.locator('#sList .acard').count() == 0)
        third = await pa.evaluate("""async () => { const h = {Authorization:'Bearer '+localStorage.getItem('ca_session')};
          const us = (await (await fetch('/api/admin/users',{headers:h})).json()).users; const t = us.find(u => u.email === 'third@x.com');
          const as = (await (await fetch('/api/admin/auctions?uid='+t.uid,{headers:h})).json()).auctions; return as.map(a => [a.name, a.mgrs]); }""")
        print('third@x.com has it, no managers:', third)

        # 9. a normal account can't open someone else's auction with &o=
        oid = (await po.evaluate("fetch('/api/auth/me',{headers:{Authorization:'Bearer '+localStorage.getItem('ca_session')}}).then(r=>r.json())"))['user']['uid']
        P3 = await signin(b, errs, 'P', 'snoop@x.com')
        await P3.goto(B + f'/app.html?a={aid}&o={oid}'); await P3.wait_for_timeout(2000)
        print('snoop with &o= gets not found:', await P3.is_visible('#missingView'))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
