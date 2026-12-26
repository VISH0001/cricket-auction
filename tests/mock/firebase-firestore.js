const L = window.localStorage;
const all = () => JSON.parse(L.getItem('mockDb') || '{}');
const put = d => L.setItem('mockDb', JSON.stringify(d));
const subs = new Set();
const notify = () => subs.forEach(s => s());
addEventListener('storage', e => { if (e.key === 'mockDb') notify(); });
export function initializeFirestore(){ return {}; }
export function getFirestore(){ return {}; }
export function persistentLocalCache(){ return {}; }
export function persistentMultipleTabManager(){ return {}; }
export function collection(db, ...p){ return {kind:'col', path:p.join('/')}; }
export function doc(x, ...p){
  const path = x.kind === 'col' ? x.path + '/' + (p.length ? p.join('/') : Math.random().toString(36).slice(2,12)) : p.join('/');
  return {kind:'doc', path, id:path.split('/').pop()};
}
const ST = '__serverTimestamp__';
export function serverTimestamp(){ return ST; }
const fixTs = data => JSON.parse(JSON.stringify(data), (k, v) => v === ST ? Date.now() : v);
function checkUndef(o, path=''){ for (const [k,v] of Object.entries(o)) { if (v === undefined) throw new Error('undefined field '+path+k); if (v && typeof v === 'object') checkUndef(v, path+k+'.'); } }
export async function getDoc(ref){ const v = all()[ref.path]; return {exists: () => !!v, data: () => JSON.parse(JSON.stringify(v))}; }
export async function addDoc(col, data){ const ref = doc(col); const d = all(); d[ref.path] = fixTs(data); put(d); notify(); return ref; }
export async function setDoc(ref, data){
  if (data === null || typeof data !== 'object') throw new Error('bad data');
  checkUndef(data);
  const d = all(); d[ref.path] = fixTs(data); put(d); notify();
  window.__writes = (window.__writes||0) + 1;
  window.__wpath = window.__wpath || {}; const wk = ref.path.replace(/^live\/[^/_]+/, 'live/ID').replace(/^users\/[^/]+\/auctions\/.*/, 'auction'); window.__wpath[wk] = (window.__wpath[wk] || 0) + 1;
}
export async function deleteDoc(ref){ const d = all(); delete d[ref.path]; put(d); notify(); }
export function onSnapshot(ref, a, b, c){
  let cb = a, ecb = b; if (typeof a === 'object' && a) { cb = b; ecb = c; }
  // without mockStrict the approval collections behave as under the old rules (no access)
  if (/^(approved|requests)(\/|$)/.test(ref.path) && !L.getItem('mockStrict')) {
    setTimeout(() => { const e = new Error('denied'); e.code = 'permission-denied'; ecb && ecb(e); }, 10);
    return () => {};
  }
  let seen = new Set(), last = {};
  // billing estimate: one read per document that is new or changed for this listener (like Firestore)
  const bill = (k, v) => { const j = JSON.stringify(v); if (last[k] !== j) { last[k] = j; if (v !== undefined) { window.__reads = window.__reads || {}; window.__reads[ref.path] = (window.__reads[ref.path] || 0) + 1; } } };
  window.__listen = window.__listen || {};
  const run = () => {
    const d = all();
    if (ref.kind === 'doc') {
      const v = d[ref.path];
      bill(ref.path, v);
      cb({exists: () => !!v, data: () => JSON.parse(JSON.stringify(v)), metadata:{fromCache:false}});
    } else {
      const pre = ref.path + '/';
      const keys = Object.keys(d).filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/'));
      const mk = k => ({id:k.slice(pre.length), ref:{kind:'doc', path:k, id:k.slice(pre.length)}, data: () => JSON.parse(JSON.stringify(d[k]))});
      const docs = keys.map(mk);
      keys.forEach(k => bill(k, d[k]));
      const changes = keys.filter(k => !seen.has(k)).map(k => ({type:'added', doc:mk(k)}));
      seen = new Set(keys);
      cb({docs, docChanges: () => changes, metadata:{fromCache:false}});
    }
  };
  subs.add(run); setTimeout(run, 10);
  window.__listen[ref.path] = (window.__listen[ref.path] || 0) + 1;
  return () => { subs.delete(run); window.__listen[ref.path]--; };
}
export async function getDocs(col){ const d = all(); const pre = col.path + '/'; const docs = Object.keys(d).filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(k => ({id:k.slice(pre.length), data:() => JSON.parse(JSON.stringify(d[k]))})); return {docs, size:docs.length}; }
