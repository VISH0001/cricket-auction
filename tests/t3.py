import asyncio
from playwright.async_api import async_playwright
URL='http://localhost:8765/'
MOCK='/home/claude/test/mock/'
async def setup_routes(ctx):
    async def h(route):
        name = route.request.url.rsplit('/',1)[1]
        await route.fulfill(path=MOCK+name, content_type='text/javascript', headers={'Access-Control-Allow-Origin':'*'})
    await ctx.route('https://www.gstatic.com/firebasejs/**', h)
    # the app's Cloudflare database/sign-in speak the same language as the Firebase mocks: use those for
    # tests of the app's own logic (MOCK_CLOUD = False tests the real thing against wrangler dev)
    if globals().get('MOCK_CLOUD', True):
        async def hc(route):
            name = route.request.url.split('?')[0].rsplit('/',1)[1]
            mock = {'cloud-auth.js':'firebase-auth.js', 'cloud-db.js':'firebase-firestore.js'}[name]
            await route.fulfill(path=MOCK+mock, content_type='text/javascript')
        await ctx.route('**/cloud-auth.js*', hc)
        await ctx.route('**/cloud-db.js*', hc)
    async def fcss(route): await route.fulfill(path='/home/claude/test/fonts/fonts.css', content_type='text/css')
    async def ffile(route): await route.fulfill(path='/home/claude/test/fonts/'+route.request.url.rsplit('/',1)[1], content_type='font/woff2', headers={'Access-Control-Allow-Origin':'*'})
    await ctx.route('https://fonts.googleapis.com/**', fcss)
    await ctx.route('https://fonts.gstatic.com/**', ffile)
# Control panel tabs: before clicking or filling something on a hidden tab, open that tab (as a person would).
from playwright.async_api import Page as _Page
if not getattr(_Page, '_tabs_patched', False):
    _orig_click, _orig_fill = _Page.click, _Page.fill
    async def _open_tab(self, sel):
        try:
            await self.evaluate("""s => { const e = document.querySelector(s); const p = e && e.closest('.tpanel.hide'); if (p) document.getElementById('tab-' + p.id.slice(3)).click(); }""", sel)
        except Exception: pass
    async def _click(self, sel, *a, **k): await _open_tab(self, sel); return await _orig_click(self, sel, *a, **k)
    async def _fill(self, sel, *a, **k): await _open_tab(self, sel); return await _orig_fill(self, sel, *a, **k)
    _Page.click, _Page.fill, _Page._tabs_patched = _click, _fill, True
    def _wrap(name):
        orig = getattr(_Page, name)
        async def w(self, sel, *a, **k): await _open_tab(self, sel); return await orig(self, sel, *a, **k)
        setattr(_Page, name, w)
    for _n in ['check', 'uncheck', 'inner_text', 'select_option', 'press', 'focus']: _wrap(_n)

async def devcode(p):
    # the code the local server hands back in test mode (DEV_SHOW_CODE), shown on the sign-in screen
    import re as _re
    for _ in range(30):
        t = await p.inner_text('#authMsg') if await p.is_visible('#authMsg') else ''
        m = _re.search(r'code is (\d{6})', t)
        if m: return m.group(1)
        await p.wait_for_timeout(100)
    return '123456'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':900}); await setup_routes(ctx)
        errs=[]
        page = await ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: m.type=='error' and errs.append('console:'+m.text))
        await page.goto(URL + 'app.html'); await page.wait_for_timeout(400)
        # leftover data from the first version in this browser
        await page.evaluate("""localStorage.setItem('cricketAuction.v1', JSON.stringify({v:1,phase:'auction',name:'Old Local Cup',purse:5000,inc:50,unit:'pts',teams:[{id:'t1',name:'A',color:'#c8232b'},{id:'t2',name:'B',color:'#1f5fd1'}],current:null,sold:[{name:'X',role:'',base:100,price:300,team:'t1',t:1}],unsold:[],flash:null,updated:1}))""")
        print('view1 auth visible:', await page.is_visible('#authView'))
        await page.screenshot(path='/home/claude/test/a1-auth.png')
        # wrong password on non-existent account
        await page.fill('#aEmail','vishal@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(300)
        print('auth msg:', await page.inner_text('#authMsg'))
        await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        print('list visible:', await page.is_visible('#listView'), '| sub:', await page.inner_text('#tSub'))
        print('import note:', await page.inner_text('#importNote'))
        await page.fill('#newName','Society Cup 2027'); await page.click('#newForm button'); await page.wait_for_timeout(400)
        print('setup visible:', await page.is_visible('#setup'), '| url:', page.url)
        await page.fill('#sTeams','5'); await page.fill('#tn0','Kolkata XI'); await page.wait_for_timeout(700)
        await page.click('#startBtn'); await page.wait_for_timeout(200)
        async with page.expect_popup() as pi: await page.click('#openProj')
        pop = await pi.value; pop.on('pageerror', lambda e: errs.append('POP:'+str(e)))
        await pop.set_viewport_size({'width':1920,'height':1080}); await pop.wait_for_timeout(600)
        print('popup proj visible:', await pop.is_visible('#proj'))
        await page.fill('#pName','Virat Sharma'); await page.fill('#pBase','200'); await page.click('#bringBtn')
        for t in ['t2','t4','t1']: await page.click(f'button[data-team={t}]')
        await pop.wait_for_timeout(500)
        print('popup bid:', await pop.inner_text('.bidbox .amt'), await pop.inner_text('.bidbox .who'))
        # second "device": separate browser context sharing the mock DB? contexts don't share localStorage -> emulate by another tab
        t2 = await ctx.new_page(); await t2.set_viewport_size({'width':1920,'height':1080})
        await t2.goto(URL + 'app.html'); await t2.wait_for_timeout(500)
        print('tab2 list text:', (await t2.inner_text('#aList')).replace('\n',' | ')[:160])
        await t2.click('#aList button[data-proj]'); await t2.wait_for_timeout(500)
        print('tab2 proj:', await t2.is_visible('#proj'), await t2.inner_text('.nm'))
        await page.click('#soldBtn'); await t2.wait_for_timeout(500)
        await t2.screenshot(path='/home/claude/test/a2-sold.png')
        print('tab2 flash:', (await t2.inner_text('.flash')).replace('\n',' '))
        await page.click('#homeBtn'); await page.wait_for_timeout(300)
        await page.screenshot(path='/home/claude/test/a3-list.png', full_page=True)
        await page.click('#importBtn'); await page.wait_for_timeout(400)
        print('imported view:', await page.inner_text('#tTitle'), '|', await page.inner_text('#tSub'))
        await page.click('#homeBtn'); await page.wait_for_timeout(300)
        n_before = await page.locator('.acard').count()
        dels = page.locator('#aList button[data-del]')
        await dels.nth(1).click(); await page.wait_for_timeout(100); await dels.nth(1).click(); await page.wait_for_timeout(300)
        print('cards before/after delete:', n_before, await page.locator('.acard').count())
        await page.click('#outBtn'); await page.wait_for_timeout(300)
        print('after sign out auth visible:', await page.is_visible('#authView'))
        # another user can't see Vishal's auctions
        await page.fill('#aEmail','other@example.com'); await page.click('#sendBtn'); await page.fill('#aCode', await devcode(page)); await page.wait_for_timeout(400)
        print('other user list:', await page.inner_text('#aList'))
        print('writes:', await page.evaluate('window.__writes'), '| errors:', errs)
        await b.close()
asyncio.run(main())
