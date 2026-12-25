// Cloudflare Worker for the site: everything that isn't a plain file.
//
// Files (pages, scripts) are served by Cloudflare directly. This code runs for /api/... only:
//   /api/auth/...           accounts: sign up, sign in, sign out, who am I, organiser resets a password,
//                           sign in with Google (the Google ID token is checked here), the Google client ID
//   /api/db/<channel>       the app's database, over one live connection (WebSocket) per channel
//   /api/sheet/<id>/ws|push the live players sheet's room (updates to viewers are free)
//
// The database keeps the same shape the app used with Firebase (users/<uid>/auctions/<id>, live/<id>,
// live/<id>/bids/<id>, capLinks/<token>, requests/<uid>, approved/<uid>) and enforces the same rules.
// Documents are grouped into channels, each a Durable Object (Store):
//   u:<uid>   a person's auctions                       l:<id>  an auction's public copies and its bids
//   c         captain / auctioneer links                a       accounts waiting for approval, approved
// Accounts (emails, scrambled passwords, sessions) live in one Durable Object (Accounts).
import { DurableObject } from 'cloudflare:workers';

const ID_OK = /^[A-Za-z0-9_-]{6,80}$/;
const SEG_OK = /^[A-Za-z0-9_.@-]{1,128}$/;
const TS = '__sv_ts__';                      // what the browser sends for "the server's time now"
const SESSION_DAYS = 90;
const PBKDF2_ITER = 100000;

const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {status, headers:Object.assign({'Content-Type':'application/json', 'Cache-Control':'no-store'}, extra)});
const err = (code, status = 400) => json({error:code}, status);
function rand(bytes = 16) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function cors() {
  return {'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Methods':'POST, OPTIONS', 'Access-Control-Allow-Headers':'Content-Type'};
}

// Which channel a document or collection belongs to (the browser uses the same rule).
export function channelOf(path) {
  const s = String(path || '').split('/');
  if (!s.every(x => SEG_OK.test(x))) return null;
  if (s[0] === 'users' && s.length >= 3 && s[2] === 'auctions' && s.length <= 4) return 'u:' + s[1];
  if (s[0] === 'live' && s[1] && (s.length === 2 || (s.length <= 4 && s[2] === 'bids'))) return 'l:' + s[1].replace(/_(bid|pool|board)$/, '');
  if (s[0] === 'capLinks' && s.length <= 2) return 'c';
  if ((s[0] === 'requests' || s[0] === 'approved') && s.length <= 2) return 'a';
  return null;
}
const channelOk = ch => ch === 'c' || ch === 'a' || /^[ul]:[A-Za-z0-9_.@-]{1,128}$/.test(ch);
const store = (env, ch) => env.STORE.get(env.STORE.idFromName(ch));
const accounts = env => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts'));
async function internalGet(env, ch, path) {
  const r = await store(env, ch).fetch('https://do/internal/get', {method:'POST', body:JSON.stringify({path})});
  return r.ok ? r.json() : {exists:false, data:null};
}

// Sign in with Google: the page gets an ID token from Google and sends it here. It counts only if Google signed
// it (Google's public keys), it was made for this site (aud = GOOGLE_CLIENT_ID), it hasn't expired, and Google
// says the email is verified. Then the email is known to belong to whoever signed in.
let googleCerts = {at:0, keys:[]};
async function googleKeys(env, fresh) {
  if (!fresh && googleCerts.keys.length && Date.now() - googleCerts.at < 3600000) return googleCerts.keys;
  const r = await fetch(env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) throw new Error('Google keys unavailable');
  googleCerts = {at:Date.now(), keys:(await r.json()).keys || []};
  return googleCerts.keys;
}
const b64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
async function verifyGoogle(env, jwt) {
  const parts = String(jwt || '').split('.');
  if (parts.length !== 3 || jwt.length > 8000) return null;
  let head, body;
  try { head = JSON.parse(new TextDecoder().decode(b64u(parts[0]))); body = JSON.parse(new TextDecoder().decode(b64u(parts[1]))); } catch (e) { return null; }
  if (!head || head.alg !== 'RS256' || !head.kid) return null;
  let jwk = (await googleKeys(env)).find(k => k.kid === head.kid);
  if (!jwk) jwk = (await googleKeys(env, true)).find(k => k.kid === head.kid); // Google changes its keys now and then
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', {kty:'RSA', n:jwk.n, e:jwk.e, alg:'RS256', ext:true}, {name:'RSASSA-PKCS1-v1_5', hash:'SHA-256'}, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1])))) return null;
  const now = Date.now() / 1000;
  if (body.iss !== 'accounts.google.com' && body.iss !== 'https://accounts.google.com') return null;
  if (!env.GOOGLE_CLIENT_ID || body.aud !== env.GOOGLE_CLIENT_ID) return null;
  if (!(body.exp > now - 60) || (body.iat && body.iat > now + 300)) return null;
  if (body.email_verified !== true && body.email_verified !== 'true') return null;
  const email = String(body.email || '').trim().toLowerCase();
  if (!body.sub || !EMAIL_OK.test(email)) return null;
  return {sub:String(body.sub), email};
}

// Open sign-up (OPEN_SIGNUP = "true" in wrangler.jsonc): every signed-in account may create auctions, no approval.
const openSignup = env => String(env.OPEN_SIGNUP || '').toLowerCase() === 'true';

export default {
  async fetch(request, env) {
    const url = new URL(request.url), p = url.pathname;
    // Old addresses (the workers.dev one, www.) forward pages to the main domain (SITE_HOST) with a permanent redirect,
    // keeping the path and link codes. /api/ keeps answering on every address, so pages already open don't break.
    // robots.txt is answered directly (not forwarded), so Google can always read it on the old address and see the redirects.
    const site = String(env.SITE_HOST || '');
    if (site && url.hostname !== site && (url.hostname.endsWith('.workers.dev') || url.hostname === 'www.' + site)
        && !p.startsWith('/api/') && p !== '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD'))
      return Response.redirect('https://' + site + p + url.search, 301);
    if (!p.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status:404});

    // live players sheet
    let m = p.match(/^\/api\/sheet\/([^/]+)\/(ws|push)$/);
    if (m) {
      const [, sid, what] = m;
      if (!ID_OK.test(sid)) return new Response('Bad sheet id', {status:400});
      if (what === 'push' && request.method === 'OPTIONS') return new Response(null, {status:204, headers:cors()});
      return env.ROOMS.get(env.ROOMS.idFromName(sid)).fetch(request);
    }

    // accounts
    if (p === '/api/auth/config') return json({googleClientId:env.GOOGLE_CLIENT_ID || '', openSignup:openSignup(env)});
    if (p === '/api/auth/google') {
      if (request.method !== 'POST') return err('not-found', 404);
      if (!env.GOOGLE_CLIENT_ID) return err('auth/google-not-set-up', 400);
      let body = {};
      try { body = await request.json(); } catch (e) {}
      let who = null;
      try { who = await verifyGoogle(env, body.credential); } catch (e) { return err('auth/google-unavailable', 503); }
      if (!who) return err('auth/google-failed', 401);
      return accounts(env).fetch('https://do/internal/google', {method:'POST', body:JSON.stringify(who)});
    }
    m = p.match(/^\/api\/auth\/(signup|signin|signout|me|reset)$/);
    if (m) {
      return accounts(env).fetch(new Request('https://do/auth/' + m[1], {
        method:request.method === 'POST' ? 'POST' : 'GET',
        headers:{'Content-Type':'application/json', 'Authorization':request.headers.get('Authorization') || ''},
        body:request.method === 'POST' ? await request.text() : undefined
      }));
    }

    // database channels
    m = p.match(/^\/api\/db\/([^/]+)$/);
    if (m) {
      const ch = decodeURIComponent(m[1]);
      if (!channelOk(ch)) return err('bad-channel');
      if (request.headers.get('Upgrade') !== 'websocket') return err('expected-websocket', 426);
      const token = url.searchParams.get('t') || '';
      let who = {uid:'', email:'', admin:false, approved:false};
      if (token) {
        const r = await accounts(env).fetch('https://do/internal/session', {method:'POST', body:JSON.stringify({token})});
        if (r.ok) {
          const u = await r.json();
          who = {uid:u.uid, email:u.email, admin:!!u.admin, approved:!!u.admin};
          if (!who.admin) who.approved = openSignup(env) || (await internalGet(env, 'a', 'approved/' + u.uid)).exists;
        }
      }
      // the Store trusts only these two headers, which only this code sets
      const h = new Headers(request.headers);
      h.set('X-Who', JSON.stringify(who));
      h.set('X-Channel', ch);
      return store(env, ch).fetch(new Request('https://do/ws', {headers:h}));
    }
    return err('not-found', 404);
  }
};

/* ============================== the database ============================== */

const parentOf = path => path.split('/').slice(0, -1).join('/');
const idOf = path => path.split('/').pop();
const isBid = path => /^live\/[^/]+\/bids\/[^/]+$/.test(path);       // captains' bid requests: passed on, never stored
// Answer a visitor's "goodbye" so their browser finishes closing at once (1005/1006 can't be sent back).
function closeBack(ws, code) {
  try { ws.close(code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 && code !== 1015 ? code : 1000, 'bye'); } catch (e) {}
}
const permission = msg => Object.assign(new Error(msg || 'Missing or insufficient permissions.'), {code:'permission-denied'});
const keysOnly = (o, keys) => Object.keys(o).every(k => keys.includes(k));

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.links = new Map(); // capLinks looked up for bids: token -> {at, data}
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', {status:426});
      let who = {};
      try { who = JSON.parse(request.headers.get('X-Who') || '{}'); } catch (e) {}
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({who, ch:request.headers.get('X-Channel'), subs:{}});
      return new Response(null, {status:101, webSocket:client});
    }
    if (url.pathname === '/internal/get') {
      const {path} = await request.json();
      const v = await this.ctx.storage.get(path);
      return json({exists:v !== undefined, data:v === undefined ? null : JSON.parse(v)});
    }
    return new Response('Not found', {status:404});
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw === 'ping') return;
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    const att = ws.deserializeAttachment() || {subs:{}};
    const who = att.who || {};
    const reply = o => { try { ws.send(JSON.stringify(Object.assign({id:m.id}, o))); } catch (e) {} };
    try {
      if (m.op === 'unsub') {
        delete att.subs[m.sid];
        ws.serializeAttachment(att);
        return;
      }
      const path = String(m.path || '');
      if (channelOf(path) !== att.ch) throw permission('That isn’t part of this channel.');
      if (m.op === 'get') {
        await this.canRead(who, path, 'doc');
        const v = isBid(path) ? undefined : await this.ctx.storage.get(path);
        return reply({ok:true, exists:v !== undefined, data:v === undefined ? null : JSON.parse(v)});
      }
      if (m.op === 'sub') {
        const kind = m.kind === 'col' ? 'col' : 'doc';
        await this.canRead(who, path, kind);
        att.subs[m.sid] = {p:path, k:kind};
        ws.serializeAttachment(att);
        if (kind === 'doc') {
          const v = isBid(path) ? undefined : await this.ctx.storage.get(path);
          ws.send(JSON.stringify({sid:m.sid, t:'doc', exists:v !== undefined, data:v === undefined ? null : JSON.parse(v)}));
        } else {
          // one message per document, so a big collection never makes one huge message
          ws.send(JSON.stringify({sid:m.sid, t:'reset'}));
          if (!/\/bids$/.test(path)) {
            const all = await this.ctx.storage.list({prefix:path + '/'});
            for (const [k, v] of all) if (parentOf(k) === path) ws.send(JSON.stringify({sid:m.sid, t:'add', id:idOf(k), data:JSON.parse(v)}));
          }
          ws.send(JSON.stringify({sid:m.sid, t:'ready'}));
        }
        return;
      }
      if (m.op === 'set') {
        if (!m.data || typeof m.data !== 'object' || Array.isArray(m.data)) throw Object.assign(new Error('Bad data'), {code:'invalid-argument'});
        const tsFields = Object.keys(m.data).filter(k => m.data[k] === TS);
        const data = JSON.parse(JSON.stringify(m.data), (k, v) => v === TS ? Date.now() : v);
        const before = isBid(path) ? undefined : await this.ctx.storage.get(path);
        const old = before === undefined ? null : JSON.parse(before);
        await this.canWrite(who, path, data, old, tsFields);
        if (!isBid(path)) await this.ctx.storage.put(path, JSON.stringify(data));
        this.broadcast(ws, path, true, data, old !== null);
        return reply({ok:true});
      }
      if (m.op === 'del') {
        if (isBid(path)) return reply({ok:true}); // bid requests were never stored
        const before = await this.ctx.storage.get(path);
        if (before === undefined) return reply({ok:true});
        await this.canDelete(who, path, JSON.parse(before));
        await this.ctx.storage.delete(path);
        this.broadcast(ws, path, false, null, true);
        return reply({ok:true});
      }
      throw Object.assign(new Error('Unknown request'), {code:'invalid-argument'});
    } catch (e) {
      if (m.op === 'sub') { try { ws.send(JSON.stringify({sid:m.sid, t:'err', code:e.code || 'internal', msg:e.message})); } catch (x) {} }
      else reply({ok:false, code:e.code || 'internal', msg:e.message});
    }
  }

  // Tell everyone else watching this document (or its collection) what changed.
  broadcast(from, path, exists, data, existed) {
    const parent = parentOf(path), id = idOf(path);
    let docMsg = null, colMsg = null;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === from) continue; // the sender's page already shows its own change
      const att = ws.deserializeAttachment();
      if (!att || !att.subs) continue;
      for (const [sid, s] of Object.entries(att.subs)) {
        try {
          if (s.k === 'doc' && s.p === path) {
            docMsg = docMsg || JSON.stringify({t:'doc', exists, data});
            ws.send(`{"sid":${JSON.stringify(sid)},${docMsg.slice(1)}`);
          } else if (s.k === 'col' && s.p === parent) {
            colMsg = colMsg || JSON.stringify({t:exists ? (existed ? 'mod' : 'add') : 'rm', id, data:exists ? data : null});
            ws.send(`{"sid":${JSON.stringify(sid)},${colMsg.slice(1)}`);
          }
        } catch (e) {}
      }
    }
  }

  async liveOwner(base) {
    const v = await this.ctx.storage.get('live/' + base);
    return v === undefined ? null : JSON.parse(v).owner || null;
  }
  async capLink(token) {
    const hit = this.links.get(token);
    if (hit && Date.now() - hit.at < 20000) return hit.data;
    const r = await internalGet(this.env, 'c', 'capLinks/' + token);
    const data = r.exists ? r.data : null;
    this.links.set(token, {at:Date.now(), data});
    if (this.links.size > 500) this.links.clear();
    return data;
  }

  // Who may read and write each kind of document.
  async canRead(who, path, kind) {
    const s = path.split('/');
    if (s[0] === 'users') {
      if (!who.uid || who.uid !== s[1] || !who.approved) throw permission();
      return;
    }
    if (s[0] === 'live') {
      if (s.length >= 3) { // the bids of an auction: only its owner (their control panel)
        if (kind !== 'col' || !who.uid || (await this.liveOwner(s[1])) !== who.uid) throw permission();
        return;
      }
      if (kind === 'col') throw permission();
      return; // public copies: anyone with the unguessable id
    }
    if (s[0] === 'capLinks') { if (kind === 'col') throw permission(); return; }
    if (s[0] === 'requests' || s[0] === 'approved') {
      if (who.admin) return;
      if (kind === 'doc' && who.uid && s[1] === who.uid) return;
      throw permission();
    }
    throw permission();
  }

  async canWrite(who, path, data, old, tsFields) {
    const s = path.split('/');
    if (s[0] === 'users') {
      if (!who.uid || who.uid !== s[1]) throw permission();
      if (!old && !who.approved) throw permission('Your account isn’t approved yet.');
      return;
    }
    if (s[0] === 'live' && isBid(path)) {
      if (!keysOnly(data, ['team', 'token', 'amt', 'pkey', 'at']) || typeof data.token !== 'string' || typeof data.amt !== 'number' || !tsFields.includes('at')) throw permission();
      const link = await this.capLink(data.token);
      if (!link || link.liveId !== s[1] || link.team !== data.team) throw permission('This link is no longer active.');
      return;
    }
    if (s[0] === 'live' || s[0] === 'capLinks') {
      if (!who.uid || data.owner !== who.uid) throw permission();
      if (old ? old.owner !== who.uid : !who.approved) throw permission();
      return;
    }
    if (s[0] === 'requests') {
      if (who.admin) return;
      if (!old && who.uid === s[1] && keysOnly(data, ['email', 'at', 'status']) && data.email === who.email && data.status === 'waiting' && tsFields.includes('at')) return;
      throw permission();
    }
    if (s[0] === 'approved') { if (who.admin) return; throw permission(); }
    throw permission();
  }

  async canDelete(who, path, old) {
    const s = path.split('/');
    if (s[0] === 'users') { if (who.uid && who.uid === s[1]) return; throw permission(); }
    if (s[0] === 'live' || s[0] === 'capLinks') { if (who.uid && old.owner === who.uid) return; throw permission(); }
    if (s[0] === 'requests' || s[0] === 'approved') { if (who.admin) return; throw permission(); }
    throw permission();
  }

  webSocketClose(ws, code) { closeBack(ws, code); }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}

/* ============================== accounts ============================== */
// Each account: email, a scrambled password (PBKDF2-SHA256 with its own salt), sessions that last 90 days.
// The organiser's email (ORGANISER_EMAIL secret) can only be signed up with the setup code (its hash: ADMIN_CODE_HASH),
// since there's no email check yet. Wrong passwords: after 8 tries an email is paused for 15 minutes.

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
async function hashPassword(password, salt, iter = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', salt:new TextEncoder().encode(salt), iterations:iter}, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export class Accounts extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.env = env; }
  // ORGANISER_EMAIL is a secret set in the Cloudflare dashboard (kept out of the public code); ADMIN_EMAIL is the old plain setting
  adminEmail() { return String(this.env.ORGANISER_EMAIL || this.env.ADMIN_EMAIL || '').trim().toLowerCase(); }

  async fetch(request) {
    const route = new URL(request.url).pathname;
    let body = {};
    if (request.method === 'POST') { try { body = await request.json(); } catch (e) {} }
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    try {
      if (route === '/auth/signup') return await this.signup(body);
      if (route === '/auth/signin') return await this.signin(body);
      if (route === '/auth/signout') { if (token) await this.ctx.storage.delete('s:' + token); return json({ok:true}); }
      if (route === '/auth/me') {
        const u = await this.session(token);
        return u ? json({user:{uid:u.uid, email:u.email, admin:u.email === this.adminEmail()}}) : err('auth/no-session', 401);
      }
      if (route === '/auth/reset') return await this.reset(token, body);
      if (route === '/internal/google') return await this.google(body);
      if (route === '/internal/session') {
        const u = await this.session(body.token);
        return u ? json({uid:u.uid, email:u.email, admin:u.email === this.adminEmail()}) : err('auth/no-session', 401);
      }
    } catch (e) { return err('auth/internal', 500); }
    return err('not-found', 404);
  }

  async newSession(uid) {
    const token = rand(32);
    await this.ctx.storage.put('s:' + token, {uid, exp:Date.now() + SESSION_DAYS * 86400000});
    return token;
  }
  async session(token) {
    if (!token || typeof token !== 'string') return null;
    const s = await this.ctx.storage.get('s:' + token);
    if (!s) return null;
    if (s.exp < Date.now()) { await this.ctx.storage.delete('s:' + token); return null; }
    return (await this.ctx.storage.get('u:' + s.uid)) || null;
  }

  async signup(body) {
    const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
    if (!EMAIL_OK.test(email) || email.length > 200) return err('auth/invalid-email');
    if (!password) return err('auth/missing-password');
    if (password.length < 6) return err('auth/weak-password');
    if (password.length > 200) return err('auth/weak-password');
    if (await this.ctx.storage.get('e:' + email)) return err('auth/email-already-in-use');
    if (email === this.adminEmail()) {
      if (!body.setupCode) return err('auth/setup-code-required');
      if (!this.env.ADMIN_CODE_HASH || (await sha256(String(body.setupCode).trim())) !== this.env.ADMIN_CODE_HASH) return err('auth/setup-code-wrong', 403);
    }
    const uid = 'u' + rand(15).replace(/[-_]/g, 'x');
    const salt = rand(16);
    const u = {uid, email, salt, iter:PBKDF2_ITER, hash:await hashPassword(password, salt), created:Date.now()};
    await this.ctx.storage.put('u:' + uid, u);
    await this.ctx.storage.put('e:' + email, uid);
    return json({token:await this.newSession(uid), user:{uid, email, admin:email === this.adminEmail()}});
  }

  async signin(body) {
    const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
    if (!EMAIL_OK.test(email)) return err('auth/invalid-email');
    if (!password) return err('auth/missing-password');
    const fk = 'f:' + email, f = (await this.ctx.storage.get(fk)) || {n:0, until:0};
    if (f.until > Date.now()) return err('auth/too-many-requests', 429);
    const uid = await this.ctx.storage.get('e:' + email);
    const u = uid ? await this.ctx.storage.get('u:' + uid) : null;
    if (u && !u.hash) return err('auth/use-google', 400); // made with Google, no password
    const ok = u ? sameText(await hashPassword(password, u.salt, u.iter), u.hash) : (await hashPassword(password, 'no-such-account'), false);
    if (!ok) {
      const n = f.n + 1;
      await this.ctx.storage.put(fk, {n:n >= 8 ? 0 : n, until:n >= 8 ? Date.now() + 15 * 60000 : 0});
      return err('auth/invalid-credential', 401);
    }
    if (f.n || f.until) await this.ctx.storage.delete(fk);
    return json({token:await this.newSession(u.uid), user:{uid:u.uid, email:u.email, admin:u.email === this.adminEmail()}});
  }

  // Signed in with Google (the Worker has checked Google's token): the account for this Google account, or
  // the account already made with this email (now also opened with Google), or a new one. The organiser's
  // email needs no setup code here, because Google has confirmed who owns it.
  async google(who) {
    const sub = String(who.sub || ''), email = String(who.email || '').toLowerCase();
    if (!sub || !EMAIL_OK.test(email)) return err('auth/google-failed', 401);
    let uid = await this.ctx.storage.get('g:' + sub);
    let u = uid ? await this.ctx.storage.get('u:' + uid) : null;
    if (!u) {
      const eu = await this.ctx.storage.get('e:' + email);
      u = eu ? await this.ctx.storage.get('u:' + eu) : null;
      if (u) u.google = sub;
      else {
        u = {uid:'u' + rand(15).replace(/[-_]/g, 'x'), email, google:sub, created:Date.now()};
        await this.ctx.storage.put('e:' + email, u.uid);
      }
      await this.ctx.storage.put('u:' + u.uid, u);
      await this.ctx.storage.put('g:' + sub, u.uid);
    }
    return json({token:await this.newSession(u.uid), user:{uid:u.uid, email:u.email, admin:u.email === this.adminEmail()}});
  }

  // The organiser sets a temporary password for someone who forgot theirs (no emails yet).
  async reset(token, body) {
    const me = await this.session(token);
    if (!me || me.email !== this.adminEmail()) return err('auth/not-allowed', 403);
    // by account id (approvals list) or by email ("Reset a password" box)
    let uid = body.uid;
    if (!uid && body.email) uid = await this.ctx.storage.get('e:' + String(body.email).trim().toLowerCase());
    const u = uid ? await this.ctx.storage.get('u:' + uid) : null;
    if (!u) return err('auth/user-not-found', 404);
    const password = rand(9).replace(/[-_]/g, 'k');
    u.salt = rand(16); u.iter = PBKDF2_ITER; u.hash = await hashPassword(password, u.salt);
    await this.ctx.storage.put('u:' + u.uid, u);
    await this.ctx.storage.delete('f:' + u.email);
    return json({password, email:u.email});
  }
}

/* ============================== live players sheet ============================== */
// Each sheet link has a room. The control panel sends it every change, and it forwards them to every open
// sheet (free on Cloudflare). A push must carry the auction's secret sheet key; the room checks it against
// the key's hash in the sheet's board copy (live/<sheet id>_board in the database, which only the owner can
// write). A push with {closed:true} retires a sheet link: open copies are told, and new visitors get the same.
export class SheetRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const sid = url.pathname.split('/')[3];
    if (url.pathname.endsWith('/ws')) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', {status:426});
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      if (await this.ctx.storage.get('closed')) server.send('{"hello":1,"closed":true}');
      else {
        const [state, pool, logo, tlogos] = await Promise.all(['state', 'pool', 'logo', 'tlogos'].map(k => this.ctx.storage.get(k)));
        server.send(`{"hello":1,"state":${state || 'null'},"pool":${pool || 'null'},"logo":${logo || 'null'},"tlogos":${tlogos || 'null'}}`);
      }
      return new Response(null, {status:101, webSocket:client});
    }
    if (request.method !== 'POST') return new Response('Method not allowed', {status:405, headers:cors()});
    const text = await request.text();
    if (text.length > 1500000) return new Response('Too big', {status:413, headers:cors()});
    let body;
    try { body = JSON.parse(text); } catch (e) { return new Response('Bad JSON', {status:400, headers:cors()}); }
    if (!body || typeof body.key !== 'string' || !(await this.allowed(sid, body.key))) return new Response('Forbidden', {status:403, headers:cors()});
    if (body.closed) {
      await this.ctx.storage.delete(['state', 'pool', 'logo', 'tlogos']);
      await this.ctx.storage.put('closed', true);
      for (const ws of this.ctx.getWebSockets()) { try { ws.send('{"closed":true}'); ws.close(4000, 'link replaced'); } catch (e) {} }
      return json({ok:true}, 200, cors());
    }
    if ('state' in body) await this.ctx.storage.delete('closed');
    const out = {};
    for (const k of ['state', 'pool', 'logo', 'tlogos']) {
      if (!(k in body)) continue;
      const j = JSON.stringify(body[k] ?? null);
      await this.ctx.storage.put(k, j);
      out[k] = j;
    }
    const keys = Object.keys(out);
    if (keys.length) {
      const msg = '{' + keys.map(k => `"${k}":${out[k]}`).join(',') + '}';
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch (e) {} }
    }
    return json({ok:true, viewers:this.ctx.getWebSockets().length}, 200, cors());
  }

  async allowed(sid, key) {
    const h = await sha256(key);
    if (h === await this.ctx.storage.get('hash')) return true;
    const now = Date.now();
    if (now - (this.lastLookup || 0) < 4000) return false;
    this.lastLookup = now;
    try {
      const d = await internalGet(this.env, 'l:' + sid, 'live/' + sid + '_board');
      const fresh = d.exists && d.data && d.data.sheetHash;
      if (!fresh) return false;
      await this.ctx.storage.put('hash', fresh);
      return fresh === h;
    } catch (e) { return false; }
  }

  webSocketMessage(ws, msg) {}
  webSocketClose(ws, code) { closeBack(ws, code); }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}
