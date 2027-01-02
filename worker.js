// Cloudflare Worker for the site: everything that isn't a plain file.
//
// Files (pages, scripts) are served by Cloudflare directly. This code runs for /api/... only:
//   /api/auth/...           accounts: sign in with an emailed code (no passwords; a new email gets an account),
//                           sign in with Google (the Google ID token is checked here), sign out, who am I
//   /api/admin/...          the organiser only: every account, and any account's auctions (view, and edit with care),
//                           and the visit counts
//   /api/visit              a page says a visit has started (visit.js); it answers nothing, so only the organiser sees counts
//   /api/db/<channel>       the app's database, over one live connection (WebSocket) per channel
//   /api/sheet/<id>/ws|push the live players sheet's room (updates to viewers are free)
//
// The database keeps the same shape the app used with Firebase (users/<uid>/auctions/<id>, live/<id>,
// live/<id>/bids/<id>, capLinks/<token>, requests/<uid>, approved/<uid>) and enforces the same rules.
// Documents are grouped into channels, each a Durable Object (Store):
//   u:<uid>   a person's auctions                       l:<id>  an auction's public copies and its bids
//   c         captain / auctioneer links                a       accounts waiting for approval, approved
// Accounts (emails, sign-in codes, sessions) live in one Durable Object (Accounts).
import { DurableObject } from 'cloudflare:workers';

const ID_OK = /^[A-Za-z0-9_-]{6,80}$/;
const SEG_OK = /^[A-Za-z0-9_.@-]{1,128}$/;
const TS = '__sv_ts__';                      // what the browser sends for "the server's time now"
const SESSION_DAYS = 90;
const CODE_MINUTES = 10, CODE_TRIES = 5, RESEND_WAIT = 180, CODES_PER_HOUR = 5, IP_CODES_PER_HOUR = 20;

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
  if (s[0] === 'users' && s.length >= 3 && (s[2] === 'auctions' || s[2] === 'shared') && s.length <= 4) return 'u:' + s[1];
  if (s[0] === 'live' && s[1] && (s.length === 2 || (s.length <= 4 && s[2] === 'bids'))) return 'l:' + s[1].replace(/_(bid|pool|board)$/, '');
  if (s[0] === 'capLinks' && s.length <= 2) return 'c';
  if ((s[0] === 'requests' || s[0] === 'approved') && s.length <= 2) return 'a';
  return null;
}
const channelOk = ch => ch === 'c' || ch === 'a' || /^[ul]:[A-Za-z0-9_.@-]{1,128}$/.test(ch);
const store = (env, ch) => env.STORE.get(env.STORE.idFromName(ch));
const accounts = env => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts'));
const visits = env => env.VISITS.get(env.VISITS.idFromName('visits'));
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

    // visit counts: a page says a visit has started (visit.js). The answer is always empty, whoever asks: only the
    // organiser can read the counts (/api/admin/visits). Notes from other sites, search engines and link previews are ignored.
    if (p === '/api/visit') {
      if (request.method !== 'POST') return err('not-found', 404);
      const origin = request.headers.get('Origin'), ua = request.headers.get('User-Agent') || '';
      if (Number(request.headers.get('Content-Length') || 0) < 500 && (!origin || origin === url.origin) && ua && !BOT_UA.test(ua)) {
        let vid = '';
        try { vid = String(JSON.parse(await request.text()).v || ''); } catch (e) {}
        if (VID_OK.test(vid)) {
          try { await visits(env).fetch('https://do/visit', {method:'POST', body:JSON.stringify({vid, ip:request.headers.get('CF-Connecting-IP') || ''})}); } catch (e) {}
        }
      }
      return new Response(null, {status:204, headers:{'Cache-Control':'no-store'}});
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
    if (p === '/api/auth/signin' || p === '/api/auth/signup' || p === '/api/auth/reset') return err('auth/use-code', 410); // passwords are gone
    m = p.match(/^\/api\/auth\/(signout|me|code\/send|code\/verify)$/);
    if (m) {
      if (m[1].startsWith('code/') && request.method !== 'POST') return err('not-found', 404);
      let body = request.method === 'POST' ? await request.text() : undefined;
      if (m[1] === 'code/send') { // the sender's address, for the per-address limit on codes
        let b = {};
        try { b = JSON.parse(body || '{}'); } catch (e) {}
        b.ip = request.headers.get('CF-Connecting-IP') || '';
        body = JSON.stringify(b);
      }
      return accounts(env).fetch(new Request('https://do/auth/' + m[1], {
        method:request.method === 'POST' ? 'POST' : 'GET',
        headers:{'Content-Type':'application/json', 'Authorization':request.headers.get('Authorization') || ''},
        body
      }));
    }

    // the organiser's view: every account and any account's auctions. Looking changes nothing and tells nobody;
    // an edit is saved only when the organiser confirms it, and only if the auction hasn't changed meanwhile.
    m = p.match(/^\/api\/admin\/(users|auctions|auction|transfer|takeback|leave|visits)$/);
    if (m) {
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const r = token ? await accounts(env).fetch('https://do/internal/session', {method:'POST', body:JSON.stringify({token})}) : null;
      const me = r && r.ok ? await r.json() : null;
      if (!me || !me.admin) return err('not-allowed', 403);
      if (m[1] === 'visits') { // POST {mine}: this browser's visit ID, whose visits are left out (the organiser's own)
        if (request.method === 'POST') {
          let mine = '';
          try { mine = String((await request.json()).mine || ''); } catch (e) {}
          if (VID_OK.test(mine)) await visits(env).fetch('https://do/forget', {method:'POST', body:JSON.stringify({vid:mine})});
        }
        return visits(env).fetch('https://do/stats');
      }
      if (m[1] === 'users' && request.method === 'GET') {
        const users = await (await accounts(env).fetch('https://do/internal/users')).json();
        await Promise.all(users.map(async u => {
          try {
            const list = await (await store(env, 'u:' + u.uid).fetch('https://do/internal/summary', {method:'POST', body:JSON.stringify({prefix:'users/' + u.uid + '/auctions/'})})).json();
            u.auctions = list.filter(a => !a.backup).length;
            u.active = Math.max(0, ...list.map(a => a.updated || 0));
          } catch (e) { u.auctions = null; }
        }));
        return json({users});
      }
      const uid = url.searchParams.get('uid') || '';
      if (m[1] === 'auctions' && request.method === 'GET') {
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(uid)) return err('bad-uid');
        const list = await (await store(env, 'u:' + uid).fetch('https://do/internal/list', {method:'POST', body:JSON.stringify({prefix:'users/' + uid + '/auctions/'})})).json();
        return json({auctions:list.map(x => Object.assign({id:x.path.split('/').pop()}, x.data))});
      }
      if ((m[1] === 'transfer' || m[1] === 'takeback' || m[1] === 'leave') && request.method === 'POST') {
        let b = {};
        try { b = await request.json(); } catch (e) {}
        const from = String(b.uid || ''), id = String(b.id || '');
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(from) || !SEG_OK.test(id)) return err('bad-request');
        if (m[1] === 'leave') return leaveAuction(env, me, from, id);
        let to;
        if (m[1] === 'takeback') to = {uid:me.uid, email:me.email};
        else {
          const r = await accounts(env).fetch('https://do/internal/account', {method:'POST', body:JSON.stringify({email:b.email})});
          if (!r.ok) return err('auth/invalid-email');
          to = await r.json();
        }
        return moveAuction(env, me, from, id, to);
      }
      if (m[1] === 'auction' && request.method === 'POST') {
        let b = {};
        try { b = await request.json(); } catch (e) {}
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(b.uid || '')) || !SEG_OK.test(String(b.id || '')) || !b.data || typeof b.data !== 'object' || Array.isArray(b.data)) return err('bad-request');
        if (JSON.stringify(b.data).length > 900000) return err('too-big');
        return store(env, 'u:' + b.uid).fetch('https://do/internal/put', {method:'POST', body:JSON.stringify({path:'users/' + b.uid + '/auctions/' + b.id, data:b.data, baseRev:b.baseRev})});
      }
      return err('not-found', 404);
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
    // the organiser's view (worker.js checks it's the organiser before calling these)
    if (url.pathname === '/internal/list' || url.pathname === '/internal/summary') {
      const {prefix} = await request.json();
      const out = [];
      for (const [k, v] of await this.ctx.storage.list({prefix})) {
        if (parentOf(k) + '/' !== prefix) continue;
        const d = JSON.parse(v);
        out.push(url.pathname === '/internal/list' ? {path:k, data:d}
          : {id:idOf(k), name:d.name || '', phase:d.phase || '', updated:d.updated || 0, backup:!!d.backup, teams:(d.teams || []).length, sold:(d.sold || []).length});
      }
      return json(out);
    }
    if (url.pathname === '/internal/create') { // a new document (refused if one is already there)
      const {path, data} = await request.json();
      if ((await this.ctx.storage.get(path)) !== undefined) return err('exists', 409);
      await this.ctx.storage.put(path, JSON.stringify(data));
      this.broadcast(null, path, true, data, false);
      return json({ok:true});
    }
    if (url.pathname === '/internal/delete') {
      const {path} = await request.json();
      if ((await this.ctx.storage.get(path)) === undefined) return json({ok:true});
      await this.ctx.storage.delete(path);
      this.broadcast(null, path, false, null, true);
      return json({ok:true});
    }
    if (url.pathname === '/internal/patch') { // change some fields of a document
      const {path, set} = await request.json();
      const v = await this.ctx.storage.get(path);
      if (v === undefined) return err('not-found', 404);
      const data = Object.assign(JSON.parse(v), set || {});
      await this.ctx.storage.put(path, JSON.stringify(data));
      this.broadcast(null, path, true, data, true);
      return json({ok:true, data});
    }
    if (url.pathname === '/internal/setOwner') { // an auction's public copies now belong to its new owner
      const {paths, owner} = await request.json();
      for (const path of paths || []) {
        const v = await this.ctx.storage.get(path);
        if (v === undefined) continue;
        const data = Object.assign(JSON.parse(v), {owner});
        await this.ctx.storage.put(path, JSON.stringify(data));
        this.broadcast(null, path, true, data, true);
      }
      return json({ok:true});
    }
    if (url.pathname === '/internal/put') {
      const {path, data, baseRev} = await request.json();
      const before = await this.ctx.storage.get(path);
      if (before === undefined) return err('not-found', 404);
      const old = JSON.parse(before);
      if ((old.rev || 0) !== (baseRev || 0)) return json({error:'changed', rev:old.rev || 0}, 409); // they changed it meanwhile
      await this.ctx.storage.put(path, JSON.stringify(data));
      this.broadcast(null, path, true, data, true); // an open control panel takes the new copy (it has a higher rev)
      return json({ok:true});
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
          // the organiser watching an auction they manage: once the owner removes them (or it moves), they stop
          // getting it, straight away
          if (s.k === 'doc' && s.p === path && path.startsWith('users/') && att.who && att.who.uid !== path.split('/')[1]
              && !(exists && Array.isArray(data.mgrs) && data.mgrs.includes(att.who.uid))) {
            delete att.subs[sid];
            ws.serializeAttachment(att);
            ws.send(JSON.stringify({sid, t:'err', code:'permission-denied', msg:'You no longer manage this auction.'}));
            continue;
          }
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
      if (who.uid && who.uid === s[1] && who.approved) return;
      // an auction the organiser handed over and still manages (listed in its mgrs; the owner can remove them)
      if (who.admin && kind === 'doc' && s[2] === 'auctions' && s.length === 4 && await this.manages(who, path)) return;
      throw permission();
    }
    if (s[0] === 'live') {
      if (s.length >= 3) { // the bids of an auction: only its owner's control panel (or the organiser managing it)
        if (kind !== 'col' || !who.uid || ((await this.liveOwner(s[1])) !== who.uid && !who.admin)) throw permission();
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
      if (who.uid && who.uid === s[1]) {
        if (!old && !who.approved) throw permission('Your account isn’t approved yet.');
        return;
      }
      // the organiser managing a handed-over auction: changes to it (they may take themselves off, not add anyone),
      // and the copy saved before a reset
      if (who.admin && s[2] === 'auctions' && s.length === 4) {
        const sub = (a, b) => (Array.isArray(a) ? a : []).every(x => (Array.isArray(b) ? b : []).includes(x));
        if (old && (old.mgrs || []).includes(who.uid) && sub(data.mgrs, old.mgrs)) return;
        if (!old && data.backup === true && typeof data.backupOf === 'string' && SEG_OK.test(data.backupOf)
            && await this.manages(who, 'users/' + s[1] + '/auctions/' + data.backupOf) && sub(data.mgrs, [who.uid])) return;
      }
      throw permission();
    }
    if (s[0] === 'live' && isBid(path)) {
      if (!keysOnly(data, ['team', 'token', 'amt', 'pkey', 'at']) || typeof data.token !== 'string' || typeof data.amt !== 'number' || !tsFields.includes('at')) throw permission();
      const link = await this.capLink(data.token);
      if (!link || link.liveId !== s[1] || link.team !== data.team) throw permission('This link is no longer active.');
      return;
    }
    if (s[0] === 'live' || s[0] === 'capLinks') {
      // the organiser managing someone's auction writes its copies in the owner's name (the owner stays the owner)
      if (who.admin && (old ? data.owner === old.owner : typeof data.owner === 'string')) return;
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
    if (s[0] === 'live' || s[0] === 'capLinks') { if (who.uid && (old.owner === who.uid || who.admin)) return; throw permission(); }
    if (s[0] === 'requests' || s[0] === 'approved') { if (who.admin) return; throw permission(); }
    throw permission();
  }
  // Is this signed-in organiser one of the auction's managers (an auction they handed over and kept access to)?
  async manages(who, path) {
    const v = await this.ctx.storage.get(path);
    if (v === undefined) return false;
    const d = JSON.parse(v);
    return Array.isArray(d.mgrs) && d.mgrs.includes(who.uid);
  }

  webSocketClose(ws, code) { closeBack(ws, code); }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}

/* ============================== handing an auction to someone else ============================== */
// The organiser can hand any auction to an email: it moves to that email's account (made if they've never signed
// in; it's there when they do), with its saved copies, and its public copies (captain links, projector, live sheet)
// change owner so the links keep working. The organiser stays a manager (mgrs) and keeps it under "Shared by you"
// (users/<organiser>/shared/<id>), unless they hand it to themselves (taking it back). The new owner can do
// everything with it, including removing the organiser's access; the organiser can take it back or step away.
const idSafe = x => typeof x === 'string' && SEG_OK.test(x);
function publicPaths(a) {
  const out = [], sid = a.sheetId || a.liveId;
  if (idSafe(a.liveId)) out.push('live/' + a.liveId, 'live/' + a.liveId + '_bid', 'live/' + a.liveId + '_pool', 'live/' + a.liveId + '_board');
  if (idSafe(sid) && sid !== a.liveId) out.push('live/' + sid + '_pool', 'live/' + sid + '_board');
  for (const k of ['screenId', 'logoId', 'tlId']) if (idSafe(a[k])) out.push('live/' + a[k]);
  for (const t of Object.values(a.links || {})) if (idSafe(t)) out.push('capLinks/' + t);
  if (idSafe(a.auctLink)) out.push('capLinks/' + a.auctLink);
  return out;
}
async function storeCall(env, ch, op, body) {
  const r = await store(env, ch).fetch('https://do/internal/' + op, {method:'POST', body:JSON.stringify(body)});
  let d = {};
  try { d = await r.json(); } catch (e) {}
  return {ok:r.ok, status:r.status, data:d};
}
async function moveAuction(env, me, from, id, to) {
  if (to.uid === from) return err('same-owner');
  const src = await internalGet(env, 'u:' + from, `users/${from}/auctions/${id}`);
  if (!src.exists) return err('not-found', 404);
  if (src.data.backup) return err('is-copy');
  const now = Date.now(), mgrs = to.uid === me.uid ? [] : [me.uid];
  const data = Object.assign({}, src.data, {mgrs, rev:(src.data.rev || 0) + 1, updated:now, handedAt:now});
  const made = await storeCall(env, 'u:' + to.uid, 'create', {path:`users/${to.uid}/auctions/${id}`, data});
  if (!made.ok) return err(made.status === 409 ? 'exists' : 'move-failed', made.status === 409 ? 409 : 500);
  // its saved copies (made before a reset) go along
  const copies = await storeCall(env, 'u:' + from, 'list', {prefix:`users/${from}/auctions/`});
  for (const x of (copies.data || [])) {
    if (!x.data || !x.data.backup || x.data.backupOf !== id) continue;
    const cid = x.path.split('/').pop();
    const ok = await storeCall(env, 'u:' + to.uid, 'create', {path:`users/${to.uid}/auctions/${cid}`, data:Object.assign({}, x.data, {mgrs})});
    if (ok.ok) await storeCall(env, 'u:' + from, 'delete', {path:x.path});
  }
  await storeCall(env, 'u:' + from, 'delete', {path:`users/${from}/auctions/${id}`}); // an open control panel there sees it go
  // public copies change owner, by channel
  const byCh = {};
  for (const path of publicPaths(src.data)) { const ch = channelOf(path); if (ch) (byCh[ch] = byCh[ch] || []).push(path); }
  await Promise.all(Object.entries(byCh).map(([ch, paths]) => storeCall(env, ch, 'setOwner', {paths, owner:to.uid})));
  // the organiser's own list of auctions they've handed over
  const ptr = `users/${me.uid}/shared/${id}`;
  if (to.uid === me.uid) await storeCall(env, 'u:' + me.uid, 'delete', {path:ptr});
  else {
    await storeCall(env, 'u:' + me.uid, 'delete', {path:ptr});
    await storeCall(env, 'u:' + me.uid, 'create', {path:ptr, data:{owner:to.uid, email:to.email, name:src.data.name || '', at:now}});
  }
  return json({ok:true, owner:to.uid, email:to.email});
}
// The organiser steps away from an auction they handed over: off its managers, off their "Shared by you" list.
async function leaveAuction(env, me, owner, id) {
  const path = `users/${owner}/auctions/${id}`, cur = await internalGet(env, 'u:' + owner, path);
  if (cur.exists && Array.isArray(cur.data.mgrs) && cur.data.mgrs.includes(me.uid))
    await storeCall(env, 'u:' + owner, 'patch', {path, set:{mgrs:cur.data.mgrs.filter(x => x !== me.uid), rev:(cur.data.rev || 0) + 1, updated:Date.now()}});
  await storeCall(env, 'u:' + me.uid, 'delete', {path:`users/${me.uid}/shared/${id}`});
  return json({ok:true});
}

/* ============================== accounts ============================== */
// No passwords. Signing in proves you own the email: either Google says so, or you type the 6-digit code we
// emailed you (sent through Resend from EMAIL_FROM, key in the RESEND_API_KEY secret). A new email simply gets
// an account; an email that already has one (made with a password before, or with Google) opens that account.
// Codes: valid 10 minutes, 5 tries, a new one at most every 3 minutes and 5 an hour per email (20 an hour per
// network address), so the form can't be used to flood anyone's inbox. Sessions last 90 days on each device.
// For local testing only, DEV_SHOW_CODE = "true" (with no Resend key) hands the code back instead of emailing it.

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function sixDigits() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0] % 1000000).padStart(6, '0');
}
function codeEmail(code) {
  const text = `Your BidStumps sign-in code is ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email: nobody can sign in without the code.\n\nBidStumps · bidstumps.in`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#14171f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#163d8f;padding:18px 24px;color:#f7f4ea;font-size:22px;font-weight:bold">BidStumps</td></tr>
<tr><td style="padding:26px 24px 8px;font-size:16px;line-height:1.5">Your sign-in code is</td></tr>
<tr><td style="padding:0 24px 8px"><div style="font-size:38px;font-weight:bold;letter-spacing:8px;color:#0a1c45">${code}</div></td></tr>
<tr><td style="padding:8px 24px 26px;font-size:14px;line-height:1.5;color:#5b6170">It works for 10 minutes. If you didn't ask for it, you can ignore this email: nobody can sign in without the code.</td></tr>
</table><p style="font-size:12px;color:#8a909c;margin:14px 0 0">BidStumps · bidstumps.in</p></td></tr></table></body></html>`;
  return {text, html};
}

export class Accounts extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.env = env; }
  // ORGANISER_EMAIL is a secret set in the Cloudflare dashboard (kept out of the public code); ADMIN_EMAIL is the old plain setting
  adminEmail() { return String(this.env.ORGANISER_EMAIL || this.env.ADMIN_EMAIL || '').trim().toLowerCase(); }
  userJson(u) { return {uid:u.uid, email:u.email, admin:u.email === this.adminEmail()}; }

  async fetch(request) {
    const route = new URL(request.url).pathname;
    let body = {};
    if (request.method === 'POST') { try { body = await request.json(); } catch (e) {} }
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    try {
      if (route === '/auth/code/send') return await this.sendCode(body);
      if (route === '/auth/code/verify') return await this.verifyCode(body);
      if (route === '/auth/signout') { if (token) await this.ctx.storage.delete('s:' + token); return json({ok:true}); }
      if (route === '/auth/me') {
        const u = await this.session(token);
        return u ? json({user:this.userJson(u)}) : err('auth/no-session', 401);
      }
      if (route === '/internal/google') return await this.google(body);
      if (route === '/internal/session') {
        const u = await this.session(body.token);
        return u ? json(this.userJson(u)) : err('auth/no-session', 401);
      }
      if (route === '/internal/users') return await this.users();
      if (route === '/internal/account') { // for handing an auction to an email: that email's account, made if needed
        const email = String(body.email || '').trim().toLowerCase();
        if (!EMAIL_OK.test(email) || email.length > 200) return err('auth/invalid-email');
        const u = await this.accountFor(email);
        return json({uid:u.uid, email:u.email});
      }
      if (route === '/internal/email') {
        const u = await this.ctx.storage.get('u:' + String(body.uid || ''));
        return u ? json({uid:u.uid, email:u.email}) : err('not-found', 404);
      }
    } catch (e) { return err('auth/internal', 500); }
    return err('not-found', 404);
  }

  // A new session; the account remembers when and how it last signed in (for the organiser's view).
  async newSession(u, via) {
    const token = rand(32);
    await this.ctx.storage.put('s:' + token, {uid:u.uid, exp:Date.now() + SESSION_DAYS * 86400000});
    u.last = Date.now(); u.via = via; u.signins = (u.signins || 0) + 1;
    await this.ctx.storage.put('u:' + u.uid, u);
    return token;
  }
  async session(token) {
    if (!token || typeof token !== 'string') return null;
    const s = await this.ctx.storage.get('s:' + token);
    if (!s) return null;
    if (s.exp < Date.now()) { await this.ctx.storage.delete('s:' + token); return null; }
    return (await this.ctx.storage.get('u:' + s.uid)) || null;
  }
  // the account for this email, made if there isn't one yet
  async accountFor(email) {
    const uid = await this.ctx.storage.get('e:' + email);
    let u = uid ? await this.ctx.storage.get('u:' + uid) : null;
    if (!u) {
      u = {uid:'u' + rand(15).replace(/[-_]/g, 'x'), email, created:Date.now()};
      await this.ctx.storage.put('e:' + email, u.uid);
      await this.ctx.storage.put('u:' + u.uid, u);
    }
    return u;
  }

  async sendCode(body) {
    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_OK.test(email) || email.length > 200) return err('auth/invalid-email');
    const now = Date.now(), key = 'c:' + email;
    const rec = (await this.ctx.storage.get(key)) || {};
    const resendWait = Math.max(1, Number(this.env.CODE_RESEND_WAIT) || RESEND_WAIT); // CODE_RESEND_WAIT: shorter only in local tests
    const waitLeft = Math.ceil(((rec.sentAt || 0) + resendWait * 1000 - now) / 1000);
    if (waitLeft > 0) return json({error:'auth/code-wait', wait:waitLeft}, 429);
    const hour = (rec.hourStart || 0) > now - 3600000 ? rec : {hourStart:now, hourCount:0};
    if ((hour.hourCount || 0) >= CODES_PER_HOUR) return json({error:'auth/too-many-codes', wait:Math.ceil((hour.hourStart + 3600000 - now) / 1000)}, 429);
    const ip = String(body.ip || '').slice(0, 64);
    if (ip) {
      const ik = 'ip:' + ip, ir = (await this.ctx.storage.get(ik)) || {};
      const ih = (ir.start || 0) > now - 3600000 ? ir : {start:now, n:0};
      if (ih.n >= IP_CODES_PER_HOUR) return json({error:'auth/too-many-codes', wait:Math.ceil((ih.start + 3600000 - now) / 1000)}, 429);
      await this.ctx.storage.put(ik, {start:ih.start, n:ih.n + 1});
    }
    const code = sixDigits();
    const key2 = this.env.RESEND_API_KEY, dev = String(this.env.DEV_SHOW_CODE || '') === 'true';
    if (key2) {
      const {text, html} = codeEmail(code);
      let r;
      try {
        r = await fetch('https://api.resend.com/emails', {method:'POST',
          headers:{'Authorization':'Bearer ' + key2, 'Content-Type':'application/json'},
          body:JSON.stringify({from:this.env.EMAIL_FROM || 'BidStumps <no-reply@bidstumps.in>', to:[email], subject:`${code} is your BidStumps code`, text, html})});
      } catch (e) { return err('auth/email-failed', 502); }
      if (!r.ok) return err(r.status === 429 ? 'auth/email-limit' : 'auth/email-failed', r.status === 429 ? 429 : 502);
    } else if (!dev) return err('auth/email-not-set-up', 503);
    await this.ctx.storage.put(key, {hash:await sha256(email + ':' + code), exp:now + CODE_MINUTES * 60000, tries:0, sentAt:now, hourStart:hour.hourStart, hourCount:(hour.hourCount || 0) + 1});
    return json(Object.assign({ok:true, wait:resendWait}, !key2 && dev ? {devCode:code} : {}));
  }

  async verifyCode(body) {
    const email = String(body.email || '').trim().toLowerCase(), code = String(body.code || '').replace(/\D/g, '');
    if (!EMAIL_OK.test(email)) return err('auth/invalid-email');
    if (code.length !== 6) return err('auth/code-wrong');
    const key = 'c:' + email, rec = await this.ctx.storage.get(key);
    if (!rec || !rec.hash || rec.exp < Date.now()) return err('auth/code-expired');
    if (!sameText(await sha256(email + ':' + code), rec.hash)) {
      const tries = (rec.tries || 0) + 1;
      if (tries >= CODE_TRIES) { // that code is used up; the resend limits still apply
        await this.ctx.storage.put(key, {sentAt:rec.sentAt, hourStart:rec.hourStart, hourCount:rec.hourCount});
        return err('auth/code-used-up');
      }
      await this.ctx.storage.put(key, Object.assign({}, rec, {tries}));
      return json({error:'auth/code-wrong', left:CODE_TRIES - tries}, 400);
    }
    // right code: it can't be used again, and the 3-minute wait is cleared (they're in)
    await this.ctx.storage.delete(key);
    const u = await this.accountFor(email);
    return json({token:await this.newSession(u, 'code'), user:this.userJson(u)});
  }

  // Signed in with Google (the Worker has checked Google's token): the account for this Google account, or
  // the account already made with this email (now also opened with Google), or a new one.
  async google(who) {
    const sub = String(who.sub || ''), email = String(who.email || '').toLowerCase();
    if (!sub || !EMAIL_OK.test(email)) return err('auth/google-failed', 401);
    let uid = await this.ctx.storage.get('g:' + sub);
    let u = uid ? await this.ctx.storage.get('u:' + uid) : null;
    if (!u) {
      u = await this.accountFor(email);
      u.google = sub;
      await this.ctx.storage.put('u:' + u.uid, u);
      await this.ctx.storage.put('g:' + sub, u.uid);
    }
    return json({token:await this.newSession(u, 'google'), user:this.userJson(u)});
  }

  // every account, for the organiser's view
  async users() {
    const out = [];
    for (const [, u] of await this.ctx.storage.list({prefix:'u:'})) {
      out.push({uid:u.uid, email:u.email, created:u.created || 0, last:u.last || 0, via:u.via || (u.hash ? 'password' : u.google ? 'google' : ''), signins:u.signins || 0, google:!!u.google, admin:u.email === this.adminEmail()});
    }
    return json(out);
  }
}

/* ============================== visit counts (the organiser only) ============================== */
// Every page runs visit.js, which sends one small note (POST /api/visit) when a visit starts: a random ID that the
// browser made the first time it opened the site and keeps in its storage. A visit is one sitting: refreshing or
// moving between pages doesn't count again, and a new visit starts after 30 minutes away (the browser decides;
// this counts at most one visit per ID per 30 minutes anyway). Unique visitors are the different IDs: one per
// browser, so a person on a phone and a laptop counts twice, and a browser whose storage is cleared counts again.
// Nothing else is kept: no name, email, sign-in or internet address (the address is used only in memory, to stop
// one address making up hundreds of visitors). Days run midnight to midnight, India time.
// The organiser's own visits are left out: when he looks at the counts, the app names his browser's ID, and this
// forgets every visit it made (earlier ones too) and ignores it from then on (visit.js also stops sending there).
// Only the organiser can read the counts (/api/admin/visits); /api/visit never answers with anything.
const VID_OK = /^[A-Za-z0-9_-]{16,64}$/, VISIT_GAP = 30 * 60000, NEW_VISITORS_PER_IP_HOUR = 100;
const BOT_UA = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|telegram|discord|skype|embedly|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|monitor|pingdom|uptime/i;
const istDay = t => new Date(t + 330 * 60000).toISOString().slice(0, 10);
const istStart = day => Date.parse(day + 'T00:00:00+05:30');

export class Visits extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS visitors (vid TEXT PRIMARY KEY, first INTEGER NOT NULL, last INTEGER NOT NULL, visits INTEGER NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS visitors_last ON visitors (last)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, visits INTEGER NOT NULL, visitors INTEGER NOT NULL)');
    // each ID's visits per day, so the organiser's own can be taken out of the day totals exactly
    this.sql.exec('CREATE TABLE IF NOT EXISTS visitor_days (vid TEXT NOT NULL, day TEXT NOT NULL, visits INTEGER NOT NULL, PRIMARY KEY (vid, day))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS left_out (vid TEXT PRIMARY KEY, at INTEGER NOT NULL)'); // the organiser's browsers
    this.ips = new Map(); // address -> {start, n}: new visitors in the last hour, in memory only
  }

  async fetch(request) {
    const route = new URL(request.url).pathname;
    if (route === '/visit') {
      let b = {};
      try { b = await request.json(); } catch (e) {}
      const vid = String(b.vid || ''), now = Date.now(), today = istDay(now);
      if (!VID_OK.test(vid) || this.sql.exec('SELECT 1 FROM left_out WHERE vid = ?', vid).toArray().length) return new Response(null, {status:204});
      const row = this.sql.exec('SELECT last FROM visitors WHERE vid = ?', vid).toArray()[0];
      const gap = (Number(this.env.VISIT_GAP) || 0) > 0 ? Number(this.env.VISIT_GAP) * 1000 : VISIT_GAP; // VISIT_GAP (seconds): shorter only in local tests
      if (row && now - row.last < gap) return new Response(null, {status:204}); // already counted this sitting
      if (!row && !this.newVisitorOk(String(b.ip || ''), now)) return new Response(null, {status:204});
      if (row) this.sql.exec('UPDATE visitors SET last = ?, visits = visits + 1 WHERE vid = ?', now, vid);
      else this.sql.exec('INSERT INTO visitors (vid, first, last, visits) VALUES (?, ?, ?, 1)', vid, now, now);
      const firstToday = !row || istDay(row.last) !== today ? 1 : 0;
      this.sql.exec('INSERT INTO days (day, visits, visitors) VALUES (?, 1, ?) ON CONFLICT (day) DO UPDATE SET visits = visits + 1, visitors = visitors + excluded.visitors', today, firstToday);
      this.sql.exec('INSERT INTO visitor_days (vid, day, visits) VALUES (?, ?, 1) ON CONFLICT (vid, day) DO UPDATE SET visits = visits + 1', vid, today);
      return new Response(null, {status:204});
    }
    if (route === '/forget') { // the organiser's browser: take its visits out of every count, and ignore it from now on
      let b = {};
      try { b = await request.json(); } catch (e) {}
      const vid = String(b.vid || '');
      if (VID_OK.test(vid) && !this.sql.exec('SELECT 1 FROM left_out WHERE vid = ?', vid).toArray().length) {
        this.ctx.storage.transactionSync(() => {
          for (const r of this.sql.exec('SELECT day, visits FROM visitor_days WHERE vid = ?', vid).toArray())
            this.sql.exec('UPDATE days SET visits = MAX(visits - ?, 0), visitors = MAX(visitors - 1, 0) WHERE day = ?', r.visits, r.day);
          this.sql.exec('DELETE FROM visitor_days WHERE vid = ?', vid);
          this.sql.exec('DELETE FROM visitors WHERE vid = ?', vid);
          this.sql.exec('INSERT INTO left_out (vid, at) VALUES (?, ?)', vid, Date.now());
        });
      }
      return new Response(null, {status:204});
    }
    if (route === '/stats') {
      const now = Date.now(), one = (q, ...a) => this.sql.exec(q, ...a).toArray()[0] || {};
      const last = n => { // the last n days, today included
        const from = istDay(now - (n - 1) * 86400000);
        return {visits:one('SELECT COALESCE(SUM(visits), 0) AS n FROM days WHERE day >= ?', from).n,
          visitors:one('SELECT COUNT(*) AS n FROM visitors WHERE last >= ?', istStart(from)).n};
      };
      return json({
        since:one('SELECT MIN(day) AS d FROM days').d || null,
        all:{visits:one('SELECT COALESCE(SUM(visits), 0) AS n FROM days').n, visitors:one('SELECT COUNT(*) AS n FROM visitors').n},
        today:last(1), week:last(7), month:last(30)
      });
    }
    return new Response('Not found', {status:404});
  }

  newVisitorOk(ip, now) {
    if (!ip) return true;
    if (this.ips.size > 5000) this.ips.clear();
    const r = this.ips.get(ip);
    const h = r && r.start > now - 3600000 ? r : {start:now, n:0};
    if (h.n >= NEW_VISITORS_PER_IP_HOUR) return false;
    this.ips.set(ip, {start:h.start, n:h.n + 1});
    return true;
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
