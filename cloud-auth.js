// Sign-in on Cloudflare (worker.js → Accounts): an emailed 6-digit code or Google, no passwords.
// getAuth / onAuthStateChanged / signOut keep the shape the app used with Firebase Auth.
// The session is a random token kept in this browser (localStorage); every tab shares it.
const KEY = 'ca_session';
const listeners = new Set();
let current = null, ready = false;

const authObj = { get currentUser() { return current; } };
export function getAuth() { return authObj; }
export const sessionToken = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
function storeToken(t) { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch (e) {} }

function mkUser(u) {
  return {uid:u.uid, email:u.email, admin:!!u.admin, emailVerified:true, async reload() {}, async getIdToken() { return sessionToken(); }};
}
async function api(path, body, token) {
  let r;
  try {
    r = await fetch('/api/auth/' + path, {
      method:body ? 'POST' : 'GET',
      headers:Object.assign({'Content-Type':'application/json'}, token ? {Authorization:'Bearer ' + token} : {}),
      body:body ? JSON.stringify(body) : undefined, cache:'no-store'
    });
  } catch (e) { throw Object.assign(new Error('No connection'), {code:'auth/network-request-failed'}); }
  let d = {};
  try { d = await r.json(); } catch (e) {}
  if (!r.ok) throw Object.assign(new Error(d.error || 'Could not sign in'), {code:d.error || 'auth/unknown', wait:d.wait, left:d.left});
  return d;
}
function announce() {
  listeners.forEach(cb => { try { cb(current); } catch (e) { console.error(e); } });
  try { window.dispatchEvent(new Event('ca-auth')); } catch (e) {}
}
function setUser(u, token) {
  if (token !== undefined) storeToken(token);
  current = u ? mkUser(u) : null;
  announce();
}

export function onAuthStateChanged(auth, cb) {
  listeners.add(cb);
  if (ready) setTimeout(() => cb(current), 0);
  return () => listeners.delete(cb);
}

// On load: who is signed in here? (Keeps trying while offline, so a bad connection doesn't sign anyone out.)
async function boot() {
  const t = sessionToken();
  if (t) {
    try { current = mkUser((await api('me', null, t)).user); }
    catch (e) {
      if (e.code === 'auth/network-request-failed') { setTimeout(boot, 3000); return; }
      storeToken(null); current = null;
    }
  }
  ready = true;
  announce();
}
boot();

// signed in or out in another tab
addEventListener('storage', e => {
  if (e.key !== KEY) return;
  if (!e.newValue) { current = null; announce(); }
  else api('me', null, e.newValue).then(d => { current = mkUser(d.user); announce(); }).catch(() => {});
});

// Email the 6-digit code. Resolves {wait} (seconds before another code can be sent; devCode only in local tests).
// Errors carry .wait (seconds) when it's too soon to send another.
export async function sendSignInCode(email) { return api('code/send', {email}); }
// The code from the email: signs in (a new email gets an account).
export async function verifySignInCode(email, code) {
  const d = await api('code/verify', {email, code});
  setUser(d.user, d.token);
  return {user:current};
}
// "Continue with Google": the ID token Google gave the page; the server checks it and opens the account.
export async function signInWithGoogle(credential) {
  const d = await api('google', {credential});
  setUser(d.user, d.token);
  return {user:current};
}
// The site's settings: {googleClientId ('' = no Google button), openSignup (true = no approval needed)}.
let configP = null;
export function authConfig() {
  if (!configP) configP = api('config').catch(() => { configP = null; return {}; });
  return configP;
}
export async function googleClientId() { return (await authConfig()).googleClientId || ''; }
export async function signOut() {
  const t = sessionToken();
  setUser(null, null);
  if (t) api('signout', {}, t).catch(() => {});
}
export async function sendEmailVerification() {}

// The organiser's view (the server refuses anyone else): every account, one account's auctions, and saving an edit.
async function admin(path, body) {
  let r;
  try {
    r = await fetch('/api/admin/' + path, {method:body ? 'POST' : 'GET', cache:'no-store',
      headers:Object.assign({'Content-Type':'application/json', Authorization:'Bearer ' + sessionToken()}), body:body ? JSON.stringify(body) : undefined});
  } catch (e) { throw Object.assign(new Error('No connection'), {code:'network'}); }
  let d = {};
  try { d = await r.json(); } catch (e) {}
  if (!r.ok) throw Object.assign(new Error(d.error || 'Failed'), {code:d.error || 'failed', status:r.status});
  return d;
}
export const adminUsers = () => admin('users').then(d => d.users || []);
export const adminAuctions = uid => admin('auctions?uid=' + encodeURIComponent(uid)).then(d => d.auctions || []);
// baseRev: the auction's rev when it was loaded; refused (code 'changed') if they've changed it since
export const adminSaveAuction = (uid, id, data, baseRev) => admin('auction', {uid, id, data, baseRev});
// Hand an auction (in account uid) to an email: it moves to their account and the organiser keeps managing it.
export const adminTransfer = (uid, id, email) => admin('transfer', {uid, id, email});
// Move a handed-over auction back into the organiser's own account.
export const adminTakeBack = (uid, id) => admin('takeback', {uid, id});
// Stop managing a handed-over auction (it stays with its owner).
export const adminLeave = (uid, id) => admin('leave', {uid, id});
// Visit counts: {since, all, today, week, month}, each {visits, visitors} (unique visitors). The organiser only.
// It names this browser's visit ID (visit.js), so the server leaves the organiser's own visits out, earlier ones too.
export const adminVisits = () => admin('visits', {mine:localValue('bs_vid')});
function localValue(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
