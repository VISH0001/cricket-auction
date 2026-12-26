const L = window.localStorage;
const users = () => JSON.parse(L.getItem('mockUsers') || '{}');
const verified = () => JSON.parse(L.getItem('mockVerified') || '[]');
const mkUser = e => ({email:e, admin:e.toLowerCase() === 'organiser@example.com', uid:'uid_' + e.replace(/\W/g,'_'), get emailVerified(){ return !L.getItem('mockStrict') || verified().includes(e); }, async reload(){}, async getIdToken(){ return 't'; }});
const cur = () => { const e = L.getItem('mockCur'); return e ? mkUser(e) : null; };
const subs = [];
const fire = () => subs.forEach(cb => cb(cur()));
addEventListener('storage', e => { if (e.key === 'mockCur') fire(); });
export function getAuth(){ return { get currentUser(){ return cur(); } }; }
export function onAuthStateChanged(a, cb){ subs.push(cb); setTimeout(() => cb(cur()), 50); return () => {}; }
const err = code => { const e = new Error(code); e.code = code; return e; };
export async function signInWithEmailAndPassword(a, email, pw){
  await new Promise(r => setTimeout(r, 50));
  const u = users(); if (!u[email] || u[email] !== pw) throw err('auth/invalid-credential');
  L.setItem('mockCur', email); fire();
}
export async function createUserWithEmailAndPassword(a, email, pw){
  const u = users(); if (u[email]) throw err('auth/email-already-in-use');
  if (pw.length < 6) throw err('auth/weak-password');
  u[email] = pw; L.setItem('mockUsers', JSON.stringify(u)); L.setItem('mockCur', email); fire();
}
export async function sendPasswordResetEmail(){ }
export async function signOut(){ L.removeItem('mockCur'); fire(); }

export async function sendEmailVerification(u){ const n = JSON.parse(L.getItem('mockVerifySent') || '[]'); n.push(u.email); L.setItem('mockVerifySent', JSON.stringify(n)); }
export async function adminResetPassword(){ return {password:'temp1234', email:'x'}; }

export async function signInWithGoogle(){ throw Object.assign(new Error('no google in mock'), {code:'auth/google-not-set-up'}); }
export async function googleClientId(){ return ''; }

export async function authConfig(){ return {openSignup: !!(window.__mockOpenSignup)}; }

export async function sendSignInCode(email){ await new Promise(r => setTimeout(r, 50)); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err('auth/invalid-email'); return {wait:180, devCode:'123456'}; }
export async function verifySignInCode(email, code){ await new Promise(r => setTimeout(r, 50)); if (String(code) !== '123456') throw Object.assign(err('auth/code-wrong'), {left:4}); L.setItem('mockCur', email); fire(); return {user:cur()}; }
export const sessionToken = () => 't';
export async function adminUsers(){ return []; }
export async function adminAuctions(){ return []; }
export async function adminSaveAuction(){ return {ok:true}; }
export async function adminTransfer(){ return {ok:true}; }
export async function adminTakeBack(){ return {ok:true}; }
export async function adminLeave(){ return {ok:true}; }
