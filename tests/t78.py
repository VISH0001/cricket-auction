# Visit counts (wrangler dev, with --var VISIT_GAP:5): total visits and unique visitors, seen only by the organiser.
# A visit is one sitting (refresh / other pages don't count again; a new one after 30 minutes away, 5 s here on
# the server); each browser is one visitor; bots, other sites and bad IDs aren't counted; /api/visit answers
# nothing; /api/admin/visits answers only the organiser; a normal user never gets the numbers, anywhere.
# The organiser's own visits are left out: a browser he signs in on is forgotten (earlier visits too) and sends
# nothing more; if someone else signs in on it later, it counts again as a new visitor.
import asyncio, json, time
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'; MOCK_CLOUD = False
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

async def main():
    errs = []
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        api = await pw.request.new_context(base_url=URL, extra_http_headers={'User-Agent': UA})
        async def token(email):
            r = await api.post('api/auth/code/send', data={'email': email}); code = (await r.json())['devCode']
            r = await api.post('api/auth/code/verify', data={'email': email, 'code': code}); return (await r.json())['token']
        org = await token('organiser@example.com'); usr = await token('player@example.com')
        async def stats(tok=None):
            r = await api.get('api/admin/visits', headers={'Authorization': 'Bearer ' + tok} if tok else {})
            return r.status, (await r.json())
        async def counts():
            s, d = await stats(org); assert s == 200, (s, d)
            return (d['all']['visits'], d['all']['visitors'], d['today']['visits'], d['today']['visitors'], d['week']['visits'], d['month']['visitors'])
        async def ctx(ua=UA, **kw):
            c = await b.new_context(user_agent=ua, **({'viewport': {'width': 1280, 'height': 900}} | kw)); await setup_routes(c)
            p = await c.new_page(); p.on('pageerror', lambda e: errs.append(str(e)))
            return c, p
        print('before anyone visits:', await counts())

        # one browser: home page, refresh, guide, app, privacy -> one visit, one visitor
        ca, a = await ctx()
        await a.goto(URL); await a.wait_for_timeout(700)
        await a.reload(); await a.wait_for_timeout(400)
        for pg in ['guide', 'app.html', 'privacy']:
            await a.goto(URL + pg); await a.wait_for_timeout(500)
        print('one browser, 5 page loads:', await counts(), '| id kept:', len(await a.evaluate("localStorage.getItem('bs_vid')") or ''))
        # back after 30 minutes away -> a second visit, still one visitor
        # (closing the tab marks it as just seen, so a new tab makes the last visit look 31 minutes old)
        await a.wait_for_timeout(5200)
        await a.close(); a = await ca.new_page(); a.on('pageerror', lambda e: errs.append(str(e)))
        await a.add_init_script("localStorage.setItem('bs_seen', String(Date.now() - 31 * 60000))")
        await a.goto(URL + 'guide'); await a.wait_for_timeout(700)
        print('same browser back after 30 min:', await counts())
        # the same ID sent again straight away (by hand) isn't counted again
        await a.evaluate("fetch('/api/visit', {method:'POST', body:JSON.stringify({v:localStorage.getItem('bs_vid')})})"); await a.wait_for_timeout(400)
        print('same ID again within the window:', await counts())
        # a tab that comes back into view after 30 minutes away counts once
        await a.wait_for_timeout(5200)
        await a.evaluate("localStorage.setItem('bs_seen', String(Date.now() - 31 * 60000)); document.dispatchEvent(new Event('visibilitychange'))"); await a.wait_for_timeout(600)
        print('tab back in view after 30 min:', await counts())

        # a second browser -> a new visitor
        cb, bp = await ctx()
        await bp.goto(URL + 'sheet.html#nothing-here'); await bp.wait_for_timeout(700)
        print('second browser (live sheet page):', await counts())

        # not counted: a search engine, a headless browser, another site, a bad ID
        cg, g = await ctx('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')
        await g.goto(URL); await g.wait_for_timeout(600)
        ch, h = await ctx(None)  # Playwright's own headless user agent
        await h.goto(URL); await h.wait_for_timeout(600)
        r1 = await api.post('api/visit', data=json.dumps({'v': 'e' * 32}), headers={'Origin': 'https://evil.example', 'Content-Type': 'text/plain'})
        r2 = await api.post('api/visit', data=json.dumps({'v': 'short'}), headers={'Content-Type': 'text/plain'})
        print('bot, headless, other site, bad ID:', await counts(), '| answers:', r1.status, repr(await r1.text()), r2.status, repr(await r2.text()))

        # who may read the counts
        s0, d0 = await stats(); s1, d1 = await stats(usr)
        print('no sign-in ->', s0, d0, '| normal account ->', s1, d1)

        # a normal account in the app: no card, no numbers, no request for them, and ?admin shows nothing
        cn, n = await ctx(); adm = []
        n.on('request', lambda r: '/api/admin/' in r.url and adm.append(r.url))
        await n.goto(URL + 'app.html'); await n.wait_for_timeout(800)
        await n.fill('#aEmail', 'player@example.com'); await n.click('#sendBtn'); await n.fill('#aCode', await devcode(n)); await n.wait_for_timeout(1500)
        html = await n.content()
        print('normal account: list shown', await n.is_visible('#listView'), '| organiser card shown', await n.is_visible('#adminCard'),
              '| tiles empty', (await n.inner_html('#adminVisits')) == '', '| "unique visitors" in page', 'unique visitors' in html)
        await n.goto(URL + 'app.html?admin'); await n.wait_for_timeout(1500)
        html = await n.content()
        print('normal account at ?admin: organiser view shown', await n.is_visible('#adminView'), '| "total visits" in page', 'total visits' in html, '| admin requests', adm)

        # the organiser: tiles on My auctions, the Visitors card in the organiser view
        before = await counts()
        co, o = await ctx()
        await o.goto(URL + 'app.html'); await o.wait_for_timeout(800)
        mid = await counts()
        await o.fill('#aEmail', 'organiser@example.com'); await o.click('#sendBtn'); await o.fill('#aCode', await devcode(o)); await o.wait_for_timeout(1800)
        c = await counts()
        print('organiser: before his browser', before, '| it visits, not signed in', mid, '| signed in', c,
              '| own visit left out', c == before and mid[:2] == (before[0] + 1, before[1] + 1), '| browser marked', await o.evaluate("localStorage.getItem('bs_novisit')"))
        if c != before: errs.append('organiser visit not left out')
        tiles = (await o.inner_text('#adminVisits')).replace('\n', ' ')
        print('organiser My auctions tiles:', await o.is_visible('#adminVisits'), '|', tiles, '| match', tiles.startswith(f'{c[0]} total visits') and f'{c[1]} unique visitors' in tiles)
        await o.screenshot(path='/home/claude/test/v-list.png', full_page=True)
        await o.click('#adminOpen'); await o.wait_for_timeout(1500)
        print('organiser view Visitors card:', (await o.inner_text('#admVisitsCard')).replace('\n', ' | ').replace('\t', ' '))
        await o.screenshot(path='/home/claude/test/v-admin.png')
        # a new visit elsewhere, then Refresh picks it up
        cz, z = await ctx(); await z.goto(URL + 'captain.html#nothing'); await z.wait_for_timeout(700)
        await o.click('#admVisitsCard button[data-adm=vrefresh]'); await o.wait_for_timeout(800)
        print('after a new browser + Refresh:', (await o.inner_text('#admVisits .stats')).replace('\n', ' '), '| api', (await counts())[:2])
        # the organiser's browser back after 30 minutes away (new tab) sends nothing; his ID sent by hand is ignored
        c1 = await counts(); await o.wait_for_timeout(5200)
        o2 = await co.new_page(); o2.on('pageerror', lambda e: errs.append(str(e)))
        await o2.add_init_script("localStorage.setItem('bs_seen', String(Date.now() - 31 * 60000))")
        sent = []; o2.on('request', lambda r: '/api/visit' in r.url and sent.append(r.url))
        await o2.goto(URL + 'guide'); await o2.wait_for_timeout(700)
        await o2.evaluate("fetch('/api/visit', {method:'POST', body:JSON.stringify({v:localStorage.getItem('bs_vid')})})"); await o2.wait_for_timeout(400)
        c2 = await counts()
        print('organiser browser back after 30 min: reports sent', len(sent) - 1, '| counts unchanged', c2 == c1)
        if c2 != c1 or len(sent) != 1: errs.append('organiser later visit counted')
        await o2.close()
        # signing out and someone else signing in on the same page leaves no numbers behind
        await o.click('#admCrumbs button') if await o.is_visible('#admCrumbs button') else None
        await o.goto(URL + 'app.html'); await o.wait_for_timeout(1500)
        await o.click('#outBtn'); await o.wait_for_timeout(800)
        await o.fill('#aEmail', 'player@example.com'); await o.click('#sendBtn'); await o.fill('#aCode', await devcode(o)); await o.wait_for_timeout(1500)
        print('after organiser signs out, normal account on same page: tiles', repr(await o.inner_html('#adminVisits')), '| admin body', repr(await o.inner_html('#adminBody')), '| "unique visitors" in page', 'unique visitors' in await o.content())
        print('  that browser no longer marked:', await o.evaluate("[localStorage.getItem('bs_novisit'), localStorage.getItem('bs_vid')]"))
        # ... so it counts again, as a new visitor
        c3 = await counts(); await o.wait_for_timeout(5200)
        o3 = await co.new_page(); o3.on('pageerror', lambda e: errs.append(str(e)))
        await o3.add_init_script("localStorage.setItem('bs_seen', String(Date.now() - 31 * 60000))")
        await o3.goto(URL + 'guide'); await o3.wait_for_timeout(700)
        c4 = await counts()
        print('  its next visit:', c3[:2], '->', c4[:2], '| counted as new visitor', c4[:2] == (c3[0] + 1, c3[1] + 1))
        if c4[:2] != (c3[0] + 1, c3[1] + 1): errs.append('browser handed back not counted')

        # phone
        c5 = await counts()
        cp, q = await ctx(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        await q.goto(URL + 'app.html'); await q.wait_for_timeout(800)
        await q.fill('#aEmail', 'organiser@example.com'); await q.click('#sendBtn'); await q.fill('#aCode', await devcode(q)); await q.wait_for_timeout(1800)
        print('organiser phone: its visit left out too', await counts() == c5)
        if await counts() != c5: errs.append('organiser phone visit not left out')
        await q.evaluate("document.getElementById('adminCard').scrollIntoView()"); await q.wait_for_timeout(200)
        await q.screenshot(path='/home/claude/test/v-phone-list.png')
        await q.click('#adminOpen'); await q.wait_for_timeout(1500)
        await q.screenshot(path='/home/claude/test/v-phone-admin.png')
        print('phone: no sideways scroll', await q.evaluate('document.documentElement.scrollWidth <= innerWidth'), '| table fits', await q.evaluate("(() => { const t = document.querySelector('#admVisits .tscroll'); return t.scrollWidth <= t.clientWidth; })()"))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
