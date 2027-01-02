// Auctioneer's phone: one big button (auctioneer.html#<token>). UNSOLD until the first bid comes in, then SOLD.
// SOLD unlocks only after the wait-before-SOLD set on the control panel, counted from when this phone sees the bid.
// A press is sent like a captain's bid (team 'auct'); the control panel checks it again and applies it.
import { getFirestore, doc, getDoc, onSnapshot, collection, addDoc, serverTimestamp } from './cloud-db.js?v=202701021443';
import { themeFor, inkOn, esc, photoTag, watchPhotos, initials, watchVersion, reloadFresh, withUnit, bigAmount, showLogo, whileVisible, teamLogoUrls, tlogo } from './shared.js?v=202701021443';

const db = getFirestore();
const $ = id => document.getElementById(id);
const token = decodeURIComponent(location.hash.slice(1)).trim();
const AUCT = 'auct';

let L = null;            // the auction as the phones see it (live/<liveId>)
let liveId = null;
let pending = null;      // the SOLD / UNSOLD we sent and are waiting to see applied
let bidKey = undefined, lockUntil = 0, lockTimer = null;
let flashKey = null;

// The live copy (live/<id>) changes when a player comes up or is sold; the current bid comes from the tiny
// live/<id>_bid copy, which is all a bid changes. Put together here. (Older live copies carry the bid themselves.)
let rawL = null, rawB = null;
function mergeLive() {
  const c = rawL && rawL.current;
  if (!c) return rawL;
  const b = rawB && rawB.k === c.k ? rawB : null;
  return Object.assign({}, rawL, {current:Object.assign({}, c, b ? {bid:b.bid, lead:b.lead, bidAt:b.bidAt} : 'bid' in c ? {} : {bid:null, lead:null, bidAt:null})});
}

const team = id => L.teams.find(t => t.id === id);
const spent = id => L.sold.filter(x => x.team === id).reduce((a, x) => a + x.price, 0);
const left = id => L.purse + ((team(id) || {}).extra || 0) - spent(id);
const money = n => withUnit(n, L.unit);
const waitMs = () => Math.max(0, Number(L.soldWait ?? 3) || 0) * 1000;

// a message instead of the page; with sheet (a live sheet address), a button to it under the message
function showMsg(text, sheet) {
  $('msgText').textContent = text;
  $('msgSheet').classList.toggle('hide', !sheet);
  if (sheet) $('msgSheet').href = sheet;
  $('msg').classList.remove('hide');
  $('callScreen').classList.add('hide'); $('teams').classList.add('hide');
}
let toastTimer;
function toast(text, good) {
  const t = $('toast');
  t.textContent = text; t.classList.toggle('good', !!good); t.classList.remove('hide');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hide'), 4000);
}
function applyTheme() {
  const th = themeFor(L.theme, L.themeCustom), r = document.documentElement.style;
  r.setProperty('--field', th.field); r.setProperty('--field2', th.field2);
  r.setProperty('--glow', th.light ? th.field : th.glow);
  r.setProperty('--accent', th.accent); r.setProperty('--accentInk', inkOn(th.accent));
  document.querySelector('meta[name=theme-color]').content = th.field2;
}
let logoSub = null, logoSubId = null;
function syncLogo() {
  const want = L.logoId || null;
  if (want === logoSubId) return;
  if (logoSub) logoSub();
  logoSub = null; logoSubId = want; showLogo(null);
  if (want) logoSub = onSnapshot(doc(db, 'live', want), s => showLogo(s.exists() ? s.data().logo : null), () => {});
}
// team logos (live/<tlId>), before team names
let tlSub = null, tlSubId = null, tlUrls = {};
function syncTeamLogos() {
  const want = L.tlId || null;
  if (want === tlSubId) return;
  if (tlSub) tlSub();
  tlSub = null; tlSubId = want; tlUrls = {};
  if (want) tlSub = onSnapshot(doc(db, 'live', want), s => { tlUrls = teamLogoUrls(s.exists() ? s.data().logos : {}); render(); }, () => {});
}
const tlg = id => tlogo(tlUrls, id);
function setPart(id, h) { const el = $(id); if (el._h !== h) { el.innerHTML = h; el._h = h; } }

// The wait-before-SOLD: restarts whenever a new bid shows up here.
function trackLock() {
  const c = L.current, key = c && c.lead ? `${c.k}|${c.lead}|${c.bid}` : null;
  if (key === bidKey) return;
  const first = bidKey === undefined;
  bidKey = key;
  const w = waitMs(), now = Date.now();
  if (!key || !w) lockUntil = 0;
  else if (first) {
    // opened mid-bid: go by when the control panel took the bid (its clock may be a little off, so cap it)
    const ago = c.bidAt ? now - c.bidAt : 0;
    lockUntil = ago >= 0 && ago < w ? now + (w - ago) : ago < 0 ? now + w : 0;
  } else lockUntil = now + w;
  const ring = $('lockRing'), ms = lockUntil - now;
  ring.style.transition = 'none'; ring.style.strokeDashoffset = ms > 0 ? '0' : '100';
  if (ms > 0) {
    void ring.getBoundingClientRect();
    ring.style.transition = `stroke-dashoffset ${ms}ms linear`; ring.style.strokeDashoffset = '100';
  }
  clearInterval(lockTimer);
  if (ms > 0) lockTimer = setInterval(() => { render(); if (Date.now() >= lockUntil) clearInterval(lockTimer); }, 100);
}

function render() {
  if (!L) return;
  // ended on the control panel: the button is off; the live sheet still has every squad
  if (L.phase === 'ended') {
    applyTheme(); syncLogo(); document.title = `Auctioneer: ${L.name || 'auction'} (ended)`;
    return showMsg(`${L.name || 'This auction'} has ended, so the SOLD and UNSOLD button is off.`, 'sheet.html#' + encodeURIComponent(L.sheetId || liveId));
  }
  $('msg').classList.add('hide'); $('callScreen').classList.remove('hide'); $('teams').classList.remove('hide');
  applyTheme(); syncLogo(); syncTeamLogos();
  document.title = `Auctioneer: ${L.name || 'auction'}`;
  $('aTour').textContent = L.name || 'Player auction';
  $('sheetLink').href = 'sheet.html#' + encodeURIComponent(L.sheetId || liveId);
  setPart('aCounts', L.phase === 'auction' ? `Sold ${L.sold.length}<small>Unsold ${L.unsold.length}</small>` : '');
  const c = L.current, now = Date.now();
  trackLock();
  checkPending();
  checkFlash();

  if (L.phase !== 'auction') setPart('aPlayer', '<div class="idle">The auction hasn’t started yet.</div>'), setPart('aCur', '');
  else if (!c) {
    const f = L.flash, recent = f && Math.abs(now - f.t) < 60000, ft = f && f.team && team(f.team);
    setPart('aPlayer', `<div class="idle">${recent ? (f.k === 'sold' && ft ? `<b>${esc(f.name)}</b> sold to <b>${esc(ft.name)}</b> for <b>${esc(money(f.price))}</b><br>` : `<b>${esc(f.name)}</b> went unsold<br>`) : ''}Waiting for the next player…</div>`);
    setPart('aCur', '');
  } else {
    const lt = c.lead && team(c.lead);
    const un = c.unavail ? (/^(not\s+available|unavailable)/i.test(c.unavail) ? c.unavail : `Unavailable: ${c.unavail}`) : '';
    const head = `<div class="lab">On the block${c.sn ? ` · Player no. ${esc(c.sn)}` : ''}</div>
      <div class="pn">${esc(c.name)}</div>
      ${c.details ? `<div class="det">${esc(c.details)}</div>` : ''}
      ${un ? `<div class="un">${esc(un)}</div>` : ''}
      ${c.role ? `<span class="role">${esc(c.role)}</span>` : ''}<span class="base">Base price ${esc(money(c.base))}</span>`;
    setPart('aPlayer', c.photo ? `<div class="pl"><span class="cph" data-i="${esc(initials(c.name))}">${photoTag(c.photo, 'ph', c.name, 400)}</span><div>${head}</div></div>` : head);
    setPart('aCur', `<div class="cur"><div><div class="lab">${lt ? 'Current bid' : 'Opening bid'}</div><div class="amt">${bigAmount(lt ? c.bid : c.base, L.unit, 'u')}</div></div>
      ${lt ? `<div class="who" style="--c:${esc(lt.color)}">${tlg(lt.id)}${esc(lt.name)}</div>` : '<div class="who none">No bids yet</div>'}</div>`);
  }

  // the button
  const lt = c && c.lead && team(c.lead), wait = lockUntil - now;
  let cls = 'off', lbl = 'WAIT', sub = '', status = '';
  if (L.phase !== 'auction') status = 'The button works once the auction starts.';
  else if (!c) status = 'Waiting for the next player';
  else if (pending) { cls = 'busy'; lbl = pending.sold ? 'SOLD' : 'UNSOLD'; sub = 'sending…'; status = 'Sent to the control panel…'; }
  else if (!c.lead) { cls = 'uns'; lbl = 'UNSOLD'; sub = 'no bids yet'; status = 'Tap UNSOLD if no one bids. It turns into SOLD when a bid comes in.'; }
  else if (wait > 0) { cls = 'lock'; lbl = 'SOLD'; sub = `in ${(wait / 1000).toFixed(1)} s`; status = `New bid: ${lt ? lt.name : ''} ${money(c.bid)}. Giving the others a chance…`; }
  else { cls = 'sold'; lbl = 'SOLD'; sub = lt ? lt.name : ''; status = `Tap SOLD to sell to ${lt ? lt.name : 'the top bidder'} for ${money(c.bid)}`; }
  const btn = $('callBtn');
  btn.className = 'call ' + cls;
  btn.setAttribute('aria-disabled', String(cls !== 'sold' && cls !== 'uns'));
  btn.setAttribute('aria-label', cls === 'sold' ? `Sold to ${sub} for ${money(c.bid)}` : cls === 'uns' ? 'Unsold' : status);
  $('callLbl').textContent = lbl; $('callSub').textContent = sub;
  $('aStatus').textContent = status;

  $('tTeams').innerHTML = L.teams.map(t => `<tr><td>${tlg(t.id) || `<span class="dot" style="--c:${esc(t.color)}"></span>`}${esc(t.name)}${t.stopped ? ' <small>(stopped)</small>' : ''}</td><td class="r">${L.sold.filter(x => x.team === t.id).length}</td><td class="r">${esc(money(left(t.id)))}</td></tr>`).join('');
}

// Did the control panel apply what we sent?
function checkPending() {
  if (!pending) return;
  const c = L.current;
  if (!c || c.k !== pending.pkey) {
    const f = L.flash, ft = f && f.team && team(f.team);
    if (f && f.name === pending.name && (f.k === 'sold') === pending.sold) {
      flashKey = f.t; // already announced here
      toast(f.k === 'sold' ? `SOLD: ${f.name} to ${ft ? ft.name : '?'} for ${money(f.price)}` : `${f.name}: UNSOLD`, true);
      navigator.vibrate?.([30, 60, 30]);
    }
    pending = null; return;
  }
  if (pending.sold && (c.bid !== pending.amt || c.lead !== pending.lead)) { pending = null; toast('A new bid came in, so it wasn’t sold. Count down again.'); return; }
  if (!pending.sold && c.lead) { pending = null; toast('A bid came in, so it wasn’t marked unsold.'); return; }
  if (Date.now() - pending.t > 6000) { pending = null; toast('Nothing happened. Keep the control panel open on the laptop, then try again.'); }
}
// SOLD / unsold done from the laptop: a short note here too.
function checkFlash() {
  const f = L.flash;
  if (!f || f.t === flashKey) return;
  const firstLoad = flashKey === null;
  flashKey = f.t;
  if (firstLoad || Math.abs(Date.now() - f.t) > 30000) return;
  const ft = f.team && team(f.team);
  toast(f.k === 'sold' ? `${f.name} sold to ${ft ? ft.name : '?'} for ${money(f.price)}` : `${f.name} went unsold`);
}

async function press() {
  if (!L || pending) return;
  const c = L.current, cls = $('callBtn').className;
  if (!c || (cls !== 'call sold' && cls !== 'call uns')) return;
  const sold = cls === 'call sold';
  pending = {sold, pkey:c.k, name:c.name, amt:c.bid, lead:c.lead, t:Date.now()};
  navigator.vibrate?.(25);
  render();
  try {
    await addDoc(collection(db, 'live', liveId, 'bids'), {team:AUCT, token, amt:sold ? c.bid : -1, pkey:c.k, at:serverTimestamp()});
  } catch (err) {
    console.error(err);
    pending = null; render();
    toast(err && err.code === 'permission-denied'
      ? 'Refused by the database: this link may have been replaced. Ask for the new one.'
      : `Didn’t send (${(err && err.code) || 'network'}). Check your internet and try again.`);
  }
}
$('callBtn').addEventListener('click', press);
setInterval(() => { if (L && pending) render(); }, 1000);
let reloadWhenFree = null;
watchVersion(new URL(import.meta.url).searchParams.get('v'), v => { reloadWhenFree = v; if (!L || !L.current) reloadFresh(v); });
setInterval(() => { if (reloadWhenFree && (!L || !L.current) && !pending) reloadFresh(reloadWhenFree); }, 2000);
watchPhotos();
$('moreBtn').addEventListener('click', () => $('teams').scrollIntoView({behavior:'smooth'}));
$('topBtn').addEventListener('click', () => scrollTo({top:0, behavior:'smooth'}));

if (!token) showMsg('This link is incomplete. Copy the auctioneer link from the control panel again.');
else {
  getDoc(doc(db, 'capLinks', token)).then(snap => {
    if (!snap.exists() || snap.data().team !== AUCT) return showMsg('This auctioneer link is no longer active. Copy the new one from the control panel.');
    liveId = snap.data().liveId;
    whileVisible(() => {
      const stopLive = onSnapshot(doc(db, 'live', liveId), s => {
        if (!s.exists()) return showMsg('This auction isn’t running any more.');
        rawL = s.data(); L = mergeLive();
        render();
      }, err => { console.error(err); showMsg('Lost the connection to the auction. Check your internet and reload the page.'); });
      const stopBid = onSnapshot(doc(db, 'live', liveId + '_bid'), s => {
        rawB = s.exists() ? s.data() : null;
        if (rawL) { L = mergeLive(); render(); }
      }, err => console.error(err));
      return () => { stopLive(); stopBid(); };
    });
  }).catch(err => {
    console.error(err);
    showMsg(err && err.code === 'permission-denied'
      ? 'The auction’s database rules need updating. Paste the latest rules into Firebase.'
      : 'Could not connect. Check your internet and reload the page.');
  });
}
addEventListener('hashchange', () => location.reload());
