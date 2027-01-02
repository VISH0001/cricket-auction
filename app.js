// BidStumps — sign-in, per-account auctions, control panel and projector screen.
// Accounts and data are on Cloudflare (worker.js), through cloud-auth.js and cloud-db.js.
import {
  getAuth, onAuthStateChanged, sendSignInCode, verifySignInCode, adminTakeBack, adminLeave, adminVisits, signOut, sendEmailVerification, signInWithGoogle, googleClientId, authConfig
} from './cloud-auth.js?v=202701021847';
import {
  getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, getDoc, serverTimestamp
} from './cloud-db.js?v=202701021847';
import { THEMES, ROLE_SHORT, esc, fmt, randToken, DEFAULT_COOLDOWN, cleanCooldown, incFor, photoTag, watchPhotos, initials, watchVersion, reloadFresh, withUnit, bigAmount, makeLogo, showLogo, squadLimits, rulesOn, themeFor, inkOn, whileVisible, makeTeamLogo, teamLogoUrls, tlogo, squadSort, mix, tintOn, cleanTint, DEFAULT_TINT} from './shared.js?v=202701021847';
import { createAdminView } from './admin.js?v=202701021847';
import { readPlayersFile } from './players.js?v=202701021847';

const auth = getAuth();
const db = getFirestore();

/* ---------- constants and helpers ---------- */
const APP_VERSION = '2 Jan, 6:47 pm'; // set on each update (also the ?v= on the script files, so browsers load the new files)
const OLD_KEY = 'cricketAuction.v1'; // auction saved in this browser by the first, offline version
const COLORS = ['#c8232b','#1f5fd1','#d99100','#7b3fc4','#0f9160','#d6467f','#1495b8','#8a5a2b','#4b5563','#e0620d','#5d9a12','#0e7490','#9f1239','#4338ca','#a16207','#047857','#7c2d12','#be185d','#1e3a8a','#15803d','#6d28d9','#0f766e','#ca8a04','#475569'];
const NAMES = ['Red Strikers','Blue Thunder','Golden Hawks','Purple Panthers','Green Gladiators','Pink Pythons','Sky Rockets','Brown Bisons','Grey Wolves','Orange Tigers','Lime Lancers','Teal Titans','Crimson Kings','Indigo Knights','Amber Archers','Emerald Eagles','Rust Raiders','Magenta Mavericks','Navy Ninjas','Forest Falcons','Violet Vipers','Jade Jaguars','Mustard Mustangs','Slate Stallions'];
const MAX_TEAMS = 24;
const SQN_MIN = 1.08 / 1.45; // smallest a team name on the squads board may get, next to its usual size (= the player names)
const PAGE_TEAMS = 5;    // more teams than this → the squads board is split into pages
// How long each squads page stays up: 5, 10 or 15 seconds, or any custom number of seconds (default 10).
const PAGE_PRESETS = [5, 10, 15];
const validSec = v => Number.isFinite(v) && v >= 2 && v <= 600;
const pageSec = () => validSec(S.pageSec) ? S.pageSec : 10;
const pageMs = () => pageSec() * 1000;
let pgCustomOpen = false;
// SOLD stays locked until the highest bid has stood this long (seconds, one decimal place, default 3).
const DEFAULT_SOLD_WAIT = 3;
const cleanWait = v => { const n = Math.round(Number(v) * 10) / 10; return Number.isFinite(n) && n >= 0 && n <= 60 ? n : DEFAULT_SOLD_WAIT; };
const soldWaitLeft = () => {
  const c = S && S.current;
  if (!c || !c.lead || !c.bidAt) return 0; // bids placed before this setting existed don't lock SOLD
  return cleanWait(S.soldWait) * 1000 - (Date.now() - c.bidAt);
};
function updateSoldBtn() {
  const b = $('soldBtn'), c = S && S.current;
  if (!c || !c.lead) { b.disabled = true; b.textContent = 'SOLD'; return; }
  const wait = soldWaitLeft();
  b.disabled = wait > 0;
  b.textContent = wait > 0 ? `SOLD in ${(wait / 1000).toFixed(1)} s` : 'SOLD';
}
const FLASH_MS = 6000;
const THEME_KEY = 'cricketAuction.theme'; // last theme picked on this device, used for new auctions
const $ = id => document.getElementById(id);
// Public projector screen: ?screen=<id>&view=auto|squads|bidding. No sign-in and view only: it shows live/<id>,
// a copy of what the projector needs, which the control panel keeps up to date.
const PUB = (() => {
  const q = new URLSearchParams(location.search);
  if (!q.has('screen')) return null;
  const id = (q.get('screen') || '').trim(), v = (q.get('view') || '').toLowerCase();
  return {id, bad:!/^[A-Za-z0-9_-]{6,80}$/.test(id), view:v === 'squads' ? 'squads' : v === 'bidding' || v === 'live' ? 'live' : 'auto'};
})();
const isProj = () => !!PUB || location.hash === '#projector';
const savedTheme = () => { try { return localStorage.getItem(THEME_KEY) || 'royal'; } catch (e) { return 'royal'; } };
const savedCustom = () => { try { return JSON.parse(localStorage.getItem(THEME_KEY + '.custom')) || null; } catch (e) { return null; } };
let themeNow = null;
function applyTheme(id, custom) {
  const t = themeFor(id, custom), key = [t.id, t.field, t.accent].join();
  if (key === themeNow) return;
  themeNow = key;
  const r = document.documentElement;
  r.style.setProperty('--field', t.field); r.style.setProperty('--field2', t.field2);
  r.style.setProperty('--glow', t.glow); r.style.setProperty('--ball', t.accent);
  r.style.setProperty('--ballInk', inkOn(t.accent)); r.style.setProperty('--fieldInk', inkOn(t.field));
  r.classList.toggle('plight', !!t.light);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t.field;
}
const when = ts => ts ? new Date(ts).toLocaleString('en-IN', {day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}) : '';

/* ---------- app state ---------- */
let user;                 // undefined while loading, null when signed out
let auctions = [], listLoaded = false, listUnsub = null;
let aid;                  // id of the open auction (from ?a= in the address)
let S = null;             // the open auction's state
let docUnsub = null, docMissing = false;
let bc = null;            // instant same-computer sync to the projector window
let proj = null;
let draft = {name:'', role:'', base:null}; // base null = use the auction's last base price
let saveTimer = null;

function mkTeams(n, old) {
  const a = [];
  for (let i = 0; i < n; i++) a.push(old[i] || {id:'t' + (i + 1), name:NAMES[i] || 'Team ' + (i + 1), color:COLORS[i % COLORS.length]});
  return a;
}
function fresh(name) {
  const now = Date.now();
  return {v:1, phase:'setup', name:name || 'Premier League 2026', theme:savedTheme(), themeCustom:savedCustom(), purse:10000, inc:50, unit:'pts', teams:mkTeams(4, []), current:null, sold:[], unsold:[], flash:null, cooldown:DEFAULT_COOLDOWN, soldWait:DEFAULT_SOLD_WAIT, created:now, updated:now};
}
const team = id => S.teams.find(t => t.id === id);
const poolById = id => (S.pool || []).find(p => p.id === id);
const spent = id => S.sold.filter(x => x.team === id).reduce((a, x) => a + x.price, 0);
// Purse top-ups: S.purseAdds = [{id, all, teams:[team ids], amt, t}] (amt can be negative to take some away)
const added = (id, adds = S.purseAdds) => (adds || []).reduce((a, x) => a + (x.all || (x.teams || []).includes(id) ? x.amt : 0), 0);
const left = id => S.purse + added(id) - spent(id);
const bought = id => S.sold.filter(x => x.team === id).length;
const limits = id => squadLimits(S.rules, left(id), bought(id));
// Why a team can't bid `amt` right now ('' if it can)
function bidBlock(id, amt) {
  if (S.stopped && S.stopped[id]) return 'Bidding stopped';
  const L = limits(id), r = S.rules || {};
  if (L.full) return `Squad full (${r.maxPlayers} player${r.maxPlayers === 1 ? '' : 's'})`;
  if (amt > left(id)) return `Can't afford (${money(left(id))} left)`;
  if (amt > L.maxBid) return L.maxBid < 0 ? `Can't bid: must keep ${money(L.reserve)}` : `Max bid ${money(L.maxBid)}`;
  return '';
}
const nextBid = () => S.current ? (S.current.lead ? S.current.bid + incFor(S.current.bid, S.incTiers, S.inc) : S.current.base) : 0;
const money = n => withUnit(n, S.unit);
// The open auction is in your account, or (for the organiser) in the account of someone they handed it to and still
// manage: ?a=<auction>&o=<owner>. Its public copies are always written in the owner's name.
let aOwner = null, managedEmail = '';
const ownerUid = () => aOwner || (user && user.uid);
const managing = () => !!(user && aOwner && aOwner !== user.uid);
const auctionRef = id => doc(db, 'users', ownerUid(), 'auctions', id);

/* ---------- messages ---------- */
let tipTimer;
function tip(msg) {
  const t = $('tip'); t.textContent = msg; t.classList.remove('hide');
  clearTimeout(tipTimer); tipTimer = setTimeout(() => t.classList.add('hide'), 12000);
}
function showErr(err) {
  console.error(err);
  const pm = document.getElementById('poolMsg');
  if (pm && /^(Loaded|Reading)/.test(pm.textContent)) poolMessage('The players list couldn’t be saved: ' + (err && err.code === 'permission-denied' ? 'the database refused it. Check the Firestore rules.' : (err && err.message) || err), 'bad');
  if (err && err.code === 'permission-denied') tip('The server refused that. Sign out and back in, then try again.');
  else tip('Something went wrong: ' + (err && err.message ? err.message : err));
}
const mmss = sec => { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
function authErr(err) {
  const c = (err && err.code) || '';
  if (c.includes('invalid-email')) return 'That email address doesn’t look right.';
  if (c.includes('code-wait')) return `A code was sent to this email a moment ago. Check your inbox (and spam), or wait ${mmss(err.wait || 0)} for a new one.`;
  if (c.includes('too-many-codes')) return `Too many codes asked for. Try again in ${Math.max(1, Math.ceil((err.wait || 60) / 60))} min${gState === 'ready' ? ', or use “Continue with Google”' : ''}.`;
  if (c.includes('email-limit')) return `We can’t send more codes today${gState === 'ready' ? '. Use “Continue with Google”, or try again tomorrow' : '. Try again tomorrow'}.`;
  if (c.includes('email-failed')) return 'The email couldn’t be sent. Try again in a minute.';
  if (c.includes('email-not-set-up')) return gState === 'ready' ? 'Email codes aren’t switched on yet. Use “Continue with Google” for now.' : 'Email codes aren’t switched on yet. Try again later.';
  if (c.includes('code-wrong')) return err.left ? `That code isn’t right. ${err.left} ${err.left === 1 ? 'try' : 'tries'} left.` : 'That code isn’t right. Check the 6 digits in the email.';
  if (c.includes('code-expired')) return 'That code has expired. Send a new one.';
  if (c.includes('code-used-up')) return 'Too many wrong tries for that code. Send a new one.';
  if (c.includes('too-many-requests')) return 'Too many attempts. Wait a few minutes and try again.';
  if (c.includes('network-request-failed')) return 'No internet connection. Check it and try again.';
  if (c.includes('google-failed')) return 'Google sign-in didn’t go through. Try again.';
  if (c.includes('google-unavailable')) return 'Couldn’t check with Google just now. Try again in a minute.';
  if (c.includes('google-not-set-up')) return 'Google sign-in isn’t set up yet. Use your email instead.';
  return (err && err.message) || 'Could not sign in.';
}

/* ---------- who may use the app ---------- */
// Every new account waits until the organiser approves it (unless sign-up is open); until then it can't create or open
// auctions. The server (worker.js) enforces this; these screens explain the wait and give the organiser the
// approve / decline buttons. (Email checks come later: for now accounts count as confirmed.)
// the server says which account is the organiser's (its email isn't in the page)
const isAdmin = () => !!user && !!user.admin;
let access = null;         // null while checking, then 'verify' (email not confirmed), 'waiting', 'declined' or 'ok'
let accessStops = [], myRequest, accessMsg = '', verifyTimer = null;
function setAccess(a) {
  if (a === access) return render();
  access = a;
  aid = undefined; route(); // open (or close) My auctions and the auction in the address
}
function watchAccess() {
  if (isAdmin()) { myVisits(true); fetchVisitCounts(); } else { forgetAdmin(); if (user) myVisits(false); }
  accessStops.forEach(f => f()); accessStops = []; myRequest = undefined; accessMsg = '';
  clearInterval(verifyTimer); verifyTimer = null;
  stopApprovals();
  access = null;
  if (!user) return;
  if (!user.emailVerified) {
    access = 'verify';
    // notice the click on the link without a reload
    verifyTimer = setInterval(() => recheckVerified(false), 8000);
    return;
  }
  const gen = ++accessGen;
  // open sign-up: everyone's in straight away (the organiser gets a "Reset a password" box instead of approvals)
  if (isAdmin()) { access = 'ok'; authConfig().then(c => { if (gen !== accessGen) return; openSignup = !!c.openSignup; if (!openSignup) watchApprovals(); render(); }); return; }
  authConfig().then(c => {
    if (gen !== accessGen || !user) return;
    openSignup = !!c.openSignup;
    if (openSignup) setAccess('ok'); else watchApproval();
  });
}
let accessGen = 0, openSignup = false;
function watchApproval() {
  let approved = null;
  const decide = () => {
    if (approved === null || myRequest === undefined) return;
    if (approved) return setAccess('ok');
    if (!myRequest) askApproval();
    setAccess(myRequest && myRequest.status === 'declined' ? 'declined' : 'waiting');
  };
  accessStops.push(onSnapshot(doc(db, 'approved', user.uid), snap => { approved = snap.exists(); decide(); }, err => {
    // the rules that switch approvals on aren't published yet: carry on as before
    if (err && err.code === 'permission-denied') setAccess('ok');
  }));
  accessStops.push(onSnapshot(doc(db, 'requests', user.uid), snap => { myRequest = snap.exists() ? snap.data() : null; decide(); }, () => { myRequest = null; decide(); }));
}
let asking = false;
async function askApproval() {
  if (asking || !user) return;
  asking = true;
  try {
    const ref = doc(db, 'requests', user.uid);
    if (!(await getDoc(ref)).exists()) await setDoc(ref, {email:user.email || '', at:serverTimestamp(), status:'waiting'});
  } catch (e) {} finally { asking = false; }
}
async function sendVerifyEmail() {
  const u = auth.currentUser; if (!u) return;
  try {
    try { await sendEmailVerification(u, {url:location.origin + '/'}); }
    catch (e) { if (/continue-uri|unauthorized/.test(e.code || '')) await sendEmailVerification(u); else throw e; }
    accessMsg = `Sent. Open the email to ${u.email} (from Firebase; check spam too), click the link, then come back here.`;
  } catch (e) {
    accessMsg = e.code === 'auth/too-many-requests' ? 'Too many emails just now. Wait a few minutes, then try again.' : 'Couldn’t send the email: ' + (e.code || e.message);
  }
  render();
}
async function recheckVerified(manual) {
  const u = auth.currentUser; if (!u) return;
  try { await u.reload(); } catch (e) {}
  if (u.emailVerified) {
    try { await u.getIdToken(true); } catch (e) {} // so the database sees the confirmed email
    user = u; watchAccess(); route();
  } else if (manual) { accessMsg = 'Not confirmed yet. Click the link in the email first (check spam too).'; render(); }
}
function renderAccess() {
  const email = esc(user.email || '');
  const h = access === 'verify'
    ? `<h2>Confirm your email</h2>
       <p>We need to check that <b>${email}</b> is really yours. Firebase sends you an email with a link: click it, then come back to this page. It notices by itself within a few seconds.</p>
       <div class="dec"><button type="button" class="go" data-acc="send">Send the email</button><button type="button" data-acc="check">I’ve clicked the link</button></div>`
    : access === 'waiting'
    ? `<h2>Waiting for approval</h2>
       <p>Your account <b>${email}</b> has been sent to the organiser for approval. When it’s approved, this page opens your auctions by itself, or you can come back later.</p>`
    : access === 'declined'
    ? `<h2>Not approved</h2><p>The organiser hasn’t approved <b>${email}</b>. If you think that’s a mistake, contact them.</p>`
    : `<h2>Checking your account…</h2>`;
  setHTML($('accBody'), h + (accessMsg ? `<p class="msg">${esc(accessMsg)}</p>` : '') + `<button type="button" class="link" data-acc="out">Sign out</button>`);
}

// The organiser's list of accounts: waiting, declined and approved.
let apStops = [], apReq = [], apOk = [], apErr = '', apArmed = null, apArmedTimer, apMsg = '';
function stopApprovals() { apStops.forEach(f => f()); apStops = []; apReq = []; apOk = []; apErr = ''; }
function watchApprovals() {
  stopApprovals();
  const fail = err => { apErr = err && err.code === 'permission-denied' ? 'rules' : (err && err.message) || 'error'; render(); };
  apStops.push(onSnapshot(collection(db, 'requests'), qs => { apReq = qs.docs.map(d => Object.assign({uid:d.id}, d.data())); apErr = ''; render(); }, fail));
  apStops.push(onSnapshot(collection(db, 'approved'), qs => { apOk = qs.docs.map(d => Object.assign({uid:d.id}, d.data())); render(); }, fail));
}
function renderApprovals() {
  show('approvalCard', isAdmin() && access === 'ok');
  if (!isAdmin()) return;
  if (openSignup) { show('approvalCard', false); return; } // anyone can sign in: nothing to approve
  const when2 = t => when(tsMs(t));
  const row = (x, btns, note) => `<div class="acard"><div><h3 style="font-size:19px">${esc(x.email || x.uid)}</h3><p class="note">${note}</p></div><div class="acts">${btns}</div></div>`;
  // a request left over from an account that's already approved isn't shown (and is tidied away)
  const okSet = new Set(apOk.map(x => x.uid)), open = apReq.filter(x => !okSet.has(x.uid));
  apReq.filter(x => okSet.has(x.uid)).forEach(x => deleteDoc(doc(db, 'requests', x.uid)).catch(() => {}));
  const waiting = open.filter(x => x.status !== 'declined'), declined = open.filter(x => x.status === 'declined');
  const h = apErr === 'rules'
    ? '<p class="note">Couldn’t load the accounts list. Reload the page to try again.</p>'
    : `<h3 class="aph">Waiting (${waiting.length})</h3>${waiting.map(x => row(x, `<button type="button" class="pri" data-ap="ok" data-uid="${esc(x.uid)}">Approve</button><button type="button" data-ap="no" data-uid="${esc(x.uid)}">Decline</button>`, `Asked ${esc(when2(x.at))}`)).join('') || '<p class="note">Nobody is waiting.</p>'}
       ${declined.length ? `<h3 class="aph">Declined (${declined.length})</h3>${declined.map(x => row(x, `<button type="button" data-ap="ok" data-uid="${esc(x.uid)}">Approve</button>`, `Asked ${esc(when2(x.at))}`)).join('')}` : ''}
       <h3 class="aph">Approved (${apOk.length})</h3>${apOk.map(x => row(x, `<button type="button" class="danger${apArmed === x.uid ? ' arm' : ''}" data-ap="rm" data-uid="${esc(x.uid)}">${apArmed === x.uid ? 'Tap again to remove' : 'Remove access'}</button>`, `Approved ${esc(when2(x.at))}`)).join('') || '<p class="note">No approved accounts yet.</p>'}`;
  setHTML($('apBody'), (apMsg ? `<p class="msg" style="margin:8px 0">${apMsg}</p>` : '') + h);
}
async function approvalAction(act, uid) {
  try {
    if (act === 'ok') {
      const r = apReq.find(x => x.uid === uid) || {};
      await setDoc(doc(db, 'approved', uid), {email:r.email || '', at:serverTimestamp(), by:'organiser'});
      await deleteDoc(doc(db, 'requests', uid));
      tip(`${r.email || 'The account'} is approved and can start using the app.`);
    } else if (act === 'no') {
      const r = apReq.find(x => x.uid === uid) || {};
      await setDoc(doc(db, 'requests', uid), {email:r.email || '', at:r.at || serverTimestamp(), status:'declined'});
    } else if (act === 'rm') {
      await deleteDoc(doc(db, 'approved', uid));
    }
  } catch (e) { showErr(e); }
}

/* ---------- saving and syncing ---------- */
function commit(debounce) {
  if (!S || !aid || !user) return;
  S.rev = (S.rev || 0) + 1;
  S.updated = Date.now();
  const st = S, data = JSON.parse(JSON.stringify(st));
  try { bc && bc.postMessage({type:'auction-state', state:data}); } catch (e) {}
  const ref = auctionRef(aid);
  clearTimeout(saveTimer);
  // typing in setup fields is saved half a second after the last keystroke; everything else at once
  if (debounce) saveTimer = setTimeout(() => saveAll(ref, st), 500);
  else saveAll(ref, st);
  render();
}
function saveAll(ref, st) {
  setDoc(ref, JSON.parse(JSON.stringify(st))).catch(showErr);
  saveLive(st);
  saveScreen(st);
}
// the public copy that captain pages and the live sheet read
function saveLive(st) {
  if (st.liveId) {
    // the captains' copy is written only when something in it changed (not for every bid or panel setting)
    const ld = liveData(st), lkey = st.liveId + JSON.stringify(ld);
    if (lkey !== liveSaved) { liveSaved = lkey; setDoc(doc(db, 'live', st.liveId), ld).catch(e => { liveSaved = ''; showErr(e); }); }
    // the current bid goes in its own tiny copy, which is all a bid changes
    const c = st.current;
    if (c) {
      const bd = {owner:ownerUid(), k:c.k || '', bid:c.bid ?? null, lead:c.lead ?? null, bidAt:c.bidAt ?? null};
      const bk = st.liveId + JSON.stringify(bd);
      // a player who has just come up has no bid yet; the pages know that from the live copy
      const fresh = !bd.lead && bd.bid == null && bidSavedK !== st.liveId + bd.k;
      if (bk !== bidSaved && !fresh) { bidSaved = bk; bidSavedK = st.liveId + bd.k; setDoc(doc(db, 'live', st.liveId + '_bid'), bd).catch(e => { bidSaved = ''; showErr(e); }); }
    }
    // the players list goes in its own document, written only when it changes (it's the big part)
    const sid = sheetIdOf(st), pool = poolData(st), key = sid + JSON.stringify(pool);
    if (key !== poolSaved) { poolSaved = key; setDoc(doc(db, 'live', sid + '_pool'), {v:1, owner:ownerUid(), players:pool}).catch(showErr); }
    // the live sheet reads this smaller copy, which changes only when a player comes up, is sold or goes unsold
    // (not on every bid), so people watching the sheet don't cost a read per bid
    const board = boardData(st), bkey = sid + JSON.stringify(board);
    if (bkey !== boardSaved) { boardSaved = bkey; setDoc(doc(db, 'live', sid + '_board'), board).catch(showErr); }
    pushSheet(st);
  }
}
let poolSaved = '', boardSaved = '', liveSaved = '', bidSaved = '', bidSavedK = '';
// The live sheet has its own id (its link), separate from the captains' live copy, so it can be renewed alone.
// Auctions from before this have none: their sheet uses the live id, as before.
const sheetIdOf = st => st.sheetId || st.liveId || null;
function boardData(st) {
  const L = liveData(st), c = st.current;
  return {v:1, owner:L.owner, sheetHash:st.sheetHash || null, logoId:L.logoId, name:L.name, theme:L.theme, themeCustom:L.themeCustom, unit:L.unit, purse:L.purse, phase:L.phase,
    rules:L.rules, teams:L.teams, squadOrder:L.squadOrder, bidTint:cleanTint(st.bidTint ?? DEFAULT_TINT),
    // the live sheet shows each player's bids when tapped, so it gets the bids and base price of every sale
    sold:st.sold.map((x, i) => Object.assign({}, L.sold[i], {base:x.base ?? null, trail:x.trail || []})),
    unsold:st.unsold.map((x, i) => Object.assign({}, L.unsold[i], {base:x.base ?? null})),
    current:c ? {pid:c.pid || null, sn:c.sn || null, name:c.name, role:c.role || '', details:c.details || '', base:c.base} : null};
}
// What the Cloudflare room sends to the live sheet: the board plus the current bid (updates there are free).
// The bids so far for the player on the block, oldest first: [[team id, amount], ...] (kept on a sale too).
function trailOf(c) {
  if (!c || !c.lead) return [];
  return [...(c.hist || []).filter(h => h.lead).map(h => [h.lead, h.bid]), [c.lead, c.bid]].slice(-60);
}
function sheetState(st) {
  const b = boardData(st), c = st.current;
  if (c) Object.assign(b.current, {bid:c.bid ?? null, lead:c.lead ?? null, photo:c.photo || '', trail:trailOf(c)});
  // the last result (sold or unsold), so the sheet can show it until the next player comes up; none once the auction
  // is finished (every player on the list presented, or every team at its minimum: isFinished), as nobody is coming up
  const ls = (st.sold || []).reduce((a, x) => (!a || (x.t || 0) >= (a.t || 0) ? x : a), null);
  const lu = (st.unsold || []).reduce((a, x) => (!a || (x.t || 0) >= (a.t || 0) ? x : a), null);
  const last = ls && (!lu || (ls.t || 0) >= (lu.t || 0)) ? Object.assign({kind:'sold'}, ls) : lu ? Object.assign({kind:'uns'}, lu) : null;
  b.last = last && !isFinished(st) ? {kind:last.kind, name:last.name, role:last.role || '', pid:last.pid || null, base:last.base ?? null, price:last.price ?? null, team:last.team || null, trail:last.trail || [], t:last.t || 0} : null;
  return b;
}

/* ---------- live sheet on Cloudflare ---------- */
// Every change is sent to the auction's room (worker.js), which forwards it to every open sheet. A push carries
// the auction's secret sheet key; the room checks it against sheetHash in the sheet's board copy.
const pushQ = {for:null, sent:{}, busy:false, next:null, off:false, tries:0, timer:null};
function pushSheet(st) {
  if (!st || !st.liveId || !st.sheetKey || pushQ.off || isProj()) return;
  pushQ.next = {sid:sheetIdOf(st), key:st.sheetKey,
    parts:{state:JSON.stringify(sheetState(st)), pool:JSON.stringify(poolData(st)), logo:JSON.stringify(st === S ? logoData || null : null), tlogos:JSON.stringify(st === S ? teamLogos || {} : {})}};
  if (!pushQ.busy) flushPush();
}
async function flushPush() {
  const job = pushQ.next; if (!job) return;
  pushQ.next = null;
  if (pushQ.for !== job.sid + job.key) { pushQ.for = job.sid + job.key; pushQ.sent = {}; }
  const body = {key:job.key};
  const parts = ['state', 'pool', 'logo', 'tlogos'].filter(k => pushQ.sent[k] !== job.parts[k]);
  if (!parts.length) return;
  for (const k of parts) body[k] = JSON.parse(job.parts[k]);
  pushQ.busy = true;
  let retry = 0;
  try {
    const r = await fetch(`${location.origin}/api/sheet/${encodeURIComponent(job.sid)}/push`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if (r.ok) { for (const k of parts) pushQ.sent[k] = job.parts[k]; pushQ.tries = 0; }
    else if ([404, 405, 501].includes(r.status)) pushQ.off = true; // no room here (a copy of the site without Cloudflare): the sheet uses Firebase
    else retry = r.status === 403 ? 5000 : 3000; // 403: the room hasn't seen the new key's hash yet yet
  } catch (e) { retry = 5000; }
  pushQ.busy = false;
  if (retry && pushQ.tries++ < 30) {
    if (!pushQ.next) pushQ.next = job; // try again (a newer change, if any, replaces it)
    clearTimeout(pushQ.timer); pushQ.timer = setTimeout(flushPush, retry);
    return;
  }
  if (pushQ.next) flushPush();
}
// Each auction with a live sheet gets a secret sheet key (kept in the private auction) and its hash (public).
let sheetKeyBusy = false;
async function ensureSheetKey() {
  if (!S || !S.liveId || S.sheetKey || sheetKeyBusy || isProj() || !(window.crypto && crypto.subtle)) return;
  sheetKeyBusy = true;
  try {
    const key = randToken() + randToken();
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    const hash = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    if (S && S.liveId && !S.sheetKey) { S.sheetKey = key; S.sheetHash = hash; commit(); }
  } finally { sheetKeyBusy = false; }
}
const poolData = st => (st.pool || []).map((p, i) => ({id:p.id, sn:p.sn || i + 1, name:p.name, role:p.role || '', details:p.details || '', unavail:p.unavail || '', photo:p.photo || ''}));
// What the captains' bid pages can see: a copy of the auction without the links or bid history.
function liveData(st) {
  const c = st.current, f = st.flash;
  return {
    v:1, owner:ownerUid(), logoId:st.logoId || null, tlId:st.tlId || null, name:st.name || '', theme:st.theme || '', themeCustom:st.themeCustom || null, unit:st.unit || '', inc:st.inc, purse:st.purse, phase:st.phase,
    incTiers:(st.incTiers || []).map(t => ({upTo:t.upTo, inc:t.inc})),
    sheetId:sheetIdOf(st), squadOrder:st.squadOrder === 'bought' ? 'bought' : 'price',
    cooldown:cleanCooldown(st.cooldown ?? DEFAULT_COOLDOWN), soldWait:cleanWait(st.soldWait ?? DEFAULT_SOLD_WAIT),
    teams:st.teams.map(t => ({id:t.id, name:t.name, color:t.color, extra:added(t.id, st.purseAdds || []), stopped:!!(st.stopped && st.stopped[t.id])})),
    rules:{minPlayers:(st.rules || {}).minPlayers || 0, minPrice:(st.rules || {}).minPrice || 0, maxPlayers:(st.rules || {}).maxPlayers || 0},
    // the current bid isn't here: it's in live/<id>_bid, a tiny copy, so a bid doesn't re-send all of this
    current:c ? {k:c.k || '', pid:c.pid || null, sn:c.sn || null, name:c.name, role:c.role || '', details:c.details || '', unavail:c.unavail || '', photo:c.photo || '', base:c.base} : null,
    sold:st.sold.map(x => ({name:x.name, role:x.role || '', price:x.price, team:x.team, pid:x.pid || null, t:x.t || 0})),
    unsold:st.unsold.map(x => ({name:x.name, role:x.role || '', pid:x.pid || null})),
    flash:f ? {k:f.k, name:f.name, price:f.price ?? null, team:f.team ?? null, t:f.t} : null
  };
}

/* ---------- captain bid links ---------- */
// Each team gets an unguessable token. capLinks/<token> tells the bid page which auction and team it is for;
// live/<liveId> is the copy of the auction the bid pages read; captains' bids arrive in live/<liveId>/bids,
// and this screen checks and applies them (right amount, right player, team can afford it, cooldown).
const captainUrl = tok => new URL('captain.html#' + tok, location.href.split(/[?#]/)[0]).href;
async function createLinks(replace) {
  if (!S || !user) return;
  const old = replace ? Object.values(S.links || {}) : [];
  S.liveId = S.liveId || randToken();
  S.links = replace ? {} : Object.assign({}, S.links);
  for (const t of S.teams) if (!S.links[t.id]) S.links[t.id] = randToken();
  const links = S.links, liveId = S.liveId, uid = ownerUid();
  commit();
  try {
    await Promise.all(S.teams.map(t => setDoc(doc(db, 'capLinks', links[t.id]), {liveId, team:t.id, owner:uid})));
    await Promise.all(old.map(tok => deleteDoc(doc(db, 'capLinks', tok))));
    if (replace) tip('New links are ready. The old links no longer work, so send the new ones to the captains.');
  } catch (err) { showErr(err); }
}
// every secret link of an auction: one per team, plus the auctioneer's phone
const allTokens = st => Object.values(st.links || {}).concat(st.auctLink ? [st.auctLink] : []);
function revokeLinks(st) {
  for (const tok of allTokens(st)) deleteDoc(doc(db, 'capLinks', tok)).catch(() => {});
  if (st.liveId) for (const sfx of ['', '_bid', '_pool', '_board']) deleteDoc(doc(db, 'live', st.liveId + sfx)).catch(() => {});
  const sid = sheetIdOf(st);
  if (sid && sid !== st.liveId) for (const sfx of ['_pool', '_board']) deleteDoc(doc(db, 'live', sid + sfx)).catch(() => {});
  if (sid) closeRoom(sid, st.sheetKey);
  if (st.screenId) deleteDoc(doc(db, 'live', st.screenId)).catch(() => {});
  if (st.tlId) deleteDoc(doc(db, 'live', st.tlId)).catch(() => {});
}
// The live players sheet (sheet.html#<liveId>): view-only, for captains and anyone else following the auction.
const sheetUrl = id => new URL('sheet.html#' + id, location.href.split(/[?#]/)[0]).href;
function renderSheetLink() {
  setHTML($('sheetLink'), !S.liveId
    ? `<button type="button" data-sheet="make">Create live sheet link</button>`
    : `<button type="button" data-sheet="copy">Copy live sheet link</button>${navigator.share ? '<button type="button" data-sheet="share">Share</button>' : ''}<a class="btnlink" href="${esc(sheetUrl(sheetIdOf(S)))}" target="_blank" rel="noopener">Open</a><button type="button" class="danger${armedSheet ? ' arm' : ''}" data-sheet="renew">${armedSheet ? 'Tap again: old link stops working' : 'New link'}</button>`);
}
let armedSheet = false, armedSheetTimer;

/* ---------- public projector links ---------- */
// One copy, live/<screenId>, feeds three links: Auto, Squads and Bidding (?screen=<screenId>&view=...).
// It holds only what the projector shows (no links, keys or players list), and is written over the
// panel's existing connection whenever something on the projector changes.
const SCREEN_VIEWS = [
  ['auto', 'Auto', 'Squads board between players, bidding while a player is on the block'],
  ['squads', 'Squads', 'Always the squads board'],
  ['bidding', 'Bidding', 'Always the bidding view']
];
const screenUrl = (id, view) => new URL('?screen=' + encodeURIComponent(id) + '&view=' + view, location.href.split(/[?#]/)[0]).href;
let screenSaved = '';
function screenData(st) {
  const c = st.current, f = st.flash;
  // an ended auction switches its projector links off: the copy keeps only the name and looks, so an open screen
  // says the auction has ended and shows none of it (Reopen writes the full copy again)
  if (st.phase === 'ended') return {v:1, kind:'screen', owner:ownerUid(), logoId:st.logoId || null, tlId:null, name:st.name || '', phase:'ended', theme:st.theme || '', themeCustom:st.themeCustom || null,
    unit:'', purse:0, purseAdds:[], teams:[], stopped:{}, rules:null, sold:[], unsold:[], current:null, flash:null};
  return {
    v:1, kind:'screen', owner:ownerUid(), logoId:st.logoId || null, tlId:st.tlId || null, name:st.name || '', phase:st.phase, theme:st.theme || '', themeCustom:st.themeCustom || null,
    unit:st.unit || '', purse:st.purse, purseAdds:(st.purseAdds || []).map(x => ({all:!!x.all, teams:x.teams || [], amt:x.amt})),
    teams:st.teams.map(t => ({id:t.id, name:t.name, color:t.color})), stopped:st.stopped || {}, rules:st.rules || null,
    showBids:st.showBids !== false, pageSec:st.pageSec ?? null, teamScale:st.teamScale ?? null, squadOrder:st.squadOrder === 'bought' ? 'bought' : 'price', sqTint:cleanTint(st.sqTint ?? DEFAULT_TINT),
    sold:st.sold.map(x => ({name:x.name, role:x.role || '', price:x.price, team:x.team, t:x.t || 0})),
    unsold:st.unsold.map(x => ({name:x.name})),
    current:c ? {k:c.k || '', sn:c.sn || null, name:c.name, role:c.role || '', details:c.details || '', unavail:c.unavail || '', photo:c.photo || '', base:c.base,
      bid:c.bid ?? null, lead:c.lead ?? null, hist:(c.hist || []).filter(h => h.lead).map(h => ({lead:h.lead, bid:h.bid}))} : null,
    flash:f ? JSON.parse(JSON.stringify(f)) : null
  };
}
function saveScreen(st) {
  if (!st || !st.screenId || !user || PUB) return;
  const d = screenData(st), key = st.screenId + JSON.stringify(d);
  if (key === screenSaved) return;
  screenSaved = key;
  setDoc(doc(db, 'live', st.screenId), d).catch(e => { screenSaved = ''; showErr(e); });
}
let armedScreen = false, armedScreenTimer;
function renderScreenLinks() {
  setHTML($('scrBody'), !S.screenId
    ? `<button type="button" data-scr="make">Create public projector links</button>`
    : `<div class="scrl">${SCREEN_VIEWS.map(([v, label, what]) => `<div class="scrr"><div><b>${label}</b><span class="note">${what}</span></div>
        <div class="acts"><button type="button" data-scr="copy" data-v="${v}">Copy link</button>${navigator.share ? `<button type="button" data-scr="share" data-v="${v}">Share</button>` : ''}<a class="btnlink" href="${esc(screenUrl(S.screenId, v))}" target="_blank" rel="noopener">Open</a></div></div>`).join('')}</div>
      <p class="note">Each link always shows its own view, whatever “Projector shows” is set to.</p>
      <button type="button" class="danger${armedScreen ? ' arm' : ''}" data-scr="renew" style="margin-top:10px">${armedScreen ? 'Tap again: all three old links stop working' : 'New links'}</button>`);
}
// New links: the old copy is deleted, so screens still open on an old link say it isn't active any more.
function renewScreenLinks() {
  if (!S) return;
  const old = S.screenId;
  S.screenId = randToken();
  screenSaved = '';
  commit();
  if (old) {
    deleteDoc(doc(db, 'live', old)).catch(() => {});
    tip('The projector links are new. The old links no longer work, so share the new ones.');
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-scr]'); if (!b || !S || PUB) return;
  const k = b.dataset.scr, url = b.dataset.v ? screenUrl(S.screenId, b.dataset.v) : '';
  if (k === 'make') renewScreenLinks();
  else if (k === 'copy') copyText(url, b);
  else if (k === 'share') {
    const label = (SCREEN_VIEWS.find(x => x[0] === b.dataset.v) || [])[1] || '';
    navigator.share({title:`${S.name}: projector screen`, text:`Watch ${S.name} live${label === 'Auto' ? '' : ` (${label.toLowerCase()})`}`, url}).catch(() => {});
  } else if (k === 'renew') {
    if (!armedScreen) { armedScreen = true; render(); clearTimeout(armedScreenTimer); armedScreenTimer = setTimeout(() => { armedScreen = false; render(); }, 4000); return; }
    clearTimeout(armedScreenTimer); armedScreen = false; renewScreenLinks();
  }
});
// A new sheet link: the old one stops (its viewers are told), captains' and auctioneer's pages follow the new one.
async function renewSheetLink() {
  if (!S || !S.liveId) return;
  const old = sheetIdOf(S), key = S.sheetKey;
  S.sheetId = randToken();
  boardSaved = ''; poolSaved = '';
  commit();
  tip('The live sheet has a new link. The old link no longer works, so share the new one.');
  await closeRoom(old, key);
  for (const sfx of ['_pool', '_board']) deleteDoc(doc(db, 'live', old + sfx)).catch(() => {});
}
// Tell a sheet's room that its link is closed: open copies show a message, and it stops serving.
async function closeRoom(sid, key) {
  if (!sid || !key || pushQ.off) return;
  try { await fetch(`${location.origin}/api/sheet/${encodeURIComponent(sid)}/push`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({key, closed:true})}); } catch (e) {}
}
let bidUnsub = null, bidLive = null, bidSynced = false;
let bidLog = []; // the last few bids from captains and what happened to them (shown on the links card)
const tsMs = t => typeof t === 'number' ? t : t && t.toMillis ? t.toMillis() : Date.now();
function syncBidListener() {
  const want = user && S && S.liveId && S.phase === 'auction' ? S.liveId : null;
  if (want === bidLive) return;
  if (bidUnsub) bidUnsub();
  bidUnsub = null; bidLive = want; bidSynced = false;
  if (!want) return;
  bidUnsub = onSnapshot(collection(db, 'live', want, 'bids'), {includeMetadataChanges:true}, qs => {
    const added = qs.docChanges().filter(ch => ch.type === 'added').map(ch => ch.doc)
      .sort((a, b) => tsMs(a.data().at) - tsMs(b.data().at));
    if (!bidSynced) {
      // bids already waiting when this screen started listening are out of date: clear them, don't apply them
      added.forEach(d => deleteDoc(d.ref).catch(() => {}));
      if (!qs.metadata.fromCache) bidSynced = true;
      return;
    }
    added.forEach(handleBid);
  }, err => {
    console.error(err);
    logBid(null, 0, 'Can’t receive bids: ' + (err.message || err));
    render();
  });
}
function logBid(teamId, amt, result, ok = result === 'accepted') {
  const t = teamId && S && team(teamId);
  bidLog.unshift({at:Date.now(), who:t ? t.name : '', amt, result, ok});
  bidLog = bidLog.slice(0, 4);
}
function handleBid(d) {
  const r = d.data();
  deleteDoc(d.ref).catch(() => {});
  if (!S || S.phase !== 'auction' || bidLive !== S.liveId) return;
  if (r.team === AUCT) return handleCall(r);
  if (!team(r.team)) return;
  const c = S.current, at = tsMs(r.at), amt = Number(r.amt);
  const reject = why => { logBid(r.team, amt, why); render(); };
  if (!c) return reject('no player on the block');
  if ((r.pkey || '') !== (c.k || '')) return reject('that player is no longer on the block');
  if (c.lead === r.team) return reject('already the highest bidder');
  if (amt !== nextBid()) return reject('another team bid first');
  const why = bidBlock(r.team, amt); if (why) return reject(why.toLowerCase());
  // cooldown for everyone: after any bid, no captain can bid until it has passed (this screen's own clock on both
  // sides; a little slack for the time the bid took to arrive)
  const cd = cleanCooldown(S.cooldown ?? DEFAULT_COOLDOWN) * 1000;
  if (c.lead && c.bidAt && Date.now() - c.bidAt < cd - 250) return reject('too soon after the last bid (cooldown)');
  c.hist = c.hist || [];
  c.hist.push({lead:c.lead, bid:c.bid, bidAt:c.bidAt ?? null});
  c.lead = r.team; c.bid = amt; c.bidAt = Date.now();
  logBid(r.team, amt, 'accepted');
  commit();
}
async function copyText(text, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (e2) {}
    ta.remove();
  }
  if (btn) { const was = btn.textContent; btn.textContent = ok ? 'Copied ✓' : 'Copy failed'; setTimeout(() => { btn.textContent = was; }, 1600); }
}
function receive(st) {
  if (!st || st.v !== 1) return;
  const a = st.rev || 0, b = S ? S.rev || 0 : -1, first = !S;
  if (!S || a > b || (a === b && (st.updated || 0) > (S.updated || 0))) {
    S = st; render();
    // opening an auction sends its live sheet the current state, so an open sheet catches up with a change in what
    // it's sent (for example: no last result once the auction is finished) without waiting for the next sale
    if (first) pushSheet(S);
  }
}

/* ---------- routing: ?a=<auction id>, #projector, ?admin (the organiser view) ---------- */
const adminWanted = () => new URLSearchParams(location.search).has('admin');
let adminViewObj = null; // made the first time the organiser opens it
const adminView = {render:() => (adminViewObj || (adminViewObj = createAdminView({$, esc, withUnit, setHTML, route:() => route(), tip, me:() => user && user.uid}))).render()};
// The organiser's visit counts on My auctions (the Organiser view card), fetched at most once a minute. The server
// answers only the organiser's session, and nobody else ever gets them.
let visitCounts = null, visitsAt = 0, visitsGen = 0;
function fetchVisitCounts() { // also leaves this browser's visits out (adminVisits names it)
  visitsAt = Date.now();
  const gen = visitsGen;
  adminVisits().then(v => { if (gen !== visitsGen || !isAdmin()) return; visitCounts = v; renderVisitTiles(); }).catch(() => {});
}
function renderVisitTiles() {
  if (Date.now() - visitsAt > 60000) fetchVisitCounts();
  const v = visitCounts;
  show('adminVisits', !!v);
  setHTML($('adminVisits'), v ? `<div class="stat"><b>${fmt(v.all.visits)}</b><span>total visits</span></div><div class="stat"><b>${fmt(v.all.visitors)}</b><span>unique visitors</span></div>` : '');
}
// The organiser's own visits aren't counted: a browser he signs in on stops reporting visits (visit.js), and the
// server forgets the ones it reported before (fetchVisitCounts). If someone else signs in on that browser later,
// it starts again with a new visit ID, as a new visitor. (Signing out alone changes nothing.)
function myVisits(mine) {
  try {
    if (mine) localStorage.setItem('bs_novisit', '1');
    else if (localStorage.getItem('bs_novisit')) { localStorage.removeItem('bs_novisit'); localStorage.removeItem('bs_vid'); }
  } catch (e) {}
}
// Signed out, or someone else signed in on this page: nothing the organiser saw stays in it.
function forgetAdmin() {
  visitsGen++; visitCounts = null; visitsAt = 0;
  show('adminVisits', false); setHTML($('adminVisits'), '');
  if (adminViewObj) adminViewObj.forget();
}
function go(id, projector, owner) {
  $('tip').classList.add('hide');
  history.pushState(null, '', id ? '?a=' + encodeURIComponent(id) + (owner && owner !== user.uid ? '&o=' + encodeURIComponent(owner) : '') + (projector ? '#projector' : '') : location.pathname);
  route();
}
function route() {
  if (PUB) return render();
  const qs = new URLSearchParams(location.search);
  const want = user && access === 'ok' && !adminWanted() ? qs.get('a') : null;
  const wantOwner = want && qs.get('o') && isAdmin() ? qs.get('o') : null; // only the organiser manages others' auctions
  if (want !== aid || wantOwner !== aOwner) {
    if (docUnsub) docUnsub();
    docUnsub = null; S = null; docMissing = false; aid = want; aOwner = wantOwner; managedEmail = ''; armedShare = '';
    draft = {name:'', role:'', base:null};
    try { bc && bc.close(); } catch (e) {}
    bc = null;
    if (aid) {
      try {
        bc = new BroadcastChannel('cricket-auction-' + aid);
        bc.onmessage = e => { if (e.data && e.data.type === 'auction-state') receive(e.data.state); };
      } catch (e) {}
      docUnsub = onSnapshot(auctionRef(aid), snap => {
        if (!snap.exists()) { if (!snap.metadata.fromCache) { S = null; docMissing = true; render(); } return; }
        docMissing = false;
        receive(snap.data());
      }, err => {
        if (err.code === 'permission-denied') { S = null; docMissing = true; render(); return; }
        showErr(err);
      });
      if (aOwner) { // who the organiser handed it to (for the banner)
        const forId = aid;
        getDoc(doc(db, 'users', user.uid, 'shared', aid)).then(r => { if (aid === forId && r.exists()) { managedEmail = r.data().email || ''; render(); } }, () => {});
      }
    }
  }
  render();
}

/* ---------- rendering ---------- */
function setHTML(el, h) { if (el._h !== h) { el.innerHTML = h; el._h = h; } }
const show = (id, on) => $(id).classList.toggle('hide', !on);

// My auctions (and the saved copies) are watched only when needed: on the list, and in setup for the
// "Reset by mistake?" box. During an auction every bid saves the auction, and watching the whole list
// would cost an extra read per bid.
let listFor = null;
function syncListListener() {
  const want = user && access === 'ok' && !(aid && S && S.phase === 'auction') ? user.uid : null;
  if (want === listFor) return;
  if (listUnsub) listUnsub();
  listUnsub = null; listFor = want;
  if (!want) return;
  listUnsub = onSnapshot(collection(db, 'users', want, 'auctions'), qs => {
    auctions = qs.docs.map(d => Object.assign({id:d.id}, d.data())).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    listLoaded = true;
    tidyBackups();
    render();
  }, showErr);
}
// A public projector link: the projector screen alone, or a short message while it connects or if the link is off.
let pubGone = false;
function renderPub() {
  syncLogo();
  syncTeamLogos();
  applyTheme(S && S.theme ? S.theme : 'royal', S ? S.themeCustom : null);
  show('proj', true); show('app', false); show('backBtn', false);
  if (S) { document.title = `${S.name || 'Auction'}: live`; return renderProj(); }
  $('pTitle').textContent = ''; $('pTeams').classList.add('hide'); setHTML($('pStat'), '');
  const [big, small] = PUB.bad ? ['This link is incomplete', 'Ask the organiser for the projector link.']
    : pubGone ? ['This projector link isn’t active', 'Ask the organiser for the current link.'] : ['Connecting…', ''];
  setHTML($('stage'), `<div class="idle"><div class="big">${big}</div>${small ? `<p>${small}</p>` : ''}</div>`);
}
function render() {
  if (PUB) return renderPub();
  ensureSheetKey();
  syncListListener();
  syncBidListener();
  syncLogo();
  syncTeamLogos();
  // an open auction wears its own theme; sign-in and My auctions wear BidStumps's (royal = the home page colours)
  applyTheme(S ? (S.theme ? S.theme : savedTheme()) : 'royal', S ? S.themeCustom : null);
  const p = isProj() && user && S;
  show('proj', p); show('app', !p);
  if (p) return renderProj();

  // an ended auction keeps the control panel's screen, with only what's still allowed (renderAuction)
  const view = user === undefined ? 'loading' : !user ? 'auth' : access !== 'ok' ? 'access' : adminWanted() && isAdmin() ? 'admin' : !aid ? 'list' : !S ? (docMissing ? 'missing' : 'loading') : S.phase === 'ended' ? 'auction' : S.phase;
  for (const [id, v] of [['loadingView','loading'],['authView','auth'],['accessView','access'],['listView','list'],['adminView','admin'],['missingView','missing'],['setup','setup'],['auction','auction']]) show(id, view === v);
  show('homeBtn', !!(user && (aid || view === 'admin')));
  show('openProj', !!S && S.phase !== 'ended'); show('projHere', !!S && S.phase !== 'ended');
  show('outBtn', !!user && !aid && view !== 'admin');
  renderShareBar(view);
  if (view === 'missing') $('missNote').textContent = aOwner ? 'Its owner may have removed your access, or it was moved or deleted. It’s no longer one you manage.' : 'It may have been deleted, or it belongs to a different account.';

  if (S) {
    const cur = S.theme || savedTheme();
    const ct = themeFor('custom', S.themeCustom);
    const h = THEMES.concat([ct]).map(t => `<button type="button" class="sw${t.id === cur ? ' on' : ''}" data-theme="${t.id}" aria-pressed="${t.id === cur}" style="--a:${t.light ? '#ffffff' : t.glow};--b:${t.light ? '#dbe2ec' : t.field2};--x:${t.accent}"><i></i>${t.id === 'custom' ? 'Custom colours' : t.name}</button>`).join('')
      + (cur === 'custom' ? `<div class="custc"><label>Main colour <input type="color" data-cc="field" value="${ct.field}"></label><label>Accent colour <input type="color" data-cc="accent" value="${ct.accent}"></label></div>` : '');
    document.querySelectorAll('[data-themes]').forEach(el => {
      if (el.contains(document.activeElement) && document.activeElement.type === 'color') return; // don't redraw while a colour is being picked
      setHTML(el, h);
    });
  }
  // sign-in, approval and My auctions: BidStumps header with Home; an open auction: its own name and theme
  const acct = view === 'auth' || view === 'access' || view === 'list' || view === 'admin' || !S;
  document.documentElement.classList.toggle('acct', acct);
  document.documentElement.classList.toggle('authv', view === 'auth');
  show('brandL', acct); show('ttlBox', !acct); show('siteHome', acct);
  if (view === 'auth') {
    $('tTitle').textContent = 'BidStumps';
    $('tSub').textContent = '';
    $('authNote').textContent = isProj() ? 'Sign in with the same account to show the projector screen.' : '';
    show('authNote', isProj());
    if (gState === 'idle') setupGoogle(); else drawGoogle();
  } else if (view === 'access') {
    $('tTitle').textContent = 'BidStumps';
    $('tSub').textContent = 'Signed in as ' + (user.email || '');
    renderAccess();
  } else if (view === 'admin') {
    adminView.render();
  } else if (view === 'list') {
    syncShared();
    $('tTitle').textContent = 'My auctions';
    $('tSub').textContent = 'Signed in as ' + (user.email || '');
    $('whoami').textContent = 'Signed in as ' + (user.email || '');
    show('adminCard', isAdmin());
    if (isAdmin()) renderVisitTiles();
    renderList();
    renderApprovals();
  } else if (S) {
    $('tTitle').textContent = S.name || 'BidStumps';
    $('tSub').textContent = (managing() ? `Managing for ${managedEmail || 'its owner'} · ` : '') + (S.phase === 'setup' ? 'Set up the teams, then open the control panel'
      : S.phase === 'ended' ? `Auction ended · ${S.teams.length} teams · ${S.sold.length} sold`
      : `${S.teams.length} teams · purse ${money(S.purse)} each · ${S.sold.length} sold`);
    if (S.phase === 'setup') renderSetup(); else renderAuction();
    renderRestoreHint();
  } else {
    $('tTitle').textContent = 'BidStumps';
    $('tSub').textContent = '';
  }
}

// A line above an open auction that someone else can also manage. The organiser (managing an auction they handed
// over) can take it back or step away; its owner sees that the organiser also manages it, and can remove them.
let armedShare = '', armedShareTimer, shareBusy = false;
function renderShareBar(view) {
  const on = !!S && (view === 'setup' || view === 'auction') && !isProj() && (managing() || (S.mgrs || []).length > 0);
  show('shareBar', on);
  if (!on) return;
  const arm = (k, idle, armed, cls = '') => `<button type="button" class="${cls}${armedShare === k ? ' arm' : ''}" data-share="${k}"${shareBusy ? ' disabled' : ''}>${armedShare === k ? armed : idle}</button>`;
  if (managing()) {
    setHTML($('shareBar'), `<div><b>You handed this auction to ${esc(managedEmail || 'someone')}.</b><p class="note">It’s in their account and they can do everything with it. You can still run and change it here until you step away or they remove your access.</p></div>
      <div class="acts">${arm('back', 'Take it back', 'Tap again: move it to your account')}${arm('leave', 'Step away', 'Tap again: stop managing it', 'danger')}</div>`);
  } else {
    setHTML($('shareBar'), `<div><b>Shared with the BidStumps organiser.</b><p class="note">They handed this auction to you and can also open and manage it. Remove their access if you’d rather run it on your own.</p></div>
      <div class="acts">${arm('remove', 'Remove their access', 'Tap again to remove their access', 'danger')}</div>`);
  }
}
$('shareBar').addEventListener('click', async e => {
  const b = e.target.closest('button[data-share]'); if (!b || shareBusy || !S) return;
  const k = b.dataset.share;
  clearTimeout(armedShareTimer);
  if (armedShare !== k) { armedShare = k; armedShareTimer = setTimeout(() => { armedShare = ''; render(); }, 4000); return render(); }
  armedShare = '';
  if (k === 'remove') { S.mgrs = []; commit(); tip('Done. Only you can manage this auction now.'); return render(); }
  shareBusy = true; render();
  const owner = aOwner, id = aid;
  try {
    if (k === 'back') { await adminTakeBack(owner, id); shareBusy = false; tip('It’s back in your account.'); go(id); }
    else { await adminLeave(owner, id); shareBusy = false; tip('You no longer manage it. It stays with its owner.'); go(null); }
  } catch (err) { shareBusy = false; render(); showErr(err); }
});

// The organiser's "Shared by you": auctions they handed to someone and still manage (users/<me>/shared/<id>).
// Each is checked once: the owner may have removed the organiser's access, or deleted it.
let sharedList = [], sharedUnsub = null, sharedFor = null, sharedMsg = '', sharedBusy = '';
const sharedState = {}; // id -> 'ok' | 'gone'
function syncShared() {
  const want = user && access === 'ok' && isAdmin() && !aid ? user.uid : null;
  if (want === sharedFor) return;
  if (sharedUnsub) sharedUnsub();
  sharedUnsub = null; sharedFor = want;
  if (!want) return;
  sharedUnsub = onSnapshot(collection(db, 'users', want, 'shared'), qs => {
    sharedList = qs.docs.map(d => Object.assign({id:d.id}, d.data())).sort((a, b) => (b.at || 0) - (a.at || 0));
    for (const x of sharedList) if (!sharedState[x.id + x.owner]) {
      sharedState[x.id + x.owner] = 'checking';
      getDoc(doc(db, 'users', x.owner, 'auctions', x.id)).then(r => { sharedState[x.id + x.owner] = r.exists() ? 'ok' : 'gone'; render(); }, () => { sharedState[x.id + x.owner] = 'gone'; render(); });
    }
    render();
  }, () => {});
}
function renderShared() {
  show('sharedCard', isAdmin() && (sharedList.length > 0 || !!sharedMsg));
  setHTML($('sharedMsg'), sharedMsg ? esc(sharedMsg) : '');
  setHTML($('sList'), sharedList.map(x => {
    const st = sharedState[x.id + x.owner], gone = st === 'gone';
    return `<div class="acard"><div><h3>${esc(x.name || 'Untitled auction')}</h3><p class="note">Handed to <b>${esc(x.email || '')}</b> on ${esc(when(x.at))}${gone ? ' · <span style="color:var(--ball)">they removed your access, or deleted it</span>' : ' · you can still manage it'}</p></div>
      <div class="acts">${gone ? '' : `<button type="button" class="pri" data-sopen="${esc(x.id)}" data-owner="${esc(x.owner)}">Open</button>
        <button type="button" class="${sharedArm === 'back:' + x.id ? 'arm' : ''}" data-sact="back:${esc(x.id)}"${sharedBusy ? ' disabled' : ''}>${sharedArm === 'back:' + x.id ? 'Tap again: move it to your account' : 'Take it back'}</button>`}
        <button type="button" class="danger${sharedArm === 'leave:' + x.id ? ' arm' : ''}" data-sact="leave:${esc(x.id)}"${sharedBusy ? ' disabled' : ''}>${sharedArm === 'leave:' + x.id ? (gone ? 'Tap again to remove' : 'Tap again: stop managing it') : (gone ? 'Remove from list' : 'Step away')}</button></div></div>`;
  }).join(''));
}

let armedDel = null, armedDelTimer, armedRestore = null, armedRestoreTimer;
function renderList() {
  let h;
  if (!listLoaded) h = '<p class="empty">Loading your auctions…</p>';
  else if (!auctions.some(a => !a.backup)) h = '<p class="empty">No auctions yet. Create your first one above.</p>';
  else h = auctions.filter(a => !a.backup).map(a => {
    const status = a.phase === 'auction' ? `Live · ${(a.sold || []).length} sold` : a.phase === 'ended' ? `Ended · ${(a.sold || []).length} sold` : 'Setting up';
    const shared = (a.mgrs || []).length ? ' · shared with the BidStumps organiser' : '';
    return `<div class="acard"><div><h3>${esc(a.name || 'Untitled auction')}</h3><p class="note">${status} · ${(a.teams || []).length} teams · updated ${esc(when(a.updated))}${shared}</p></div>
      <div class="acts"><button type="button" class="pri" data-open="${esc(a.id)}">Open</button>${a.phase === 'ended' ? '' : `<button type="button" data-proj="${esc(a.id)}">Projector screen</button>`}${isAdmin() ? `<button type="button" data-xfer="${esc(a.id)}">Transfer</button>` : ''}<button type="button" class="danger${armedDel === a.id ? ' arm' : ''}" data-del="${esc(a.id)}">${armedDel === a.id ? 'Tap again to delete' : 'Delete'}</button></div></div>`;
  }).join('');
  setHTML($('aList'), h);
  renderShared();
  const copies = auctions.filter(a => a.backup && !(a.expiresAt && a.expiresAt < Date.now() && !a.keep));
  show('backupCard', copies.length > 0);
  setHTML($('bList'), copies.sort((x, y) => (y.backupAt || 0) - (x.backupAt || 0)).map(a => {
    const orig = auctions.find(o => o.id === a.backupOf && !o.backup);
    const life = a.keep ? 'Finished auction: kept until you delete it' : `Deleted automatically on ${new Date(a.expiresAt).toLocaleDateString('en-IN', {day:'numeric', month:'short'})}`;
    return `<div class="acard"><div><h3>${esc(a.name || 'Untitled auction')}</h3><p class="note">Saved before a reset on ${esc(when(a.backupAt))} · ${(a.sold || []).length} sold, ${(a.unsold || []).length} unsold · ${life}</p></div>
      <div class="acts"><button type="button" class="pri${armedRestore === a.id ? ' arm' : ''}" data-restore="${esc(a.id)}">${armedRestore === a.id ? (orig ? `Tap again: replaces what’s in “${esc(orig.name)}” now` : 'Tap again to restore') : 'Restore'}</button><button type="button" class="danger${armedDel === a.id ? ' arm' : ''}" data-del="${esc(a.id)}">${armedDel === a.id ? 'Tap again to delete' : 'Delete'}</button></div></div>`;
  }).join(''));
  const old = readOld();
  show('importBox', !!old);
  if (old) $('importNote').textContent = `This browser has an auction saved from the earlier version: “${old.name}” (${old.teams.length} teams, ${old.sold.length} sold).`;
}

function renderSetup() {
  renderLogoCtl();
  for (const [id, k] of [['sName','name'],['sPurse','purse'],['sInc','inc'],['sUnit','unit']]) {
    const e = $(id); if (document.activeElement !== e) e.value = S[k];
  }
  const n = $('sTeams'); if (document.activeElement !== n) n.value = S.teams.length;
  renderTeamRows($('teamRows'), 't');
  setHTML($('tlMsg'), tlMsg ? esc(tlMsg) : '');
}

/* ---------- control panel tabs ---------- */
// Bidding, Teams & rules, Players, Projector, Links. The last tab used is remembered on this device.
const TAB_KEY = 'cricketAuction.tab', TABS = ['bid', 'teams', 'players', 'proj', 'links'];
let tabNow = (() => { try { const t = localStorage.getItem(TAB_KEY); return TABS.includes(t) ? t : 'bid'; } catch (e) { return 'bid'; } })();
function renderTabs() {
  // an ended auction shows only the Players tab (edit details, Excel and PDF), without the tab bar
  const ended = S && S.phase === 'ended';
  show('tabBar', !ended);
  for (const t of TABS) {
    const b = $('tab-' + t), on = t === tabNow;
    if (b.getAttribute('aria-selected') !== String(on)) { b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    $('tp-' + t).classList.toggle('hide', ended ? t !== 'players' : !on);
  }
}
// Switch tab; if the page was scrolled down past the tabs, go back up to them.
function setTab(t, focus) {
  if (!TABS.includes(t) || t === tabNow) return;
  tabNow = t;
  try { localStorage.setItem(TAB_KEY, t); } catch (e) {}
  renderTabs();
  const b = $('tab-' + t);
  try { b.scrollIntoView({block:'nearest', inline:'nearest'}); } catch (e) {}
  if (focus) b.focus();
  const y = $('auction').getBoundingClientRect().top + scrollY - 4;
  if (scrollY > y) scrollTo({top:y});
}
$('tabBar').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); });
$('tabBar').addEventListener('keydown', e => {
  const i = TABS.indexOf(tabNow), go = {ArrowRight:i + 1, ArrowLeft:i - 1, Home:0, End:TABS.length - 1}[e.key];
  if (go === undefined) return;
  e.preventDefault();
  setTab(TABS[(go + TABS.length) % TABS.length], true);
});

function renderAuction() {
  renderTabs();
  renderEnd();
  renderTeamRows($('teamRowsA'), 'a');
  setHTML($('tlMsgA'), tlMsg ? esc(tlMsg) : '');
  const c = S.current;
  for (const [id, k] of [['pName','name'],['pRole','role'],['pBase','base']]) {
    const e = $(id); if (document.activeElement !== e) e.value = k === 'base' ? (draft.base ?? String(S.lastBase ?? 100)) : draft[k];
  }
  renderIncs();
  renderPool();
  renderScreenLinks();
  renderLogoCtl();
  $('bringBtn').disabled = !!c;

  let live, liveBid = '';
  if (!c) live = `<div><div class="pn">No player on the block</div><div class="meta">${(S.pool || []).length ? 'Press “Random player”, pick one from the players list, or type a player above.' : 'Enter a player above and press “Bring to auction”.'}</div></div>`;
  else {
    const lt = c.lead && team(c.lead);
    live = `<div class="lp">${c.photo ? `<span class="lph" data-i="${esc(initials(c.name))}">${photoTag(c.photo, 'ph', c.name, 200)}</span>` : ''}<div><div class="pn">${esc(c.name)}</div>${c.details ? `<div class="meta">${esc(c.details)}</div>` : ''}${c.unavail ? `<div class="meta un">${esc(unavailText(c.unavail))}</div>` : ''}<div class="meta">${c.role ? esc(c.role) + ' · ' : ''}Base ${esc(money(c.base))}</div></div></div>`;
    liveBid = `<div class="amt">${bigAmount(lt ? c.bid : c.base, S.unit, 'u')}</div><div class="lw">${lt ? 'Highest: ' + esc(lt.name) : 'No bids yet'}</div>`;
  }
  setHTML($('liveP'), live); setHTML($('liveB'), liveBid);
  renderPick();

  const nb = nextBid();
  setHTML($('bids'), S.teams.map(t => {
    const isLead = c && c.lead === t.id, l = left(t.id), why = c && !isLead ? bidBlock(t.id, nb) : '';
    const stopped = S.stopped && S.stopped[t.id], mb = limits(t.id).maxBid, ruled = rulesOn(S.rules);
    const dis = !c || isLead || !!why;
    const sub = esc(!c ? (stopped ? 'Bidding stopped' : `Purse ${money(l)}`) : isLead ? `Leading at ${money(c.bid)}` : why || `Bid ${money(nb)} · ${ruled ? `max ${money(mb)}` : `${money(l)} left`}`);
    return `<button type="button" data-team="${esc(t.id)}" style="--c:${esc(t.color)}" class="${isLead ? 'lead' : ''}${stopped ? ' stopped' : ''}" ${dis ? 'disabled' : ''}>${tlg(t.id)}${esc(t.name)}<small>${sub}</small></button>`;
  }).join(''));

  updateSoldBtn();
  const sw = $('swIn'); if (document.activeElement !== sw) sw.value = cleanWait(S.soldWait).toFixed(1);
  $('unsoldBtn').disabled = !c || !!c.lead;
  $('undoBidBtn').disabled = !(c && c.hist && c.hist.length);
  $('pullBtn').disabled = !c;
  const ld = lastDecision();
  $('undoSaleBtn').disabled = !ld || !!c;
  $('undoSaleBtn').title = ld ? `Puts ${ld.x.name} (${ld.k === 'sold' ? 'sold' : 'unsold'}) back on the block` : '';
  const pv = S.pview || 'auto';
  document.querySelectorAll('#pvSeg button').forEach(b => b.classList.toggle('on', b.dataset.pv === pv));
  for (const [id, k] of [['sqTint', 'sqTint'], ['bidTint', 'bidTint']]) {
    const v = cleanTint(S[k] ?? DEFAULT_TINT), el = $(id);
    if (document.activeElement !== el) el.value = v;
    $(id + 'Val').textContent = v ? v + '%' : 'Off';
  }
  const so = S.squadOrder === 'bought' ? 'bought' : 'price';
  document.querySelectorAll('#soSeg button').forEach(b => { b.classList.toggle('on', b.dataset.so === so); b.setAttribute('aria-pressed', b.dataset.so === so); });
  $('soNote').textContent = (so === 'bought' ? 'Each team’s first buy at the top, then the next, whatever the price.' : 'Each team’s most expensive player at the top, then the next most expensive.') + ' Used on the projector’s squads board, the live sheet’s Squads view, captains’ pages and the Excel and PDF files.';
  $('pvNote').textContent = PV_NOTES[pv];
  $('showBids').checked = S.showBids !== false;
  const ts = teamScale();
  $('tsVal').textContent = Math.round(ts * 100) + '%';
  $('tsDown').disabled = ts <= TS_MIN; $('tsUp').disabled = ts >= TS_MAX; $('tsReset').disabled = ts === 1;
  const sec = pageSec(), custom = pgCustomOpen || !PAGE_PRESETS.includes(sec);
  document.querySelectorAll('#pgSeg button').forEach(b => b.classList.toggle('on', custom ? b.dataset.sec === 'custom' : +b.dataset.sec === sec));
  show('pgCustom', custom);
  const ps = $('pgSec'); if (document.activeElement !== ps) ps.value = sec;
  renderLinks();

  setHTML($('teamTbl'), S.teams.map(t => {
    const ex = added(t.id), L = limits(t.id), stopped = S.stopped && S.stopped[t.id], ruled = S.rules && S.rules.minPlayers > 0 && S.rules.minPrice > 0;
    return `<tr class="${stopped ? 'stopped' : ''}"><td>${tlg(t.id) || `<span class="dot" style="--c:${esc(t.color)}"></span>`}${esc(t.name)}${stopped ? '<small class="ex">Bidding stopped</small>' : L.full ? '<small class="ex">Squad full</small>' : ''}</td><td class="r">${bought(t.id)}</td><td class="r">${esc(money(spent(t.id)))}</td><td class="r"><b>${esc(money(left(t.id)))}</b>${ex ? `<small class="ex">${ex > 0 ? '+' : '−'}${esc(money(Math.abs(ex)))} added</small>` : ''}${ruled ? `<small class="ex">max bid ${esc(money(Math.max(0, L.maxBid)))}</small>` : ''}</td>
      <td class="r"><button type="button" class="stopb${stopped ? ' on' : ''}" data-stop="${esc(t.id)}" aria-pressed="${!!stopped}">${stopped ? 'Allow' : 'Stop'}</button></td></tr>`;
  }).join(''));
  renderPurseAdds();
  renderRules();

  setHTML($('soldLog'), S.sold.length ? S.sold.slice().reverse().map(x => {
    const t = team(x.team) || {name:'?', color:'#888'};
    return `<li><span><span class="dot" style="--c:${esc(t.color)}"></span>${esc(x.name)} → ${esc(t.name)}</span><span>${esc(money(x.price))}<button type="button" class="ed" data-edit="${x.pid && poolById(x.pid) ? 'p:' + esc(x.pid) : 's:' + (x.t || 0)}" aria-label="Edit ${esc(x.name)}">Edit</button></span></li>`;
  }).join('') : '<li class="empty">Nobody sold yet.</li>');
  setHTML($('unsoldLog'), S.unsold.length ? S.unsold.slice().reverse().map(x => `<li><span>${esc(x.name)}${x.role ? ' · ' + esc(x.role) : ''}</span><span>Base ${esc(money(x.base))}<button type="button" class="ed" data-edit="${x.pid && poolById(x.pid) ? 'p:' + esc(x.pid) : 'u:' + (x.t || 0)}" aria-label="Edit ${esc(x.name)}">Edit</button></span></li>`).join('') : '<li class="empty">No unsold players.</li>');
}

/* ---------- ending the auction ---------- */
// End auction (phase 'ended'): bidding stops, the public projector links and the signed-in projector say the auction
// has ended and show none of it (screenData), captains' and the auctioneer's pages say so, and the live sheet stays
// open with "Auction completed". The control panel keeps only the Players tab: players' details (no sales, removals
// or new players) and the Excel and PDF files, plus the live sheet link. Reopen auction puts everything back.
let armedEnd = false, armedEndTimer, armedReopen = false, armedReopenTimer;
function renderEnd() {
  const ended = S.phase === 'ended';
  show('endedCard', ended);
  $('poolCard').classList.toggle('ended', ended);
  if (ended) {
    const sid = S.liveId ? sheetIdOf(S) : null;
    const sheet = !sid ? `<button type="button" data-sheet="make">Create live sheet link</button>`
      : `<button type="button" data-sheet="copy">Copy live sheet link</button>${navigator.share ? '<button type="button" data-sheet="share">Share</button>' : ''}<a class="btnlink" href="${esc(sheetUrl(sid))}" target="_blank" rel="noopener">Open</a>`;
    setHTML($('endedCard'), `<div class="endtxt"><h2>Auction ended</h2>
      <p class="note">${S.endedAt ? `Ended on ${esc(when(S.endedAt))} · ` : ''}${S.sold.length} sold · ${S.unsold.length} unsold</p>
      <p>Bidding, the projector links and the captain and auctioneer links are closed. The live players sheet stays open and says the auction is completed.</p>
      <p>You can still edit players’ details and download the Excel or PDF file below.</p>
      <div class="prow" id="endSheet">${sheet}</div></div>
      <div class="acts"><span class="note">Ended too early?</span><button type="button" class="${armedReopen ? 'arm' : ''}" data-endact="reopen">${armedReopen ? 'Tap again: reopen bidding and links' : 'Reopen auction'}</button></div>`);
    return;
  }
  const c = S.current;
  $('endBtn').disabled = !!c;
  $('endBtn').textContent = armedEnd ? 'Tap again: end the auction' : 'End auction';
  $('endBtn').classList.toggle('arm', armedEnd);
  $('endWhy').textContent = c ? 'Finish the player on the block first: SOLD, Unsold or Take off the block.' : '';
  show('endWhy', !!c);
}
$('endBtn').addEventListener('click', () => {
  if (!S || S.phase !== 'auction' || S.current) return;
  clearTimeout(armedEndTimer);
  if (!armedEnd) { armedEnd = true; armedEndTimer = setTimeout(() => { armedEnd = false; render(); }, 4000); return render(); }
  armedEnd = false;
  S.phase = 'ended'; S.endedAt = Date.now(); S.flash = null;
  commit();
  scrollTo({top:0});
  tip('The auction has ended. The projector, captain and auctioneer links are closed; the live players sheet stays open. Reopen auction brings everything back.');
});
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-endact]'); if (!b || !S || PUB || S.phase !== 'ended') return;
  clearTimeout(armedReopenTimer);
  if (!armedReopen) { armedReopen = true; armedReopenTimer = setTimeout(() => { armedReopen = false; render(); }, 4000); return render(); }
  armedReopen = false;
  S.phase = 'auction'; S.endedAt = null;
  setTab('bid');
  commit();
  scrollTo({top:0});
  tip('The auction is open again: bidding, the projector links and the captain and auctioneer links work as before.');
});

// Bid increment ranges: "up to X → +Y" rows, then a flat increment above the last range.
const tiersSorted = () => (S.incTiers || []).slice().sort((a, b) => a.upTo - b.upTo);
function renderIncs() {
  const tiers = S.incTiers || [], box = $('incRows');
  if (box.children.length !== tiers.length || box._aid !== aid) {
    box._aid = aid;
    box.innerHTML = tiers.map((t, i) => `<div class="inr"><span class="lbl" id="tl${i}"></span><input id="tu${i}" type="number" min="1" inputmode="numeric" aria-label="Range ${i + 1}: up to"><span class="plus">+</span><input id="ti${i}" type="number" min="1" inputmode="numeric" aria-label="Range ${i + 1}: increment"><button type="button" class="x" data-del="${i}" aria-label="Remove this range">✕</button></div>`).join('');
  }
  tiers.forEach((t, i) => {
    const prev = i ? tiers[i - 1].upTo : 0;
    $('tl' + i).textContent = prev ? `${fmt(prev + 1)} to` : 'Up to';
    const u = $('tu' + i), n = $('ti' + i);
    if (document.activeElement !== u) u.value = t.upTo;
    if (document.activeElement !== n) n.value = t.inc;
  });
  const last = tiers.length ? tiers[tiers.length - 1].upTo : 0;
  $('incAbove').textContent = last ? `Above ${fmt(last)}` : 'Every bid';
  const ai = $('aInc'); if (document.activeElement !== ai) ai.value = S.inc;
  const parts = []; let from = 1;
  for (const t of tiersSorted()) { parts.push(`${fmt(from)}–${fmt(t.upTo)}: +${fmt(t.inc)}`); from = t.upTo + 1; }
  parts.push(`${tiers.length ? `above ${fmt(from - 1)}` : 'any price'}: +${fmt(S.inc)}`);
  $('incNote').textContent = 'When the current bid is ' + parts.join(' · ');
}

function renderLinks() {
  renderAuctLink();
  setHTML($('bidAct'), !S.links && !S.auctLink ? '' : bidLog.length
    ? '<b>Bid activity</b>' + bidLog.map(x => `<div class="${x.ok ? 'ok' : 'no'}">${new Date(x.at).toLocaleTimeString('en-IN')} · ${x.who ? `${esc(x.who)} ${esc(money(x.amt))} · ` : ''}${esc(x.result)}</div>`).join('')
    : '<b>Bid activity</b><div>No bids from captains yet. Each bid will show here, with whether it was accepted.</div>');
  const cd = $('cdIn'); if (document.activeElement !== cd) cd.value = cleanCooldown(S.cooldown ?? DEFAULT_COOLDOWN).toFixed(1);
  const links = S.links || {}, has = S.teams.some(t => links[t.id]);
  const canShare = !!navigator.share;
  setHTML($('capBody'), !has
    ? `<button type="button" class="go" data-act="make">Create captain links</button>`
    : S.teams.map(t => links[t.id] ? `<div class="lk"><span class="dot" style="--c:${esc(t.color)}"></span><span class="tn">${esc(t.name)}</span>
        <button type="button" data-copy="${esc(t.id)}">Copy</button>${canShare ? `<button type="button" data-share="${esc(t.id)}">Share</button>` : ''}<button type="button" class="danger${armedOne === t.id ? ' arm' : ''}" data-renew="${esc(t.id)}">${armedOne === t.id ? 'Tap again: old link stops' : 'New link'}</button>
        <span class="url">${esc(captainUrl(links[t.id]))}</span></div>` : `<div class="lk"><span class="dot" style="--c:${esc(t.color)}"></span><span class="tn">${esc(t.name)}</span><span class="note">No link yet</span></div>`).join('') +
      `<div class="dec"><button type="button" data-act="all">Copy all links</button>${S.teams.some(t => !links[t.id]) ? '<button type="button" data-act="make">Create missing links</button>' : ''}<button type="button" class="danger${armedLinks ? ' arm' : ''}" data-act="replace">${armedLinks ? 'Tap again: old links stop working' : 'Replace all links'}</button></div>`);
}
let armedLinks = false, armedLinksTimer, armedOne = null, armedOneTimer;
// Replace one team's captain link: the old link stops working at once.
async function renewLink(id) {
  if (!S || !user || !S.links || !S.links[id]) return;
  const old = S.links[id], tok = randToken(), liveId = S.liveId, uid = ownerUid();
  S.links = Object.assign({}, S.links, {[id]:tok});
  commit();
  try {
    await setDoc(doc(db, 'capLinks', tok), {liveId, team:id, owner:uid});
    await deleteDoc(doc(db, 'capLinks', old));
    tip(`${team(id).name} has a new bid link. The old one no longer works, so send them the new one.`);
  } catch (err) { showErr(err); }
}

/* ---------- the auctioneer's phone ---------- */
// auctioneer.html#<token>: one big button, UNSOLD until the first bid, then SOLD (after the wait-before-SOLD).
// Its presses arrive with the captains' bids, as team 'auct': amt is the bid being sold, or -1 for unsold.
const AUCT = 'auct';
const auctUrl = tok => new URL('auctioneer.html#' + tok, location.href.split(/[?#]/)[0]).href;
async function makeAuctLink() {
  if (!S || !user) return;
  const old = S.auctLink, tok = randToken();
  S.liveId = S.liveId || randToken();
  S.auctLink = tok;
  const liveId = S.liveId, uid = ownerUid();
  commit();
  try {
    await setDoc(doc(db, 'capLinks', tok), {liveId, team:AUCT, owner:uid});
    if (old) { await deleteDoc(doc(db, 'capLinks', old)); tip('The auctioneer has a new link. The old one no longer works.'); }
  } catch (err) { showErr(err); }
}
function renderAuctLink() {
  const tok = S.auctLink;
  setHTML($('auctBody'), !tok
    ? `<button type="button" class="go" data-auct="make">Create auctioneer link</button>`
    : `<div class="lk"><span class="tn">Auctioneer’s button</span><button type="button" data-auct="copy">Copy</button>${navigator.share ? '<button type="button" data-auct="share">Share</button>' : ''}<a class="btnlink" href="${esc(auctUrl(tok))}" target="_blank" rel="noopener">Open</a><button type="button" class="danger${armedAuct ? ' arm' : ''}" data-auct="renew">${armedAuct ? 'Tap again: old link stops' : 'New link'}</button>
      <span class="url">${esc(auctUrl(tok))}</span></div>`);
}
let armedAuct = false, armedAuctTimer;
// A press from the auctioneer's phone: the same checks as this screen's SOLD and Unsold buttons.
function handleCall(r) {
  const c = S.current, amt = Number(r.amt), sold = amt >= 0;
  const say = (text, ok) => { logBid(null, 0, `Auctioneer’s phone: ${text}`, ok); render(); };
  if (!S.auctLink || r.token !== S.auctLink) return say('old link, ignored');
  if (!c) return say(`${sold ? 'SOLD' : 'UNSOLD'} ignored, no player on the block`);
  if ((r.pkey || '') !== (c.k || '')) return say(`${sold ? 'SOLD' : 'UNSOLD'} ignored, that player is no longer on the block`);
  if (!sold) {
    if (c.lead) return say('UNSOLD ignored, a bid has come in');
    markUnsold(); return say(`${c.name} unsold`, true);
  }
  if (!c.lead) return say('SOLD ignored, no bids yet');
  if (c.bid !== amt) return say(`SOLD ignored, a new bid (${money(c.bid)}) came in`);
  if (soldWaitLeft() > 0) return say('SOLD ignored, a bid came in just now');
  const t = team(c.lead);
  markSold(); say(`${c.name} SOLD to ${t ? t.name : '?'} for ${money(amt)}`, true);
}

/* ---------- players list (uploaded sheet) ---------- */
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const unavailText = u => /^(not\s+available|unavailable|unavail)/i.test(u) ? u : `Unavailable: ${u}`;
function poolStatus(p) {
  const c = S.current;
  if (c && c.pid === p.id) return {k:'block'};
  const sd = S.sold.find(x => x.pid === p.id); if (sd) return {k:'sold', team:sd.team, price:sd.price};
  if (S.unsold.some(x => x.pid === p.id)) return {k:'unsold'};
  return {k:'left'};
}
const poolWith = k => (S.pool || []).filter(p => poolStatus(p).k === k);
const snOf = p => p.sn || ((S.pool || []).indexOf(p) + 1); // lists uploaded before serial numbers existed: their order
const rangeSet = () => S.pickFrom != null || S.pickTo != null;
const inRange = p => (S.pickFrom == null || snOf(p) >= S.pickFrom) && (S.pickTo == null || snOf(p) <= S.pickTo);
function rangeLabel() {
  const sns = (S.pool || []).map(snOf);
  return `${S.pickFrom ?? Math.min(...sns)} to ${S.pickTo ?? Math.max(...sns)}`;
}
function bringFromPool(p) {
  if (!p || S.current || S.phase !== 'auction') return;
  const base = parseInt(draft.base ?? S.lastBase ?? 100, 10);
  if (!(base >= 0)) { setTab('bid'); tip('Enter a base price first.'); $('pBase').focus(); return; }
  // an unsold player coming back stays on the unsold list until they're sold (so "Take off the block" keeps them unsold)
  S.current = {k:randToken().slice(0, 12), pid:p.id, sn:snOf(p), name:p.name, role:p.role || '', details:p.details || '', unavail:p.unavail || '', photo:p.photo || '', base, bid:null, lead:null, hist:[]};
  S.flash = null; S.lastBase = base; draft.base = null;
  commit();
  setTab('bid'); // brought up from the Players tab: go to the bidding
}
// "Random player": a player in the chosen serial-number range who hasn't been up yet.
// "Random unsold player": any unsold player, whatever the range.
function pickRandom(k) {
  const list = k === 'left' ? poolWith('left').filter(inRange) : poolWith('unsold'); if (!list.length) return;
  const r = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  bringFromPool(list[Math.floor(r * list.length)]);
}
function renderPick() {
  const pool = S.pool || [];
  show('pickBox', pool.length > 0);
  if (!pool.length) return;
  for (const [id, k] of [['rgFrom', 'pickFrom'], ['rgTo', 'pickTo']]) { const e = $(id); if (document.activeElement !== e) e.value = S[k] ?? ''; }
  const ranged = pool.filter(inRange), st = ranged.map(poolStatus);
  const left = st.filter(x => x.k === 'left').length, sold = st.filter(x => x.k === 'sold').length, uns = poolWith('unsold').length;
  const where = rangeSet() ? `serial no. ${rangeLabel()}` : 'the whole list';
  setHTML($('pickRow'), `<button type="button" class="go" data-pick="left" ${S.current || !left ? 'disabled' : ''}>Random player</button>
    ${uns ? `<button type="button" data-pick="unsold" ${S.current ? 'disabled' : ''}>Random unsold player (${uns})</button>` : ''}
    <span class="note" style="margin:0">${left} of ${ranged.length} still to auction in ${where}</span>`);
  // tell the auctioneer when everyone in the range has been up
  let done = '';
  if (S.pickFrom != null && S.pickTo != null && S.pickFrom > S.pickTo) done = `The range is back to front: “from” should be the smaller serial number.`;
  else if (!ranged.length) done = `No players have serial numbers ${rangeLabel()}.`;
  else if (!left && !st.some(x => x.k === 'block')) done = `All players in ${where} have been presented (${sold} sold, ${ranged.length - sold} unsold). ${rangeSet() ? 'Choose another range' : 'Everyone has been up'}${uns ? ', or bring back an unsold player.' : '.'}`;
  $('pickDone').textContent = done; show('pickDone', !!done);
}
let snMsgTimer;
function snMessage(text, bad) {
  const m = $('snMsg'); m.textContent = text; m.classList.toggle('bad', !!bad);
  clearTimeout(snMsgTimer); snMsgTimer = setTimeout(() => { m.textContent = ''; }, 6000);
}
let poolQuery = '';
function renderPool() {
  renderSheetLink();
  const pool = S.pool || [];
  show('poolClear', pool.length > 0); show('poolSearch', pool.length > 8); show('poolMore', pool.length > 0);
  $('poolUp').textContent = pool.length ? 'Replace with a new sheet' : 'Upload players sheet';
  const ended = S.phase === 'ended';
  $('poolLead').textContent = ended ? 'The auction has ended. Tap Edit to change a player’s name, role, details, unavailability or photo. The live sheet and the Excel and PDF files show the changes.'
    : pool.length
    ? '“Add players from a sheet” adds a sheet’s players to the end of the list (as often as you like). “Replace with a new sheet” swaps the whole list; players with the same name or number keep their sold or unsold status. Edit changes a player’s details or number.'
    : 'Fill in the blank sheet with your players (name, details, role, unavailability, photo link), then upload it. During the auction, “Random player” brings up a player from it.';
  const st = pool.map(poolStatus), count = k => st.filter(x => x.k === k).length;
  $('poolInfo').textContent = !pool.length ? 'No players list yet.'
    : `${pool.length} players · ${count('left')} ${ended ? 'not auctioned' : 'still to auction'} · ${count('sold')} sold · ${count('unsold')} unsold${count('block') ? ' · 1 on the block' : ''}`;
  const q = norm(poolQuery);
  setHTML($('poolList'), pool.map((p, i) => [p, st[i]]).filter(([p]) => !q || norm(p.name + ' ' + p.details + ' ' + p.role).includes(q) || String(snOf(p)) === q).map(([p, s]) => {
    const tm = s.k === 'sold' && team(s.team);
    const tag = s.k === 'sold' ? `<span class="tag" style="--c:${esc(tm ? tm.color : '#888')}">${esc(tm ? tm.name : 'Sold')} · ${esc(money(s.price))}</span>`
      : s.k === 'block' ? '<span class="tag on">On the block</span>'
      : ended ? `<span class="tag">${s.k === 'unsold' ? 'Unsold' : 'Not auctioned'}</span>`
      : `${s.k === 'unsold' ? '<span class="tag">Unsold</span>' : ''}<button type="button" data-bring="${esc(p.id)}" ${S.phase !== 'auction' || S.current ? 'disabled' : ''}>Bring</button>`;
    return `<li><span class="sn">${snOf(p)}</span><span class="av" style="--c:${p.photo ? 'var(--field)' : 'var(--mute)'}">${esc(initials(p.name))}</span><div><b>${esc(p.name)}${p.role ? ` <em>${esc(p.role)}</em>` : ''}</b>${p.details ? `<small>${esc(p.details)}</small>` : ''}${p.unavail ? `<small class="un">${esc(unavailText(p.unavail))}</small>` : ''}</div>${tag}<button type="button" class="ed" data-edit="p:${esc(p.id)}" aria-label="Edit ${esc(p.name)}">Edit</button></li>`;
  }).join('') || (pool.length ? '<li class="empty">No players match.</li>' : ''));
  const gone = S.removed || [];
  show('removedBox', gone.length > 0 && !ended); // putting a player back changes the list: not once it has ended
  $('removedSum').textContent = `Removed from the auction (${gone.length})`;
  setHTML($('removedList'), gone.map(p => `<li><span class="sn">${p.sn || ''}</span><div><b>${esc(p.name)}${p.role ? ` <em>${esc(p.role)}</em>` : ''}</b>${p.details ? `<small>${esc(p.details)}</small>` : ''}</div><button type="button" data-putback="${esc(p.id)}">Put back</button></li>`).join(''));
}
// ---------- edit, add and remove players; fix a sale ----------
// One dialog for all of it. What it edits ("ed"):
//   {kind:'p', id}  a player on the list (sold, unsold, on the block or still to come)
//   {kind:'s', t}   a sold player who wasn't on the list (typed in at the auction): name, role and the sale
//   {kind:'u', t}   the same, unsold: name and role, or remove
//   {kind:'new'}    a new player for the list
// Changes to a player also go to the copies of their name kept with a sale, an unsold entry and the player on the
// block, so the projector, captains' pages and the live sheet all show the new details.
let ed = null, edArm = '', edArmTimer;
// lists from before serial numbers existed number players by their place; fix those numbers before the list changes
function fixSerials() { (S.pool || []).forEach((p, i) => { if (!p.sn) p.sn = i + 1; }); }
const nextSn = () => Math.max(0, ...(S.pool || []).map(snOf)) + 1;
// Numbers have no gaps: removing no. n moves everyone after it up one (6 becomes 5, 7 becomes 6 …), and putting
// a player back at no. n moves everyone from n down one to make room. d = -1 closes the gap at n, d = +1 opens one.
// Players removed earlier keep the number they'd come back at, the range for Random player keeps the same players,
// and the player on the block shows their new number.
function renumber(n, d) {
  const hit = sn => d < 0 ? sn > n : sn >= n;
  for (const q of S.pool || []) if (hit(q.sn)) q.sn += d;
  for (const r of S.removed || []) if (r.sn && hit(r.sn)) r.sn += d;
  if (S.pickFrom != null && S.pickFrom > n) S.pickFrom += d;
  if (S.pickTo != null && S.pickTo >= n) S.pickTo += d;
  const c = S.current, cp = c && c.pid && poolById(c.pid); if (cp) c.sn = cp.sn;
}
function edTarget() {
  if (!ed || !S) return null;
  if (ed.kind === 'p') { const p = poolById(ed.id); return p ? {p, st:poolStatus(p), sale:S.sold.find(x => x.pid === p.id) || null} : null; }
  if (ed.kind === 's') { const sale = S.sold.find(x => !poolById(x.pid) && (x.t || 0) === ed.t); return sale ? {sale, st:{k:'sold'}} : null; }
  if (ed.kind === 'u') { const un = S.unsold.find(x => !poolById(x.pid) && (x.t || 0) === ed.t); return un ? {un, st:{k:'unsold'}} : null; }
  return {st:{k:'new'}};
}
function edError(t) { $('peErr').textContent = t; show('peErr', !!t); }
function openEdit(key) {
  if (!S || (key === 'new' && S.phase === 'ended')) return;
  const [k, v] = key === 'new' ? ['new', ''] : [key.slice(0, 1), key.slice(2)];
  ed = k === 'new' ? {kind:'new'} : k === 'p' ? {kind:'p', id:v} : {kind:k, t:Number(v)};
  const tg = edTarget(); if (!tg) { ed = null; return; }
  edArm = ''; edError('');
  const src = tg.p || tg.sale || tg.un || {};
  $('pDlgH').textContent = ed.kind === 'new' ? 'Add a player' : 'Edit player';
  $('peName').value = src.name || ''; $('peRole').value = src.role || '';
  $('peDetails').value = src.details || ''; $('peUnavail').value = src.unavail || ''; $('pePhoto').value = src.photo || '';
  show('peMore', ed.kind === 'p' || ed.kind === 'new');
  show('peSnBox', ed.kind === 'p' || ed.kind === 'new');
  const lastSn = Math.max(0, ...(S.pool || []).map(snOf));
  $('peSn').value = tg.p ? snOf(tg.p) : nextSn();
  $('peSn').max = ed.kind === 'new' ? nextSn() : lastSn;
  $('peSnNote').textContent = ed.kind === 'new' ? `Leave it as ${nextSn()} to add them at the end, or type a lower number to put them there (the players from that number onwards move down one).`
    : `1 to ${lastSn}. Changing it moves the player there, and the players in between shift one place to make room.`;
  const sale = S.phase === 'ended' ? null : tg.sale; // an ended auction's sales stay as they are (Reopen to change one)
  show('peSale', !!sale);
  if (sale) {
    $('peTeam').innerHTML = S.teams.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    $('peTeam').value = sale.team; $('pePrice').value = sale.price;
    $('pePriceLab').textContent = `Price${S.unit ? ` (${S.unit})` : ''}`;
  }
  $('peSave').textContent = ed.kind === 'new' ? 'Add player' : 'Save changes';
  edRenderButtons();
  if (!$('pDlg').open) $('pDlg').showModal();
  setTimeout(() => { $('peName').focus(); if (ed.kind !== 'new') $('peName').select(); }, 0);
}
function edRenderButtons() {
  const tg = edTarget(); if (!tg) return;
  const k = tg.st.k, sn = tg.p ? snOf(tg.p) : null;
  $('pDlgSub').textContent = ed.kind === 'new' ? 'A new player on the list, still to auction.'
    : ed.kind === 'p' ? `No. ${sn} · ${k === 'sold' ? 'sold' : k === 'unsold' ? 'unsold' : k === 'block' ? 'on the block now' : S.phase === 'ended' ? 'not auctioned' : 'still to auction'}`
    : ed.kind === 's' ? 'Sold, but not on the players list (typed in at the auction).' : 'Unsold, not on the players list (typed in at the auction).';
  // remove: anyone not sold and not on the block
  const canRemove = ed.kind === 'u' || (ed.kind === 'p' && (k === 'left' || k === 'unsold'));
  const ended = S.phase === 'ended'; // details only: no removing once the auction has ended
  show('peRemove', (ed.kind === 'p' || ed.kind === 'u') && !ended);
  $('peRemove').disabled = !canRemove;
  $('peRemove').textContent = edArm === 'remove' ? 'Tap again to remove' : 'Remove from the auction';
  $('peRemove').classList.toggle('arm', edArm === 'remove');
  $('peRemoveNote').textContent = ed.kind !== 'p' || ended ? '' : k === 'sold' ? 'To remove a sold player, cancel the sale first.' : k === 'block' ? 'They’re on the block: take them off the block first to remove them.' : 'Removing takes them out of the auction, the live sheet and the exports, and the players after them move up one number, so there’s no gap. You can put them back later.';
  show('peRemoveNote', !!$('peRemoveNote').textContent);
  if (tg.sale) {
    $('peCancelSale').textContent = edArm === 'cancel' ? (ed.kind === 's' ? 'Tap again: cancel the sale (they go to Unsold)' : 'Tap again: cancel the sale') : 'Cancel this sale';
    $('peCancelSale').classList.toggle('arm', edArm === 'cancel');
    const t = team(tg.sale.team);
    $('peSaleNote').textContent = `Change the team or the price, or cancel the sale to put ${ed.kind === 's' ? 'them on the unsold list' : 'them back on the list, still to auction'}. ${t ? t.name : 'The team'} gets the money back.`;
  }
}
function edArmTap(k) {
  clearTimeout(edArmTimer);
  if (edArm !== k) { edArm = k; edArmTimer = setTimeout(() => { edArm = ''; edRenderButtons(); }, 4000); edRenderButtons(); return false; }
  edArm = ''; return true;
}
// a sold player's copies of the name and role, and the player on the block, follow the list
function copyDetails(p) {
  for (const x of S.sold) if (x.pid === p.id) { x.name = p.name; x.role = p.role || ''; }
  for (const x of S.unsold) if (x.pid === p.id) { x.name = p.name; x.role = p.role || ''; }
  const c = S.current;
  if (c && c.pid === p.id) Object.assign(c, {sn:snOf(p), name:p.name, role:p.role || '', details:p.details || '', unavail:p.unavail || '', photo:p.photo || ''});
}
function saveEdit(e) {
  e.preventDefault();
  const tg = edTarget(); if (!tg) { $('pDlg').close(); return; }
  const name = $('peName').value.replace(/\s+/g, ' ').trim(), role = $('peRole').value.replace(/\s+/g, ' ').trim();
  const details = $('peDetails').value.replace(/\s+/g, ' ').trim(), unavail = $('peUnavail').value.replace(/\s+/g, ' ').trim(), photo = $('pePhoto').value.trim();
  if (!name) { edError('Type the player’s name.'); $('peName').focus(); return; }
  if (photo && !/^https?:\/\//i.test(photo)) { edError('The photo link should start with https:// (copy it from Google Drive or the photo’s page).'); $('pePhoto').focus(); return; }
  let snWant = null;
  if (ed.kind === 'p' || ed.kind === 'new') {
    const raw = $('peSn').value.trim(), v = Number(raw), top = ed.kind === 'new' ? nextSn() : Math.max(...S.pool.map(snOf));
    if (!Number.isInteger(v) || v < 1 || v > top) { edError(`Type a player number from 1 to ${top}.`); $('peSn').focus(); return; }
    snWant = v;
  }
  // the sale: new team and price, checked against that team's purse and squad size
  let saleTo = null;
  if (tg.sale && S.phase !== 'ended') {
    const team2 = $('peTeam').value, price = Number($('pePrice').value);
    if (!Number.isInteger(price) || price < 0) { edError('Type the price as a whole number, like 250.'); $('pePrice').focus(); return; }
    if (team2 !== tg.sale.team || price !== tg.sale.price) {
      const t2 = team(team2); if (!t2) { edError('Pick a team.'); return; }
      const free = left(team2) + (tg.sale.team === team2 ? tg.sale.price : 0);
      if (price > free) { edError(`${t2.name} can’t pay that: ${money(free)} available.`); $('pePrice').focus(); return; }
      const max = (S.rules || {}).maxPlayers || 0;
      if (team2 !== tg.sale.team && max && bought(team2) >= max) { edError(`${t2.name}’s squad is full (${max} players).`); return; }
      saleTo = {team:team2, price};
    }
  }
  let msg;
  if (ed.kind === 'new') {
    fixSerials();
    const p = {id:randToken().slice(0, 10), sn:nextSn(), name, details, role, unavail, photo};
    S.pool = (S.pool || []).concat([p]);
    const end = p.sn, at = moveSn(p, snWant);
    msg = `${name} is on the list as no. ${at}, still to auction.${at !== end ? ` Players from no. ${at} onwards moved down one.` : ''}`;
  } else if (tg.p) {
    Object.assign(tg.p, {name, details, role, unavail, photo});
    const was = snOf(tg.p), now = moveSn(tg.p, snWant);
    copyDetails(tg.p);
    msg = now !== was ? `Saved. ${name} is now no. ${now} (was ${was}); the players in between moved one place.` : `Saved. ${name}’s details are updated everywhere.`;
  } else {
    Object.assign(tg.sale || tg.un, {name, role});
    msg = 'Saved.';
  }
  if (saleTo) {
    const before = team(tg.sale.team), after = team(saleTo.team);
    Object.assign(tg.sale, saleTo, {edited:Date.now()});
    msg = `Saved. ${name}: ${after ? after.name : ''} for ${money(saleTo.price)}${before && after && before.id !== after.id ? ` (was ${before.name})` : ''}.`;
  }
  commit();
  $('pDlg').close();
  tip(msg);
}
$('pForm').addEventListener('submit', saveEdit);
$('peClose').addEventListener('click', () => $('pDlg').close());
$('pDlg').addEventListener('close', () => { ed = null; edArm = ''; });
$('peRemove').addEventListener('click', () => {
  if (S && S.phase === 'ended') return;
  const tg = edTarget(); if (!tg || !edArmTap('remove')) return;
  if (ed.kind === 'u') { S.unsold = S.unsold.filter(x => x !== tg.un); commit(); $('pDlg').close(); tip(`${tg.un.name} is removed from the auction.`); return; }
  const p = tg.p, k = poolStatus(p).k; if (k !== 'left' && k !== 'unsold') return edRenderButtons();
  fixSerials();
  const n = p.sn, after = S.pool.some(q => q.sn > n);
  S.pool = S.pool.filter(q => q !== p);
  S.unsold = S.unsold.filter(x => x.pid !== p.id);
  renumber(n, -1);
  S.removed = (S.removed || []).concat([Object.assign({}, p, {sn:n, removedAt:Date.now()})]);
  commit(); $('pDlg').close();
  tip(`${p.name} (no. ${n}) is removed from the auction.${after ? ` The players after them moved up one number: no. ${n + 1} is now no. ${n}, and so on.` : ''} You can put them back from “Removed from the auction” under the list.`);
});
$('peCancelSale').addEventListener('click', () => {
  if (S && S.phase === 'ended') return;
  const tg = edTarget(); if (!tg || !tg.sale || !edArmTap('cancel')) return;
  const t = team(tg.sale.team);
  S.sold = S.sold.filter(x => x !== tg.sale);
  if (ed.kind === 's') S.unsold.push({name:tg.sale.name, role:tg.sale.role || '', base:tg.sale.base ?? 0, pid:null, t:Date.now()});
  commit(); $('pDlg').close();
  tip(`Sale cancelled: ${tg.sale.name} is ${ed.kind === 's' ? 'on the unsold list' : 'back on the list, still to auction'}, and ${t ? t.name : 'the team'} has ${money(tg.sale.price)} back.`);
});
$('poolAdd').addEventListener('click', () => openEdit('new'));
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-edit]'); if (!b || !S || PUB) return;
  openEdit(b.dataset.edit);
});
$('removedList').addEventListener('click', e => {
  const b = e.target.closest('button[data-putback]'); if (!b || !S || S.phase === 'ended') return;
  const p = (S.removed || []).find(x => x.id === b.dataset.putback); if (!p) return;
  fixSerials();
  const back = Object.assign({}, p); delete back.removedAt;
  S.removed = S.removed.filter(x => x !== p);
  // back at their old number: the players from there move down one to make room (a free number, left by a player
  // removed before numbers closed up, is simply filled)
  const top = nextSn();
  back.sn = Math.min(Math.max(1, back.sn || top), top);
  const shift = S.pool.some(q => q.sn === back.sn);
  if (shift) renumber(back.sn, +1);
  const at = S.pool.findIndex(q => q.sn > back.sn);
  S.pool = at < 0 ? S.pool.concat([back]) : [...S.pool.slice(0, at), back, ...S.pool.slice(at)];
  commit();
  tip(`${back.name} is back on the list as no. ${back.sn}, still to auction.${shift ? ` The players from no. ${back.sn} onwards moved down one number.` : ''}`);
});

// ---------- export for captains: Excel and PDF ----------
function exportModel() {
  const order = S.squadOrder === 'bought' ? 'bought' : 'price', ruled = rulesOn(S.rules);
  const byId = new Map((S.pool || []).map(p => [p.id, p])), tname = id => (team(id) || {}).name || '';
  const teams = S.teams.map(t => {
    const mine = squadSort(S.sold.filter(x => x.team === t.id), order);
    return {name:t.name, color:t.color, count:mine.length, spent:spent(t.id), left:left(t.id), maxBid:ruled ? Math.max(0, limits(t.id).maxBid) : null,
      players:mine.map(x => { const p = x.pid && byId.get(x.pid); return {sn:p ? snOf(p) : '', name:x.name, role:x.role || '', details:p ? p.details || '' : '', unavail:p ? p.unavail || '' : '', photo:p ? p.photo || '' : '', price:x.price}; })};
  });
  const ended = S.phase === 'ended'; // players never brought up: "Not auctioned" once the auction has ended
  const label = {sold:'Sold', unsold:'Unsold', block:'On the block', left:ended ? 'Not auctioned' : 'Yet to come'};
  const players = (S.pool || []).map(p => { const s = poolStatus(p);
    return {sn:snOf(p), name:p.name, details:p.details || '', role:p.role || '', unavail:p.unavail || '', photo:p.photo || '', status:label[s.k], team:s.k === 'sold' ? tname(s.team) : '', price:s.k === 'sold' ? s.price : null}; });
  // players typed in at the auction (not on the list)
  for (const x of S.sold) if (!byId.has(x.pid)) players.push({sn:'', name:x.name, details:'', role:x.role || '', unavail:'', photo:'', status:'Sold', team:tname(x.team), price:x.price});
  for (const x of S.unsold) if (!byId.has(x.pid)) players.push({sn:'', name:x.name, details:'', role:x.role || '', unavail:'', photo:'', status:'Unsold', team:'', price:null});
  const c = S.current; if (c && !byId.has(c.pid)) players.push({sn:'', name:c.name, details:c.details || '', role:c.role || '', unavail:'', photo:'', status:'On the block', team:'', price:null});
  const n = k => players.filter(p => p.status === k).length;
  return {title:S.name || 'Auction', unit:S.unit || '', when:new Date(), order, teams, players, ended,
    counts:{players:players.length, sold:n('Sold'), unsold:n('Unsold'), left:n(label.left) + n('On the block')}};
}
let expBusy = false;
async function runExport(kind) {
  if (!S || expBusy) return;
  expBusy = true; $('expXlsx').disabled = $('expPdf').disabled = true;
  $('expMsg').textContent = kind === 'pdf' ? 'Making the PDF…' : 'Making the Excel file…';
  try {
    const m = await import('./export.js?v=202701021847');
    const model = exportModel();
    const blob = kind === 'pdf' ? await m.buildPdf(model) : m.buildXlsx(model);
    const name = m.fileName(model.title, kind === 'pdf' ? 'pdf' : 'xlsx');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('expMsg').textContent = `Downloaded “${name}”. Share it with the captains (on WhatsApp, for example).`;
  } catch (err) {
    console.error(err);
    $('expMsg').textContent = 'Couldn’t make the file: ' + (err && err.message ? err.message : err) + '. Check the internet connection and try again.';
  }
  expBusy = false; $('expXlsx').disabled = $('expPdf').disabled = false;
}
$('expXlsx').addEventListener('click', () => runExport('xlsx'));
$('expPdf').addEventListener('click', () => runExport('pdf'));

// Another sheet's players go on the end of the list, numbered after the last player (its own S.No is ignored).
async function addPlayersFrom(file) {
  poolMessage(`Reading ${file.name}…`);
  try {
    const list = await readPlayersFile(file);
    if (!list.length) { poolMessage(`No players found in ${file.name}. Put the names in the column headed “Name”, one player per row, starting in row 2.`, 'bad'); return; }
    fixSerials();
    const first = nextSn(), had = new Set((S.pool || []).map(p => norm(p.name)));
    const added = list.map((p, i) => Object.assign({}, p, {id:randToken().slice(0, 10), sn:first + i}));
    const same = added.filter(p => had.has(norm(p.name))).length, withPhoto = added.filter(p => p.photo).length;
    S.pool = (S.pool || []).concat(added);
    commit();
    poolMessage(`Added ${added.length} player${added.length === 1 ? '' : 's'} from ${file.name} as no. ${first}${added.length > 1 ? ` to ${first + added.length - 1}` : ''}${withPhoto ? `, ${withPhoto} with photos` : ''}.${same ? ` ${same} ${same === 1 ? 'has' : 'have'} the same name as a player already on the list: check for doubles, and remove any with Edit.` : ''}`, 'good');
  } catch (err) {
    console.error(err);
    poolMessage(`Couldn’t read ${file.name}. ${err && err.message ? err.message : 'Save it as Excel (.xlsx) or CSV and try again.'}`, 'bad');
  }
}
// Give a player a new number: the players from that number up to their old one move one place along
// (201 → 55: old 55 becomes 56, 56 becomes 57 … 200 becomes 201), or back the other way when moving down.
function moveSn(p, n) {
  fixSerials();
  const max = Math.max(...S.pool.map(snOf)), o = p.sn;
  n = Math.min(Math.max(1, n), max);
  if (n === o) return o;
  for (const q of S.pool) {
    if (q === p) continue;
    if (n < o && q.sn >= n && q.sn < o) q.sn++;
    else if (n > o && q.sn > o && q.sn <= n) q.sn--;
  }
  p.sn = n;
  S.pool.sort((a, b) => a.sn - b.sn);
  const c = S.current, cp = c && c.pid && poolById(c.pid); if (cp) c.sn = cp.sn;
  return n;
}

function poolMessage(text, kind) {
  const m = $('poolMsg'); m.textContent = text; m.className = 'poolmsg ' + (kind || ''); m.classList.toggle('hide', !text);
}
async function importPlayers(file) {
  poolMessage(`Reading ${file.name}…`);
  try {
    const list = await readPlayersFile(file);
    if (!list.length) { poolMessage(`No players found in ${file.name}. Put the names in the column headed “Name”, one player per row, starting in row 2.`, 'bad'); return; }
    // keep the same ids for players already in the list, so their sold / unsold status carries over
    // (players with the same name are matched in the order they appear)
    // players removed from the auction stay out, even though they're still in the sheet: each removed player
    // takes out one row with their name (the one with the nearest number, when several share the name), and the
    // numbers close up after it as they did when the player was removed, so the list has no gaps
    let skipped = 0; const gaps = [];
    const far = (p, r) => Math.abs((p.sn || 0) - (r.sn || 0));
    for (const r of S.removed || []) {
      let i = -1;
      list.forEach((p, j) => { if (norm(p.name) === norm(r.name) && (i < 0 || far(p, r) < far(list[i], r))) i = j; });
      if (i >= 0) { if (list[i].sn) gaps.push(list[i].sn); list.splice(i, 1); skipped++; }
    }
    for (const p of list) if (p.sn) p.sn -= gaps.filter(g => g < p.sn).length;
    // the same player keeps the same id, so sales and unsold stay with them. Matched by name and serial number,
    // then by name alone (players with the same name in order), then by serial number alone (a player renamed
    // here, whose old name is still in the sheet)
    const before = (S.pool || []).slice(), taken = new Set(), ids = list.map(() => null);
    const pass = same => list.forEach((p, i) => {
      if (ids[i]) return;
      const q = before.find(o => !taken.has(o.id) && same(o, p));
      if (q) { taken.add(q.id); ids[i] = q.id; }
    });
    pass((o, p) => norm(o.name) === norm(p.name) && !!p.sn && snOf(o) === p.sn);
    pass((o, p) => norm(o.name) === norm(p.name));
    pass((o, p) => !!p.sn && snOf(o) === p.sn);
    S.pool = list.map((p, i) => Object.assign({id:ids[i] || randToken().slice(0, 10)}, p));
    for (const p of S.pool) copyDetails(p);
    const withPhoto = list.filter(p => p.photo).length;
    commit();
    poolMessage(`Loaded ${list.length} players from ${file.name}${withPhoto ? `, ${withPhoto} with photos` : ''}.${skipped ? ` ${skipped} removed player${skipped === 1 ? ' was' : 's were'} left out (put them back from “Removed from the auction”).` : ''}`, 'good');
  } catch (err) {
    console.error(err);
    poolMessage(`Couldn’t read ${file.name}. ${err && err.message ? err.message : 'Save it as Excel (.xlsx) or CSV and try again.'}`, 'bad');
  }
}

/* ---------- tournament logo ---------- */
// Stored as its own small document, live/<logoId>, so it isn't re-sent with every bid; the captains' pages
// and the live sheet find it through logoId in the live copy of the auction.
let logoData = null, logoSub = null, logoSubId = null, logoMsgText = '', logoMsgBad = false;
function syncLogo() {
  const want = S && S.logoId ? S.logoId : null;
  if (want === logoSubId) return;
  if (logoSub) logoSub();
  logoSub = null; logoSubId = want; logoData = null; showLogo(null);
  if (want) logoSub = onSnapshot(doc(db, 'live', want), snap => {
    logoData = snap.exists() ? snap.data().logo || null : null;
    showLogo(logoData); render(); pushSheet(S);
  }, () => {});
}
function renderLogoCtl() {
  const h = `${logoData ? `<span class="logob"><img src="${esc(logoData)}" alt="Tournament logo"></span>` : '<span class="nologo">No logo</span>'}
    <button type="button" data-logo-act="up">${logoData ? 'Replace logo' : 'Upload logo'}</button>
    ${logoData ? '<button type="button" class="danger" data-logo-act="rm">Remove</button>' : ''}
    <p class="note ${logoMsgBad ? 'err' : ''}">${esc(logoMsgText || 'PNG, JPG, WebP or SVG. A logo with a transparent background looks best.')}</p>`;
  document.querySelectorAll('[data-logoctl]').forEach(el => setHTML(el, h));
}
async function uploadLogo(file) {
  logoMsgText = 'Preparing the logo…'; logoMsgBad = false; renderLogoCtl();
  try {
    const data = await makeLogo(file);
    const id = S.logoId || randToken();
    await setDoc(doc(db, 'live', id), {v:1, owner:ownerUid(), kind:'logo', logo:data, updated:Date.now()});
    logoData = data; showLogo(data);
    if (S.logoId !== id) { S.logoId = id; commit(); }
    logoMsgText = 'Logo saved. It shows on the projector, the captains’ pages and the live sheet.';
  } catch (err) {
    console.error(err); logoMsgBad = true;
    logoMsgText = 'Couldn’t use that logo. ' + (err && err.code === 'permission-denied' ? 'The database refused it: check the Firestore rules.' : (err && err.message) || '');
  }
  render();
}

/* ---------- team logos ---------- */
// One record per auction, live/<tlId> = {logos:{teamId: data URL}}, read by every screen only when it changes
// (bids never resend the pictures). Shown before the team's name on the projector, squads board, captains'
// pages, live sheet and the bid buttons here.
let teamLogos = {}, tlUrls = {}, tlSub = null, tlSubId = null, tlMsg = '', tlFor = null;
function syncTeamLogos() {
  const want = S && S.tlId ? S.tlId : null;
  if (want === tlSubId) return;
  if (tlSub) tlSub();
  tlSub = null; tlSubId = want; teamLogos = {}; tlUrls = {};
  if (want) tlSub = onSnapshot(doc(db, 'live', want), snap => {
    teamLogos = snap.exists() ? snap.data().logos || {} : {};
    tlUrls = teamLogoUrls(teamLogos); render(); pushSheet(S);
  }, () => {});
}
const tlg = (id, cls) => tlogo(tlUrls, id, cls);
async function setTeamLogo(tid, file) {
  tlMsg = file ? 'Preparing the logo…' : ''; render();
  try {
    const next = Object.assign({}, teamLogos);
    if (file) next[tid] = await makeTeamLogo(file); else delete next[tid];
    const id = S.tlId || randToken();
    await setDoc(doc(db, 'live', id), {v:1, owner:ownerUid(), kind:'teamlogos', logos:next, updated:Date.now()});
    teamLogos = next; tlUrls = teamLogoUrls(next);
    if (S.tlId !== id) { S.tlId = id; tlSubId = id; tlSub = onSnapshot(doc(db, 'live', id), snap => { teamLogos = snap.exists() ? snap.data().logos || {} : {}; tlUrls = teamLogoUrls(teamLogos); render(); pushSheet(S); }, () => {}); commit(); }
    pushSheet(S);
    tlMsg = '';
  } catch (err) { console.error(err); tlMsg = 'Couldn’t use that logo. ' + ((err && err.message) || ''); }
  render();
}
// the team rows (colour, logo, name), in setup and on the Teams & rules tab during the auction
function teamRowsHTML(pre) {
  return S.teams.map((t, i) => `<div class="trow"><b>${i + 1}</b><input type="color" id="${pre}c${i}" data-ti="${i}" data-tf="c" value="${esc(t.color)}" aria-label="Team ${i + 1} colour">${teamLogoBtn(t)}<input id="${pre}n${i}" data-ti="${i}" data-tf="n" value="${esc(t.name)}" aria-label="Team ${i + 1} name" maxlength="40"></div>`).join('');
}
const teamLogoBtn = t => `<span class="tlb" data-tlw="${esc(t.id)}">${tlUrls[t.id]
  ? `<button type="button" class="tlpic" data-tlogo="${esc(t.id)}" title="Change ${esc(t.name)}’s logo"><img src="${tlUrls[t.id]}" alt="${esc(t.name)} logo"></button><button type="button" class="tlrm" data-tlogo-rm="${esc(t.id)}" aria-label="Remove ${esc(t.name)}’s logo">×</button>`
  : `<button type="button" class="tladd" data-tlogo="${esc(t.id)}" title="Upload ${esc(t.name)}’s logo">+ Logo</button>`}</span>`;
function renderTeamRows(box, pre) {
  if (box.children.length !== S.teams.length || box._aid !== aid) { box._aid = aid; box.innerHTML = teamRowsHTML(pre); return; }
  S.teams.forEach((t, i) => {
    const n = $(pre + 'n' + i), c = $(pre + 'c' + i);
    if (n && document.activeElement !== n && n.value !== t.name) n.value = t.name;
    if (c && document.activeElement !== c && c.value !== t.color) c.value = t.color;
    const w = box.querySelector(`[data-tlw="${CSS.escape(t.id)}"]`), h = teamLogoBtn(t);
    if (w && w.outerHTML !== h) w.outerHTML = h;
  });
}

/* ---------- squad rules ---------- */
function renderRules() {
  const r = S.rules || {};
  for (const [id, k] of [['rMin', 'minPlayers'], ['rMinPrice', 'minPrice'], ['rMax', 'maxPlayers']]) {
    const e = $(id); if (document.activeElement !== e) e.value = r[k] > 0 ? r[k] : '';
  }
  const parts = [];
  if (r.minPlayers > 0 && r.minPrice > 0) {
    const first = S.purse - (r.minPlayers - 1) * r.minPrice;
    parts.push(`Each team keeps ${money(r.minPrice)} aside for every player it still needs, up to ${r.minPlayers}. With a ${money(S.purse)} purse, the most a team can bid for its first player is ${money(first)}.`);
  } else if (r.minPlayers > 0) parts.push('Add the base price to keep aside per player, or the minimum squad rule has no effect.');
  if (r.maxPlayers > 0) parts.push(`A team that reaches ${r.maxPlayers} players can’t bid any more.`);
  if (r.minPlayers > 0 && r.maxPlayers > 0 && r.maxPlayers < r.minPlayers) parts.push('The maximum is smaller than the minimum: check the numbers.');
  $('rulesNote').textContent = parts.join(' ') || 'No squad rules: every team can bid up to its whole purse.';
}

/* ---------- copies saved before a reset ---------- */
// A reset first saves a copy (an auction document marked backup) in My auctions. Copies are removed after
// 7 days, unless the auction was finished (every player on the list presented, or every team at its minimum).
const BACKUP_DAYS = 7;
function isFinished(st) {
  if (st.phase === 'ended') return true; // ended on the control panel (End auction)
  const pool = st.pool || [];
  if (pool.length) {
    const done = new Set([...(st.sold || []), ...(st.unsold || [])].map(x => x.pid));
    return !st.current && (st.sold || []).length > 0 && pool.every(p => done.has(p.id));
  }
  const r = st.rules || {};
  return r.minPlayers > 0 && (st.teams || []).every(t => (st.sold || []).filter(x => x.team === t.id).length >= r.minPlayers);
}
function saveBackup(st, ofId = aid) {
  if (st.phase === 'setup' && !(st.sold || []).length) return null; // nothing to lose yet
  const now = Date.now(), keep = isFinished(st);
  const data = JSON.parse(JSON.stringify(st)); // keeps liveId and links, so Restore can switch the same links back on
  delete data.id;
  Object.assign(data, {backup:true, backupOf:ofId, backupAt:now, expiresAt:keep ? null : now + BACKUP_DAYS * 86400000, keep, updated:now});
  setDoc(doc(collection(db, 'users', ownerUid(), 'auctions')), data).catch(showErr);
  return {keep};
}
// Put a saved copy back into its auction: same teams, sales, players, settings, and the same captain links.
async function restoreBackup(b) {
  const id = b.backupOf, orig = auctions.find(a => a.id === id && !a.backup);
  const data = JSON.parse(JSON.stringify(b));
  for (const k of ['id', 'backup', 'backupOf', 'backupAt', 'expiresAt', 'keep']) delete data[k];
  if (orig) {
    data.liveId = orig.liveId || data.liveId || null; // the live sheet link people already have
    data.logoId = orig.logoId || data.logoId || null;
    if (orig.sheetKey) { data.sheetKey = orig.sheetKey; data.sheetHash = orig.sheetHash; }
    data.sheetId = orig.sheetId || null; // the sheet link people have now
    data.screenId = orig.screenId || data.screenId || null; // and the projector links
  }
  const open = S && aid === id;
  // who else manages it stays as it is now (an old copy mustn't give back access its owner has since removed)
  data.mgrs = ((open ? S : orig) || {}).mgrs || [];
  if (open) clearTimeout(saveTimer); // a half-typed setup change shouldn't land on top of the restored auction
  data.rev = Math.max(orig ? orig.rev || 0 : 0, open ? S.rev || 0 : 0, data.rev || 0) + 1;
  data.updated = Date.now();
  const links = data.links || {}, keepTok = new Set(allTokens(data));
  // what's in the auction now is saved as a copy too, if it has anything worth keeping
  const now = open ? S : orig;
  if (now) saveBackup(now, id);
  try {
    await setDoc(auctionRef(id), data);
    poolSaved = null; boardSaved = null; liveSaved = null; bidSaved = null; saveLive(data);
    screenSaved = ''; saveScreen(data); // captain pages and the live sheet show the restored auction straight away
    // links made after the reset stop; the captains' original links work again
    if (orig) for (const tok of allTokens(orig)) if (!keepTok.has(tok)) deleteDoc(doc(db, 'capLinks', tok)).catch(() => {});
    if (data.liveId) await Promise.all((data.teams || []).filter(t => links[t.id]).map(t => setDoc(doc(db, 'capLinks', links[t.id]), {liveId:data.liveId, team:t.id, owner:ownerUid()}))
      .concat(data.auctLink ? [setDoc(doc(db, 'capLinks', data.auctLink), {liveId:data.liveId, team:AUCT, owner:ownerUid()})] : []));
    await deleteDoc(auctionRef(b.id));
    go(id);
    tip(`Restored “${data.name}” as it was before the reset.`);
  } catch (err) { showErr(err); }
}
// Right after a reset the setup screen offers the saved copy, so a mistaken reset is one tap (well, two) to undo.
function renderRestoreHint() {
  const copy = S.phase === 'setup' && !S.sold.length && auctions.filter(a => a.backup && a.backupOf === aid).sort((x, y) => (y.backupAt || 0) - (x.backupAt || 0))[0];
  let hidden = false; try { hidden = !!copy && localStorage.getItem('hideRestore') === copy.id; } catch (e) {}
  const on = !!copy && !hidden && !(copy.expiresAt && copy.expiresAt < Date.now() && !copy.keep);
  show('restoreHint', on);
  if (!on) return;
  const armedHere = armedRestore === copy.id;
  setHTML($('restoreHint'), `<div><b>Reset by mistake?</b><p class="note">A copy of this auction as it was (${(copy.sold || []).length} sold, ${(copy.unsold || []).length} unsold) was saved ${esc(when(copy.backupAt))}. Restoring it brings back the teams, sales, players and captain links.</p></div>
    <div class="acts"><button type="button" class="pri${armedHere ? ' arm' : ''}" data-restore="${esc(copy.id)}">${armedHere ? 'Tap again to restore' : 'Restore the saved copy'}</button><button type="button" data-hide="${esc(copy.id)}">Hide</button></div>`);
}
// remove copies whose 7 days are up (checked whenever the list loads)
function tidyBackups() {
  const now = Date.now();
  for (const a of auctions) if (a.backup && !a.keep && a.expiresAt && a.expiresAt < now) dropAuction(a);
}
// Delete an auction or saved copy. Saved copies share their auction's logo and links, so those go only
// when nothing else uses them.
const dropping = new Set();
function dropAuction(a) {
  if (dropping.has(a.id)) return Promise.resolve();
  dropping.add(a.id);
  const others = auctions.filter(x => x.id !== a.id && !dropping.has(x.id));
  const gone = deleteDoc(auctionRef(a.id)); // first, so the list never offers it again while the rest is tidied
  if (!a.backup) revokeLinks(a);
  else {
    const used = new Set(others.flatMap(allTokens));
    for (const tok of allTokens(a)) if (!used.has(tok)) deleteDoc(doc(db, 'capLinks', tok)).catch(() => {});
  }
  if (a.logoId && !others.some(x => x.logoId === a.logoId)) deleteDoc(doc(db, 'live', a.logoId)).catch(() => {});
  return gone;
}

/* ---------- adding to purses ---------- */
let pfOpen = false;
// Purse per team, changeable during the auction: every team's purse starts from it, so spending and the
// Add to purse changes still count. Logged with the purse changes (amt 0, so nothing else adds it twice).
let pbOpen = false, pbPending = null;
function renderPurseBase() {
  $('pbNow').textContent = money(S.purse);
  show('pbEdit', !pbOpen && pbPending === null); show('pbForm', pbOpen && pbPending === null); show('pbConf', pbPending !== null);
  if (pbPending === null) return setHTML($('pbConf'), '');
  const v = pbPending, d = v - S.purse;
  setHTML($('pbConf'), `<h3 id="pbConfH">Change every team’s purse from ${esc(money(S.purse))} to ${esc(money(v))}?</h3>
    <p class="note" style="margin:0 0 6px">Purse left ${d > 0 ? 'goes up' : 'goes down'} by ${esc(money(Math.abs(d)))} for every team:</p>
    <ul>${S.teams.map(t => `<li><span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)}: ${esc(money(left(t.id)))} → <b>${esc(money(left(t.id) + d))}</b></li>`).join('')}</ul>
    <p class="note" style="margin:0 0 10px">The projector, captains’ pages and the live sheet show it straight away.</p>
    <div class="dec"><button type="button" class="go" data-pb="yes">Yes, change it</button><button type="button" data-pb="no">Cancel</button></div>`);
}
function pbError(text) { $('pbErr').textContent = text; show('pbErr', !!text); }
// Who couldn't pay if every purse started from v: a purse left below 0, or below the bid they're leading now.
function purseShort(v, adds = S.purseAdds) {
  const c = S.current;
  return S.teams.filter(t => {
    const l = v + added(t.id, adds) - spent(t.id);
    return l < 0 || (c && c.lead === t.id && l < c.bid);
  });
}
function askPurseBase(e) {
  e.preventDefault();
  const v = Math.round(Number($('pbAmt').value));
  if (!Number.isFinite(v) || v < 1) return pbError('Type the new purse per team, like 12000.');
  if (v === S.purse) return pbError(`It’s already ${money(v)}.`);
  const short = purseShort(v);
  const why = t => { const sp = spent(t.id), lead = S.current && S.current.lead === t.id;
    return `${t.name} ${sp ? `has already spent ${money(sp)}` : ''}${sp && lead ? ' and ' : ''}${lead ? `is leading the bidding at ${money(S.current.bid)}` : ''}`; };
  if (short.length) return pbError(`Too low: ${short.map(why).join('; ')}.`);
  pbError(''); pbPending = v; render();
  const y = $('pbConf').querySelector('[data-pb=yes]'); if (y) y.focus();
}
function renderPurseAdds() {
  renderPurseBase();
  show('purseForm', pfOpen); show('addPurseBtn', !pfOpen);
  if (pfOpen) {
    const box = $('pfTeams'), h = S.teams.map(t => `<label class="opt"><input type="checkbox" value="${esc(t.id)}"><span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)}</label>`).join('');
    if (box._h !== h) { box.innerHTML = h; box._h = h; }
    show('pfTeams', document.querySelector('input[name=pfWho]:checked').value === 'some');
  }
  const adds = (S.purseAdds || []).slice().reverse();
  setHTML($('purseLog'), adds.length ? '<b>Purse changes</b>' + adds.map((x, i) => {
    if (x.kind === 'base') return `<div class="pl"><span>Purse per team ${esc(money(x.from))} → ${esc(money(x.to))} <small>${new Date(x.t).toLocaleTimeString('en-IN', {hour:'numeric', minute:'2-digit'})}</small></span><button type="button" data-undo="${esc(x.id)}">Undo</button></div>`;
    const who = x.all ? 'all teams' : x.teams.map(id => team(id)?.name || '?').join(', ');
    return `<div class="pl"><span>${x.amt > 0 ? '+' : '−'}${esc(money(Math.abs(x.amt)))} to ${esc(who)} <small>${new Date(x.t).toLocaleTimeString('en-IN', {hour:'numeric', minute:'2-digit'})}</small></span><button type="button" data-undo="${esc(x.id)}">Undo</button></div>`;
  }).join('') : '');
}
function pfError(text) { $('pfErr').textContent = text; show('pfErr', !!text); }
function addToPurse(e) {
  e.preventDefault();
  const amt = Math.round(Number($('pfAmt').value));
  if (!Number.isFinite(amt) || amt === 0) return pfError('Type an amount, like 500 (or −500 to take some away).');
  const all = document.querySelector('input[name=pfWho]:checked').value === 'all';
  const teams = all ? [] : [...$('pfTeams').querySelectorAll('input:checked')].map(i => i.value);
  if (!all && !teams.length) return pfError('Tick at least one team.');
  const entry = {id:randToken().slice(0, 8), all, teams, amt, t:Date.now()};
  const adds = (S.purseAdds || []).concat([entry]);
  const short = S.teams.filter(t => S.purse + added(t.id, adds) - spent(t.id) < 0);
  if (short.length) return pfError(`That would leave ${short.map(t => t.name).join(', ')} with less than 0 in the purse.`);
  S.purseAdds = adds;
  pfOpen = false; $('pfAmt').value = ''; pfError('');
  commit();
  tip(`${amt > 0 ? 'Added' : 'Took away'} ${money(Math.abs(amt))} ${amt > 0 ? 'to' : 'from'} ${all ? 'every team’s' : teams.map(id => team(id).name + '’s').join(', ')} purse.`);
}

// The SOLD stamp shows for a few seconds from when this screen first sees it,
// so it works even if the projector computer's clock is a little off.
let flashKey = null, flashAt = 0;
function flashOn(f) {
  if (!f) return false;
  if (f.t !== flashKey) { flashKey = f.t; flashAt = Math.abs(Date.now() - f.t) < 30000 ? Date.now() : 0; }
  return flashAt && Date.now() - flashAt < FLASH_MS;
}

// Auto: squads board between players, bidding view while a player is on the block.
const PV_NOTES = {
  auto: 'Auto: the squads board shows between players, and the bidding view shows while a player is on the block.',
  squads: 'The projector keeps showing the squads board, even during bidding.',
  live: 'The projector keeps showing the bidding view, even between players.'
};
// A public screen link always shows its own view; the projector window follows "Projector shows".
const projView = () => PUB ? PUB.view : S.pview || 'auto';
const projLive = () => S.phase === 'auction' && (projView() === 'live' || (projView() === 'auto' && !!S.current));

function squadsHTML(teams, roles) {
  const lastT = S.sold.length ? S.sold[S.sold.length - 1].t : null;
  // each card tinted with its team's colour, as strongly as the Projector tab says (0 = plain cards)
  const pct = cleanTint(S.sqTint ?? DEFAULT_TINT), th = themeFor(S.theme, S.themeCustom);
  const base = th.light ? '#ffffff' : mix(th.field, '#ffffff', .07);
  const tint = t => { if (!pct) return ''; const {bg, ink} = tintOn(base, t.color, pct); return `;--sqbg:${bg};--sqink:${ink};--sqline:${ink === '#fff' ? 'rgba(255,255,255,.22)' : 'rgba(20,23,31,.16)'}`; };
  return `<div class="sq${roles ? '' : ' norole'}" id="sq">${teams.map((t, i) => {
    const mine = squadSort(S.sold.filter(x => x.team === t.id), S.squadOrder);
    const rows = mine.length ? mine.map(x => `<li class="${x.t === lastT ? 'new' : ''}"><span>${esc(x.name)}${x.role ? `<em>${esc(ROLE_SHORT[x.role] || x.role)}</em>` : ''}</span><b>${esc(fmt(x.price))}</b></li>`).join('')
      : '<li class="sqe">No players yet</li>';
    return `<div class="sqt${pct ? ' tint' : ''}" style="--c:${esc(t.color)};--i:${i}${tint(t)}"><div class="sqn">${tlg(t.id)}${esc(t.name)}</div><div class="sqm">${mine.length} player${mine.length === 1 ? '' : 's'} · <b>${esc(money(left(t.id)))}</b> left</div><ol class="sql">${rows}</ol></div>`;
  }).join('')}</div>`;
}

// Work out how many pages the squads board needs, and the grid and text size for them.
// Up to PAGE_TEAMS teams share one screen; beyond that (or if the text would get too
// small to read from the back of the room) the teams are split evenly across pages.
function squadPlan() {
  const st = $('stage'), n = S.teams.length;
  const W = st.clientWidth * 0.976, H = st.clientHeight - innerHeight * 0.032, gap = innerWidth * 0.008;
  const count = id => S.sold.filter(x => x.team === id).length;
  const maxP = Math.max(8, ...S.teams.map(t => count(t.id)));
  // widest player row, in em: name + role tag + gap + price, measured in the board's own font
  const rowEm = roles => Math.max(7, ...S.sold.map(x => 1.08 * textEm(x.name, 600) +
    (roles && x.role ? 0.27 + 0.78 * textEm(ROLE_SHORT[x.role] || x.role, 600) : 0) + 0.6 + textEm(fmt(x.price), 700)));
  const eN = rowEm(false), eR = rowEm(true);
  // widest card header, in em: team name (a long one may shrink to the size of the player names, see fitSquads),
  // then the "N players · X left" line
  const headEm = Math.max(
    ...S.teams.map(t => 1.45 * SQN_MIN * (textEm(t.name, 800) + (tlUrls[t.id] ? 1.5 : 0))),
    ...S.teams.map(t => 0.85 * textEm(`${count(t.id)} players · ${money(left(t.id))} left`, 500, 'Barlow')),
    0.85 * textEm('No players yet', 400, 'Barlow'));
  const cap = Math.min(34, innerHeight / 30);
  // up to PAGE_TEAMS teams share one screen, unless the text would go below the smallest size fitSquads allows
  const readable = Math.max(10.5, n > PAGE_TEAMS ? innerHeight / 72 : 0);
  let plan = null;
  for (let pages = Math.ceil(n / PAGE_TEAMS); pages <= 4; pages++) {
    const per = Math.ceil(n / pages), groups = [];
    for (let i = 0; i < n; i += per) groups.push(S.teams.slice(i, i + per));
    let best = null;
    for (let r = 1; r <= 4; r++) {
      const cols = Math.ceil(per / r); if (r > 1 && Math.ceil(per / (r - 1)) === cols) continue;
      const colW = (W - gap * (cols - 1)) / cols, cardH = (H - gap * (r - 1)) / r;
      // each squad is one list going down its card (never split into side-by-side columns), so as squads grow the
      // board moves to fewer rows of taller cards, at the point where that gives bigger text on this screen
      const hFs = cardH / (4.9 + maxP * 1.4);
      for (const roles of [true, false]) {
        const fs = Math.min(hFs, (colW - 3) / (1.5 + (roles ? eR : eN)), (colW - 3) / (1.6 + headEm), cap);
        const score = roles ? fs * 1.12 : fs; // keep BAT/BOWL tags unless they cost real size
        if (!best || score > best.score) best = {r, cols, fs, roles, score};
      }
    }
    plan = Object.assign(best, {groups, cap});
    if (best.fs >= readable || per <= 2 || pages >= Math.ceil(n / PAGE_TEAMS) + 2) break;
  }
  return plan;
}

// Recent bids for the player on the block (newest first, up to 10). The list is updated in place, so a new bid
// slides in at the top and the older ones move down and fade.
// The last 10 bids for a player, newest first.
function recentBids(c) {
  const all = (c.hist || []).filter(h => h.lead).map(h => ({lead:h.lead, bid:h.bid}));
  if (c.lead) all.push({lead:c.lead, bid:c.bid});
  return all.reverse().slice(0, 10);
}
// What the projector keeps showing for a few seconds after SOLD or Unsold: the same player card, with the result.
function resultCard(c) {
  return {sn:c.sn || null, lot:S.sold.length + S.unsold.length + 1, name:c.name, role:c.role || '', details:c.details || '', unavail:c.unavail || '', photo:c.photo || '', base:c.base, bids:recentBids(c)};
}
// Team-coloured name plates: a deep shade of the team colour with white text on dark themes,
// a light tint with dark text of the same colour on light themes. Text contrast is checked either way.
const plateCache = new Map();
function plateVars(hex) {
  const light = document.documentElement.classList.contains('plight'), key = hex + '|' + light;
  let v = plateCache.get(key);
  if (v) return v;
  const c = /^#[0-9a-f]{6}$/i.test(hex || '') ? [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16)) : [128, 128, 128];
  const mix = (a, b, k) => a.map((x, i) => Math.round(x * k + b[i] * (1 - k)));
  const lum = a => { const f = x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }; return .2126 * f(a[0]) + .7152 * f(a[1]) + .0722 * f(a[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const css = a => `rgb(${a.join(',')})`;
  if (light) {
    const bg = mix(c, [255, 255, 255], .2);
    let k = .6, ink = mix(c, [0, 0, 0], k);
    while (ratio(ink, bg) < 7 && k > 0) { k -= .05; ink = mix(c, [0, 0, 0], Math.max(0, k)); }
    v = `--pl:${css(bg)};--pli:${css(ink)};--plb:${css(mix(c, [255, 255, 255], .55))}`;
  } else {
    const deep = [10, 13, 20];
    let k = .8, bg = mix(c, deep, k);
    while (ratio([255, 255, 255], bg) < 5 && k > .2) { k -= .05; bg = mix(c, deep, k); }
    v = `--pl:${css(bg)};--pli:#fff;--plb:${css(c)}`;
  }
  plateCache.set(key, v);
  return v;
}
function renderRecent(list) {
  const box = $('pRecent'); if (!box || !list) return;
  const want = list.map(b => Object.assign({key:`${b.bid}:${b.lead}`}, b));
  box.classList.toggle('hide', !want.length);
  const ol = box.querySelector('ol'), keep = new Set(want.map(w => w.key));
  const rebuild = !ol.children.length && want.length > 1; // a fresh screen shows the list as it is, without sliding each in
  [...ol.children].forEach(li => { if (!keep.has(li.dataset.k)) li.remove(); });
  want.forEach((w, i) => {
    const t = team(w.lead);
    let li = [...ol.children].find(x => x.dataset.k === w.key);
    if (!li) {
      li = document.createElement('li'); li.dataset.k = w.key;
      if (!rebuild) { li.className = 'in'; li.addEventListener('animationend', () => li.classList.remove('in'), {once:true}); }
    }
    // redone when it changes (a team's logo or name can arrive or change after the plate is shown)
    const inner = `<span>${t ? tlg(t.id) : ''}${esc(t ? t.name : '?')}</span><b>${esc(money(w.bid))}</b>`;
    if (li._h !== inner) { li.innerHTML = inner; li._h = inner; }
    if (ol.children[i] !== li) ol.insertBefore(li, ol.children[i] || null);
    const style = plateVars(t ? t.color : '#888888') + ';--age:' + i; // redone each time, so a theme change recolours
    if (li.getAttribute('style') !== style) li.setAttribute('style', style);
  });
}

// The player's name on the projector: as big as fits its column, breaking only between words.
function fitName() {
  const nm = $('stage').querySelector('.nm'); if (!nm) return;
  const pm = phoneMode(), key = nm.textContent + '|' + nm.clientWidth + '|' + innerHeight + '|' + pm;
  if (nm._fit === key) return;
  nm._fit = key;
  const widest = Math.max(1, ...nm.textContent.split(/\s+/).map(w => textEm(w, 800)));
  // phones: upright, up to 46px; sideways, kept short enough that the card fits the low screen
  const cap = pm === 'port' ? Math.min(46, innerWidth * 0.11) : pm === 'land' ? Math.min(innerWidth * 0.066, innerHeight * 0.12) : innerWidth * (nm.closest('.withph') ? 0.066 : 0.076);
  const fs = Math.max(pm ? 24 : 28, Math.min(160, cap, (nm.clientWidth - 4) / (widest * 1.03)));
  nm.style.fontSize = `calc(${fs.toFixed(1)}px * var(--f,1))`; // --f: shrunk further by fitStage if the card is too tall
}

// Width of a piece of text in em, in the board's condensed font (measured once, then cached).
const emCache = new Map();
let measureCtx = null;
function textEm(text, weight, family = 'Barlow Condensed') {
  const key = family + '|' + weight + '|' + text;
  let w = emCache.get(key);
  if (w === undefined) {
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    measureCtx.font = `${weight} 100px "${family}", "Arial Narrow", sans-serif`;
    w = measureCtx.measureText(String(text)).width / 100;
    emCache.set(key, w);
  }
  return w;
}

let shownPage = 0, turning = false, turnNext = false, lastKind = '', wasFlashing = false, lastPageMs = 0;

// Which page to show: rotate every PAGE_MS, but after a sale show the buying team's page first.
let rotBase = -1, rotStart = Date.now(), pinUntil = 0, pinnedSale = null;
function squadPage(groups) {
  const pages = groups.length, now = Date.now(), f = S.flash, PAGE_MS = pageMs();
  if (PAGE_MS !== lastPageMs) { // timer changed: carry on from the page on screen
    if (lastPageMs) { rotBase = shownPage; rotStart = now + PAGE_MS; pinUntil = 0; } // full time on the current page, then move on
    lastPageMs = PAGE_MS;
  }
  if (pages < 2) return 0;
  if (f && f.k === 'sold' && f.t !== pinnedSale && flashAt) {
    pinnedSale = f.t;
    const gi = groups.findIndex(g => g.some(t => t.id === f.team));
    if (gi >= 0) { rotBase = gi; pinUntil = flashAt + FLASH_MS + PAGE_MS; rotStart = pinUntil; }
  }
  if (now < pinUntil) return rotBase % pages;
  return (rotBase + 1 + Math.floor((now - rotStart) / PAGE_MS)) % pages;
}
// Final check on screen: shrink a little if any squad or name still doesn't fit.
function fitSquads(plan) {
  const sq = $('sq'); if (!sq) return;
  const key = [plan.r, plan.cols, plan.fs.toFixed(2), innerWidth, innerHeight].join('|');
  if (sq._fit === key) return; // same board on the same screen: already fitted
  sq._fit = key;
  sq.style.setProperty('--rows', plan.r); sq.style.setProperty('--cols', plan.cols);
  // everything that must show in full: player names, team names, the count line, "No players yet"
  const spans = [...sq.querySelectorAll('.sql li span, .sqn, .sqm, .sqe')], names = [...sq.querySelectorAll('.sqn')];
  const fits = fs => {
    sq.style.setProperty('--fs', fs.toFixed(1) + 'px');
    // a team name too long for its card shrinks on its own (--ns, down to the size of the player names) before the
    // whole board does
    names.forEach(e => e.style.removeProperty('--ns'));
    names.map(e => [e, e.clientWidth, e.scrollWidth]).forEach(([e, cw, sw]) => { if (sw > cw + 1) e.style.setProperty('--ns', Math.max(SQN_MIN, (cw - 1) / sw).toFixed(3)); });
    // (text even a fraction of a pixel too wide gets "…", so no slack on the widths)
    return ![...sq.children].some(c => c.scrollHeight > c.clientHeight + 1) && !spans.some(e => e.scrollWidth > e.clientWidth);
  };
  // the plan is an estimate: find the largest size that really fits (10px floor, 34px cap)
  let lo = 10, hi = plan.cap, fs = Math.min(plan.cap, Math.max(10, plan.fs));
  if (fits(fs)) lo = fs; else hi = fs;
  for (let i = 0; i < 9 && hi - lo > 0.3; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  sq.style.setProperty('--fs', lo.toFixed(1) + 'px');
}

// A phone held upright ('port') or sideways ('land') gets its own layout; a laptop or projector gets ''.
const phoneMode = () => innerWidth <= 820 && innerHeight > innerWidth ? 'port' : innerHeight <= 520 && innerWidth > innerHeight ? 'land' : '';
function renderProj() {
  const pm = phoneMode();
  $('proj').classList.toggle('port', pm === 'port'); $('proj').classList.toggle('land', pm === 'land');
  if (S.phase === 'ended') { // End auction switches the projector off: a message, nothing of the auction
    $('pTitle').textContent = S.name || 'BidStumps';
    $('pTeams').classList.add('hide'); setHTML($('pTeams'), '');
    setHTML($('pStat'), '');
    turning = false; lastKind = 'ended'; wasFlashing = false;
    setHTML($('stage'), `<div class="idle">${logoData ? `<span class="logob"><img src="${esc(logoData)}" alt=""></span>` : ''}<div class="big">This auction has ended</div><p>Thank you for watching. This projector screen is no longer live.</p></div>`);
    fitStage(pm);
    return;
  }
  // the public Squads link shows only the squads board: no SOLD card or stamp (it still jumps to the buying team)
  const sqOnly = !!PUB && PUB.view === 'squads';
  const n = S.teams.length, flashing = flashOn(S.flash) && !sqOnly, c = S.current, f = S.flash;
  // after SOLD or Unsold the player's card stays up for a few seconds with the result on it
  const res = flashing && !c && f && f.p && S.phase === 'auction' ? f : null;
  const live = projLive() || !!res;
  $('pTeams').style.setProperty('--cols', Math.ceil(n / Math.ceil(n / 8)));
  $('pTeams').classList.toggle('hide', !live);
  $('pTitle').textContent = S.name || 'BidStumps';

  let h, plan = null, pageNote = '', pages = 1, bidHTML = '';
  if (!live && pm === 'port') {
    // phone upright: every team in one list to scroll, no pages
    turning = false; shownPage = 0;
    h = squadsHTML(S.teams, true).replace('class="sq', 'class="sq flow');
  } else if (!live) {
    plan = squadPlan();
    const g = plan.groups; pages = g.length;
    if (shownPage >= pages) shownPage = 0;
    const want = squadPage(g);
    if (want !== shownPage && !turning) {
      const sq = $('sq');
      if (lastKind === 'squads' && sq && !flashing) {
        // slide the current page out, then bring the next one in
        turning = true; sq.classList.remove('turn'); sq.classList.add('out');
        setTimeout(() => { turning = false; shownPage = want; turnNext = true; renderProj(); }, 480);
      } else { shownPage = want; turnNext = true; }
    }
    const pg = shownPage;
    h = squadsHTML(g[pg], plan.roles);
    if (pages > 1) {
      const first = S.teams.indexOf(g[pg][0]) + 1;
      pageNote = `<span class="pg">Teams ${first}–${first + g[pg].length - 1} of ${n}</span><span class="dots">${g.map((x, i) => `<i class="${i === pg ? 'on' : ''}"></i>`).join('')}</span>`;
    }
  } else if (c || res) {
    // the card is built the same way for bidding and for the result, so going from one to the other
    // only changes the box on the right (no flicker, the photo stays put)
    const p = c || res.p, lt = c && c.lead && team(c.lead);
    const pic = p.photo ? `<div class="pphoto" data-i="${esc(initials(p.name))}">${photoTag(p.photo, 'ph', p.name, 1000)}</div>` : '';
    const rb = S.showBids !== false;
    h = `<div class="pc${pic ? ' withph' : ''}${rb ? ' withrb' : ''}">${pic}<div>
        <div class="lot">${p.sn ? `Player no. ${p.sn}` : `Player #${c ? S.sold.length + S.unsold.length + 1 : p.lot}`}</div>
        <div class="nm">${esc(p.name)}</div>
        ${p.details ? `<div class="pdet">${esc(p.details)}</div>` : ''}
        ${p.role ? `<div class="role">${esc(p.role)}</div>` : ''}
        ${p.unavail ? `<div class="pun">${esc(unavailText(p.unavail))}</div>` : ''}
        <div class="base" style="margin-top:calc(1.5vh * var(--f,1))">Base price ${esc(money(p.base))}</div>
      </div>
      <div class="rcol"><div class="bidbox" id="pBid"></div>${rb ? '<div class="rb hide" id="pRecent"><ol></ol></div>' : ''}</div></div>`;
    const ft = res && res.k === 'sold' && team(res.team);
    bidHTML = res ? (ft
        ? `<div class="res"><div class="stamp">SOLD</div><div class="lab">to</div><div class="plate" style="${plateVars(ft.color)}">${tlg(ft.id)}${esc(ft.name)}</div><div class="amt">${bigAmount(res.price, S.unit)}</div></div>`
        : `<div class="res"><div class="stamp uns">UNSOLD</div><div class="lab">No bids this time</div></div>`)
      : `<div class="lab">${lt ? 'Current bid' : 'Opening at'}</div>
        <div class="amt">${bigAmount(lt ? c.bid : c.base, S.unit)}</div>
        ${lt ? `<div class="who" style="--c:${esc(lt.color)}">${tlg(lt.id)}${esc(lt.name)}</div>` : `<div class="who wait">Waiting for the first bid</div>`}`;
  } else {
    const last = S.sold[S.sold.length - 1], lt = last && team(last.team);
    h = `<div class="idle">${logoData ? `<span class="logob"><img src="${esc(logoData)}" alt=""></span>` : ''}<div class="big">Next player coming up</div>${lt ? `<p>Last sold: ${esc(last.name)} to ${esc(lt.name)} for ${esc(money(last.price))}</p>` : ''}</div>`;
  }
  setHTML($('pStat'), pageNote + (S.phase === 'auction' ? '' : '<span>Starting soon</span>'));
  if (flashing && !res) { // an older SOLD/Unsold without the player's card: the full-screen stamp
    const ft = f.team && team(f.team);
    h += f.k === 'sold' && ft
      ? `<div class="flash"><div class="stamp">SOLD</div><div class="fl1">${esc(f.name)}</div><div class="fl2">to <b style="--c:${esc(ft.color)}">${tlg(ft.id)}${esc(ft.name)}</b> for ${esc(money(f.price))}</div></div>`
      : `<div class="flash"><div class="stamp uns">UNSOLD</div><div class="fl1">${esc(f.name)}</div></div>`;
  }
  if (turning && !live) return; // keep the outgoing page on screen until its slide-out ends
  setHTML($('stage'), h);
  const pb = $('pBid'); if (pb) setHTML(pb, bidHTML);
  const pc = $('stage').querySelector('.pc');
  if (pc) {
    const ft = res && res.k === 'sold' && team(res.team);
    pc.classList.toggle('done', !!res); pc.classList.toggle('sold', !!ft); pc.classList.toggle('uns', !!res && !ft);
    if (ft) pc.style.setProperty('--c', ft.color);
  }
  renderRecent(res ? res.p.bids || [] : c ? recentBids(c) : null);
  fitName();
  if (plan) {
    fitSquads(plan);
    if (turnNext || lastKind !== 'squads' || (wasFlashing && !flashing)) {
      turnNext = false;
      const sq = $('sq'); sq.classList.remove('turn'); void sq.offsetWidth; sq.classList.add('turn');
    }
  }
  lastKind = live ? 'live' : 'squads'; wasFlashing = flashing;

  setHTML($('pTeams'), S.teams.map(t => {
    const isLead = (c ? c.lead : res && res.k === 'sold' ? res.team : null) === t.id, cnt = S.sold.filter(x => x.team === t.id).length;
    const stopped = S.stopped && S.stopped[t.id], L = limits(t.id), full = L.full;
    const extra = stopped ? 'Stopped' : full ? 'Squad full' : rulesOn(S.rules) && S.rules.minPlayers > 0 && S.rules.minPrice > 0 ? `max bid ${money(Math.max(0, L.maxBid))}` : '';
    return `<div class="pt${isLead ? ' lead' : ''}${stopped || full ? ' stopped' : ''}" style="--c:${esc(t.color)}"><div class="tn">${tlg(t.id)}${esc(t.name)}</div><div class="tp">${bigAmount(left(t.id), S.unit)}</div><div class="tc">${cnt} player${cnt === 1 ? '' : 's'}${extra ? ` · ${esc(extra)}` : ''}</div></div>`;
  }).join(''));
  fitTeamText();
  fitStage(pm);
}

// Laptops, TVs and projectors: the stage (between the title bar and the team boxes) has a fixed height, set by the
// screen and the number of team rows. Each part of it (the player's details, the bid box with the last bids, "Next
// player", the full-screen SOLD) keeps its full size if it fits and is otherwise shrunk, on its own, just enough to
// fit (--f, down to 40%), so nothing runs onto the team boxes or the title bar. The photo is capped at the stage's
// height (--sh). The last bids list keeps room for the newest 3 bids, unless that would take the bid box below 60%.
// Phones have their own layouts and are left alone.
let stageFitKey = '';
function fitStage(pm) {
  const st = $('stage'), blocks = [...st.querySelectorAll('.pc > div:not(.pphoto), .idle, .flash')];
  if (pm) { // phones: no fitting (and undo it, after a turn from a laptop-sized window)
    if (st.style.getPropertyValue('--sh')) { st.style.removeProperty('--sh'); blocks.forEach(b => b.style.removeProperty('--f')); }
    stageFitKey = ''; return;
  }
  const cs = getComputedStyle(st), padT = parseFloat(cs.paddingTop), room = st.clientHeight - padT - parseFloat(cs.paddingBottom);
  const rb = st.querySelector('.rb:not(.hide)'), nb = rb ? Math.min(3, rb.querySelectorAll('li').length) : 0;
  const pb = $('pBid'), key = [st._h, pb && pb._h, nb, st.clientWidth, st.clientHeight].join('|');
  if (key === stageFitKey) return;
  stageFitKey = key;
  st.style.setProperty('--sh', Math.max(0, room).toFixed(0) + 'px');
  // where a box sits inside the stage, from the layout (not the screen), so a "pop" animation doesn't throw it off
  const inside = (e, top, bottom) => e.offsetTop >= top - 1 && e.offsetTop + e.offsetHeight <= bottom + 1;
  // the largest --f from 40% to 100% at which fits() holds (40% if none)
  const largest = (b, fits) => {
    b.style.setProperty('--f', 1);
    if (fits()) return 1;
    let lo = .4, hi = 1;
    for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; b.style.setProperty('--f', mid.toFixed(3)); if (fits()) lo = mid; else hi = mid; }
    return lo;
  };
  for (const b of blocks) {
    let f;
    if (b.classList.contains('rcol')) {
      const box = b.querySelector('.bidbox'), boxFits = () => !!box && inside(box, padT, padT + room);
      f = largest(b, boxFits);
      if (nb) {
        // the last bids list gets what's left under the bid box: enough for the newest 3 bids, unless that would
        // take the bid box below 60% (a cramped screen: the bid itself matters more, and fewer bids show)
        const lis = [...rb.querySelectorAll('li')].slice(0, nb), gap = parseFloat(getComputedStyle(rb.firstElementChild).rowGap) || 0;
        const listFits = () => boxFits() && rb.clientHeight >= lis.reduce((h, li) => { const c = getComputedStyle(li); return h + parseFloat(c.fontSize) * 1.71 + 2 * parseFloat(c.borderTopWidth); }, 0) + gap * (nb - 1) - 1;
        const f3 = largest(b, listFits);
        f = f3 >= Math.min(f, .6) ? f3 : Math.min(f, .6);
      }
    } else if (b.classList.contains('flash')) f = largest(b, () => [...b.children].every(e => inside(e, 0, b.clientHeight)));
    else f = largest(b, () => inside(b, padT, padT + room));
    b.style.setProperty('--f', f === 1 ? 1 : f.toFixed(3));
  }
}
// The team boxes have a fixed height: use the chosen text size, or the largest size below it that fits in every box.
let teamFitKey = '';
function fitTeamText() {
  const wrap = $('pTeams');
  if (wrap.classList.contains('hide') || !wrap.children.length) return;
  const want = teamScale(), key = [wrap._h, want, innerWidth, innerHeight, emCache.size].join('|');
  if (key === teamFitKey) return;
  teamFitKey = key;
  const over = () => [...wrap.children].some(pt => {
    const cs = getComputedStyle(pt), room = pt.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const kids = [...pt.children];
    return kids.reduce((h, x) => h + x.offsetHeight, 0) > room + .5 || kids.some(x => !x.classList.contains('tn') && x.scrollWidth > x.clientWidth + 1);
  });
  let s = want;
  wrap.style.setProperty('--ts', s);
  while (s > .4 && over()) { s = Math.round((s - .05) * 100) / 100; wrap.style.setProperty('--ts', s); }
}

/* ---------- old local auction (from the first version) ---------- */
function readOld() {
  try {
    const s = JSON.parse(localStorage.getItem(OLD_KEY));
    if (s && s.v === 1 && Array.isArray(s.teams) && (s.phase === 'auction' || s.sold.length)) return s;
  } catch (e) {}
  return null;
}

/* ---------- events ---------- */
// Sign in (a new email gets an account): type the email, we email a 6-digit code, type it in. Or Google.
// A new code can be asked for 3 minutes after the last one (the server enforces this too).
// "Create free account" on the home page opens here as app.html#signup: same screen.
if (location.hash === '#signup') history.replaceState(null, '', location.pathname + location.search);
let codeEmailAddr = '', codeWaitUntil = 0, codeTimer = null;
function authMsg(text, bad) {
  const m = $('authMsg'); m.textContent = text; m.classList.toggle('hide', !text); m.classList.toggle('bad', !!bad);
}
function codeStep(email, waitSec) {
  codeEmailAddr = email;
  codeWaitUntil = Date.now() + (waitSec || 0) * 1000;
  $('sentTo').innerHTML = `We emailed a sign-in code to <b>${esc(email)}</b>. It works for 10 minutes; check spam if you don’t see it.`;
  show('emailForm', false); show('codeForm', true);
  $('aCode').value = '';
  setTimeout(() => $('aCode').focus(), 50);
  tickResend();
}
function tickResend() {
  clearInterval(codeTimer);
  const b = $('resendBtn');
  const step = () => {
    const left = (codeWaitUntil - Date.now()) / 1000;
    if (left > 0) { b.disabled = true; b.textContent = `Send a new code in ${mmss(left)}`; }
    else { b.disabled = false; b.textContent = 'Send a new code'; clearInterval(codeTimer); }
  };
  step();
  codeTimer = setInterval(step, 1000);
}
function emailStep() {
  clearInterval(codeTimer);
  show('codeForm', false); show('emailForm', true);
  authMsg('');
  setTimeout(() => $('aEmail').focus(), 50);
}
async function askCode(email, btn) {
  authMsg(''); btn.disabled = true;
  try {
    const r = await sendSignInCode(email);
    codeStep(email, r.wait || 180);
    if (r.devCode) authMsg('Test mode: your code is ' + r.devCode); // local testing only, never on the live site
  } catch (err) {
    // a code was already sent a moment ago: go to the code box, with the countdown
    if (err.code === 'auth/code-wait') { codeStep(email, err.wait || 0); authMsg(authErr(err)); }
    else authMsg(authErr(err), true);
  } finally { btn.disabled = false; }
}
$('emailForm').addEventListener('submit', e => {
  e.preventDefault();
  const email = $('aEmail').value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authMsg('Type your email address, like name@gmail.com.', true); $('aEmail').focus(); return; }
  askCode(email, $('sendBtn'));
});
$('resendBtn').addEventListener('click', () => { if (codeEmailAddr) askCode(codeEmailAddr, $('resendBtn')); });
$('otherEmail').addEventListener('click', emailStep);
let verifying = false;
async function verifyNow() {
  const code = $('aCode').value.replace(/\D/g, '');
  if (code.length !== 6) { authMsg('Type the 6 digits from the email.', true); return; }
  if (verifying) return;
  verifying = true; $('verifyBtn').disabled = true; authMsg('Signing in…');
  try { await verifySignInCode(codeEmailAddr, code); authMsg(''); clearInterval(codeTimer); show('codeForm', false); show('emailForm', true); }
  catch (err) { authMsg(authErr(err), true); if (/expired|used-up/.test(err.code || '')) { codeWaitUntil = Math.min(codeWaitUntil, Date.now()); tickResend(); } $('aCode').select(); }
  finally { verifying = false; $('verifyBtn').disabled = false; }
}
$('codeForm').addEventListener('submit', e => { e.preventDefault(); verifyNow(); });
// typing or pasting the 6th digit signs in straight away
$('aCode').addEventListener('input', () => {
  const v = $('aCode').value.replace(/\D/g, '').slice(0, 6);
  if ($('aCode').value !== v) $('aCode').value = v;
  if (v.length === 6) verifyNow();
});
// "Continue with Google": shown once the site has a Google client ID. Google's script draws the button and hands
// back an ID token, which the server checks before opening (or creating) the account.
let gState = 'idle'; // idle → loading → ready, or off (not set up, or Google's script couldn't load)
async function setupGoogle() {
  if (gState !== 'idle' || PUB) return;
  gState = 'loading';
  const id = await googleClientId();
  if (!id) { gState = 'off'; return; }
  try {
    await new Promise((ok, bad) => {
      const sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = ok; sc.onerror = bad;
      document.head.appendChild(sc);
    });
    google.accounts.id.initialize({client_id:id, callback:onGoogle, ux_mode:'popup', auto_select:false, context:'signin'});
  } catch (e) { gState = 'off'; return; }
  gState = 'ready';
  drawGoogle();
}
let gDrawn = '';
function drawGoogle() {
  if (gState !== 'ready' || $('authView').classList.contains('hide')) return;
  show('gWrap', true);
  const el = $('gBtn'), dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const w = Math.max(220, Math.min(400, Math.floor(el.clientWidth || 320))), key = w + '|' + dark;
  if (gDrawn === key && el.children.length) return;
  gDrawn = key; el.innerHTML = '';
  try { google.accounts.id.renderButton(el, {type:'standard', theme:dark ? 'filled_black' : 'outline', size:'large', text:'continue_with', shape:'pill', logo_alignment:'center', width:w}); } catch (e) { show('gWrap', false); }
}
async function onGoogle(resp) {
  authMsg('Signing in with Google…');
  try { await signInWithGoogle(resp && resp.credential); authMsg(''); }
  catch (err) { authMsg(authErr(err), true); }
}
addEventListener('resize', () => { if (gState === 'ready') drawGoogle(); });

$('accBody').addEventListener('click', e => {
  const b = e.target.closest('button[data-acc]'); if (!b) return;
  if (b.dataset.acc === 'send') sendVerifyEmail();
  else if (b.dataset.acc === 'check') recheckVerified(true);
  else { history.replaceState(null, '', location.pathname); signOut(auth); }
});
$('apBody').addEventListener('click', e => {
  const b = e.target.closest('button[data-ap]'); if (!b) return;
  const uid = b.dataset.uid, act = b.dataset.ap;
  if (act === 'rm' && apArmed !== uid) { clearTimeout(apArmedTimer); apArmed = uid; apArmedTimer = setTimeout(() => { apArmed = null; render(); }, 4000); render(); return; }
  apArmed = null; approvalAction(act, uid);
});
addEventListener('focus', () => { if (access === 'verify') recheckVerified(false); });
$('outBtn').addEventListener('click', () => { history.replaceState(null, '', location.pathname); signOut(auth); });

// my auctions
$('newForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('newName').value.trim() || 'New auction';
  const ref = doc(collection(db, 'users', user.uid, 'auctions'));
  setDoc(ref, fresh(name)).catch(showErr);
  $('newName').value = '';
  go(ref.id);
});
$('restoreHint').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.hide) { try { localStorage.setItem('hideRestore', b.dataset.hide); } catch (err) {} render(); return; }
  const id = b.dataset.restore; if (!id) return; clearTimeout(armedRestoreTimer);
  if (armedRestore !== id) { armedRestore = id; armedRestoreTimer = setTimeout(() => { armedRestore = null; render(); }, 5000); render(); return; }
  armedRestore = null; const copy = auctions.find(x => x.id === id); if (copy) restoreBackup(copy);
});
$('bList').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.restore) {
    const id = b.dataset.restore; clearTimeout(armedRestoreTimer);
    if (armedRestore !== id) { armedRestore = id; armedRestoreTimer = setTimeout(() => { armedRestore = null; render(); }, 5000); render(); return; }
    armedRestore = null; const copy = auctions.find(x => x.id === id); if (copy) restoreBackup(copy);
  } else if (b.dataset.del) {
    const id = b.dataset.del; clearTimeout(armedDelTimer);
    if (armedDel !== id) { armedDel = id; armedDelTimer = setTimeout(() => { armedDel = null; render(); }, 4000); render(); return; }
    armedDel = null; const a = auctions.find(x => x.id === id); if (a) dropAuction(a).catch(showErr);
  }
});
$('aList').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.open) go(b.dataset.open);
  else if (b.dataset.proj) go(b.dataset.proj, true);
  else if (b.dataset.del) {
    const id = b.dataset.del;
    clearTimeout(armedDelTimer);
    if (armedDel !== id) { armedDel = id; armedDelTimer = setTimeout(() => { armedDel = null; render(); }, 4000); render(); return; }
    armedDel = null;
    const a = auctions.find(x => x.id === id); if (a) dropAuction(a).catch(showErr);
  }
});
// "Shared by you" buttons: Open, and two taps (like Delete) for Take it back and Step away
let sharedArm = '', sharedArmTimer;
$('sList').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || sharedBusy) return;
  if (b.dataset.sopen) return go(b.dataset.sopen, false, b.dataset.owner);
  const k = b.dataset.sact; if (!k) return;
  clearTimeout(sharedArmTimer);
  if (sharedArm !== k) { sharedArm = k; sharedArmTimer = setTimeout(() => { sharedArm = ''; render(); }, 4000); return render(); }
  sharedArm = '';
  runShared(k);
});
async function runShared(k) {
  const act = k.slice(0, k.indexOf(':')), id = k.slice(k.indexOf(':') + 1);
  const x = sharedList.find(y => y.id === id); if (!x) return;
  sharedBusy = k; sharedMsg = ''; render();
  try {
    if (act === 'back') { await adminTakeBack(x.owner, id); sharedMsg = `“${x.name || 'The auction'}” is back in your auctions.`; }
    else { await adminLeave(x.owner, id); sharedMsg = sharedState[x.id + x.owner] === 'gone' ? `Removed “${x.name || 'the auction'}” from this list.` : `You no longer manage “${x.name || 'the auction'}”. It stays with ${x.email || 'its owner'}.`; }
  } catch (err) {
    sharedMsg = err.status === 404 || err.code === 'not-found' ? 'It isn’t there any more: they may have deleted it. Use Remove from list.' : 'Couldn’t do that: ' + (err.message || err);
  }
  sharedBusy = ''; render();
}
// the organiser's Transfer button on their own auctions opens it in the organiser view, at the transfer form
$('aList').addEventListener('click', e => {
  const b = e.target.closest('button[data-xfer]'); if (!b) return;
  e.stopImmediatePropagation();
  history.pushState(null, '', '?admin&u=' + encodeURIComponent(user.uid) + '&x=' + encodeURIComponent(b.dataset.xfer) + '&t=1');
  route();
  window.scrollTo(0, 0);
}, true);
$('importBtn').addEventListener('click', () => {
  const old = readOld(); if (!old) return;
  const ref = doc(collection(db, 'users', user.uid, 'auctions'));
  const now = Date.now();
  setDoc(ref, Object.assign(old, {created:now, updated:now})).then(() => {
    try { localStorage.removeItem(OLD_KEY); } catch (e) {}
    render();
  }).catch(showErr);
  go(ref.id);
});
$('missHome').addEventListener('click', () => go(null));
$('homeBtn').addEventListener('click', () => go(null));
$('adminOpen').addEventListener('click', () => { history.pushState(null, '', '?admin'); route(); });

// setup
const num = (id, k, min) => $(id).addEventListener('input', e => { const v = parseInt(e.target.value, 10); if (v >= min) { S[k] = v; commit(true); } });
num('sPurse', 'purse', 1); num('sInc', 'inc', 1);
$('sName').addEventListener('input', e => { S.name = e.target.value; commit(true); });
$('sUnit').addEventListener('input', e => { S.unit = e.target.value; commit(true); });
$('sTeams').addEventListener('input', e => {
  const v = parseInt(e.target.value, 10);
  if (v >= 2 && v <= MAX_TEAMS && v !== S.teams.length) { S.teams = mkTeams(v, S.teams); commit(); }
});
$('sTeams').addEventListener('change', e => { e.target.value = S.teams.length; });
document.addEventListener('input', e => {
  const el = e.target.closest('[data-tf]'); if (!el || !S) return;
  const t = S.teams[+el.dataset.ti]; if (!t) return;
  if (el.dataset.tf === 'n') t.name = el.value; else t.color = el.value;
  commit(true);
});
// team logos: upload, change, remove
document.addEventListener('click', e => {
  const up = e.target.closest('[data-tlogo]'), rm = e.target.closest('[data-tlogo-rm]');
  if (!S || (!up && !rm)) return;
  if (rm) return setTeamLogo(rm.dataset.tlogoRm, null);
  tlFor = up.dataset.tlogo; $('teamLogoFile').click();
});
$('teamLogoFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f && S && tlFor) setTeamLogo(tlFor, f); });
$('startBtn').addEventListener('click', () => {
  const err = $('setupErr');
  const names = S.teams.map(t => t.name.trim());
  let msg = '';
  if (names.some(x => !x)) msg = 'Every team needs a name.';
  else if (new Set(names.map(x => x.toLowerCase())).size !== names.length) msg = 'Two teams have the same name.';
  else if (!(S.purse > 0)) msg = 'Set a purse for each team.';
  err.textContent = msg; err.classList.toggle('hide', !msg);
  if (msg) return;
  S.teams.forEach(t => t.name = t.name.trim());
  S.phase = 'auction';
  setTab('bid'); // the auction always opens on Bidding
  commit();
  window.scrollTo(0, 0);
});

// player on the block and bidding
for (const [id, k] of [['pName','name'],['pRole','role'],['pBase','base']]) {
  $(id).addEventListener('input', e => { draft[k] = e.target.value; });
}
$('blkForm').addEventListener('submit', e => {
  e.preventDefault();
  if (S.current || S.phase !== 'auction') return;
  const name = draft.name.trim(), base = parseInt(draft.base ?? S.lastBase ?? 100, 10);
  if (!name) { tip('Type the player’s name first.'); $('pName').focus(); return; }
  if (!(base >= 0)) { tip('Enter a base price.'); $('pBase').focus(); return; }
  S.current = {k:randToken().slice(0, 12), name, role:draft.role, details:'', unavail:'', photo:'', base, bid:null, lead:null, hist:[]};
  S.flash = null;
  S.lastBase = base; // the next player starts from the same base price
  draft.name = ''; draft.base = null;
  commit();
});
$('aInc').addEventListener('input', e => { const v = parseInt(e.target.value, 10); if (v >= 1) { S.inc = v; commit(true); } });
$('incRows').addEventListener('input', e => {
  const m = /^t([ui])(\d+)$/.exec(e.target.id); if (!m) return;
  const t = (S.incTiers || [])[+m[2]], v = parseInt(e.target.value, 10); if (!t || !(v >= 1)) return;
  if (m[1] === 'u') t.upTo = v; else t.inc = v;
  commit(true);
});
// once a field is left, keep the ranges in price order
$('incRows').addEventListener('change', () => {
  if (!S.incTiers) return;
  const sorted = tiersSorted();
  if (sorted.some((t, i) => t !== S.incTiers[i])) { S.incTiers = sorted; $('incRows').innerHTML = ''; commit(); }
  else render();
});
$('incRows').addEventListener('click', e => {
  const b = e.target.closest('button[data-del]'); if (!b) return;
  S.incTiers.splice(+b.dataset.del, 1); $('incRows').innerHTML = ''; commit();
});
$('addInc').addEventListener('click', () => {
  const tiers = S.incTiers = S.incTiers || [];
  const last = tiers.length ? tiers[tiers.length - 1] : null;
  tiers.push({upTo:last ? last.upTo * 2 : Math.max(20, S.inc * 10), inc:last ? last.inc * 2 : S.inc});
  commit();
  const i = tiers.length - 1; $('tu' + i).focus(); $('tu' + i).select();
});
$('swIn').addEventListener('input', e => {
  const v = parseFloat(e.target.value);
  if (Number.isFinite(v) && v >= 0 && v <= 60) { S.soldWait = cleanWait(v); commit(true); }
});
$('swIn').addEventListener('change', e => { e.target.value = cleanWait(S.soldWait).toFixed(1); });
// keep the SOLD countdown ticking
setInterval(() => { if (S && S.phase === 'auction' && !isProj() && S.current && S.current.lead) updateSoldBtn(); }, 100);
$('bids').addEventListener('click', e => {
  const b = e.target.closest('button[data-team]'); if (!b || b.disabled || !S.current || S.phase !== 'auction') return;
  const c = S.current, id = b.dataset.team, amt = nextBid();
  if (c.lead === id || bidBlock(id, amt)) return;
  c.hist = c.hist || [];
  c.hist.push({lead:c.lead, bid:c.bid, bidAt:c.bidAt ?? null});
  c.lead = id; c.bid = amt; c.bidAt = Date.now();
  commit();
});
$('undoBidBtn').addEventListener('click', () => {
  const c = S.current; if (!c || !c.hist || !c.hist.length) return;
  const p = c.hist.pop(); c.lead = p.lead; c.bid = p.bid; c.bidAt = p.lead ? (p.bidAt || Date.now()) : null; commit();
});
$('soldBtn').addEventListener('click', () => {
  const c = S.current; if (!c || !c.lead) return;
  const wait = soldWaitLeft();
  if (wait > 0) { // a bid came in just now: give the other teams their chance first
    tip(`A new bid just came in. SOLD unlocks in ${(wait / 1000).toFixed(1)} s so the other teams can respond.`);
    updateSoldBtn(); return;
  }
  markSold();
  $('pName').focus();
});
$('unsoldBtn').addEventListener('click', () => {
  const c = S.current; if (!c || c.lead) return;
  markUnsold();
});
function markSold() {
  const c = S.current, t = Date.now(), p = resultCard(c);
  S.sold.push({name:c.name, role:c.role, base:c.base, price:c.bid, team:c.lead, t, pid:c.pid || null, trail:trailOf(c)});
  if (c.pid) S.unsold = S.unsold.filter(x => x.pid !== c.pid); // sold in a later round: no longer unsold
  S.flash = {k:'sold', name:c.name, price:c.bid, team:c.lead, t, p};
  S.current = null; commit();
}
function markUnsold() {
  const c = S.current, p = resultCard(c);
  if (c.pid) S.unsold = S.unsold.filter(x => x.pid !== c.pid); // unsold again: one entry, now the latest
  S.unsold.push({name:c.name, role:c.role, base:c.base, pid:c.pid || null, t:Date.now()});
  S.flash = {k:'unsold', name:c.name, t:Date.now(), p};
  S.current = null; commit();
}
$('pullBtn').addEventListener('click', () => {
  const c = S.current; if (!c) return;
  if (!c.pid) { draft.name = c.name; draft.role = c.role; draft.base = String(c.base); } // a listed player just goes back to the list
  S.current = null; S.flash = null; commit();
});
// The most recent SOLD or Unsold decision (whichever came last).
function lastDecision() {
  const s = S.sold[S.sold.length - 1], u = S.unsold[S.unsold.length - 1];
  if (s && (!u || (s.t || 0) >= (u.t || 0))) return {k:'sold', x:s};
  return u ? {k:'unsold', x:u} : null;
}
$('undoSaleBtn').addEventListener('click', () => {
  const ld = lastDecision();
  if (S.current || !ld || S.phase !== 'auction') return;
  if (ld.k === 'unsold') { // back on the block with no bids, as before it went unsold
    const x = S.unsold.pop(), p = x.pid && (S.pool || []).find(q => q.id === x.pid);
    S.current = {k:randToken().slice(0, 12), pid:x.pid || null, sn:p ? snOf(p) : null, name:x.name, role:x.role || '', details:p ? p.details : '', unavail:p ? p.unavail : '', photo:p ? p.photo : '', base:x.base, bid:null, lead:null, hist:[]};
    S.flash = null; commit();
    tip(`${x.name} is back on the block (no longer unsold), opening at ${money(x.base)}.`);
    return;
  }
  const x = S.sold.pop();
  const p = x.pid && (S.pool || []).find(q => q.id === x.pid);
  S.current = {k:randToken().slice(0, 12), pid:x.pid || null, sn:p ? snOf(p) : null, name:x.name, role:x.role, details:p ? p.details : '', unavail:p ? p.unavail : '', photo:p ? p.photo : '', base:x.base, bid:x.price, lead:x.team, bidAt:Date.now(), hist:(x.trail || []).length > 1 ? [{lead:null, bid:null, bidAt:null}, ...x.trail.slice(0, -1).map(([lead, bid]) => ({lead, bid, bidAt:null}))] : []};
  S.flash = null; commit();
  tip(`${x.name} is back on the block at ${money(x.price)}. Sell again, or take them off the block.`);
});
let armed = null;
$('resetBtn').addEventListener('click', e => {
  const b = e.currentTarget;
  if (!armed) { b.textContent = 'Tap again to erase everything'; b.classList.add('arm'); armed = setTimeout(() => { armed = null; b.textContent = 'Reset this auction'; b.classList.remove('arm'); }, 4000); return; }
  clearTimeout(armed); armed = null; b.textContent = 'Reset this auction'; b.classList.remove('arm');
  const saved = saveBackup(S);
  // Captain links stop working (the saved copy remembers them, and Restore switches them back on).
  // The live sheet link and the logo stay.
  for (const tok of allTokens(S)) deleteDoc(doc(db, 'capLinks', tok)).catch(() => {});
  const keep = {name:S.name, logoId:S.logoId || null, tlId:S.tlId || null, liveId:S.liveId || null, sheetId:S.sheetId || null, screenId:S.screenId || null, sheetKey:S.sheetKey || null, sheetHash:S.sheetHash || null, created:S.created || Date.now(), updated:S.updated, rev:S.rev};
  S = Object.assign(fresh(keep.name), keep);
  commit();
  poolMessage('');
  scrollTo({top:0, behavior:'smooth'});
  if (saved) tip(`Reset done. A copy of the auction as it was is saved under My auctions → Saved before reset, where you can restore it${saved.keep ? '' : ' for the next 7 days'}.`);
});

for (const [id, k] of [['rgFrom', 'pickFrom'], ['rgTo', 'pickTo']]) {
  $(id).addEventListener('input', e => {
    const v = parseInt(e.target.value, 10);
    S[k] = v >= 1 ? v : null; commit(true);
  });
}
$('rgAll').addEventListener('click', () => { S.pickFrom = null; S.pickTo = null; commit(); });
$('snForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = parseInt($('snIn').value, 10);
  if (!(v >= 1)) { snMessage('Type a serial number.', true); return; }
  const p = (S.pool || []).find(q => snOf(q) === v);
  if (!p) { snMessage(`No player with serial no. ${v} in the list.`, true); return; }
  const s = poolStatus(p);
  if (s.k === 'block') { snMessage(`${p.name} is already on the block.`, true); return; }
  if (s.k === 'sold') { const t = team(s.team); snMessage(`${p.name} (no. ${v}) is already sold to ${t ? t.name : 'a team'} for ${money(s.price)}.`, true); return; }
  if (S.current) { snMessage(`Finish with ${S.current.name} first (SOLD, Unsold or Take off the block).`, true); return; }
  bringFromPool(p);
  $('snIn').value = '';
  snMessage(`${p.name} (no. ${v}) is on the block${s.k === 'unsold' ? ' again' : ''}.`);
});
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-logo-act]'); if (!b || !S) return;
  if (b.dataset.logoAct === 'up') $('logoFile').click();
  else { const id = S.logoId; S.logoId = null; logoMsgText = 'Logo removed.'; logoMsgBad = false; commit(); if (id) deleteDoc(doc(db, 'live', id)).catch(() => {}); }
});
$('logoFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f && S) uploadLogo(f); });
for (const [id, k] of [['rMin', 'minPlayers'], ['rMinPrice', 'minPrice'], ['rMax', 'maxPlayers']]) {
  $(id).addEventListener('input', e => {
    const v = parseInt(e.target.value, 10);
    S.rules = Object.assign({}, S.rules, {[k]:v > 0 ? v : 0}); commit(true);
  });
}
$('teamTbl').addEventListener('click', e => {
  const b = e.target.closest('button[data-stop]'); if (!b) return;
  const id = b.dataset.stop;
  S.stopped = Object.assign({}, S.stopped, {[id]:!(S.stopped && S.stopped[id])});
  commit();
  tip(`${team(id).name} ${S.stopped[id] ? 'can’t bid now. Tap Allow to let them bid again.' : 'can bid again.'}`);
});
$('addPurseBtn').addEventListener('click', () => { pfOpen = true; pfError(''); render(); $('pfAmt').focus(); });
$('pfCancel').addEventListener('click', () => { pfOpen = false; pfError(''); render(); });
$('purseForm').addEventListener('submit', addToPurse);
$('purseForm').addEventListener('change', e => { if (e.target.name === 'pfWho') render(); });
$('purseLog').addEventListener('click', e => {
  const b = e.target.closest('button[data-undo]'); if (!b) return;
  const x = (S.purseAdds || []).find(y => y.id === b.dataset.undo); if (!x) return;
  const adds = (S.purseAdds || []).filter(y => y !== x);
  if (x.kind === 'base') { // put the purse per team back to what it was
    const short = purseShort(x.from, adds);
    if (short.length) { tip(`Can’t undo: ${short.map(t => t.name).join(', ')} couldn’t pay for what they’ve bought or bid.`); return; }
    S.purse = x.from; S.purseAdds = adds; commit();
    return tip(`Purse per team is back to ${money(x.from)}.`);
  }
  const short = S.teams.filter(t => S.purse + added(t.id, adds) - spent(t.id) < 0);
  if (short.length) { tip(`Can’t undo: ${short.map(t => t.name).join(', ')} has already spent that money.`); return; }
  S.purseAdds = adds; commit();
});
$('pbEdit').addEventListener('click', () => { pbOpen = true; pbError(''); $('pbAmt').value = S.purse; render(); $('pbAmt').focus(); $('pbAmt').select(); });
$('pbCancel').addEventListener('click', () => { pbOpen = false; pbError(''); render(); });
$('pbForm').addEventListener('submit', askPurseBase);
$('pbConf').addEventListener('click', e => {
  const b = e.target.closest('button[data-pb]'); if (!b || pbPending === null) return;
  if (b.dataset.pb === 'no') { pbPending = null; render(); $('pbAmt').focus(); return; }
  const v = pbPending, from = S.purse;
  pbPending = null; pbOpen = false;
  if (purseShort(v).length) { pbOpen = true; render(); return pbError('Something changed meanwhile: that purse is now too low. Check the amount and try again.'); }
  S.purseAdds = (S.purseAdds || []).concat([{id:randToken().slice(0, 8), kind:'base', from, to:v, all:true, teams:[], amt:0, t:Date.now()}]);
  S.purse = v;
  commit();
  tip(`Purse per team is now ${money(v)}. Every team’s purse left changed by ${money(Math.abs(v - from))}.`);
});
$('pickRow').addEventListener('click', e => { const b = e.target.closest('button[data-pick]'); if (b && !b.disabled) pickRandom(b.dataset.pick); });
$('poolList').addEventListener('click', e => {
  const b = e.target.closest('button[data-bring]'); if (!b || b.disabled) return;
  bringFromPool((S.pool || []).find(p => p.id === b.dataset.bring));
});
$('poolUp').addEventListener('click', () => { poolMode = 'replace'; $('poolFile').click(); });
// the live sheet link's buttons: on the Links tab, and on the "Auction ended" card
document.addEventListener('click', e => {
  const b = e.target.closest('#sheetLink button[data-sheet], #endSheet button[data-sheet]'); if (!b || !S || PUB) return;
  if (b.dataset.sheet === 'make') { S.liveId = S.liveId || randToken(); commit(); }
  else if (b.dataset.sheet === 'copy') copyText(sheetUrl(sheetIdOf(S)), b);
  else if (b.dataset.sheet === 'renew') {
    clearTimeout(armedSheetTimer);
    if (!armedSheet) { armedSheet = true; armedSheetTimer = setTimeout(() => { armedSheet = false; render(); }, 4000); render(); return; }
    armedSheet = false; renewSheetLink();
  }
  else navigator.share({title:`${S.name}: live players sheet`, text:`Follow ${S.name}: who’s sold, to whom, and who’s unsold`, url:sheetUrl(sheetIdOf(S))}).catch(() => {});
});
let poolMode = 'replace'; // what the chosen sheet does: 'replace' the list, or 'add' its players to the end
$('poolMore').addEventListener('click', () => { poolMode = 'add'; $('poolFile').click(); });
$('poolFile').addEventListener('change', e => {
  const f = e.target.files[0], mode = poolMode; e.target.value = ''; poolMode = 'replace';
  if (!f) return;
  if (!S) { poolMessage('Open an auction first, then upload the sheet.', 'bad'); return; }
  if (mode === 'add') addPlayersFrom(f); else importPlayers(f);
});
$('poolSearch').addEventListener('input', e => { poolQuery = e.target.value; render(); });
let armedPool = false, armedPoolTimer;
$('poolClear').addEventListener('click', e => {
  const b = e.currentTarget; clearTimeout(armedPoolTimer);
  if (!armedPool) { armedPool = true; b.textContent = 'Tap again to remove the list'; b.classList.add('arm'); armedPoolTimer = setTimeout(() => { armedPool = false; b.textContent = 'Remove list'; b.classList.remove('arm'); }, 4000); return; }
  armedPool = false; b.textContent = 'Remove list'; b.classList.remove('arm');
  S.pool = []; S.removed = []; commit();
});
watchPhotos();
$('capBody').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !S) return;
  const links = S.links || {};
  if (b.dataset.renew) {
    const id = b.dataset.renew; clearTimeout(armedOneTimer);
    if (armedOne !== id) { armedOne = id; armedOneTimer = setTimeout(() => { armedOne = null; render(); }, 4000); render(); return; }
    armedOne = null; renewLink(id); return;
  }
  if (b.dataset.copy) copyText(captainUrl(links[b.dataset.copy]), b);
  else if (b.dataset.share) {
    const t = team(b.dataset.share);
    navigator.share({title:`${t.name}: bid link`, text:`${t.name} captain's bid link for ${S.name}`, url:captainUrl(links[t.id])}).catch(() => {});
  } else if (b.dataset.act === 'make') createLinks(false);
  else if (b.dataset.act === 'all') copyText(S.teams.filter(t => links[t.id]).map(t => `${t.name}: ${captainUrl(links[t.id])}`).join('\n'), b);
  else if (b.dataset.act === 'replace') {
    clearTimeout(armedLinksTimer);
    if (!armedLinks) { armedLinks = true; armedLinksTimer = setTimeout(() => { armedLinks = false; render(); }, 4000); render(); return; }
    armedLinks = false; createLinks(true);
  }
});
$('auctBody').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !S) return;
  const act = b.dataset.auct;
  if (act === 'make') makeAuctLink();
  else if (act === 'copy') copyText(auctUrl(S.auctLink), b);
  else if (act === 'share') navigator.share({title:'Auctioneer’s SOLD button', text:`SOLD / UNSOLD button for ${S.name}`, url:auctUrl(S.auctLink)}).catch(() => {});
  else if (act === 'renew') {
    clearTimeout(armedAuctTimer);
    if (!armedAuct) { armedAuct = true; armedAuctTimer = setTimeout(() => { armedAuct = false; render(); }, 4000); render(); return; }
    armedAuct = false; makeAuctLink();
  }
});
$('cdIn').addEventListener('input', e => {
  const v = parseFloat(e.target.value);
  if (Number.isFinite(v) && v >= 0 && v <= 30) { S.cooldown = cleanCooldown(v); commit(true); }
});
$('cdIn').addEventListener('change', e => { e.target.value = cleanCooldown(S.cooldown ?? DEFAULT_COOLDOWN).toFixed(1); });
$('pgSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-sec]'); if (!b) return;
  if (b.dataset.sec === 'custom') { pgCustomOpen = true; render(); $('pgSec').focus(); $('pgSec').select(); return; }
  pgCustomOpen = false; S.pageSec = +b.dataset.sec; commit();
});
$('pgSec').addEventListener('input', e => {
  const v = parseInt(e.target.value, 10);
  if (validSec(v) && v !== S.pageSec) { S.pageSec = v; commit(true); }
});
$('pgSec').addEventListener('change', e => { e.target.value = pageSec(); });
$('showBids').addEventListener('change', e => { S.showBids = e.target.checked; commit(); });
// Text size in the projector’s team boxes, 60% to 150% in steps of 10% (the projector shrinks it if it doesn’t fit)
const TS_MIN = .6, TS_MAX = 1.5;
const teamScale = () => { const v = Math.round(Number(S && S.teamScale) * 10) / 10; return Number.isFinite(v) && v >= TS_MIN && v <= TS_MAX ? v : 1; };
const setTeamScale = v => { S.teamScale = Math.min(TS_MAX, Math.max(TS_MIN, Math.round(v * 10) / 10)); commit(); };
$('tsDown').addEventListener('click', () => setTeamScale(teamScale() - .1));
$('tsUp').addEventListener('click', () => setTeamScale(teamScale() + .1));
$('tsReset').addEventListener('click', () => setTeamScale(1));
for (const id of ['sqTint', 'bidTint']) {
  $(id).addEventListener('input', e => { if (!S) return; S[id] = cleanTint(e.target.value); $(id + 'Val').textContent = S[id] ? S[id] + '%' : 'Off'; commit(true); });
  $(id).addEventListener('change', () => { if (S) commit(); });
}
$('soSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-so]'); if (!b || !S) return;
  S.squadOrder = b.dataset.so; commit();
});
$('pvSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-pv]'); if (!b) return;
  S.pview = b.dataset.pv; commit();
});
addEventListener('resize', () => { if (isProj() && S) renderProj(); });
// Text sizes depend on the font, so fit the board again once the fonts have loaded.
const refit = () => { emCache.clear(); teamFitKey = ''; stageFitKey = ''; const sq = $('sq'); if (sq) sq._fit = null; if (isProj() && S) renderProj(); };
try {
  document.fonts.addEventListener('loadingdone', refit);
  for (const w of [600, 700, 800]) document.fonts.load(`${w} 20px "Barlow Condensed"`).then(refit, () => {});
  for (const w of [400, 500]) document.fonts.load(`${w} 20px "Barlow"`).then(refit, () => {});
} catch (e) {}

// theme picker (setup screen and auction screen)
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-theme]'); if (!b || !S) return;
  S.theme = b.dataset.theme;
  if (S.theme === 'custom' && !S.themeCustom) S.themeCustom = savedCustom() || {field:'#163d8f', accent:'#e0312f'};
  try { localStorage.setItem(THEME_KEY, S.theme); } catch (err) {}
  commit();
});
// custom colours: change live as the colour is picked
document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.cc; if (!k || !S) return;
  S.themeCustom = Object.assign({field:'#163d8f', accent:'#e0312f'}, S.themeCustom, {[k]:e.target.value});
  try { localStorage.setItem(THEME_KEY + '.custom', JSON.stringify(S.themeCustom)); } catch (err) {}
  commit(true);
});

// projector
$('openProj').addEventListener('click', () => {
  let w = null;
  try { w = window.open(location.pathname + '?a=' + encodeURIComponent(aid) + '#projector', 'auction-projector-' + aid, 'popup,width=1280,height=720'); } catch (e) {}
  if (w) { proj = w; tip('Projector window opened. Drag it onto the projector screen, then click “Full screen” in it (or press F11).'); }
  else tip('Your browser blocked the new window. Open this site in a second window, sign in, and press “Projector screen” next to this auction.');
});
$('projHere').addEventListener('click', () => { location.hash = 'projector'; });
$('backBtn').addEventListener('click', () => { location.hash = ''; render(); });
$('fsBtn').addEventListener('click', () => {
  try { const r = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); r && r.catch && r.catch(() => {}); } catch (e) {}
});
let mt;
$('proj').addEventListener('mousemove', () => { $('proj').classList.add('mouse'); clearTimeout(mt); mt = setTimeout(() => $('proj').classList.remove('mouse'), 2500); });
addEventListener('hashchange', render);
addEventListener('popstate', route);
setInterval(() => { if (isProj() && S) renderProj(); }, 1000); // clears the SOLD stamp on time

/* ---------- start ---------- */
document.getElementById('appVer').textContent = 'App version ' + APP_VERSION;
// a new version was published: the projector reloads by itself; the control panel offers a button
let newVer = null;
watchVersion(new URL(import.meta.url).searchParams.get('v'), v => {
  newVer = v;
  if (isProj()) { reloadFresh(v); return; }
  show('updBar', true);
});
$('updBtn').addEventListener('click', () => reloadFresh(newVer));
if (PUB) {
  // no sign-in here: follow the screen copy while the page is on screen (a phone in a pocket stops after a minute)
  window.__appReady = true;
  if (!PUB.bad) whileVisible(() => onSnapshot(doc(db, 'live', PUB.id), snap => {
    const d = snap.exists() ? snap.data() : null;
    if (!d || d.kind !== 'screen' || !Array.isArray(d.teams)) {
      if (!snap.metadata.fromCache) { pubGone = true; S = null; render(); }
      return;
    }
    pubGone = false; S = d; render();
  }, err => { console.error(err); }), 60000);
  render();
} else onAuthStateChanged(auth, u => {
  window.__appReady = true;
  user = u || null;
  watchAccess();
  if (listUnsub) listUnsub();
  listUnsub = null; listFor = null; auctions = []; listLoaded = false;
  aid = undefined; // force the open auction to re-subscribe for this account
  route();
});
