# Squads board with long squads: each team's players run down in one list (never split into side-by-side columns
# inside a card), the grid of cards and the pages adapt to the screen, and every name, price and team header shows
# in full. 4, 8 and 12 teams, up to 16 players each, with roles, on laptop, TV, projector and phone-sideways sizes.
import asyncio, os, random
from playwright.async_api import async_playwright
import openpyxl
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'; MOCK_CLOUD = False
OUT = os.environ.get('SQOUT', '/tmp/t75')
CASES = [(int(a), int(b)) for a, b in (c.split('x') for c in os.environ.get('T75CASES', '4x16,8x12,12x9').split(','))]  # teams x players each
SIZES = [(1920, 1080), (1366, 768), (1280, 720), (1024, 768), (1280, 1024), (2560, 1080), (1280, 600), (932, 430)]
FIRST = ['Rohit', 'Virat', 'Shubman', 'Shreyas', 'Rishabh', 'Hardik', 'Ravindra', 'Jasprit', 'Mohammed', 'Kuldeep', 'Yuzvendra',
         'Arshdeep', 'Ishan', 'Sanju', 'Suryakumar', 'Axar', 'Washington', 'Ruturaj', 'Yashasvi', 'Abhishek', 'Venkatesh', 'Prasidh']
LAST = ['Sharma', 'Kohli', 'Gill', 'Iyer', 'Pant', 'Pandya', 'Jadeja', 'Bumrah', 'Siraj', 'Yadav', 'Chahal', 'Singh', 'Kishan',
        'Samson', 'Patel', 'Sundar', 'Gaikwad', 'Jaiswal', 'Krishna', 'Raghuvanshi', 'Chakravarthy', 'Deshpande']
ROLES = ['Batter', 'Bowler', 'All-rounder', 'Wicket-keeper', 'Batter', 'Bowler']

def make_sheet(path, n):
    random.seed(7)
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(['Name', 'Details', 'Role', 'Unavailability', 'Photo (Google Drive link)'])
    for i in range(n): ws.append([f'{random.choice(FIRST)} {random.choice(LAST)}', 'Batch 2026', ROLES[i % len(ROLES)], None, None])
    wb.save(path)

CHECK = """() => {
  const sq = document.getElementById('sq'); if (!sq) return {none: true};
  const cards = [...sq.children], bad = [];
  let split = 0;
  for (const c of cards) {
    const ol = c.querySelector('.sql'); if (!ol) continue;
    const lis = [...ol.children].filter(li => !li.classList.contains('new')); if (lis.length < 2) continue; // the newest buy sticks out a little
    // one list going down: every row starts at the same left edge
    if (new Set(lis.map(li => Math.round(li.getBoundingClientRect().left))).size > 1) split++;
    if (c.scrollHeight > c.clientHeight + 1) bad.push('card overflows: ' + c.querySelector('.sqn').textContent);
  }
  for (const e of sq.querySelectorAll('.sql li span, .sqn, .sqm')) if (e.scrollWidth > e.clientWidth) { bad.push('cut: ' + e.textContent); break; } // even a fraction too wide shows "…"
  const r = sq.getBoundingClientRect();
  if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1) bad.push('board off screen');
  const cs = getComputedStyle(sq);
  return {cards: cards.length, rows: cs.getPropertyValue('--rows'), cols: cs.getPropertyValue('--cols'), k: cs.getPropertyValue('--k'),
          fs: cs.getPropertyValue('--fs'), split, bad, page: (document.querySelector('.pStat') || {}).textContent || ''};
}"""

async def main():
    os.makedirs(OUT, exist_ok=True)
    make_sheet('/tmp/many.xlsx', 200)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs, fails, results = [], [], []
        A = await b.new_context(viewport={'width':1400, 'height':900}); await setup_routes(A); pa = await A.new_page()
        pa.on('pageerror', lambda e: errs.append(str(e)))
        await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(900)
        await pa.fill('#aEmail', 'organiser@example.com'); await pa.click('#sendBtn'); await pa.fill('#aCode', await devcode(pa)); await pa.wait_for_timeout(1800)
        for nt, per in CASES:
            await pa.goto(URL + 'app.html'); await pa.wait_for_timeout(1500)
            if await pa.is_visible('#homeBtn'): await pa.click('#homeBtn'); await pa.wait_for_timeout(800)
            await pa.fill('#newName', f'League {nt}x{per}'); await pa.click('#newForm button'); await pa.wait_for_timeout(1300)
            await pa.fill('#sTeams', str(nt)); await pa.wait_for_timeout(400)
            if os.environ.get('T75LONG', '1') == '1': await pa.fill(f'#tn{nt - 1}', 'Royal Challengers Bengaluru Strikers')  # the last team: its page is the one on screen after the last sale; await pa.wait_for_timeout(200)
            await pa.set_input_files('#poolFile', '/tmp/many.xlsx'); await pa.wait_for_timeout(1200)
            await pa.click('#startBtn'); await pa.wait_for_timeout(900); await pa.fill('#swIn', '0')
            await pa.click('button[data-scr=make]'); await pa.wait_for_timeout(1200)
            hrefs = await pa.eval_on_selector_all('#scrBody a.btnlink', 'as => as.map(a => a.href)')
            href = [h for h in hrefs if 'view=squads' in h][0]
            await pa.click('#tab-bid')
            sn = 1
            for _ in range(per):
                for t in range(1, nt + 1):
                    await pa.fill('#pBase', str(100 + (sn * 37) % 900)); await pa.fill('#snIn', str(sn)); await pa.click('#snForm button'); await pa.wait_for_timeout(120)
                    await pa.click(f'button[data-team=t{t}]'); await pa.wait_for_timeout(60)
                    await pa.click('#soldBtn'); await pa.wait_for_timeout(160); sn += 1
            C = await b.new_context(); await setup_routes(C)
            for (w, h) in SIZES:
                p = await C.new_page(); await p.set_viewport_size({'width':w, 'height':h}); p.on('pageerror', lambda e: errs.append(str(e)))
                await p.goto(href); await p.wait_for_timeout(2600)
                r = await p.evaluate(CHECK)
                tag = f'{nt} teams x {per} players {w}x{h}'
                results.append((tag, r))
                await p.screenshot(path=f'{OUT}/{nt}x{per}-{w}x{h}.png')
                if r.get('split') or r.get('bad'): fails.append((tag, r))
                await p.close()
            await C.close()
        for tag, r in results: print(tag, '|', f"{r.get('cards')} cards, {r.get('rows')} rows x {r.get('cols')} cols, k={r.get('k')}, text {r.get('fs')}, split lists {r.get('split')}", '|', r.get('page', '').strip()[:40], '|', '; '.join(r.get('bad', [])))
        print('cards with a squad split into side-by-side columns, or cut off:', len(fails))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
