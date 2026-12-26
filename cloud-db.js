// The app's database on Cloudflare (worker.js → Store), with the same functions the app used from
// Firebase Firestore: doc, collection, setDoc, deleteDoc, getDoc, addDoc, onSnapshot, serverTimestamp.
// Documents live in channels (see worker.js); this page keeps one live connection (WebSocket) per channel it
// uses, reconnects by itself and re-subscribes. Your own changes show here at once (and go to the others).
import { sessionToken } from './cloud-auth.js?v=202612262320';

const SEG_OK = /^[A-Za-z0-9_.@-]{1,128}$/;
const TS = '__sv_ts__';
export function channelOf(path) {
  const s = String(path || '').split('/');
  if (!s.every(x => SEG_OK.test(x))) return null;
  if (s[0] === 'users' && s.length >= 3 && (s[2] === 'auctions' || s[2] === 'shared') && s.length <= 4) return 'u:' + s[1];
  if (s[0] === 'live' && s[1] && (s.length === 2 || (s.length <= 4 && s[2] === 'bids'))) return 'l:' + s[1].replace(/_(bid|pool|board)$/, '');
  if (s[0] === 'capLinks' && s.length <= 2) return 'c';
  if ((s[0] === 'requests' || s[0] === 'approved') && s.length <= 2) return 'a';
  return null;
}

// --- references and snapshots (shaped like Firestore's) ---
const db = {};
export function getFirestore() { return db; }
export function initializeFirestore() { return db; }
export function persistentLocalCache() { return {}; }
export function persistentMultipleTabManager() { return {}; }
const newId = () => { const a = crypto.getRandomValues(new Uint8Array(15)); return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, c => c === '+' ? 'x' : c === '/' ? 'y' : ''); };
export function collection(x, ...segs) {
  const path = (x && x.path ? [x.path, ...segs] : segs).join('/');
  return {type:'collection', kind:'col', path, id:path.split('/').pop()};
}
export function doc(x, ...segs) {
  let path;
  if (x && x.kind === 'col') path = x.path + '/' + (segs.length ? segs.join('/') : newId());
  else path = (x && x.path ? [x.path, ...segs] : segs).join('/');
  return {type:'document', kind:'doc', path, id:path.split('/').pop()};
}
export function serverTimestamp() { return TS; }
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const fillTs = d => JSON.parse(JSON.stringify(d), (k, v) => v === TS ? Date.now() : v);
const parentOf = p => p.split('/').slice(0, -1).join('/');
function docSnap(path, exists, data, meta) {
  const ref = doc(null, ...path.split('/'));
  return {id:ref.id, ref, exists:() => exists, data:() => (exists ? clone(data) : undefined), metadata:meta || {fromCache:false, hasPendingWrites:false}};
}
function fail(code, msg) { return Object.assign(new Error(msg || code), {code}); }

// --- live connections, one per channel ---
const socks = new Map();
const local = new Map();   // path -> data for documents this page knows (for instant local updates)
let seq = 0;

class Chan {
  constructor(ch) {
    this.ch = ch; this.ws = null; this.queue = []; this.waiting = new Map(); this.subs = new Map(); this.tries = 0;
    this.idleTimer = null; this.dead = false; this.lastMsg = 0;
    this.open();
  }
  open() {
    if (this.dead || (this.ws && this.ws.readyState <= 1)) return; // already connecting or connected
    const t = sessionToken();
    this.token = t;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/db/${encodeURIComponent(this.ch)}${t ? '?t=' + encodeURIComponent(t) : ''}`;
    let ws;
    try { ws = new WebSocket(url); } catch (e) { return this.retry(); }
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0; this.lastMsg = Date.now();
      for (const [sid, s] of this.subs) { s.pending = true; this.raw({op:'sub', sid, path:s.path, kind:s.kind}); }
      const q = this.queue; this.queue = [];
      q.forEach(m => ws.send(m));
    };
    ws.onmessage = e => { this.lastMsg = Date.now(); if (e.data !== 'pong') this.onmsg(e.data); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      // requests still waiting for an answer are sent again after reconnecting (all of them are safe to repeat)
      for (const w of this.waiting.values()) if (!this.queue.includes(w.raw)) this.queue.push(w.raw);
      if (!this.dead) this.retry();
    };
  }
  retry() { setTimeout(() => this.open(), Math.min(15000, 400 * 2 ** this.tries++)); }
  // start a fresh connection now (signed in or out, or a silent one), without waiting for the old one to close
  restart() {
    const old = this.ws;
    this.ws = null;
    if (old) { old.onopen = old.onmessage = old.onclose = null; try { old.close(); } catch (e) {} }
    for (const w of this.waiting.values()) if (!this.queue.includes(w.raw)) this.queue.push(w.raw);
    this.open();
  }
  raw(o) {
    const m = JSON.stringify(o);
    if (this.ws && this.ws.readyState === 1) this.ws.send(m); else this.queue.push(m);
    return m;
  }
  request(o) {
    const id = ++seq;
    return new Promise((res, rej) => {
      const raw = JSON.stringify(Object.assign({id}, o));
      this.waiting.set(id, {res, rej, raw});
      if (this.ws && this.ws.readyState === 1) this.ws.send(raw); else this.queue.push(raw);
    });
  }
  onmsg(text) {
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (m.id !== undefined && this.waiting.has(m.id)) {
      const w = this.waiting.get(m.id); this.waiting.delete(m.id);
      if (m.ok) w.res(m); else w.rej(fail(m.code || 'unknown', m.msg));
      this.idleCheck();
      return;
    }
    const s = m.sid && this.subs.get(m.sid);
    if (!s) return;
    if (m.t === 'err') { this.subs.delete(m.sid); s.err && s.err(fail(m.code || 'unknown', m.msg)); this.idleCheck(); return; }
    if (s.kind === 'doc' && m.t === 'doc') {
      s.pending = false;
      if (m.exists) local.set(s.path, m.data); else local.delete(s.path);
      s.cb(docSnap(s.path, !!m.exists, m.data));
      return;
    }
    if (s.kind === 'col') {
      if (m.t === 'reset') { s.building = new Map(); return; }
      if (s.building && (m.t === 'add' || m.t === 'mod')) { s.building.set(m.id, m.data); return; }
      if (m.t === 'ready' && s.building) {
        s.docs = s.building; s.building = null; s.pending = false;
        for (const [id, d] of s.docs) local.set(s.path + '/' + id, d);
        s.fire([...s.docs].map(([id, d]) => ({type:'added', id, data:d})));
        return;
      }
      if (!s.building && (m.t === 'add' || m.t === 'mod' || m.t === 'rm')) {
        const p = s.path + '/' + m.id;
        if (m.t === 'rm') { s.docs.delete(m.id); local.delete(p); }
        else { s.docs.set(m.id, m.data); local.set(p, m.data); }
        s.fire([{type:m.t === 'add' ? 'added' : m.t === 'mod' ? 'modified' : 'removed', id:m.id, data:m.data}]);
      }
    }
  }
  // close a connection nobody is using any more (a captain's one-off look-up, say)
  idleCheck() {
    clearTimeout(this.idleTimer);
    if (this.subs.size || this.waiting.size) return;
    this.idleTimer = setTimeout(() => {
      if (this.subs.size || this.waiting.size) return;
      this.dead = true; socks.delete(this.ch);
      try { this.ws && this.ws.close(); } catch (e) {}
    }, 20000);
  }
}
function chanFor(path) {
  const ch = channelOf(path);
  if (!ch) throw fail('invalid-argument', 'Not a known place in the database: ' + path);
  let c = socks.get(ch);
  if (!c || c.dead) { c = new Chan(ch); socks.set(ch, c); }
  clearTimeout(c.idleTimer);
  return c;
}
// signing in or out changes who you are to the database: start every connection again
function reconnectAll() {
  for (const c of socks.values()) if (!c.dead && c.token !== sessionToken()) c.restart();
}
addEventListener('ca-auth', reconnectAll);
addEventListener('storage', e => { if (e.key === 'ca_session') reconnectAll(); });
// keep connections alive through phone networks and notice silent ones
setInterval(() => {
  for (const c of socks.values()) {
    if (!c.ws || c.ws.readyState !== 1) continue;
    if (Date.now() - c.lastMsg > 75000) { c.restart(); continue; }
    try { c.ws.send('ping'); } catch (e) {}
  }
}, 30000);

// --- this page's own changes show at once ---
function applyLocal(path, exists, data) {
  if (exists) local.set(path, data); else local.delete(path);
  const parent = parentOf(path), id = path.split('/').pop();
  for (const c of socks.values()) for (const s of c.subs.values()) {
    if (s.kind === 'doc' && s.path === path) s.cb(docSnap(path, exists, data, {fromCache:false, hasPendingWrites:true}));
    else if (s.kind === 'col' && s.path === parent && s.docs) {
      const had = s.docs.has(id);
      if (exists) s.docs.set(id, data); else s.docs.delete(id);
      if (exists || had) s.fire([{type:exists ? (had ? 'modified' : 'added') : 'removed', id, data}]);
    }
  }
}

// --- the Firestore-shaped functions the app calls ---
export async function setDoc(ref, data) {
  if (!data || typeof data !== 'object') throw fail('invalid-argument', 'Bad data');
  const payload = clone(data);
  const c = chanFor(ref.path);
  if (!/\/bids\//.test(ref.path)) applyLocal(ref.path, true, fillTs(payload));
  try { await c.request({op:'set', path:ref.path, data:payload}); }
  catch (e) { refresh(ref.path); throw e; }
}
export async function addDoc(col, data) {
  const ref = doc(col);
  await setDoc(ref, data);
  return ref;
}
export async function deleteDoc(ref) {
  if (/\/bids\//.test(ref.path)) return; // bid requests aren't stored, so there's nothing to delete
  const c = chanFor(ref.path);
  if (!/\/bids\//.test(ref.path)) applyLocal(ref.path, false, null);
  try { await c.request({op:'del', path:ref.path}); }
  catch (e) { refresh(ref.path); throw e; }
}
export async function getDoc(ref) {
  const r = await chanFor(ref.path).request({op:'get', path:ref.path});
  return docSnap(ref.path, !!r.exists, r.data);
}
// a change was refused: show what the database really has
function refresh(path) { getDoc({path}).then(s => applyLocal(path, s.exists(), s.data())).catch(() => {}); }

export function onSnapshot(ref, a, b, c) {
  let cb = a, err = b;
  if (a && typeof a === 'object' && typeof a !== 'function') { cb = b; err = c; }
  const ch = chanFor(ref.path);
  const sid = 's' + (++seq);
  const s = {path:ref.path, kind:ref.kind === 'col' ? 'col' : 'doc', cb, err, docs:null, building:null, pending:true};
  if (s.kind === 'col') {
    s.fire = changes => {
      const docs = [...s.docs].map(([id, d]) => docSnap(s.path + '/' + id, true, d));
      cb({docs, size:docs.length, empty:!docs.length, forEach:f => docs.forEach(f), metadata:{fromCache:false, hasPendingWrites:false},
        docChanges:() => changes.map(x => ({type:x.type, doc:docSnap(s.path + '/' + x.id, x.type !== 'removed', x.data)}))});
    };
  } else if (local.has(s.path)) {
    // already known here (for example, just created): show it straight away
    const d = local.get(s.path);
    setTimeout(() => { if (ch.subs.has(sid) && s.pending) cb(docSnap(s.path, true, d, {fromCache:true, hasPendingWrites:false})); }, 0);
  }
  ch.subs.set(sid, s);
  if (ch.ws && ch.ws.readyState === 1) ch.raw({op:'sub', sid, path:s.path, kind:s.kind}); // otherwise sent on connecting
  return () => {
    if (!ch.subs.has(sid)) return;
    ch.subs.delete(sid);
    if (ch.ws && ch.ws.readyState === 1) ch.raw({op:'unsub', sid});
    ch.idleCheck();
  };
}
export async function getDocs() { throw fail('unimplemented', 'getDocs is not available'); }
// for checking connections while testing
export function dbDebug() { return [...socks].map(([ch, c]) => ({ch, open:!!(c.ws && c.ws.readyState === 1), state:c.ws ? c.ws.readyState : null, subs:[...c.subs.values()].map(s => s.path), queue:c.queue.length, waiting:c.waiting.size, dead:c.dead, tokenSet:!!c.token})); }
