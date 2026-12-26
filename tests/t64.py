# Email-code sign-in, the organiser view (read-only looking, confirmed edits, conflict refusal), access checks, new look.
# Run against wrangler dev with DEV_SHOW_CODE=true (the code is shown instead of emailed) and the normal 3-minute wait.
import asyncio, json, re
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'
ADMIN = 'organiser@example.com'

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        N = await b.new_context(viewport={'width':1280, 'height':900}); pn = await N.new_page(); pn.on('pageerror', lambda e: errs.append('N:' + str(e)))
        await pn.goto(URL + 'app'); await pn.wait_for_timeout(900)
        print('sign-in:', await pn.is_visible('#authView'), '| intro:', await pn.inner_text('.authintro h2'), '| no password field:', await pn.locator('input[type=password]').count() == 0)
        await pn.screenshot(path='/home/claude/test/s64-signin.png')
        await pn.fill('#aEmail', 'not-an-email'); await pn.click('#sendBtn'); await pn.wait_for_timeout(300)
        print('bad email:', await pn.inner_text('#authMsg'))
        await pn.fill('#aEmail', 'Newbie@X.com'); await pn.click('#sendBtn'); await pn.wait_for_timeout(700)
        code = await devcode(pn)
        print('code step:', await pn.is_visible('#codeForm'), '| sent to:', (await pn.inner_text('#sentTo'))[:60])
        print('resend:', await pn.inner_text('#resendBtn'), '| disabled:', await pn.is_disabled('#resendBtn'))
        await pn.fill('#aCode', '000000' if code != '000000' else '111111'); await pn.wait_for_timeout(700)
        print('wrong code:', await pn.inner_text('#authMsg'))
        await pn.click('#otherEmail'); await pn.click('#sendBtn'); await pn.wait_for_timeout(700)
        print('asking again too soon:', await pn.inner_text('#authMsg'), '| back on code step:', await pn.is_visible('#codeForm'))
        await pn.fill('#aCode', code); await pn.wait_for_timeout(1800)
        print('signed in -> My auctions:', await pn.is_visible('#listView'), '| organiser card hidden for them:', not await pn.is_visible('#adminCard'))
        await pn.fill('#newName', 'Newbie Cup'); await pn.click('#newForm button'); await pn.wait_for_timeout(1300)
        await pn.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pn.wait_for_timeout(800)
        await pn.click('#startBtn'); await pn.wait_for_timeout(1200)
        newbie_url = pn.url
        print('their auction open:', await pn.is_visible('#auction'), await pn.inner_text('#tTitle'))
        # the old password door is shut
        r = await pn.evaluate("fetch('/api/auth/signin',{method:'POST',body:JSON.stringify({email:'a@b.c',password:'x'})}).then(r=>r.status)")
        print('password sign-in refused:', r == 410)
        # a normal account can't use the organiser API
        r = await pn.evaluate("fetch('/api/admin/users',{headers:{Authorization:'Bearer '+localStorage.getItem('ca_session')}}).then(r=>r.status)")
        print('organiser API refused for them:', r == 403)

        A = await b.new_context(viewport={'width':1280, 'height':900}); pa = await A.new_page(); pa.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await pa.goto(URL + 'app'); await pa.wait_for_timeout(800)
        await pa.fill('#aEmail', ADMIN); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        print('organiser signed in:', await pa.is_visible('#listView'), '| organiser card:', await pa.is_visible('#adminCard'), '| old approvals/reset card hidden:', not await pa.is_visible('#approvalCard'))
        await pa.fill('#newName', 'Organiser Own'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        own_url = pa.url
        await pa.click('#homeBtn'); await pa.wait_for_timeout(1000)
        await pa.screenshot(path='/home/claude/test/s64-list.png', full_page=True)
        await pa.click('#adminOpen'); await pa.wait_for_timeout(1500)
        print('organiser view:', await pa.is_visible('#adminView'), '| url:', pa.url.split('/')[-1])
        print('stats:', (await pa.inner_text('#admStats')).replace('\n', ' '))
        print('accounts:', (await pa.inner_text('#admUsers')).replace('\n', ' | ')[:300])
        await pa.screenshot(path='/home/claude/test/s64-admin.png', full_page=True)
        await pa.fill('#admSearch', 'newbie'); await pa.wait_for_timeout(300)
        print('search keeps focus:', await pa.evaluate("document.activeElement.id"), '| rows:', await pa.locator('#admUsers .urow').count())
        # what their auction looks like before the organiser looks
        before = await pn.evaluate("fetch('/api/auth/me',{headers:{Authorization:'Bearer '+localStorage.getItem('ca_session')}}).then(r=>r.json())")
        await pa.click('#admUsers button[data-au]'); await pa.wait_for_timeout(1200)
        print('their auctions:', (await pa.inner_text('#adminBody')).replace('\n', ' | ')[:200])
        await pa.click('#adminBody button[data-ax]'); await pa.wait_for_timeout(1200)
        print('auction page:', await pa.inner_text('#admH'), '|', await pa.inner_text('#admLead'))
        print('sections:', [t for t in await pa.locator('#adminBody .card h2').all_inner_texts()])
        print('players rows:', await pa.locator('#adminBody table').last.locator('tbody tr').count())
        await pa.screenshot(path='/home/claude/test/s64-auction.png', full_page=True)
        # looking changed nothing for them
        await pn.wait_for_timeout(500)
        print('their title unchanged:', await pn.inner_text('#tTitle'))
        # edit: name + team 1, confirm
        await pa.click('#adminBody button[data-adm=edit]'); await pa.wait_for_timeout(500)
        print('edit bar:', (await pa.inner_text('.editbar p'))[:90])
        await pa.fill('#adminBody input[data-ed=name]', 'Newbie Cup 2027')
        await pa.fill('#adminBody input[data-ed="teams.0.name"]', 'Renamed Royals'); await pa.wait_for_timeout(200)
        await pa.click('#adminBody button[data-adm=save]'); await pa.wait_for_timeout(400)
        print('confirm dialog open:', await pa.is_visible('#admConfirm'), '|', (await pa.inner_text('#admConfirmList')).replace('\n', ' | '))
        await pa.click('#admConfirmNo'); await pa.wait_for_timeout(300)
        print('cancel keeps editing, nothing saved:', await pa.is_visible('.editbar'), '| their title:', await pn.inner_text('#tTitle'))
        await pa.click('#adminBody button[data-adm=save]'); await pa.wait_for_timeout(300); await pa.click('#admConfirmYes'); await pa.wait_for_timeout(1500)
        print('saved tip:', await pa.inner_text('#tip'), '| edit bar gone:', not await pa.is_visible('.editbar'))
        print('their open panel took it:', await pn.inner_text('#tTitle'), '| team button:', 'Renamed Royals' in await pn.inner_text('#auction'))
        # conflict: they change something while the organiser is editing
        await pa.click('#adminBody button[data-adm=edit]'); await pa.wait_for_timeout(400)
        await pa.fill('#adminBody input[data-ed=unit]', 'Cr')
        await pn.click('#tabBar [data-tab=teams]') if await pn.locator('#tabBar [data-tab=teams]').count() else None
        await pn.wait_for_timeout(300)
        await pn.fill('#swIn', '2'); await pn.wait_for_timeout(1200)  # their change saves
        await pa.click('#adminBody button[data-adm=save]'); await pa.wait_for_timeout(300); await pa.click('#admConfirmYes'); await pa.wait_for_timeout(1500)
        print('conflict refused:', 'Not saved' in await pa.inner_text('.editbar'), (await pa.inner_text('.editbar .msg')))
        await pa.click('#adminBody button[data-adm=reload]'); await pa.wait_for_timeout(1500)
        print('after reload, view mode:', not await pa.is_visible('.editbar'), '| unit still theirs:', 'Cr' not in await pa.inner_text('#adminBody .kv'))
        # they can't open the organiser's auction, even with its address
        await pn.goto(own_url); await pn.wait_for_timeout(1500)
        print('their view of the organiser auction:', 'not found' in (await pn.inner_text('body')).lower())
        # ?admin does nothing for them
        await pn.goto(URL + 'app?admin'); await pn.wait_for_timeout(1500)
        print('?admin for them shows My auctions:', await pn.is_visible('#listView'), '| organiser view hidden:', not await pn.is_visible('#adminView'))
        # phone look
        P = await b.new_context(viewport={'width':390, 'height':800}, device_scale_factor=2); pp = await P.new_page()
        await pp.goto(URL + 'app'); await pp.wait_for_timeout(900); await pp.screenshot(path='/home/claude/test/s64-phone.png')
        D = await b.new_context(viewport={'width':1280, 'height':900}, color_scheme='dark'); pd = await D.new_page()
        await pd.goto(URL + 'app'); await pd.wait_for_timeout(900); await pd.screenshot(path='/home/claude/test/s64-dark.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
