// The organiser view (app.html?admin): everyone who has signed in, and every auction they've made, with all the
// details. Only the organiser's account gets anything back (worker.js checks on every request).
// Looking is read-only and invisible: the pages fetch copies over /api/admin and never touch the auction or open
// its live connection, so the owner sees nothing. Edits happen only after "Edit details", and are saved only when
// the organiser confirms the list of changes; the server refuses the save if the auction changed meanwhile.
// Addresses: ?admin (all accounts) · ?admin&u=<account> (their auctions) · ?admin&u=<account>&x=<auction>
// (&t=1 jumps to the auction's transfer form).
// Transfer hands an auction to an email: it moves into that account, which can then do everything with it; the
// organiser keeps managing it (Shared by you on My auctions) until they take it back, step away, or the owner removes them.
// Visitors (on the all-accounts page): total visits and unique visitors, all time and for today, 7 and 30 days.
import { adminUsers, adminAuctions, adminSaveAuction, adminTransfer, adminTakeBack, adminLeave, adminVisits } from './cloud-auth.js?v=202701021847';

const ROLES = ['Batter', 'Bowler', 'All-rounder', 'Wicket-keeper'];

export function createAdminView(ctx) {
  const {$, esc, withUnit, setHTML, route, tip, me} = ctx;
  let xferEmail = '', xferMsg = '', xferBad = false, xferBusy = false, focusedFor = '';
  let confirmAct = 'save';     // what the confirmation dialog's Yes does: save | transfer | back | leave
  let users = null, usersErr = '', usersLoading = false;
  let visits = null, visitsErr = '', visitsLoading = false;
  const byUid = {};            // account id -> {list, err, loading}
  let shell = '';              // which page's frame is drawn, so typing in the search box isn't interrupted
  let q = '';
  let editing = null;          // {uid, id, base, draft}
  let saveErr = '', saving = false;

  const fmtDate = ts => ts ? new Date(ts).toLocaleString('en-IN', {day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit'}) : '–';
  const day = ts => ts ? new Date(ts).toLocaleDateString('en-IN', {day:'numeric', month:'short', year:'numeric'}) : '–';
  function ago(ts) {
    if (!ts) return 'never';
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 86400 * 7) return Math.floor(s / 86400) + ' d ago';
    return day(ts);
  }
  const via = v => v === 'google' ? 'with Google' : v === 'code' ? 'with an email code' : v === 'password' ? 'with a password (before codes)' : '';
  const params = () => { const u = new URLSearchParams(location.search); return {u:u.get('u') || '', x:u.get('x') || '', t:u.get('t') === '1'}; };
  function nav(u, x) {
    history.pushState(null, '', '?admin' + (u ? '&u=' + encodeURIComponent(u) : '') + (x ? '&x=' + encodeURIComponent(x) : ''));
    editing = null; saveErr = ''; xferEmail = ''; xferMsg = ''; xferBad = false;
    route();
    window.scrollTo(0, 0);
  }

  async function loadUsers() {
    if (usersLoading) return;
    usersLoading = true; usersErr = '';
    try { users = await adminUsers(); } catch (e) { usersErr = e.status === 403 ? 'Only the organiser can open this page.' : 'Couldn’t load the accounts: ' + (e.message || e); }
    usersLoading = false;
    route();
  }
  async function loadVisits() {
    if (visitsLoading) return;
    visitsLoading = true; visitsErr = '';
    try { visits = await adminVisits(); } catch (e) { visitsErr = e.status === 403 ? 'Only the organiser can see these.' : 'Couldn’t load the visit counts: ' + (e.message || e); }
    visitsLoading = false;
    route();
  }
  // Signed out, or someone else signed in on this page: nothing the organiser saw stays in the page.
  function forget() {
    users = null; usersErr = ''; visits = null; visitsErr = ''; editing = null; q = ''; shell = '';
    for (const k of Object.keys(byUid)) delete byUid[k];
    const b = $('adminBody'); if (b) { b.innerHTML = ''; b._h = null; }
  }
  async function loadAuctions(uid) {
    const st = byUid[uid] || (byUid[uid] = {list:null, err:'', loading:false});
    if (st.loading) return;
    st.loading = true; st.err = '';
    try { st.list = await adminAuctions(uid); } catch (e) { st.err = 'Couldn’t load the auctions: ' + (e.message || e); }
    st.loading = false;
    route();
  }
  const userOf = uid => (users || []).find(x => x.uid === uid);

  // ---------- the money a team has left (same sums as the control panel) ----------
  const added = (a, id) => (a.purseAdds || []).reduce((s, x) => s + (x.all || (x.teams || []).includes(id) ? x.amt : 0), 0);
  const spent = (a, id) => (a.sold || []).filter(x => x.team === id).reduce((s, x) => s + (x.price || 0), 0);
  const status = a => a.phase === 'auction' ? `Live · ${(a.sold || []).length} sold` : a.phase === 'ended' ? `Ended · ${(a.sold || []).length} sold` : 'Setting up';

  function render() {
    const {u, x} = params();
    if (!users && !usersErr) loadUsers();
    if (x && u) return renderAuction(u, x);
    if (u) return renderUser(u);
    return renderUsers();
  }

  // ---------- all accounts ----------
  function renderUsers() {
    $('admH').textContent = 'Organiser view';
    $('admLead').textContent = 'Only you can see this page. Looking at an account or an auction changes nothing, and nobody is told.';
    setHTML($('admCrumbs'), '');
    if (shell !== 'users') {
      shell = 'users';
      loadVisits(); // fresh counts each time this page is opened
      $('adminBody')._h = null; // drawn directly here, so setHTML mustn't trust its memory of the last drawing
      $('adminBody').innerHTML = `<div class="card" id="admVisitsCard"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Visitors</h2><button type="button" data-adm="vrefresh">Refresh</button></div>
        <div id="admVisits"></div></div>
        <div class="card"><div class="stats" id="admStats"></div></div>
        <div class="card"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Accounts</h2><button type="button" data-adm="refresh">Refresh</button></div>
        <input id="admSearch" type="search" placeholder="Search by email" aria-label="Search accounts by email" style="margin-bottom:12px">
        <div class="alist" id="admUsers"></div></div>`;
      $('admSearch').value = q;
    }
    setHTML($('admVisits'), visitsHTML());
    if (usersErr) return setHTML($('admUsers'), `<p class="msg bad">${esc(usersErr)}</p>`);
    if (!users) return setHTML($('admUsers'), '<p class="empty">Loading accounts…</p>');
    const week = Date.now() - 7 * 86400000;
    const total = users.reduce((s, x) => s + (x.auctions || 0), 0);
    setHTML($('admStats'), [
      [users.length, users.length === 1 ? 'account' : 'accounts'],
      [users.filter(x => x.last > week).length, 'signed in this week'],
      [users.filter(x => x.created > week).length, 'new this week'],
      [total, total === 1 ? 'auction' : 'auctions']
    ].map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join(''));
    const list = users.filter(x => !q || (x.email || '').includes(q.toLowerCase()))
      .sort((a, b) => (b.last || b.created || 0) - (a.last || a.created || 0));
    setHTML($('admUsers'), list.map(x => `<div class="urow"><div><h3>${esc(x.email)}${x.admin ? '<span class="tag">You</span>' : ''}</h3>
      <p class="note">Joined ${esc(day(x.created))} · last signed in ${esc(ago(x.last))} ${esc(via(x.via))} · ${x.auctions == null ? '?' : x.auctions} auction${x.auctions === 1 ? '' : 's'}${x.active ? ' · last active ' + esc(ago(x.active)) : ''}</p></div>
      <div class="acts"><button type="button" class="pri" data-au="${esc(x.uid)}">View auctions</button></div></div>`).join('') || `<p class="empty">${q ? 'No account matches that search.' : 'No accounts yet.'}</p>`);
  }

  // total visits and unique visitors (worker.js → Visits says exactly how they're counted)
  function visitsHTML() {
    if (visitsErr) return `<p class="msg bad">${esc(visitsErr)}</p>`;
    if (!visits) return '<p class="empty">Loading visit counts…</p>';
    const n = x => Number(x || 0).toLocaleString('en-IN');
    const rows = [['Today', visits.today], ['Last 7 days', visits.week], ['Last 30 days', visits.month]];
    return `<div class="stats"><div class="stat"><b>${n(visits.all.visits)}</b><span>total visits</span></div><div class="stat"><b>${n(visits.all.visitors)}</b><span>unique visitors</span></div></div>
      <div class="tscroll" style="margin-top:12px"><table class="atbl"><thead><tr><th></th><th class="r">Visits</th><th class="r">Unique visitors</th></tr></thead>
      <tbody>${rows.map(([l, x]) => `<tr><td>${l}</td><td class="r">${n(x && x.visits)}</td><td class="r">${n(x && x.visitors)}</td></tr>`).join('')}</tbody></table></div>
      <p class="note" style="margin:12px 0 0">${visits.since ? `Counting since ${esc(day(Date.parse(visits.since + 'T00:00:00+05:30')))}.` : 'No visits counted yet.'} A visit is one sitting: a new one starts after 30 minutes away. Each browser counts as one visitor, so someone on a phone and a laptop counts twice. Your own visits, from any browser where you’ve signed in, aren’t counted, and nor are search engines and link previews.</p>`;
  }

  // ---------- one account's auctions ----------
  function renderUser(uid) {
    const who = userOf(uid), st = byUid[uid];
    if (!st || (!st.list && !st.err && !st.loading)) loadAuctions(uid);
    $('admH').textContent = who ? who.email : 'Account';
    $('admLead').textContent = who ? `Joined ${day(who.created)} · last signed in ${ago(who.last)} ${via(who.via)} · ${who.signins || 0} sign-in${who.signins === 1 ? '' : 's'}` : '';
    setHTML($('admCrumbs'), `<button type="button" data-adm="home">All accounts</button><span>›</span>${esc(who ? who.email : uid)}`);
    shell = 'user:' + uid;
    if (!st || (!st.list && !st.err)) return setHTML($('adminBody'), '<div class="card"><p class="empty">Loading their auctions…</p></div>');
    if (st.err) return setHTML($('adminBody'), `<div class="card"><p class="msg bad">${esc(st.err)}</p></div>`);
    const main = st.list.filter(a => !a.backup).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const copies = st.list.filter(a => a.backup).sort((a, b) => (b.backupAt || 0) - (a.backupAt || 0));
    const row = (a, note) => `<div class="urow"><div><h3>${esc(a.name || 'Untitled auction')}</h3><p class="note">${note}${uid !== me() && (a.mgrs || []).includes(me()) ? ' · <b>you handed it over and still manage it</b>' : ''}</p></div>
      <div class="acts"><button type="button" class="pri" data-ax="${esc(a.id)}">View details</button></div></div>`;
    setHTML($('adminBody'), `<div class="card"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Auctions (${main.length})</h2><button type="button" data-adm="reload">Refresh</button></div>
      <div class="alist">${main.map(a => row(a, `${esc(status(a))} · ${(a.teams || []).length} teams · ${(a.pool || []).length} players in the list · made ${esc(day(a.created))} · last changed ${esc(ago(a.updated))}`)).join('') || '<p class="empty">They haven’t made an auction yet.</p>'}</div></div>
      ${copies.length ? `<div class="card"><h2>Saved copies (${copies.length})</h2><p class="note" style="margin:-4px 0 12px">Copies saved automatically before a reset.</p><div class="alist">${copies.map(a => row(a, `Saved ${esc(fmtDate(a.backupAt))} · ${(a.sold || []).length} sold`)).join('')}</div></div>` : ''}`);
  }

  // ---------- one auction, every detail ----------
  function renderAuction(uid, id) {
    const who = userOf(uid), st = byUid[uid];
    if (!st || (!st.list && !st.err && !st.loading)) loadAuctions(uid);
    const a0 = st && st.list ? st.list.find(a => a.id === id) : null;
    setHTML($('admCrumbs'), `<button type="button" data-adm="home">All accounts</button><span>›</span><button type="button" data-au="${esc(uid)}">${esc(who ? who.email : uid)}</button><span>›</span>${esc(a0 ? a0.name || 'Untitled auction' : 'Auction')}`);
    const key = 'auction:' + uid + ':' + id + ':' + (editing ? 'edit' : 'view');
    if (!st || (!st.list && !st.err)) { shell = key; $('admH').textContent = 'Auction'; $('admLead').textContent = ''; return setHTML($('adminBody'), '<div class="card"><p class="empty">Loading…</p></div>'); }
    if (st.err || !a0) { shell = key; $('admH').textContent = 'Auction'; $('admLead').textContent = ''; return setHTML($('adminBody'), `<div class="card"><p class="msg bad">${esc(st.err || 'This auction doesn’t exist any more.')}</p></div>`); }
    $('admH').textContent = a0.name || 'Untitled auction';
    $('admLead').textContent = `${who ? who.email + ' · ' : ''}${status(a0)} · made ${day(a0.created)} · last changed ${ago(a0.updated)}`;
    // while editing, the page is drawn once: typing only updates the draft, so nothing jumps under the cursor
    if (editing && shell === key) { setHTML($('admBar'), editBar(a0)); return; }
    if (params().t && focusedFor !== key && !a0.backup) { focusedFor = key; setTimeout(() => { const el = $('admXferEmail'); if (el) { el.scrollIntoView({block:'center'}); el.focus(); } }, 0); }
    shell = key;
    const a = editing ? editing.draft : a0, ed = !!editing;
    const money = n => esc(withUnit(n || 0, a.unit));
    const inp = (path, val, type = 'text', extra = '') => `<input data-ed="${path}" data-t="${type === 'number' ? 'num' : 'text'}" type="${type}" value="${esc(val ?? '')}"${type === 'number' ? ' min="0" inputmode="numeric"' : ''} ${extra}>`;
    const r = a.rules || {};
    const kv = [
      ['Tournament name', ed ? inp('name', a.name, 'text', 'maxlength="60"') : esc(a.name || '–')],
      ['Status', esc(status(a))],
      ['Purse per team', ed ? inp('purse', a.purse, 'number') : money(a.purse)],
      ['Bid increment', ed ? inp('inc', a.inc, 'number') : money(a.inc)],
      ['Money unit', ed ? inp('unit', a.unit, 'text', 'maxlength="12"') : esc(a.unit || '–')],
      ['Minimum players per team', ed ? inp('rules.minPlayers', r.minPlayers || 0, 'number') : esc(r.minPlayers || 'Not set')],
      ['Keep aside per player still needed', ed ? inp('rules.minPrice', r.minPrice || 0, 'number') : (r.minPrice ? money(r.minPrice) : 'Not set')],
      ['Maximum players per team', ed ? inp('rules.maxPlayers', r.maxPlayers || 0, 'number') : esc(r.maxPlayers || 'Not set')],
      ['Bid steps', (a.incTiers || []).length ? esc((a.incTiers || []).map(t => `from ${withUnit(t.from, a.unit)}: +${withUnit(t.inc, a.unit)}`).join(', ')) : 'Same step for every bid'],
      ['Players in the list', String((a.pool || []).length)],
      ['Sold', String((a.sold || []).length)],
      ['Unsold', String((a.unsold || []).length)],
      ['Up for bidding now', a.current ? esc(a.current.name) + (a.current.lead ? ` · ${money(a.current.bid)} by ${esc((a.teams.find(t => t.id === a.current.lead) || {}).name || '')}` : '') : 'Nobody'],
      ['Theme', esc(a.theme || 'royal')],
      ['Made', esc(fmtDate(a.created))],
      ['Last changed', esc(fmtDate(a.updated))]
    ];
    const teamName = tid => (a.teams.find(t => t.id === tid) || {}).name || '–';
    const teamsRows = (a.teams || []).map((t, i) => `<tr><td>${ed ? inp(`teams.${i}.name`, t.name, 'text', 'maxlength="40"') : `<span class="dot" style="--c:${esc(t.color || '#888')}"></span>${esc(t.name)}`}</td>
      ${ed ? `<td><input data-ed="teams.${i}.color" data-t="text" type="color" value="${esc(t.color || '#888888')}" aria-label="Colour of ${esc(t.name)}"></td>` : ''}
      <td class="r">${(a.sold || []).filter(x => x.team === t.id).length}</td><td class="r">${money(spent(a, t.id))}</td><td class="r">${money((a.purse || 0) + added(a, t.id) - spent(a, t.id))}</td></tr>`).join('');
    const soldRows = (a.sold || []).slice().sort((x, y) => (x.t || 0) - (y.t || 0)).map((x, i) => `<tr><td class="r">${i + 1}</td><td>${esc(x.name)}</td><td>${esc(x.role || '')}</td><td>${esc(teamName(x.team))}</td><td class="r">${money(x.price)}</td></tr>`).join('');
    const unsoldRows = (a.unsold || []).map((x, i) => `<tr><td class="r">${i + 1}</td><td>${esc(x.name)}</td><td>${esc(x.role || '')}</td><td class="r">${money(x.base)}</td></tr>`).join('');
    const soldBy = new Map((a.sold || []).filter(x => x.pid).map(x => [x.pid, x]));
    const unsoldBy = new Set((a.unsold || []).filter(x => x.pid).map(x => x.pid));
    const roleSel = (i, v) => `<select data-ed="pool.${i}.role" data-t="text">${['', ...ROLES, ...(v && !ROLES.includes(v) ? [v] : [])].map(o => `<option value="${esc(o)}"${o === (v || '') ? ' selected' : ''}>${esc(o || '–')}</option>`).join('')}</select>`;
    const anyUnavail = (a.pool || []).some(p => p.unavail);
    const poolRows = (a.pool || []).map((p, i) => {
      const s = soldBy.get(p.id);
      const where = s ? `Sold to ${esc(teamName(s.team))} for ${money(s.price)}` : unsoldBy.has(p.id) ? 'Unsold' : a.current && a.current.pid === p.id ? 'Up now' : 'Not yet';
      return `<tr><td class="r">${p.sn || i + 1}</td><td>${ed ? inp(`pool.${i}.name`, p.name, 'text', 'maxlength="60"') : esc(p.name)}</td><td>${ed ? roleSel(i, p.role) : esc(p.role || '')}</td>
        <td class="r">${ed ? inp(`pool.${i}.base`, p.base, 'number', 'style="width:110px"') : (p.base != null && p.base !== '' ? money(p.base) : '–')}</td>
        <td>${ed ? inp(`pool.${i}.details`, p.details, 'text') : esc(p.details || '')}</td>${anyUnavail ? `<td>${esc(p.unavail || '')}</td>` : ''}<td>${where}</td></tr>`;
    }).join('');
    const tbl = (head, rows, empty) => rows ? `<div class="tscroll"><table class="atbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="empty">${empty}</p>`;
    setHTML($('adminBody'), `<div id="admBar">${ed ? editBar(a0) : ''}</div>
      <div class="card"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:14px"><h2 style="margin:0">Details</h2>
        ${ed ? '' : `<div class="acts"><button type="button" data-adm="reload">Refresh</button><button type="button" data-adm="edit">Edit details</button></div>`}</div>
        <div class="kv">${kv.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div></div>
      ${ed || a0.backup ? '' : whoCard(uid, a0)}
      <div class="card"><h2>Teams (${(a.teams || []).length})</h2>${tbl(`<th>Team</th>${ed ? '<th>Colour</th>' : ''}<th class="r">Players</th><th class="r">Spent</th><th class="r">Purse left</th>`, teamsRows, 'No teams.')}</div>
      <div class="card"><h2>Sold (${(a.sold || []).length})</h2>${tbl('<th class="r">#</th><th>Player</th><th>Role</th><th>Team</th><th class="r">Price</th>', soldRows, 'Nobody sold yet.')}</div>
      <div class="card"><h2>Unsold (${(a.unsold || []).length})</h2>${tbl('<th class="r">#</th><th>Player</th><th>Role</th><th class="r">Base price</th>', unsoldRows, 'Nobody unsold.')}</div>
      <div class="card"><h2>Players list (${(a.pool || []).length})</h2>${tbl(`<th class="r">No.</th><th>Player</th><th>Role</th><th class="r">Base price</th><th>Details</th>${anyUnavail ? '<th>Unavailable</th>' : ''}<th>Status</th>`, poolRows, 'No players list uploaded.')}</div>`);
  }
  // who runs this auction, and handing it to someone else
  function whoCard(uid, a0) {
    const mine = uid === me(), managed = !mine && (a0.mgrs || []).includes(me());
    const owner = (userOf(uid) || {}).email || 'this account';
    return `<div class="card" id="admWho"><h2>Who runs it</h2>
      <p class="note" style="margin:-4px 0 12px">${mine ? 'It’s in your own account.' : `It’s in <b>${esc(owner)}</b>’s account.`}${managed ? ' You handed it to them and can still manage it.' : ''}</p>
      ${managed ? `<div class="acts" style="margin-bottom:16px"><button type="button" class="pri" data-adm="openm">Open it</button><button type="button" data-adm="back"${xferBusy ? ' disabled' : ''}>Take it back</button><button type="button" class="danger" data-adm="leave"${xferBusy ? ' disabled' : ''}>Step away</button></div>` : ''}
      <form id="admXfer" class="xfer" novalidate>
        <label for="admXferEmail"><b>Transfer it to someone</b></label>
        <p class="note" style="margin:2px 0 8px">It moves into the account for this email (made for them if they’ve never signed in). They can do everything with it, including deleting it and removing your access. You keep access, under Shared by you on My auctions. Captain links, the projector and the live sheet keep working.</p>
        <div class="xrow"><input id="admXferEmail" type="email" autocomplete="off" placeholder="their@email.com" value="${esc(xferEmail)}" aria-describedby="admXferMsg"><button type="submit" class="go"${xferBusy ? ' disabled' : ''}>${xferBusy ? 'Working…' : 'Transfer'}</button></div>
        <p class="msg${xferBad ? ' bad' : ''}" id="admXferMsg" role="status">${esc(xferMsg)}</p>
      </form></div>`;
  }
  const xferErr = e => ({'auth/invalid-email':'That email doesn’t look right.', 'same-owner':'It’s already in that account.', exists:'That account already has an auction with the same id. Nothing was moved.', 'not-found':'This auction isn’t there any more. Refresh to see the latest.', 'is-copy':'Saved copies move with their auction; transfer the auction itself.'})[e.code] || 'Couldn’t do that: ' + (e.message || e);
  function ask(act, h, lead, items, yes) {
    confirmAct = act;
    $('admConfirmH').textContent = h;
    $('admConfirmLead').textContent = lead;
    setHTML($('admConfirmList'), items.map(t => `<li>${esc(t)}</li>`).join(''));
    $('admConfirmYes').textContent = yes;
    $('admConfirm').showModal();
  }
  function askTransfer() {
    const {u, x} = params(), a = (byUid[u] && byUid[u].list || []).find(y => y.id === x); if (!a) return;
    const email = xferEmail.trim().toLowerCase(), owner = (userOf(u) || {}).email || '';
    xferBad = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { xferMsg = 'Type the email of the person who should get it.'; return route(); }
    if (email === owner.toLowerCase()) { xferMsg = 'It’s already in that account.'; return route(); }
    xferMsg = ''; xferBad = false; route();
    const toMe = email === String((userOf(me()) || {}).email || '').toLowerCase();
    ask('transfer', 'Transfer this auction?', `“${a.name || 'Untitled auction'}” moves from ${owner || 'this account'} to ${email}.`,
      toMe ? ['It goes into your own auctions.', 'Captain links, the projector and the live sheet keep working.']
        : [`${email} can run it, change it, delete it and remove your access.`, 'You keep access: it’s under Shared by you on My auctions.', 'Captain links, the projector and the live sheet keep working.', ...(a.phase === 'auction' ? ['It’s live: an open control panel in the current account closes, so make sure nobody is running it right now.'] : [])],
      'Yes, transfer it');
  }
  async function doMove() {
    const {u, x} = params(), act = confirmAct;
    const a = (byUid[u] && byUid[u].list || []).find(y => y.id === x) || {};
    xferBusy = true; xferMsg = ''; xferBad = false; route();
    try {
      if (act === 'transfer') {
        const r = await adminTransfer(u, x, xferEmail.trim());
        delete byUid[u]; delete byUid[r.owner]; users = null; usersErr = '';
        xferBusy = false;
        tip(r.owner === me() ? `“${a.name || 'The auction'}” is now in your auctions.` : `Transferred to ${r.email}. You can still manage it from My auctions → Shared by you.`);
        loadUsers();
        return nav(r.owner, x);
      }
      if (act === 'back') {
        await adminTakeBack(u, x);
        delete byUid[u]; delete byUid[me()]; users = null; usersErr = '';
        xferBusy = false; tip(`“${a.name || 'The auction'}” is back in your auctions.`);
        loadUsers();
        return nav(me(), x);
      }
      if (act === 'leave') {
        await adminLeave(u, x);
        delete byUid[u];
        xferBusy = false; tip('You no longer manage it. It stays with its owner.');
        loadAuctions(u);
        return route();
      }
    } catch (e) { xferMsg = xferErr(e); xferBad = true; }
    xferBusy = false;
    route();
  }

  function editBar(a0) {
    return `<div class="editbar"><p><b>Editing ${esc((userOf(editing.uid) || {}).email || 'this account')}’s auction.</b> Nothing is saved until you tap Save changes and confirm.${a0.phase === 'auction' ? ' It’s live: if their control panel is open, it shows your changes straight away.' : ''}${saveErr ? `<br><span class="msg bad">${esc(saveErr)}</span>` : ''}</p>
      <div class="acts"><button type="button" data-adm="cancel">Cancel</button>${saveErr && /changed/.test(saveErr) ? '<button type="button" data-adm="reload">Reload it</button>' : `<button type="button" class="go" data-adm="save"${saving ? ' disabled' : ''}>${saving ? 'Saving…' : 'Save changes'}</button>`}</div></div>`;
  }

  // ---------- editing ----------
  const getAt = (o, path) => path.split('.').reduce((v, k) => v == null ? v : v[k], o);
  function setAt(o, path, val) {
    const ks = path.split('.'), last = ks.pop();
    const t = ks.reduce((v, k) => (v[k] == null ? (v[k] = {}) : v[k]), o);
    t[last] = val;
  }
  // every editable field, with a label for the confirmation list
  function fields(a) {
    const f = [['name', 'Tournament name'], ['purse', 'Purse per team'], ['inc', 'Bid increment'], ['unit', 'Money unit'],
      ['rules.minPlayers', 'Minimum players per team'], ['rules.minPrice', 'Keep aside per player'], ['rules.maxPlayers', 'Maximum players per team']];
    (a.teams || []).forEach((t, i) => { f.push([`teams.${i}.name`, `Team ${i + 1} name`], [`teams.${i}.color`, `Team ${i + 1} colour`]); });
    (a.pool || []).forEach((p, i) => { const n = `Player ${p.sn || i + 1} (${p.name})`; f.push([`pool.${i}.name`, n + ' name'], [`pool.${i}.role`, n + ' role'], [`pool.${i}.base`, n + ' base price'], [`pool.${i}.details`, n + ' details']); });
    return f;
  }
  const norm = v => v == null ? '' : String(v);
  function changes() {
    if (!editing) return [];
    return fields(editing.base).filter(([p]) => norm(getAt(editing.base, p)) !== norm(getAt(editing.draft, p)))
      .map(([p, label]) => ({label, from:norm(getAt(editing.base, p)), to:norm(getAt(editing.draft, p))}));
  }
  function askSave() {
    const ch = changes();
    if (!ch.length) { saveErr = 'Nothing has changed yet.'; return route(); }
    const d = editing.draft;
    if (!(d.purse > 0)) { saveErr = 'The purse must be more than 0.'; return route(); }
    if (!(d.inc > 0)) { saveErr = 'The bid increment must be more than 0.'; return route(); }
    if (!String(d.name || '').trim()) { saveErr = 'The tournament name can’t be empty.'; return route(); }
    if ((d.teams || []).some(t => !String(t.name || '').trim())) { saveErr = 'Every team needs a name.'; return route(); }
    saveErr = '';
    confirmAct = 'save';
    $('admConfirmH').textContent = 'Save these changes?';
    $('admConfirmYes').textContent = 'Yes, save changes';
    $('admConfirmLead').textContent = `${ch.length} change${ch.length === 1 ? '' : 's'} to “${editing.base.name || 'Untitled auction'}”, owned by ${(userOf(editing.uid) || {}).email || 'this account'}. They’ll see these in their auction.`;
    setHTML($('admConfirmList'), ch.map(c => `<li><b>${esc(c.label)}:</b> ${esc(c.from || '(empty)')} → ${esc(c.to || '(empty)')}</li>`).join(''));
    $('admConfirm').showModal();
  }
  async function doSave() {
    $('admConfirm').close();
    if (!editing || saving) return;
    saving = true; route();
    const {uid, id, base} = editing;
    const data = JSON.parse(JSON.stringify(editing.draft));
    data.rev = (base.rev || 0) + 1;
    data.updated = Date.now();
    try {
      await adminSaveAuction(uid, id, data, base.rev || 0);
      const st = byUid[uid];
      if (st && st.list) st.list = st.list.map(a => a.id === id ? Object.assign({id}, data) : a);
      editing = null; saveErr = '';
      tip('Saved. Their auction now has your changes.');
    } catch (e) {
      saveErr = e.code === 'changed' ? 'Not saved: the auction changed while you were editing (they may be using it right now). Reload it to get the latest, then make your edit again.' : 'Not saved: ' + (e.message || e);
    }
    saving = false;
    route();
  }

  // ---------- clicks and typing ----------
  document.addEventListener('click', e => {
    if (!e.target.closest('#adminView')) return;
    const b = e.target.closest('button'); if (!b) return;
    const {u, x} = params();
    if (b.dataset.au) return nav(b.dataset.au);
    if (b.dataset.ax) return nav(u, b.dataset.ax);
    const act = b.dataset.adm;
    if (act === 'home') return nav();
    if (act === 'refresh') { users = null; usersErr = ''; loadUsers(); return route(); }
    if (act === 'vrefresh') { visitsErr = ''; loadVisits(); return route(); }
    if (act === 'reload') { if (u) { delete byUid[u]; editing = null; saveErr = ''; loadAuctions(u); } return route(); }
    if (act === 'edit') {
      const a = (byUid[u] && byUid[u].list || []).find(y => y.id === x);
      if (a) { editing = {uid:u, id:x, base:JSON.parse(JSON.stringify(a)), draft:JSON.parse(JSON.stringify(a))}; saveErr = ''; }
      return route();
    }
    if (act === 'cancel') { editing = null; saveErr = ''; return route(); }
    if (act === 'openm') { history.pushState(null, '', '?a=' + encodeURIComponent(x) + '&o=' + encodeURIComponent(u)); return route(); }
    if (act === 'back' || act === 'leave') {
      const a = (byUid[u] && byUid[u].list || []).find(y => y.id === x) || {}, owner = (userOf(u) || {}).email || 'its owner';
      return act === 'back'
        ? ask('back', 'Take this auction back?', `“${a.name || 'Untitled auction'}” moves from ${owner} back to your account.`, [`It leaves ${owner}’s auctions.`, 'Captain links, the projector and the live sheet keep working.'], 'Yes, take it back')
        : ask('leave', 'Step away from this auction?', `“${a.name || 'Untitled auction'}” stays with ${owner}.`, ['It leaves your Shared by you list and you stop managing it.', 'You can still see it here in the organiser view.'], 'Yes, step away');
    }
    if (act === 'save') return askSave();
  });
  $('admConfirmNo').addEventListener('click', () => $('admConfirm').close());
  $('admConfirmYes').addEventListener('click', () => { if (confirmAct === 'save') return doSave(); $('admConfirm').close(); doMove(); });
  document.addEventListener('submit', e => {
    if (e.target.id !== 'admXfer') return;
    e.preventDefault();
    if (!xferBusy) askTransfer();
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'admSearch') { q = e.target.value.trim(); return route(); }
    if (e.target.id === 'admXferEmail') { xferEmail = e.target.value; return; }
    const el = e.target.closest && e.target.closest('#adminView [data-ed]');
    if (!el || !editing) return;
    const v = el.dataset.t === 'num' ? (el.value === '' ? 0 : Number(el.value)) : el.value;
    setAt(editing.draft, el.dataset.ed, el.dataset.t === 'num' && !Number.isFinite(v) ? 0 : v);
  });
  document.addEventListener('change', e => {
    const el = e.target.closest && e.target.closest('#adminView select[data-ed]');
    if (el && editing) setAt(editing.draft, el.dataset.ed, el.value);
  });

  return {render, forget};
}
