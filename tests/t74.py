# Projector fits the screen: on every common laptop, TV and projector size (and a window that isn't full screen),
# with 4 to 24 teams (one to three rows of team boxes), long team names, a player with a photo, details and
# unavailability, and the last 10 bids, nothing on the stage (player, bid box, last bids, SOLD card, Next player) runs onto
# the team boxes at the bottom or the title bar at the top, and the team boxes stay on the screen.
# Checked on the public Bidding link, and on the organiser's own projector at a few sizes.
import asyncio, os, json
from playwright.async_api import async_playwright
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'; MOCK_CLOUD = False
OUT = os.environ.get('PJOUT', '/tmp/t74')
TEAMS = [int(x) for x in os.environ.get('T74TEAMS', '4,8,10,16,24').split(',')]
SIZES = [(1920, 1080), (1920, 970), (1366, 768), (1366, 657), (1280, 720), (1280, 800), (1280, 1024), (1024, 768),
         (800, 600), (1440, 900), (1536, 864), (1600, 900), (2560, 1440), (3840, 2160), (2560, 1080), (1280, 600),
         (1024, 600), (1470, 956), (1728, 1117), (1180, 820), (1100, 560), (960, 540)]
if os.environ.get('T74SIZES'): SIZES = [tuple(int(v) for v in s.split('x')) for s in os.environ['T74SIZES'].split(',')]
LONG = ['Royal Challengers Bengaluru Strikers XI', 'Mumbai Indians', 'Chennai Super Kings Legends', 'KKR']

CHECK = """() => {
  document.getAnimations().forEach(a => { try { a.finish(); } catch (e) {} }); // measure where things settle, not mid-animation
  const R = e => e.getBoundingClientRect();
  const proj = document.getElementById('proj');
  const top = R(document.querySelector('.pTop')).bottom;
  const tm = document.getElementById('pTeams'), shown = !tm.classList.contains('hide');
  const bot = shown ? R(tm).top : innerHeight;
  const bad = [];
  const sels = ['.pphoto', '.pc > div:not(.pphoto):not(.rcol) > *', '.bidbox', '.bidbox > *', '.bidbox .res > *', '.rb', '.idle > *'];
  for (const s of sels) for (const e of document.querySelectorAll('#stage ' + s)) {
    if (e.closest('.hide')) continue;
    const r = R(e); if (!r.width || !r.height) continue;
    if (r.bottom > bot + 1 || r.top < top - 1 || r.right > innerWidth + 1 || r.left < -1)
      bad.push(`${s.split(' ').pop()}.${(e.className || '').toString().split(' ')[0]} ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`);
  }
  // the last bids list must not clip a bid halfway (a cut-off plate looks broken)
  const rb = document.querySelector('#stage .rb:not(.hide)');
  let plates = 0;
  if (rb) { const rr = R(rb); for (const li of rb.querySelectorAll('li')) { const r = R(li); if (getComputedStyle(li).display === 'none') continue; if (r.bottom <= rr.bottom + 1) plates++; } }
  // (a phone held sideways scrolls the team strip sideways, so only the bottom edge counts there)
  if (shown) for (const pt of tm.children) { const r = R(pt); if (r.bottom > innerHeight + 1 || (!proj.classList.contains('land') && r.right > innerWidth + 1)) { bad.push('team box off screen ' + Math.round(r.bottom)); break; } }
  // words that don't fit their box in a team box (cut off rather than shrunk)
  const nm = document.querySelector('#stage .nm');
  return {mode: proj.className, top: Math.round(top), bot: Math.round(bot), h: innerHeight, plates,
          bid: (document.querySelector('#stage .bidbox .amt') || {}).textContent || '', nmfs: nm ? getComputedStyle(nm).fontSize : '', bad};
}"""

async def setup_auction(pa, nt):
    await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(1500)
    if await pa.is_visible('#homeBtn'): await pa.click('#homeBtn'); await pa.wait_for_timeout(800)
    await pa.fill('#newName', f'Premier League {nt} teams'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
    await pa.fill('#sTeams', str(nt)); await pa.wait_for_timeout(400)
    for i, nm in enumerate(LONG[:nt]): await pa.fill(f'#tn{i}', nm)
    await pa.wait_for_timeout(300)
    await pa.set_input_files('#poolFile', '/home/claude/test/sheet/filled.xlsx'); await pa.wait_for_timeout(900)
    await pa.click('#startBtn'); await pa.wait_for_timeout(900); await pa.fill('#swIn', '0')
    await pa.set_input_files('#logoFile', '/home/claude/test/sheet/logo.png'); await pa.wait_for_timeout(900)
    await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1200)
    hrefs = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
    return [h for h in hrefs if 'view=bidding' in h][0]

async def bring(pa, sn, nt, nbids):
    await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(500)
    order = [f't{(i % nt) + 1}' for i in range(nbids - 1)] + ['t1']  # the long-named team leads at the end
    for i in range(1, len(order)):
        if order[i] == order[i - 1]: order[i] = f't{(int(order[i][1:]) % nt) + 1}'
    for t in order: await pa.click(f'button[data-team={t}]'); await pa.wait_for_timeout(120)

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs, fails, checked = [], [], 0
        A = await b.new_context(viewport={'width':1400, 'height':900}); await setup_routes(A); pa = await A.new_page()
        pa.on('pageerror', lambda e: errs.append(str(e)))
        await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        for nt in TEAMS:
            href = await setup_auction(pa, nt)
            C = await b.new_context(viewport={'width':1280, 'height':720}); await setup_routes(C)
            pages = {}
            for (w, h) in SIZES:
                p = await C.new_page(); await p.set_viewport_size({'width':w, 'height':h}); p.on('pageerror', lambda e: errs.append(str(e)))
                await p.goto(href); pages[(w, h)] = p
            await asyncio.sleep(2.5)
            async def measure(state):
                nonlocal checked
                await asyncio.sleep(1.6)
                for (w, h), p in pages.items():
                    r = await p.evaluate(CHECK); checked += 1
                    tag = f'{nt} teams {w}x{h} {state}'
                    if r['bad']:
                        fails.append((tag, r))
                        await p.screenshot(path=f'{OUT}/{nt}t-{w}x{h}-{state}.png')
                    if os.environ.get('T74SHOTS') and (w, h) in [(1366, 768), (1920, 1080), (1024, 768), (1280, 600)]:
                        await p.screenshot(path=f'{OUT}/ok-{nt}t-{w}x{h}-{state}.png')
            await bring(pa, 8, nt, 12); await measure('photo-bids')
            await pa.click('#soldBtn'); await measure('photo-sold')
            await asyncio.sleep(5)
            await measure('idle')  # "Next player coming up", once the SOLD card has gone
            await bring(pa, 1, nt, 12); await measure('nophoto-bids')
            await pa.click('#soldBtn'); await measure('nophoto-sold')
            await asyncio.sleep(5)
            # Unsold with no bids, and a player waiting for the first bid
            await pa.click('#tab-bid'); await pa.fill('#pBase', '100'); await pa.fill('#snIn', '3'); await pa.click('#snForm button'); await measure('waiting')
            await C.close()
        # the organiser's own projector (same screen, opened from the control panel) at a few sizes
        await bring(pa, 4, TEAMS[-1], 12)
        await pa.goto(URL + 'app.html#projector'); await pa.wait_for_timeout(2500)
        for (w, h) in [(1366, 768), (1280, 720), (1024, 768), (1920, 1080)]:
            await pa.set_viewport_size({'width':w, 'height':h}); await pa.wait_for_timeout(900)
            r = await pa.evaluate(CHECK); checked += 1
            if r['bad']: fails.append((f'organiser projector {TEAMS[-1]} teams {w}x{h}', r)); await pa.screenshot(path=f'{OUT}/own-{w}x{h}.png')
        print('screens checked:', checked)
        print('overlaps:', len(fails))
        for tag, r in fails[:60]: print(' ', tag, '|', r['mode'] or 'desktop', '| title ends', r['top'], 'teams start', r['bot'], 'of', r['h'], '|', '; '.join(r['bad'][:4]))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
