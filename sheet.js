// Live players sheet (sheet.html#<liveId>): view-only, updates as the auction goes.
import { getFirestore, doc, onSnapshot } from './cloud-db.js?v=202612272232';
import { themeFor, esc, fmt, watchVersion, reloadFresh, withUnit, showLogo, squadLimits, whileVisible, photoTag, photoUrls, watchPhotos, initials, teamLogoUrls, squadSort, tintOn, cleanTint, DEFAULT_TINT} from './shared.js?v=202612272232';

const db = getFirestore();
const $ = id => document.getElementById(id);
// the invite strip shows the address the sheet is served from, so it stays right if the site moves to its own domain
if ($('promoLink') && location.hostname.includes('.')) $('promoLink').textContent = location.host;
const id = decodeURIComponent(location.hash.slice(1)).trim();
let L = null, P = null, lastAt = 0;
let filter = 'all', teamF = '', query = '';
// Players (the full list) or Squads (a card per team); remembered on this device
let view = 'players';
try { if (localStorage.getItem('ca.sheetView') === 'squads') view = 'squads'; } catch (e) {}
let lastBidKey = '';

function showMsg(t) { $('msgText').textContent = t; $('msg').classList.remove('hide'); $('page').classList.add('hide'); }
function setHTML(el, h) { if (el._h !== h) { el.innerHTML = h; el._h = h; } }
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const unText = u => /^(not\s+available|unavailable)/i.test(u) ? u : `Unavailable: ${u}`;

let logoSub = null, logoSubId = null;
let tlUrls = {}; // team logos (blob: URLs), sent by the room with the rest
let liveMode = false, roomLogo = null; // liveMode: the Cloudflare room is feeding the sheet (players list and logo too)
function syncLogo() {
  if (liveMode) {
    if (logoSub) { logoSub(); logoSub = null; logoSubId = null; }
    showLogo(roomLogo);
    return;
  }
  const want = L.logoId || null;
  if (want === logoSubId) return;
  if (logoSub) logoSub();
  logoSub = null; logoSubId = want; showLogo(null);
  if (want) logoSub = onSnapshot(doc(db, 'live', want), s => showLogo(s.exists() ? s.data().logo : null), () => {});
}

function rows() {
  const sold = Array.isArray(L.sold) ? L.sold : [], uns = Array.isArray(L.unsold) ? L.unsold : [], c = L.current;
  const soldBy = new Map(sold.filter(x => x.pid).map(x => [x.pid, x]));
  const unsSet = new Set(uns.filter(x => x.pid).map(x => x.pid));
  const out = (P || []).map(p => {
    const s = soldBy.get(p.id);
    const st = c && c.pid === p.id ? 'block' : s ? 'sold' : unsSet.has(p.id) ? 'uns' : 'left';
    return Object.assign({st, team:s ? s.team : null, price:s ? s.price : null}, p);
  }).sort((a, b) => a.sn - b.sn);
  // players typed in by hand (not on the uploaded list)
  for (const x of sold) if (!x.pid) out.push({sn:null, name:x.name, role:x.role, st:'sold', team:x.team, price:x.price, hk:'s:' + (x.t || 0)});
  for (const x of uns) if (!x.pid) out.push({sn:null, name:x.name, role:x.role, st:'uns', hk:'u:' + (x.t || 0)});
  if (c && !c.pid) out.push({sn:null, name:c.name, role:c.role, details:c.details, photo:c.photo || '', st:'block', hk:'c:'});
  for (const r of out) if (!r.hk) r.hk = 'p:' + r.id;
  return out;
}

function render() {
  if (!L || P === null) return;
  $('msg').classList.add('hide'); $('page').classList.remove('hide');
  const th = themeFor(L.theme, L.themeCustom);
  document.documentElement.style.setProperty('--field', th.field);
  document.documentElement.style.setProperty('--accent', th.accent);
  document.querySelector('meta[name=theme-color]').content = th.field;
  document.title = `${L.name || 'Auction'}: live players sheet`;
  $('sTitle').textContent = L.name || 'Player auction';
  syncLogo();
  const team = tid => (L.teams || []).find(t => t.id === tid);
  const tdot = t => tlUrls[t.id] ? `<img class="tlo" src="${tlUrls[t.id]}" alt="">` : '<i></i>';
  const money = n => withUnit(n, L.unit);
  $('thPrice').textContent = L.unit ? `Price (${L.unit})` : 'Price';

  // on the block now (or, between players, the last result), with the trail of bids
  const pick = pid => (pid && (P || []).find(p => p.id === pid)) || null;
  const bigFace = (name, photo) => `<span class="av" data-i="${esc(initials(name))}"${zoomable(name, photo)}>${photo ? photoTag(photo, 'ph', '', 200).replace('<img ', '<img decoding="async" ') : ''}</span>`;
  const trailHTML = (base, trail, label, key) => trail && trail.length ? bidsHTML(base, trail, label, key) : '';
  const c = L.current, last = !c && L.phase === 'auction' ? L.last : null, ended = L.phase === 'ended';
  let lotCls = '', lot = '';
  if (ended) {
    // ended on the control panel: the top says so, with the final counts
    const sc = Array.isArray(L.sold) ? L.sold.length : 0, uc = Array.isArray(L.unsold) ? L.unsold.length : 0;
    lotCls = ' done';
    lot = `<div class="lot-main"><span class="done-ic" aria-hidden="true">✓</span>
      <div class="lot-who"><small>Final result</small><h2>Auction completed</h2><p>${sc} player${sc === 1 ? '' : 's'} sold · ${uc} unsold. ${view === 'squads' ? 'Each team’s final squad is below.' : 'Tap Squads to see each team’s final squad.'}</p></div></div>`;
  } else if (c) {
    const pp = pick(c.pid), lt = c.lead && team(c.lead);
    lot = `<div class="lot-main">${bigFace(c.name, c.photo || (pp && pp.photo) || '')}
      <div class="lot-who"><small>On the block${c.sn ? ` · No. ${esc(c.sn)}` : ''}</small><h2>${esc(c.name)}</h2><p>${[c.role, c.details || (pp && pp.details)].filter(Boolean).map(esc).join(' · ')}</p></div>
      <div class="lot-bid">${lt ? `<small>Current bid</small><b id="sBid">${esc(money(c.bid))}</b><span class="tm" style="--tc:${esc(lt.color)}">${tdot(lt)}${esc(lt.name)}</span>`
        : `<small>Base price</small><b>${esc(money(c.base))}</b><span class="wait">Waiting for the first bid</span>`}</div></div>${trailHTML(c.base, c.trail, 'Leading', 'c|' + c.name)}`;
  } else if (last) {
    const pp = pick(last.pid), lt = last.team && team(last.team), sold = last.kind === 'sold';
    lotCls = sold ? ' sold' : ' uns';
    lot = `<div class="lot-main">${bigFace(last.name, pp && pp.photo || '')}
      <div class="lot-who"><small>${sold ? 'Sold' : 'Unsold'}${pp && pp.sn ? ` · No. ${esc(pp.sn)}` : ''}</small><h2>${esc(last.name)}</h2><p>${[last.role, pp && pp.details].filter(Boolean).map(esc).join(' · ')}</p></div>
      <div class="lot-bid">${sold ? `<small>Sold for</small><b>${esc(money(last.price))}</b>${lt ? `<span class="tm" style="--tc:${esc(lt.color)}">${tdot(lt)}${esc(lt.name)}</span>` : ''}`
        : `<small>Base price</small><b>${esc(money(last.base || 0))}</b><span class="wait">No bids</span>`}</div></div>${sold ? trailHTML(last.base || 0, last.trail, 'Sold', 'l|' + last.name + '|' + (last.t || 0)) : ''}`;
  }
  const blk = $('sBlock'), before = blk._h;
  blk.className = 'lot' + lotCls + (lot ? '' : ' hide') + (lot.includes('class="bids') ? ' hasbids' : '');
  setHTML(blk, lot);
  if (blk._h !== before) {
    const key = c && c.lead ? `${c.name}|${c.bid}` : '';
    if (key && key !== lastBidKey && $('sBid')) { const b = $('sBid'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
    lastBidKey = key;
  }

  // Players | Squads
  $('vPlayers').setAttribute('aria-selected', String(view === 'players'));
  $('vSquads').setAttribute('aria-selected', String(view === 'squads'));
  $('playersView').classList.toggle('hide', view !== 'players');
  $('teamsSec').classList.toggle('hide', view !== 'players');
  $('squadsView').classList.toggle('hide', view !== 'squads');
  $('sNote').textContent = ended ? (view === 'squads' ? `The auction is completed. Squads list each team’s players ${L.squadOrder === 'bought' ? 'in the order they were bought' : 'most expensive first'}. Tap a player to see their bids.` : 'The auction is completed. Green rows are sold, red rows are unsold. Tap a player to see their bids.')
    : view === 'squads' ? `This page updates by itself as players are sold. Squads list each team’s players ${L.squadOrder === 'bought' ? 'in the order they were bought' : 'most expensive first'}. Tap a player to see their bids.` : 'This page updates by itself as players are sold. Green rows are sold, red rows are unsold, yellow is on the block now. Tap a player to see their bids.';

  const all = rows();
  const count = k => all.filter(r => r.st === k).length;
  setHTML($('sChips'), [['all', 'All', all.length], ['left', ended ? 'Not auctioned' : 'Yet to come', count('left') + count('block')], ['sold', 'Sold', count('sold')], ['uns', 'Unsold', count('uns')]]
    .map(([k, label, n]) => `<button type="button" class="chip ${k}${filter === k ? ' on' : ''}" data-f="${k}">${label}<b>${n}</b></button>`).join(''));

  const sel = $('sTeam');
  const opts = '<option value="">All teams</option>' + (L.teams || []).map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  if (sel._h !== opts) { sel.innerHTML = opts; sel._h = opts; sel.value = teamF; }

  // a small photo before each name, once any player has one (players without a photo get their initials)
  const pics = all.some(r => r.photo);
  const face = r => pics ? `<span class="av" data-i="${esc(initials(r.name))}"${zoomable(r.name, r.photo)}>${r.photo ? photoTag(r.photo, 'ph', '', 120).replace('<img ', '<img loading="lazy" decoding="async" ') : ''}</span>` : '';
  const q = norm(query);
  const shown = all.filter(r => (filter === 'all' || r.st === filter || (filter === 'left' && r.st === 'block'))
    && (!teamF || r.team === teamF)
    && (!q || norm(`${r.name} ${r.role} ${r.details}`).includes(q) || String(r.sn) === q));
  setHTML($('sRows'), shown.length ? shown.map(r => {
    const t = r.team && team(r.team);
    const status = {sold:'Sold', uns:'Unsold', block:'On the block', left:ended ? 'Not auctioned' : 'Yet to come'}[r.st];
    const tm = t ? `<span class="tm" style="--tc:${esc(t.color)}">${tdot(t)}${esc(t.name)}</span>` : '';
    return `<tr class="${r.st}" data-h="${esc(r.hk)}" tabindex="0"${t ? ` style="--tc:${esc(t.color)}"` : ''}>
      <td class="no">${r.sn ?? '–'}</td>
      <td class="nm"><div class="pw">${face(r)}<div><b>${esc(r.name)}</b><span class="m">${r.role ? `<span class="rl" style="margin:0">${esc(r.role)}</span>` : ''}</span>
        ${r.details ? `<span class="sub m">${esc(r.details)}</span>` : ''}${r.unavail ? `<span class="sub un m">${esc(unText(r.unavail))}</span>` : ''}</div></div></td>
      <td class="w">${esc(r.role || '')}</td>
      <td class="w">${esc(r.details || '')}</td>
      <td class="w" style="color:var(--unsInk)">${esc(r.unavail || '')}</td>
      <td class="st"><span class="pill">${status}</span><span class="m">${tm}${r.price != null ? `<span class="prm">${esc(money(r.price))}</span>` : ''}</span></td>
      <td class="w">${tm}</td>
      <td class="w pr">${r.price != null ? esc(fmt(r.price)) : ''}</td></tr>`;
  }).join('') : `<tr><td colspan="8" class="empty">${all.length ? 'No players match.' : 'No players yet.'}</td></tr>`);

  const sold = Array.isArray(L.sold) ? L.sold : [];
  const ruled = L.rules && L.rules.minPlayers > 0 && L.rules.minPrice > 0;
  $('thMax').classList.toggle('hide', !ruled);
  setHTML($('sTeams'), (L.teams || []).map(t => {
    const mine = sold.filter(x => x.team === t.id), spent = mine.reduce((a, x) => a + x.price, 0);
    const lim = squadLimits(L.rules, (L.purse || 0) + (t.extra || 0) - spent, mine.length);
    const note = t.stopped ? ' <small style="color:var(--unsInk)">· bidding stopped</small>' : lim.full ? ' <small style="color:var(--mute)">· squad full</small>' : '';
    return `<tr><td><span class="tm" style="--tc:${esc(t.color)}">${tdot(t)}${esc(t.name)}</span>${note}</td><td class="r">${mine.length}</td><td class="r">${esc(money(spent))}</td><td class="r"><b>${esc(money((L.purse || 0) + (t.extra || 0) - spent))}</b></td>${ruled ? `<td class="r">${esc(money(Math.max(0, lim.maxBid)))}</td>` : ''}</tr>`;
  }).join(''));
  if (view === 'squads') renderSquads(team, tdot, money, pick);
  renderHist(); // a player's bids, if open, stay up to date
  $('sUpd').textContent = ended ? 'Auction completed' : `Live · updated ${new Date(lastAt).toLocaleTimeString('en-IN', {hour:'numeric', minute:'2-digit', second:'2-digit'})}`;
  $('sUpd').parentElement.classList.toggle('done', ended);
}

// Squads: a card per team with purse left, spent, players bought (out of the maximum) and the squad itself
function renderSquads(team, tdot, money, pick) {
  const sold = Array.isArray(L.sold) ? L.sold : [];
  const r = L.rules || {}, maxP = r.maxPlayers > 0 ? r.maxPlayers : 0, ruled = r.minPlayers > 0 && r.minPrice > 0;
  setHTML($('squadsView'), (L.teams || []).map(t => {
    const mine = squadSort(sold.filter(x => x.team === t.id), L.squadOrder);
    const spent = mine.reduce((a, x) => a + (x.price || 0), 0), left = (L.purse || 0) + (t.extra || 0) - spent;
    const lim = squadLimits(L.rules, left, mine.length);
    const notes = [maxP ? `${Math.max(0, maxP - mine.length)} slot${maxP - mine.length === 1 ? '' : 's'} left` : '', ruled && !lim.full ? `max bid ${money(Math.max(0, lim.maxBid))}` : ''].filter(Boolean).join(' · ');
    const warn = t.stopped ? 'Bidding stopped' : lim.full ? 'Squad full' : '';
    const logo = tlUrls[t.id] ? `<span class="lg img"><img src="${tlUrls[t.id]}" alt=""></span>` : `<span class="lg">${esc(initials(t.name))}</span>`;
    return `<article class="sq" style="--tc:${esc(t.color)}">
      <div class="sq-h">${logo}<div><h3>${esc(t.name)}</h3>${warn ? `<small class="warn">${warn}${notes ? ' · ' + esc(notes) : ''}</small>` : notes ? `<small>${esc(notes)}</small>` : ''}</div></div>
      <div class="sq-n"><div><span>Purse left</span><b>${esc(money(left))}</b></div><div><span>Spent</span><b>${esc(money(spent))}</b></div><div><span>Players</span><b>${mine.length}${maxP ? `<small style="font-size:15px;color:var(--mute)">/${maxP}</small>` : ''}</b></div></div>
      ${mine.length ? `<ol>${mine.map(x => {
        const pp = pick(x.pid), photo = pp && pp.photo;
        return `<li data-h="${esc(x.pid ? 'p:' + x.pid : 's:' + (x.t || 0))}" tabindex="0"><span class="av" data-i="${esc(initials(x.name))}"${zoomable(x.name, photo)}>${photo ? photoTag(photo, 'ph', '', 120).replace('<img ', '<img loading="lazy" decoding="async" ') : ''}</span><span class="nm">${esc(x.name)}${x.role || (pp && pp.role) ? `<small>${esc(x.role || pp.role)}</small>` : ''}</span><span class="pr">${esc(money(x.price))}</span></li>`;
      }).join('')}</ol>` : '<p class="none">No players bought yet.</p>'}
    </article>`;
  }).join('') || '<p class="empty">No teams yet.</p>');
}
// ---------- bids, as plates in each team's colour ----------
// Newest first. The first plate is labelled (Leading / Sold); the base price closes the list. A long bidding war
// shows its latest BIDS_SHOWN bids and a button for the rest (open until the next player, per card).
const BIDS_SHOWN = 5;
const bidsOpen = new Set();
function plate(tid, amt, label, top) {
  const t = ((L && L.teams) || []).find(x => x.id === tid) || {name:'?', color:'#888888'};
  const {bg, ink} = tintOn('#ffffff', t.color, cleanTint(L.bidTint ?? DEFAULT_TINT));
  const logo = tlUrls[tid] ? `<img src="${tlUrls[tid]}" alt="">` : '<i></i>';
  return `<li class="bp${top ? ' top' : ''}" style="--tc:${esc(t.color)};--pb:${bg};--pi:${ink}">${logo}<span class="tn">${esc(t.name)}</span>${label ? `<em>${esc(label)}</em>` : ''}<b>${esc(withUnit(amt, L.unit))}</b></li>`;
}
function bidsHTML(base, trail, label, key, all) {
  const list = trail.slice().reverse(), open = all || bidsOpen.has(key), shown = open ? list : list.slice(0, BIDS_SHOWN);
  return `<div class="bids"><div class="bh"><span>Bids</span><span>${list.length} bid${list.length === 1 ? '' : 's'}</span></div>
    <ol>${shown.map(([tid, amt], i) => plate(tid, amt, i === 0 ? label : '', i === 0)).join('')}</ol>
    ${list.length > BIDS_SHOWN && !all ? `<button type="button" class="more" data-bids="${esc(key)}">${open ? 'Show fewer' : `Show all ${list.length} bids`}</button>` : ''}
    <p class="base">Base price ${esc(withUnit(base || 0, L.unit))}</p></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('button[data-bids]'); if (!b) return;
  const k = b.dataset.bids; bidsOpen.has(k) ? bidsOpen.delete(k) : bidsOpen.add(k); render();
});

// ---------- a player's bids, on tap ----------
// Tap a player (anywhere but their photo) in the list or a squad: their bidding war, winning bid at the top.
let histKey = null, histPushed = false, histFrom = null;
function histHTML(key) {
  const all = rows(), r = all.find(x => x.hk === key); if (!r) return null;
  const sold = Array.isArray(L.sold) ? L.sold : [], uns = Array.isArray(L.unsold) ? L.unsold : [], c = L.current;
  const t = r.team && (L.teams || []).find(x => x.id === r.team), money = n => withUnit(n, L.unit);
  let sub = '', body = '';
  if (r.st === 'sold') {
    const x = key.startsWith('p:') ? sold.find(y => y.pid === r.id) : sold.find(y => !y.pid && 's:' + (y.t || 0) === key);
    sub = `Sold to ${t ? t.name : '?'} for ${money(r.price)}`;
    body = x && x.trail && x.trail.length ? bidsHTML(x.base, x.trail, 'Sold', key, true)
      : `<div class="bids"><ol>${plate(r.team, r.price, 'Sold', true)}</ol><p class="base">The earlier bids for this player weren’t recorded.</p></div>`;
  } else if (r.st === 'block') {
    sub = 'On the block now';
    body = c && c.trail && c.trail.length ? bidsHTML(c.base, c.trail, 'Leading', key, true) : `<p class="hnote">Waiting for the first bid. Base price ${esc(money(c ? c.base : 0))}.</p>`;
  } else if (r.st === 'uns') {
    const x = key.startsWith('p:') ? uns.find(y => y.pid === r.id) : uns.find(y => !y.pid && 'u:' + (y.t || 0) === key);
    sub = 'Unsold';
    body = `<p class="hnote">Nobody bid${x && x.base != null ? ` at the base price of ${esc(money(x.base))}` : ''}.${x ? ' They may come up again later.' : ''}</p>`;
  } else {
    sub = 'Yet to come';
    body = '<p class="hnote">Not up for auction yet. Their bids will show here once they are.</p>';
  }
  return {title:(r.sn ? `No. ${r.sn} · ` : '') + r.name, sub, body};
}
function renderHist() {
  if (!histKey) return;
  const h = histHTML(histKey);
  if (!h) return closeHist();
  $('histH').textContent = h.title; $('histSub').textContent = h.sub;
  setHTML($('histBody'), h.body);
}
function openHist(key, from) {
  histKey = key; histFrom = from || null;
  renderHist();
  if (!histKey) return;
  if (!$('hist').open) $('hist').showModal();
  if (!histPushed) { try { history.pushState({hist:1}, ''); histPushed = true; } catch (e) {} }
}
function closeHist(fromBack) {
  if (!histKey && !$('hist').open) return;
  histKey = null;
  if ($('hist').open) $('hist').close();
  if (histPushed) { histPushed = false; if (!fromBack) history.back(); }
  if (histFrom && histFrom.isConnected) histFrom.focus({preventScroll:true});
  histFrom = null;
}
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  if (e.target.closest('.av[data-photo]')) return; // the photo opens the photo
  const row = e.target.closest('[data-h]'); if (!row || !L) return;
  openHist(row.dataset.h, row);
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-h]')) { e.preventDefault(); openHist(e.target.dataset.h, e.target); }
});
$('histX').addEventListener('click', () => closeHist());
$('hist').addEventListener('click', e => { if (e.target === $('hist')) closeHist(); }); // a tap outside the box
$('hist').addEventListener('cancel', e => { e.preventDefault(); closeHist(); }); // Esc
addEventListener('popstate', () => { if (histKey) closeHist(true); });

// ---------- a photo, large ----------
// Tap (or Enter on) a player's photo: it opens full screen with nothing else. The small photo shows straight
// away, then a sharp copy sized for this screen replaces it. Close with ✕, a tap outside it, Esc or Back.
function zoomable(name, photo) { return photo ? ` data-photo="${esc(photo)}" tabindex="0" role="button" aria-label="Show ${esc(name)}’s photo large"` : ''; }
let pvFrom = null, pvPushed = false, pvLoad = 0;
// as big as fits the screen; the sharp copy is never stretched past its own size (so it stays crisp)
function pvFit(img, w, h, sharp) {
  const pv = $('pv'), cs = getComputedStyle(pv);
  const maxW = pv.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), maxH = pv.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const k = Math.min(maxW / w, maxH / h, sharp ? 1 : Infinity);
  img.style.width = Math.round(w * k) + 'px'; img.style.height = Math.round(h * k) + 'px';
}
function openPhoto(av) {
  const small = av.querySelector('img');
  if (!small || small.classList.contains('broken') || !small.complete || !small.naturalWidth) return; // no photo to show: just initials
  const pv = $('pv'), img = $('pvImg'), job = ++pvLoad;
  pvFrom = av;
  img.src = small.currentSrc || small.src; img.classList.add('lo'); pv.classList.add('loading');
  pv.classList.remove('hide'); document.documentElement.style.overflow = 'hidden';
  pvFit(img, small.naturalWidth, small.naturalHeight);
  if (!pvPushed) { try { history.pushState({pv:1}, ''); pvPushed = true; } catch (e) {} }
  $('pvX').focus();
  // sharp copy: as wide as this screen shows it (at least 1200px, at most 2400px)
  const want = Math.min(2400, Math.max(1200, Math.round(Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1))));
  const urls = photoUrls(av.dataset.photo, want);
  const next = i => {
    if (i >= urls.length) { pv.classList.remove('loading'); return; } // keep the small one
    const hi = new Image();
    hi.referrerPolicy = 'no-referrer';
    hi.onload = () => {
      if (job !== pvLoad || pv.classList.contains('hide')) return;
      img.src = hi.src; img.classList.remove('lo'); pv.classList.remove('loading');
      pvFit(img, hi.naturalWidth, hi.naturalHeight, true);
    };
    hi.onerror = () => { if (job === pvLoad) next(i + 1); };
    hi.src = urls[i];
  };
  next(0);
}
function closePhoto(fromBack) {
  const pv = $('pv'); if (pv.classList.contains('hide')) return;
  pvLoad++;
  pv.classList.add('hide'); pv.classList.remove('loading');
  $('pvImg').removeAttribute('src'); $('pvImg').classList.remove('lo');
  document.documentElement.style.overflow = '';
  if (pvPushed) { pvPushed = false; if (!fromBack) history.back(); }
  if (pvFrom && pvFrom.isConnected) pvFrom.focus({preventScroll:true});
  pvFrom = null;
}
document.addEventListener('click', e => {
  const av = e.target.closest && e.target.closest('.av[data-photo]');
  if (av) openPhoto(av);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('pv').classList.contains('hide')) { e.preventDefault(); return closePhoto(); }
  const av = (e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.av[data-photo]');
  if (av) { e.preventDefault(); openPhoto(av); }
});
$('pv').addEventListener('click', e => { if (e.target !== $('pvImg')) closePhoto(); });
$('pvX').addEventListener('click', e => { e.stopPropagation(); closePhoto(); });
addEventListener('popstate', () => closePhoto(true));
addEventListener('resize', () => { const img = $('pvImg'); if (!$('pv').classList.contains('hide') && img.naturalWidth) pvFit(img, img.naturalWidth, img.naturalHeight, !img.classList.contains('lo')); });

$('vPlayers').addEventListener('click', () => { view = 'players'; try { localStorage.setItem('ca.sheetView', view); } catch (e) {} render(); });
$('vSquads').addEventListener('click', () => { view = 'squads'; try { localStorage.setItem('ca.sheetView', view); } catch (e) {} render(); });
$('sChips').addEventListener('click', e => { const b = e.target.closest('button[data-f]'); if (b) { filter = b.dataset.f; render(); } });
$('sTeam').addEventListener('change', e => { teamF = e.target.value; render(); });
$('sSearch').addEventListener('input', e => { query = e.target.value; render(); });

if (!id) showMsg('This link is incomplete. Ask the auctioneer for the live sheet link.');
else {
  // Normally the sheet comes from the auction's Cloudflare room (worker.js): one live connection that receives
  // every change, bids included, at no cost per viewer. If the room can't be reached (or hasn't heard from the
  // control panel yet), the sheet reads Firebase instead: live/<id>_board, which changes once per player.
  whileVisible(() => {
    const stopRoom = connectRoom();
    return () => { stopRoom(); useFirebase(false); };
  });
}
addEventListener('hashchange', () => location.reload());

let fb = null; // stops the Firebase listeners
function useFirebase(on) {
  if (on && !fb) {
    const fail = err => { console.error(err); if (!liveMode) showMsg('Couldn’t load the sheet. Check your internet and reload the page.'); };
    const stopBoard = onSnapshot(doc(db, 'live', id + '_board'), s => {
      if (liveMode) return;
      if (!s.exists()) return showMsg('This live sheet link isn’t active. Ask the organiser for the current link.');
      L = s.data(); lastAt = Date.now(); render();
    }, fail);
    const stopPool = onSnapshot(doc(db, 'live', id + '_pool'), s => {
      if (liveMode) return;
      P = s.exists() ? (s.data().players || []) : []; render();
    }, err => { console.error(err); if (P === null) { P = []; render(); } });
    fb = () => { stopBoard(); stopPool(); };
  }
  if (!on && fb) { fb(); fb = null; }
}

// The live connection to the room, with reconnecting and a keep-alive. Returns a function that closes it.
function connectRoom() {
  let ws = null, closed = false, tries = 0, retryTimer = null, fallbackTimer = null, lastMsg = 0, heard = false;
  const fallback = () => { clearTimeout(fallbackTimer); fallbackTimer = setTimeout(() => { if (!liveMode) useFirebase(true); }, 4000); };
  const open = () => {
    if (closed) return;
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/sheet/${encodeURIComponent(id)}/ws`); }
    catch (e) { useFirebase(true); return; }
    lastMsg = Date.now();
    ws.onmessage = e => {
      lastMsg = Date.now();
      if (e.data === 'pong') return;
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      tries = 0; heard = true;
      if (m.closed) { closed = true; liveMode = false; useFirebase(false); clearTimeout(fallbackTimer); try { ws.close(); } catch (err) {} return showMsg('This live sheet link has been replaced. Ask the organiser for the new link.'); }
      if (m.state) { L = m.state; lastAt = Date.now(); liveMode = true; useFirebase(false); clearTimeout(fallbackTimer); }
      else if (m.hello) { liveMode = false; useFirebase(true); } // the room is empty so far: Firebase until it fills
      if (m.pool) P = m.pool;
      if ('logo' in m) roomLogo = m.logo || null;
      if ('tlogos' in m) tlUrls = teamLogoUrls(m.tlogos || {});
      if (liveMode && P === null) P = [];
      if (L) render();
    };
    ws.onclose = () => {
      if (closed) return;
      liveMode = false;
      if (heard) fallback(); else useFirebase(true); // never reached the room: straight to Firebase
      retryTimer = setTimeout(open, Math.min(30000, 1000 * 2 ** tries++));
    };
  };
  const keepAlive = setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    if (Date.now() - lastMsg > 75000) { try { ws.close(); } catch (e) {} return; } // silent connection: start again
    try { ws.send('ping'); } catch (e) {}
  }, 30000);
  fallback(); // if nothing has arrived in 4 seconds, show the sheet from Firebase meanwhile
  open();
  return () => { closed = true; liveMode = false; clearTimeout(retryTimer); clearTimeout(fallbackTimer); clearInterval(keepAlive); try { ws && ws.close(); } catch (e) {} };
}
watchPhotos();
watchVersion(new URL(import.meta.url).searchParams.get('v'), v => reloadFresh(v));
