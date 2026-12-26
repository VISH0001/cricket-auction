# "Continue with Google" on wrangler dev, with a stand-in for Google: our own signing key (served as Google's
# public keys via GOOGLE_CERTS_URL) and a fake Google button script. Checks the server's token checks too.
import asyncio, json, time, threading, base64, http.server
from playwright.async_api import async_playwright
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives import hashes
exec(open('/home/claude/test/t3.py').read().split('\nasync def main')[0])
URL = 'http://127.0.0.1:8787/'; MOCK_CLOUD = False
CID = 'test-client.apps.googleusercontent.com'
k1 = rsa.generate_private_key(public_exponent=65537, key_size=2048)
k2 = rsa.generate_private_key(public_exponent=65537, key_size=2048)  # not Google's: a forged token
b64u = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()
def num(n): return b64u(n.to_bytes((n.bit_length() + 7) // 8, 'big'))
pub = k1.public_key().public_numbers()
JWKS = json.dumps({'keys':[{'kty':'RSA', 'kid':'testkid1', 'alg':'RS256', 'use':'sig', 'n':num(pub.n), 'e':num(pub.e)}]}).encode()
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(JWKS)
    def log_message(self, *a): pass
threading.Thread(target=http.server.HTTPServer(('127.0.0.1', 8799), H).serve_forever, daemon=True).start()
def jwt(email, sub, aud=CID, key=k1, kid='testkid1', exp=3600, verified=True, alg='RS256', iss='https://accounts.google.com'):
    now = int(time.time())
    head = b64u(json.dumps({'alg':alg, 'kid':kid, 'typ':'JWT'}).encode())
    body = b64u(json.dumps({'iss':iss, 'aud':aud, 'sub':sub, 'email':email, 'email_verified':verified, 'iat':now, 'exp':now + exp, 'name':'Test'}).encode())
    sig = b64u(key.sign(f'{head}.{body}'.encode(), padding.PKCS1v15(), hashes.SHA256())) if alg == 'RS256' else ''
    return f'{head}.{body}.{sig}'
FAKE_GIS = """window.google = {accounts:{id:{
  initialize(o) { window.__gis = o; },
  renderButton(el, o) { const b = document.createElement('button'); b.type = 'button'; b.id = 'fakeGoogle'; b.textContent = 'Continue with Google (' + o.width + 'px, ' + o.theme + ')'; b.onclick = () => window.__gis.callback({credential:window.__nextJwt}); el.appendChild(b); }
}}};"""
async def ctx(b, w=1280, h=900):
    c = await b.new_context(viewport={'width':w, 'height':h}); await setup_routes(c)
    await c.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=FAKE_GIS, content_type='text/javascript'))
    return c
async def google(p, token):
    await p.evaluate('t => window.__nextJwt = t', token); await p.click('#fakeGoogle'); await p.wait_for_timeout(1500)
async def view(p):
    return await p.evaluate("['authView','accessView','listView'].find(id => !document.getElementById(id).classList.contains('hide'))")
async def me(p):
    return await p.evaluate("fetch('/api/auth/me', {headers:{Authorization:'Bearer ' + localStorage.getItem('ca_session')}}).then(r => r.json())")
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errs = []
        F = await ctx(b); f = await F.new_page(); f.on('pageerror', lambda e: errs.append('F:' + str(e)))
        await f.goto(URL + 'app.html'); await f.wait_for_timeout(1500)
        print('config:', await f.evaluate("fetch('/api/auth/config').then(r => r.json())"))
        print('Google button shows:', await f.is_visible('#gWrap'), '|', await f.inner_text('#gBtn'))
        await f.screenshot(path='/home/claude/test/g-signin.png')
        # a new person signs up with Google: waits for approval
        await google(f, jwt('Friend@Gmail.com', 'sub-friend'))
        print('friend ->', await view(f), '|', (await f.inner_text('#accBody')).replace('\n', ' ')[:80])
        # the organiser signs in with Google for the first time: no setup code, organiser straight away
        A = await ctx(b); a = await A.new_page(); a.on('pageerror', lambda e: errs.append('A:' + str(e)))
        await a.goto(URL + 'app.html'); await a.wait_for_timeout(1500)
        await google(a, jwt('organiser@example.com', 'sub-admin'))
        print('organiser ->', await view(a), '| approvals card:', await a.is_visible('#approvalCard'))
        await a.click('#apBody button[data-ap=ok]'); await a.wait_for_timeout(1200)
        await f.wait_for_timeout(1000)
        print('friend after approval ->', await view(f))
        # organiser signs out and back in with Google: same account
        uid1 = (await me(a))['user']['uid']
        await a.click('#outBtn'); await a.wait_for_timeout(800)
        await google(a, jwt('organiser@example.com', 'sub-admin'))
        print('organiser again, same account:', (await me(a))['user']['uid'] == uid1)
        # an email code for an account made with Google: the same account
        uidf = (await me(f))['user']['uid']
        P = await ctx(b); p = await P.new_page(); p.on('pageerror', lambda e: errs.append('P:' + str(e)))
        await p.goto(URL + 'app.html'); await p.wait_for_timeout(1200)
        await p.fill('#aEmail', 'friend@gmail.com'); await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1200)
        print('email code opens the Google account:', (await me(p))['user']['uid'] == uidf)
        async def out(p):
            if await p.is_visible('#outBtn'): await p.click('#outBtn')
            else: await p.click('#accBody button[data-acc=out]')
            await p.wait_for_timeout(800)
        await out(p)
        # an account made with an email code, later opened with Google: the same account, codes still work
        await p.fill('#aEmail', 'link@x.com'); await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1200)
        uidp = (await me(p))['user']['uid']
        await out(p)
        await google(p, jwt('link@x.com', 'sub-link'))
        print('Google opens the code account:', (await me(p))['user']['uid'] == uidp)
        await out(p)
        await p.wait_for_timeout(2200)  # the (shortened, test-only) wait before another code
        await p.fill('#aEmail', 'link@x.com'); await p.click('#sendBtn'); await p.fill('#aCode', await devcode(p)); await p.wait_for_timeout(1200)
        print('codes still work:', (await me(p))['user']['uid'] == uidp)
        await out(p)
        # tokens the server must refuse
        bad = {
          'forged (other key)': jwt('organiser@example.com', 'sub-admin', key=k2),
          'for another site': jwt('organiser@example.com', 'sub-admin', aud='someone-else.apps.googleusercontent.com'),
          'expired': jwt('organiser@example.com', 'sub-admin', exp=-600),
          'email not verified': jwt('x@gmail.com', 'sub-x', verified=False),
          'not from Google': jwt('organiser@example.com', 'sub-admin', iss='https://evil.example'),
          'unknown key': jwt('organiser@example.com', 'sub-admin', kid='nope'),
          'unsigned': jwt('organiser@example.com', 'sub-admin', alg='none'),
          'garbage': 'abc.def.ghi',
        }
        for name, t in bad.items():
            await google(p, t)
            print(f'  {name}:', await view(p), '|', await p.inner_text('#authMsg'))
        r = await p.evaluate("fetch('/api/auth/google', {method:'POST', body:'{}'}).then(r => r.status)")
        print('no token -> HTTP', r)
        # phone layout
        M = await b.new_context(viewport={'width':390, 'height':844}, device_scale_factor=2); await setup_routes(M)
        await M.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=FAKE_GIS, content_type='text/javascript'))
        m = await M.new_page(); await m.goto(URL + 'app.html'); await m.wait_for_timeout(1500)
        print('phone button:', await m.inner_text('#gBtn'))
        await m.screenshot(path='/home/claude/test/g-signin-phone.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
