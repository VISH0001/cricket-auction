// Sign-in on Cloudflare (worker.js → Accounts), with the same functions the app used from Firebase Auth:
// getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, ...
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
  if (!r.ok) throw Object.assign(new Error(d.error || 'Could not sign in'), {code:d.error || 'auth/unknown'});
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

export async function signInWithEmailAndPassword(auth, email, password) {
  const d = await api('signin', {email, password});
  setUser(d.user, d.token);
  return {user:current};
}
// extra: {setupCode} for the organiser's account
export async function createUserWithEmailAndPassword(auth, email, password, extra) {
  const d = await api('signup', Object.assign({email, password}, extra || {}));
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
// No emails yet: the organiser sets a temporary password instead.
export async function sendPasswordResetEmail() { throw Object.assign(new Error('Ask the organiser'), {code:'auth/reset-by-organiser'}); }
export async function sendEmailVerification() {}
// The organiser gives someone a new temporary password. Returns {password, email}.
// Give it an account id, or {email}.
export async function adminResetPassword(who) { return api('reset', typeof who === 'object' ? who : {uid:who}, sessionToken()); }
