// Captain's bid page: opened from a team's secret link (captain.html#<token>). No sign-in needed.
import { getFirestore, doc, getDoc, onSnapshot, collection, addDoc, serverTimestamp } from './cloud-db.js?v=202701021443';
import { themeFor, ROLE_SHORT, esc, fmt, cleanCooldown, DEFAULT_COOLDOWN, incFor, photoTag, watchPhotos, initials, watchVersion, reloadFresh, withUnit, bigAmount, showLogo, squadLimits, whileVisible, teamLogoUrls, tlogo, squadSort} from './shared.js?v=202701021443';

const db = getFirestore();
const $ = id => document.getElementById(id);
const token = decodeURIComponent(location.hash.slice(1)).trim();

let L = null;            // the auction as the captains see it (live/<liveId>)
let liveId = null, myTeam = null;
let coolUntil = 0, coolTimer = null, seenBid = null; // seenBid: the last bid seen, so a new one starts the cooldown
let pending = null;      // the bid we sent and are waiting to see accepted
let flashKey = null, flashAt = 0, lastExtra = null;

// The live copy (live/<id>) changes when a player comes up or is sold; the current bid comes from the tiny
// live/<id>_bid copy, which is all a bid changes. Put together here. (Older live copies carry the bid themselves.)
let rawL = null, rawB = null;
function mergeLive() {
  const c = rawL && rawL.current;
  if (!c) return rawL;
  const b = rawB && rawB.k === c.k ? rawB : null;
  return Object.assign({}, rawL, {current:Object.assign({}, c, b ? {bid:b.bid, lead:b.lead, bidAt:b.bidAt} : 'bid' in c ? {} : {bid:null, lead:null, bidAt:null})});
}

/* ---------- small helpers ---------- */
const team = id => L.teams.find(t => t.id === id);
const spent = id => L.sold.filter(x => x.team === id).reduce((a, x) => a + x.price, 0);
const left = id => L.purse + ((team(id) || {}).extra || 0) - spent(id);
const money = n => withUnit(n, L.unit);
const myLimits = () => squadLimits(L.rules, left(myTeam), L.sold.filter(x => x.team === myTeam).length);
const minRule = () => L.rules && L.rules.minPlayers > 0 && L.rules.minPrice > 0;
const nextBid = () => { const c = L.current; return c ? (c.lead ? c.bid + incFor(c.bid, L.incTiers, L.inc) : c.base) : 0; };
const coolMs = () => Math.max(300, cleanCooldown(L.cooldown ?? DEFAULT_COOLDOWN) * 1000);

// a message instead of the page; with sheet (a live sheet address), a button to it under the message
function showMsg(text, sheet) {
  $('msgText').textContent = text;
  $('msgSheet').classList.toggle('hide', !sheet);
  if (sheet) $('msgSheet').href = sheet;
  $('msg').classList.remove('hide');
  $('bidScreen').classList.add('hide'); $('squad').classList.add('hide');
}
let toastTimer;
function toast(text, good) {
  const t = $('toast');
  t.textContent = text; t.classList.toggle('good', !!good); t.classList.remove('hide');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hide'), 3500);
}
function applyTheme() {
  const th = themeFor(L.theme, L.themeCustom), r = document.documentElement.style, me = team(myTeam);
  r.setProperty('--field', th.field); r.setProperty('--field2', th.field2);
  r.setProperty('--glow', th.light ? th.field : th.glow); r.setProperty('--accent', th.accent);
  r.setProperty('--tc', me ? me.color : th.accent);
  document.querySelector('meta[name=theme-color]').content = th.field2;
}

/* ---------- rendering ---------- */
let logoSub = null, logoSubId = null;
function syncLogo() {
  const want = L.logoId || null;
  if (want === logoSubId) return;
  if (logoSub) logoSub();
  logoSub = null; logoSubId = want; showLogo(null);
  if (want) logoSub = onSnapshot(doc(db, 'live', want), s => showLogo(s.exists() ? s.data().logo : null), () => {});
}
// team logos (live/<tlId>): before team names, and the captain's own logo on the BID button
let tlSub = null, tlSubId = null, tlUrls = {};
function syncTeamLogos() {
  const want = L.tlId || null;
  if (want === tlSubId) return;
  if (tlSub) tlSub();
  tlSub = null; tlSubId = want; tlUrls = {};
  if (want) tlSub = onSnapshot(doc(db, 'live', want), s => { tlUrls = teamLogoUrls(s.exists() ? s.data().logos : {}); render(); }, () => {});
}
const tlg = (id, cls) => tlogo(tlUrls, id, cls);
// only touch the block when it changes, so the player's photo doesn't reload on every update
function setPart(id, h) { const el = $(id); if (el._h !== h) { el.innerHTML = h; el._h = h; } }
function setBlock(player, cur = '') { setPart('cPlayer', player); setPart('cCur', cur); }
function render() {
  if (!L) return;
  // the cooldown is for everyone: any new bid (this team's or another's) holds every captain's button for a moment
  const cb = L.current, bk = cb && cb.lead ? `${cb.k}|${cb.bid}|${cb.lead}` : '';
  if (bk !== seenBid) {
    if (bk && seenBid !== null) {
      const ms = coolMs(), mine = pending && cb.lead === myTeam && cb.bid === pending.amt;
      coolUntil = Math.max(coolUntil, Date.now() + ms);
      if (!mine) startRing(ms);
      clearTimeout(coolTimer); coolTimer = setTimeout(render, Math.max(0, coolUntil - Date.now()) + 20);
    }
    seenBid = bk;
  }
  const me = team(myTeam);
  if (!me) return showMsg('This team is no longer part of the auction. Ask the auctioneer for a new link.');
  // ended on the control panel: no bidding; the live sheet still has every squad
  if (L.phase === 'ended') {
    applyTheme(); syncLogo(); document.title = `${L.name || 'Auction'}: ended`;
    return showMsg(`${L.name || 'This auction'} has ended, so bidding is closed. Thank you for taking part!`, 'sheet.html#' + encodeURIComponent(L.sheetId || liveId));
  }
  $('msg').classList.add('hide'); $('bidScreen').classList.remove('hide'); $('squad').classList.remove('hide');
  applyTheme();
  syncLogo();
  syncTeamLogos();
  document.title = `${me.name}: bid`;
  $('cTour').textContent = L.name || 'Player auction';
  $('sheetLink').href = 'sheet.html#' + encodeURIComponent(L.sheetId || liveId);
  setPart('cTeam', tlg(myTeam) + esc(me.name));
  setPart('bidIco', tlg(myTeam, 'bico'));
  $('cPurse').textContent = money(left(myTeam));
  $('cMax').textContent = minRule() ? `Max bid ${money(Math.max(0, myLimits().maxBid))}` : '';
  const ex = me.extra || 0;
  if (lastExtra !== null && ex !== lastExtra) toast(`Your purse ${ex > lastExtra ? 'went up' : 'went down'} by ${money(Math.abs(ex - lastExtra))}`, ex > lastExtra);
  lastExtra = ex;

  const c = L.current, now = Date.now();
  checkPending();
  checkFlash();

  // player on the block and the current bid
  if (L.phase !== 'auction') setBlock(`<div class="idle">The auction hasn’t started yet.</div>`);
  else if (!c) setBlock(`<div class="idle">Waiting for the next player…</div>`);
  else {
    const lt = c.lead && team(c.lead);
    const un = c.unavail ? (/^(not\s+available|unavailable)/i.test(c.unavail) ? c.unavail : `Unavailable: ${c.unavail}`) : '';
    const head = `<div class="lab">On the block</div>
      <div class="pn">${esc(c.name)}</div>
      ${c.details ? `<div class="det">${esc(c.details)}</div>` : ''}
      ${un ? `<div class="un">${esc(un)}</div>` : ''}
      ${c.role ? `<span class="role">${esc(c.role)}</span>` : ''}<span class="base">Base price ${esc(money(c.base))}</span>`;
    setBlock(c.photo ? `<div class="pl"><span class="cph" data-i="${esc(initials(c.name))}">${photoTag(c.photo, 'ph', c.name, 400)}</span><div>${head}</div></div>` : head,
      `<div class="cur"><div><div class="lab">${lt ? 'Current bid' : 'Opening bid'}</div><div class="amt">${bigAmount(lt ? c.bid : c.base, L.unit, 'u')}</div></div>
      ${lt ? `<div class="who" style="--c:${esc(lt.color)}">${tlg(lt.id)}${c.lead === myTeam ? 'Your team' : esc(lt.name)}</div>` : '<div class="who none">No bids yet</div>'}</div>`);
  }

  // the bid button
  const btn = $('bidBtn'), nb = nextBid();
  let cls = 'off', lbl = 'BID', amt = '', status = '';
  if (L.phase !== 'auction') { status = 'Bidding opens when the auction starts.'; }
  else if (!c) { lbl = 'WAIT'; status = 'Waiting for the next player'; }
  else if (c.lead === myTeam) { cls = 'lead'; lbl = 'TOP BID'; amt = money(c.bid); status = 'You’re the highest bidder'; }
  else if (me.stopped) { status = 'The auctioneer has stopped bidding for your team for now'; }
  else if (myLimits().full) { status = `Your squad is full (${L.rules.maxPlayers} player${L.rules.maxPlayers === 1 ? '' : 's'})`; }
  else if (left(myTeam) < nb) { amt = money(nb); status = `Not enough purse to bid ${money(nb)}`; }
  else if (nb > myLimits().maxBid) { const m = myLimits(); amt = money(nb); status = `Your max bid is ${money(Math.max(0, m.maxBid))}: keep ${money(m.reserve)} for ${m.need} more player${m.need === 1 ? '' : 's'}`; }
  else if (now < coolUntil) { cls = 'cool'; amt = money(nb); status = pending ? 'Bid sent…' : 'New bid just in: wait a moment…'; }
  else { cls = 'live'; amt = money(nb); status = `Tap to bid ${money(nb)}`; }
  btn.className = 'bid ' + cls;
  btn.setAttribute('aria-disabled', String(cls !== 'live'));
  btn.setAttribute('aria-label', cls === 'live' ? `Bid ${money(nb)}` : status);
  $('bidLbl').textContent = lbl; $('bidAmt').textContent = amt;
  $('cStatus').textContent = status;

  renderSquad();
}

function renderSquad() {
  const mine = squadSort(L.sold.filter(x => x.team === myTeam), L.squadOrder);
  $('sCount').textContent = mine.length;
  $('sSpent').textContent = money(spent(myTeam));
  $('sLeft').textContent = money(left(myTeam));
  $('sList').innerHTML = mine.length
    ? mine.map(x => `<li><span>${esc(x.name)}${x.role ? `<em>${esc(ROLE_SHORT[x.role] || x.role)}</em>` : ''}</span><b>${esc(money(x.price))}</b></li>`).join('')
    : '<li class="empty">No players bought yet.</li>';
  $('sTeams').innerHTML = L.teams.map(t => `<tr class="${t.id === myTeam ? 'me' : ''}"><td>${tlg(t.id) || `<span class="dot" style="--c:${esc(t.color)}"></span>`}${esc(t.name)}</td><td class="r">${L.sold.filter(x => x.team === t.id).length}</td><td class="r">${esc(money(left(t.id)))}</td></tr>`).join('');
}

// Tell the captain what happened to the bid they sent.
function checkPending() {
  if (!pending) return;
  const c = L.current;
  if (!c || c.k !== pending.pkey) { pending = null; return; }
  if (c.lead === myTeam && c.bid === pending.amt) { pending = null; toast(`Bid accepted: ${money(c.bid)}`, true); navigator.vibrate?.([20, 40, 20]); return; }
  if (c.lead && c.lead !== myTeam && c.bid >= pending.amt) { pending = null; toast(`${team(c.lead)?.name || 'Another team'} got there first`); return; }
  if (Date.now() - pending.t > 5000) { pending = null; toast('Your bid wasn’t picked up. Ask the auctioneer to keep the auction screen open.'); }
}

// Sold / unsold news, shown once as a message.
function checkFlash() {
  const f = L.flash;
  if (!f || f.t === flashKey) return;
  flashKey = f.t;
  if (flashAt === 0 && Math.abs(Date.now() - f.t) > 30000) { flashAt = 1; return; } // old news on first load
  flashAt = Date.now();
  if (f.k === 'sold') {
    const ft = team(f.team);
    if (f.team === myTeam) { toast(`You bought ${f.name} for ${money(f.price)}!`, true); navigator.vibrate?.([30, 60, 30, 60, 30]); }
    else toast(`${f.name} sold to ${ft ? ft.name : 'another team'} for ${money(f.price)}`);
  } else toast(`${f.name} went unsold`);
}

/* ---------- bidding ---------- */
function startRing(ms) {
  const ring = $('cdRing');
  ring.style.transition = 'none'; ring.style.strokeDashoffset = '0';
  void ring.getBoundingClientRect();
  ring.style.transition = `stroke-dashoffset ${ms}ms linear`; ring.style.strokeDashoffset = '100';
}
async function placeBid() {
  if (!L || $('bidBtn').className !== 'bid live') return;
  const c = L.current, amt = nextBid(), ms = coolMs();
  coolUntil = Date.now() + ms;
  pending = {amt, pkey:c.k, t:Date.now()};
  startRing(ms);
  clearTimeout(coolTimer); coolTimer = setTimeout(render, ms + 20);
  navigator.vibrate?.(25);
  render();
  try {
    await addDoc(collection(db, 'live', liveId, 'bids'), {team:myTeam, token, amt, pkey:c.k, at:serverTimestamp()});
  } catch (err) {
    console.error(err);
    pending = null; coolUntil = 0; render();
    toast(err && err.code === 'permission-denied'
      ? 'The bid was refused by the database. Ask the auctioneer to check the Firestore rules, or for a new link.'
      : `Your bid didn’t send (${(err && err.code) || 'network'}). Check your internet and try again.`);
  }
}
$('bidBtn').addEventListener('click', placeBid);
// a new version was published: reload, but only between players so no bid is interrupted
let reloadWhenFree = null;
watchVersion(new URL(import.meta.url).searchParams.get('v'), v => { reloadWhenFree = v; if (!L || !L.current) reloadFresh(v); });
setInterval(() => { if (reloadWhenFree && (!L || !L.current) && !pending) reloadFresh(reloadWhenFree); }, 2000);
watchPhotos();
$('moreBtn').addEventListener('click', () => $('squad').scrollIntoView({behavior:'smooth'}));
$('topBtn').addEventListener('click', () => scrollTo({top:0, behavior:'smooth'}));
setInterval(() => { if (L && pending) render(); }, 1000);

/* ---------- start ---------- */
if (!token) showMsg('This link is incomplete. Ask the auctioneer to send your team’s bid link again.');
else {
  getDoc(doc(db, 'capLinks', token)).then(snap => {
    if (!snap.exists()) return showMsg('This bid link is no longer active. Ask the auctioneer for a new one.');
    ({liveId, team:myTeam} = snap.data());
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
      ? 'The auction’s database rules need updating. Ask the auctioneer to paste the latest rules into Firebase.'
      : 'Could not connect. Check your internet and reload the page.');
  });
}
addEventListener('hashchange', () => location.reload());
