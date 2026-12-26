# Live sheet: tap a player's photo to see it large (photo only), loaded sharp for the screen; closes with ✕, a tap
# outside, Esc and Back; players without a photo (or a photo that won't load) can't be opened.
# Drive photos are served locally here, at the width asked for, so the test can check the size requested.
import asyncio, io, re
from urllib.parse import urlparse, parse_qs
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
B = 'http://127.0.0.1:8787'; MOCK_CLOUD = False

BASE = Image.new('RGB', (2400, 3000), (40, 70, 140)); d = ImageDraw.Draw(BASE)
for i in range(0, 2400, 60): d.line([(i, 0), (i, 3000)], fill=(200, 210, 230), width=3)
for j in range(0, 3000, 60): d.line([(0, j), (2400, j)], fill=(200, 210, 230), width=3)
d.ellipse([600, 700, 1800, 1900], fill=(230, 180, 140))
asked = []
BROKEN = set()
async def drive_routes(ctx):
    async def h(route):
        u = route.request.url
        m = re.search(r'sz=w(\d+)', u) or re.search(r'=w(\d+)$', u)
        pid = (parse_qs(urlparse(u).query).get('id') or [u.split('/d/')[-1].split('=')[0]])[0]
        w = int(m.group(1)) if m else 800
        asked.append((pid, w, 'thumb' if 'thumbnail' in u else 'lh3'))
        if pid in BROKEN: return await route.fulfill(status=404, body='')
        im = BASE.resize((w, int(w * 1.25))); buf = io.BytesIO(); im.save(buf, 'JPEG', quality=85)
        await route.fulfill(status=200, body=buf.getvalue(), content_type='image/jpeg')
    await ctx.route('https://drive.google.com/thumbnail**', h)
    await ctx.route('https://lh3.googleusercontent.com/**', h)

async def state(p):
    return await p.evaluate("""() => { const pv = document.getElementById('pv'), im = document.getElementById('pvImg'), r = im.getBoundingClientRect();
      return {open: !pv.classList.contains('hide'), lo: im.classList.contains('lo'), loading: pv.classList.contains('loading'), src: im.getAttribute('src') || '',
        w: Math.round(r.width), h: Math.round(r.height), nw: im.naturalWidth, vw: innerWidth, vh: innerHeight, scrollLock: document.documentElement.style.overflow, url: location.href}; }""")

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        A = await b.new_context(viewport={'width':1300, 'height':900}); await setup_routes(A); pa = await A.new_page()
        await pa.goto(B + '/app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        await pa.fill('#newName', 'Photo Cup'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
        await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(800)
        await pa.click('#startBtn'); await pa.wait_for_timeout(1000); await pa.fill('#swIn', '0')
        await pa.click('#sheetLink button[data-sheet=make]'); await pa.wait_for_timeout(1200)
        sheet = await pa.get_attribute('#sheetLink a.btnlink', 'href')
        pool = await pa.evaluate("""async () => { const r = await fetch(document.querySelector('#sheetLink a.btnlink').href); return 1; }""")

        P = await b.new_context(viewport={'width':390, 'height':844}, device_scale_factor=3, is_mobile=True, has_touch=True); await setup_routes(P); await drive_routes(P)
        ph = await P.new_page(); ph.on('pageerror', lambda e: errs.append('P:' + str(e))); await ph.goto(sheet); await ph.wait_for_timeout(3000)
        n_photo = await ph.locator('#sRows .av[data-photo], table .av[data-photo]').count()
        n_av = await ph.locator('.av').count()
        print('photos that open:', n_photo, 'of', n_av, 'faces | initials-only faces have no button:', await ph.locator('.av:not([data-photo])[role=button]').count() == 0)
        print('small photos asked at:', sorted({w for _, w, _ in asked}))
        av = ph.locator('.av[data-photo]').first
        await av.scroll_into_view_if_needed(); asked.clear()
        await av.click(); await ph.wait_for_timeout(120)
        s0 = await state(ph)
        print('opens at once with the small one:', s0['open'], '| blurred while loading:', s0['lo'], '| page scroll locked:', s0['scrollLock'] == 'hidden')
        await ph.wait_for_timeout(1500)
        s1 = await state(ph)
        print('sharp copy asked at width:', sorted({w for _, w, _ in asked}), '| shown:', 'sz=w2400' in s1['src'], '| blur off:', not s1['lo'], '| spinner off:', not s1['loading'])
        print(f'size on screen {s1["w"]}x{s1["h"]} in {s1["vw"]}x{s1["vh"]} | natural width {s1["nw"]} | fits: {s1["w"] <= s1["vw"] - 30 and s1["h"] <= s1["vh"] - 30}')
        print('only the photo (no text in the viewer):', (await ph.inner_text('#pv')).strip() in ('✕', ''))
        await ph.screenshot(path='/home/claude/test/s68-phone-open.png')
        url_before = s1['url']
        await ph.go_back(); await ph.wait_for_timeout(500)
        s2 = await state(ph)
        print('Back closes it and stays on the sheet:', not s2['open'], s2['url'] == url_before.split('#')[0] or s2['url'] == url_before, '| scroll unlocked:', s2['scrollLock'] == '')
        await av.click(); await ph.wait_for_timeout(800)
        await ph.mouse.click(20, 820); await ph.wait_for_timeout(300)
        print('tap outside closes:', not (await state(ph))['open'])
        await av.click(); await ph.wait_for_timeout(800)
        await ph.click('#pvImg'); await ph.wait_for_timeout(300)
        print('tap on the photo keeps it open:', (await state(ph))['open'])
        await ph.click('#pvX'); await ph.wait_for_timeout(400)
        s3 = await state(ph)
        print('✕ closes:', not s3['open'], '| history back to the sheet (no extra entry):', await ph.evaluate('history.length'))
        # a photo that won't load can't be opened
        pid_broken = await ph.evaluate("""() => { const a = [...document.querySelectorAll('.av[data-photo]')][3]; const m = a.dataset.photo.match(/[-\\w]{20,}/); return m && m[0]; }""")
        BROKEN.add(pid_broken)
        await ph.reload(); await ph.wait_for_timeout(3000)
        bav = ph.locator('.av[data-photo]').nth(3)
        print('broken photo shows initials:', await bav.locator('img.broken').count() == 1)
        await bav.scroll_into_view_if_needed(); await bav.click(); await ph.wait_for_timeout(300)
        print('and does not open:', not (await state(ph))['open'])
        # on the block card, and the squads view
        snp = await ph.evaluate("() => [...document.querySelectorAll('tr')].find(tr => tr.querySelector('.av[data-photo] img:not(.broken)')).querySelector('td.no').textContent.trim()")
        print('player with a photo: no.', snp)
        await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', snp); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
        await pa.click('button[data-team=t1]'); await pa.wait_for_timeout(2500)
        blk = ph.locator('#sBlock .av[data-photo]')
        print('on-the-block photo opens:', await blk.count() == 1 and (await blk.click() or True) and (await ph.wait_for_timeout(600) or True) and (await state(ph))['open'])
        await ph.keyboard.press('Escape'); await ph.wait_for_timeout(300)
        print('Esc closes:', not (await state(ph))['open'])
        await pa.click('#soldBtn'); await pa.wait_for_timeout(2500)
        await ph.click('#vSquads'); await ph.wait_for_timeout(800)
        sq = ph.locator('#squadsView .av[data-photo]')
        print('squads photo opens:', await sq.count() >= 1 and (await sq.first.click() or True) and (await ph.wait_for_timeout(600) or True) and (await state(ph))['open'])
        await ph.click('#pvX'); await ph.wait_for_timeout(300)
        await ph.click('#vPlayers'); await ph.wait_for_timeout(500)
        # keyboard: Enter on a focused photo
        await ph.locator('.av[data-photo]').nth(5).focus(); await ph.keyboard.press('Enter'); await ph.wait_for_timeout(700)
        print('Enter opens, focus on ✕:', (await state(ph))['open'], await ph.evaluate('document.activeElement.id'))
        await ph.keyboard.press('Escape'); await ph.wait_for_timeout(300)
        print('focus back on the photo:', await ph.evaluate("document.activeElement.classList.contains('av')"))
        # laptop: asked at 1200 (its screen), shown no bigger than the photo itself
        L = await b.new_context(viewport={'width':1440, 'height':900}); await setup_routes(L); await drive_routes(L)
        pl = await L.new_page(); pl.on('pageerror', lambda e: errs.append('L:' + str(e))); await pl.goto(sheet); await pl.wait_for_timeout(3000)
        asked.clear(); await pl.locator('.av[data-photo]').first.click(); await pl.wait_for_timeout(1500)
        s4 = await state(pl)
        print('laptop: asked at', sorted({w for _, w, _ in asked}), f'| on screen {s4["w"]}x{s4["h"]} | fits {s4["h"] <= s4["vh"] - 30}')
        await pl.screenshot(path='/home/claude/test/s68-laptop-open.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
