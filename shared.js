// Shared by the auctioneer app (app.js) and the captains' bid page (captain.js).

export const THEMES = [
  {id:'royal',    name:'Royal blue',    field:'#163d8f', field2:'#0a1c45', glow:'#2459c4', accent:'#e0312f'},
  {id:'midnight', name:'Midnight',      field:'#1f2330', field2:'#0b0c12', glow:'#353b50', accent:'#e0312f'},
  {id:'maroon',   name:'Maroon',        field:'#6d1027', field2:'#330612', glow:'#921e3b', accent:'#e8a317'},
  {id:'purple',   name:'Purple',        field:'#4a1880', field2:'#200a3d', glow:'#6b2cb3', accent:'#f2b632'},
  {id:'teal',     name:'Ocean teal',    field:'#0b5563', field2:'#052b33', glow:'#14798b', accent:'#f05a28'},
  {id:'saffron',  name:'Saffron',       field:'#a84300', field2:'#4f1f00', glow:'#d4680c', accent:'#1f3c88'},
  {id:'green',    name:'Classic green', field:'#0b4a33', field2:'#06301f', glow:'#12643f', accent:'#c8232b'},
  {id:'crimson',  name:'Crimson & gold', field:'#9b1020', field2:'#45060f', glow:'#c8243a', accent:'#f5c518'},
  {id:'emerald',  name:'Emerald',       field:'#047857', field2:'#022c22', glow:'#0a9b72', accent:'#fde047'},
  {id:'sunset',   name:'Sunset',        field:'#c2410c', field2:'#4c0f1f', glow:'#ef6b3a', accent:'#ffe066'},
  {id:'magenta',  name:'Magenta',       field:'#9d174d', field2:'#3f0820', glow:'#d02a6c', accent:'#fde047'},
  {id:'sky',      name:'Sky blue',      field:'#0369a1', field2:'#082f49', glow:'#0ea5e9', accent:'#f97316'},
  {id:'indigo',   name:'Indigo',        field:'#3730a3', field2:'#1a1650', glow:'#5048e5', accent:'#22d3ee'},
  {id:'steel',    name:'Steel grey',    field:'#334155', field2:'#0f172a', glow:'#4b5b73', accent:'#38bdf8'},
  {id:'coffee',   name:'Coffee',        field:'#5b3a29', field2:'#261710', glow:'#7f523a', accent:'#f4a261'},
  {id:'blackgold',name:'Black & gold',  field:'#1a1a1a', field2:'#050505', glow:'#333333', accent:'#d4af37'},
  {id:'charcoal', name:'Charcoal & lime', field:'#2b2f36', field2:'#101215', glow:'#424853', accent:'#84cc16'},
  {id:'bright',   name:'Bright (for daylight)', field:'#1d3557', field2:'#0f1f36', glow:'#ffffff', accent:'#d62828', light:true},
  {id:'paper',    name:'Paper (light)', field:'#7c2d12', field2:'#431407', glow:'#ffffff', accent:'#c2410c', light:true}
];
const HEX = /^#[0-9a-f]{6}$/i;
export function mix(hex, to, t) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
  return '#' + [16, 8, 0].map(s => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t).toString(16).padStart(2, '0')).join('');
}
// The colours for a theme id; "custom" is built from the auction's own main and accent colours.
export function themeFor(id, custom) {
  if (id === 'custom') {
    const field = custom && HEX.test(custom.field) ? custom.field : '#163d8f';
    const accent = custom && HEX.test(custom.accent) ? custom.accent : '#e0312f';
    return {id:'custom', name:'Custom', field, field2:mix(field, '#000000', .55), glow:mix(field, '#ffffff', .18), accent};
  }
  return THEMES.find(t => t.id === id) || THEMES[0];
}
// Text colour that reads on a given background: dark on light colours (gold, yellow, lime), white otherwise.
export function inkOn(hex) {
  if (!HEX.test(hex || '')) return '#fff';
  const n = parseInt(hex.slice(1), 16), lin = c => { c /= 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
  const L = .2126 * lin((n >> 16) & 255) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255);
  return L > .4 ? '#14171f' : '#fff';
}

// A team-coloured background: base mixed with the team's colour at pct (0–100), and the text colour that reads on it.
export const DEFAULT_TINT = 30;
export function tintOn(base, color, pct) {
  const c = HEX.test(color || '') ? color : '#888888', b = HEX.test(base || '') ? base : '#ffffff';
  const bg = mix(b, c, Math.max(0, Math.min(100, pct)) / 100);
  // dark or white text, whichever contrasts more with the background
  const n = parseInt(bg.slice(1), 16), lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
  const L = .2126 * lin((n >> 16) & 255) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255);
  return {bg, ink:1.05 / (L + .05) >= (L + .05) / .0586 ? '#fff' : '#14171f'};
}
export const cleanTint = v => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : DEFAULT_TINT; };

export const ROLE_SHORT = {'Batter':'BAT', 'Bowler':'BOWL', 'All-rounder':'AR', 'Wicket-keeper':'WK'};
// The order of players in a squad, chosen on the control panel (Projector tab): 'price' = most expensive first
// (the default), 'bought' = in the order they were bought. Takes a team's sold entries, which are kept in the
// order they were sold; ties in price stay in the order bought.
export const SQUAD_ORDERS = ['price', 'bought'];
export function squadSort(list, order) {
  const l = (list || []).map((x, i) => [x, i]);
  if (order !== 'bought') l.sort((a, b) => (b[0].price || 0) - (a[0].price || 0) || a[1] - b[1]);
  return l.map(([x]) => x);
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const fmt = n => Number(n || 0).toLocaleString('en-IN');
// Amounts with the auction's money unit: "500 pts", "50 lakh", or a currency sign in front: "₹500", "Rs 500".
const PREFIX_UNIT = /^(₹|\$|€|£|rs\.?|inr|usd)$/i;
export const unitFirst = unit => PREFIX_UNIT.test(String(unit || '').trim());
export function withUnit(n, unit) {
  const u = String(unit || '').trim(), v = fmt(n);
  if (!u) return v;
  return unitFirst(u) ? (/^[a-z]/i.test(u) ? `${u} ${v}` : `${u}${v}`) : `${v} ${u}`;
}
// Big number with a smaller unit beside it (projector, bid boxes)
export function bigAmount(n, unit, cls = 'unit') {
  const u = String(unit || '').trim(), v = esc(fmt(n));
  if (!u) return v;
  return unitFirst(u) ? `<span class="${cls} pre">${esc(u)}</span>${v}` : `${v}<span class="${cls}">${esc(u)}</span>`;
}

// Random, URL-safe id that can't be guessed (128 bits).
export function randToken() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// How much the next bid goes up by when the current bid is `amount`:
// the first price range whose "up to" covers it, otherwise the flat increment `inc`.
export function incFor(amount, tiers, inc) {
  const list = (tiers || []).filter(t => t && t.upTo > 0 && t.inc > 0).sort((a, b) => a.upTo - b.upTo);
  for (const t of list) if (amount <= t.upTo) return t.inc;
  return inc > 0 ? inc : 1;
}

// Squad rules: a team must keep enough to buy the rest of its minimum squad at the set price.
// rules = {minPlayers, minPrice, maxPlayers}; count = players bought so far (not counting the one on the block).
export function squadLimits(rules, purseLeft, count) {
  const r = rules || {}, minP = r.minPlayers > 0 ? r.minPlayers : 0, price = r.minPrice > 0 ? r.minPrice : 0;
  const need = Math.max(0, minP - count - 1); // players still to buy after this one
  const reserve = need * price;
  return {need, reserve, maxBid:purseLeft - reserve, full:r.maxPlayers > 0 && count >= r.maxPlayers};
}
export const rulesOn = r => !!r && ((r.minPlayers > 0 && r.minPrice > 0) || r.maxPlayers > 0);

// Bid cooldown, in seconds with one decimal place (0 = none, up to 30).
export const DEFAULT_COOLDOWN = 1;
export const cleanCooldown = v => {
  const n = Math.round(Number(v) * 10) / 10;
  return Number.isFinite(n) && n >= 0 && n <= 30 ? n : DEFAULT_COOLDOWN;
};

// New versions: each page knows its own version (the ?v= on its script) and checks version.json every minute.
export function watchVersion(mine, onNew, everyMs = 60000) {
  if (!mine || !/^\d+$/.test(mine)) return;
  let told = false;
  const check = async () => {
    if (told) return;
    try {
      const r = await fetch('version.json?t=' + Date.now(), {cache:'no-store'});
      if (!r.ok) return;
      const { v } = await r.json();
      if (!v || v === mine) return;
      let tried = null; try { tried = sessionStorage.getItem('reloadedFor'); } catch (e) {}
      if (tried === v) return; // already reloaded once for this version: don't loop
      told = true; onNew(v);
    } catch (e) {}
  };
  setTimeout(check, 8000); setInterval(check, everyMs);
}

// Reload with a fresh copy of the page (a new address, so no stored copy is used).
export function reloadFresh(v) {
  try { sessionStorage.setItem('reloadedFor', v); } catch (e) {}
  const u = new URL(location.href); u.searchParams.set('r', v);
  location.replace(u.href);
}

// Tournament logo: any image file → a PNG (or WebP) data URL at most 512 px across, small enough to store.
export async function makeLogo(file) {
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(file.name)) throw new Error('Choose an image file (PNG, JPG, WebP or SVG).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => bad(new Error(/hei[cf]$/i.test(file.name) ? 'This is an iPhone HEIC photo. Save it as JPG or PNG first.' : 'Couldn’t open that image. Try a PNG or JPG.'));
      i.src = url;
    });
    for (const max of [512, 384, 256]) {
      let w = img.naturalWidth || max, h = img.naturalHeight || max;
      const k = Math.min(1, max / Math.max(w, h)); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      let data = cv.toDataURL('image/png');
      if (data.length > 250000) data = cv.toDataURL('image/webp', 0.9);
      if (data.length <= 250000) return data;
    }
    throw new Error('That image is too detailed to use. Try a simpler or smaller logo.');
  } finally { URL.revokeObjectURL(url); }
}
// Team logos: small (up to 160px), so all of an auction's team logos fit in one record that every screen reads.
export async function makeTeamLogo(file) {
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(file.name)) throw new Error('Choose an image file (PNG, JPG, WebP or SVG).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => bad(new Error(/hei[cf]$/i.test(file.name) ? 'This is an iPhone HEIC photo. Save it as JPG or PNG first.' : 'Couldn’t open that image. Try a PNG or JPG.'));
      i.src = url;
    });
    for (const max of [160, 128, 96]) {
      let w = img.naturalWidth || max, h = img.naturalHeight || max;
      const k = Math.min(1, max / Math.max(w, h)); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      let data = cv.toDataURL('image/webp', 0.9);
      if (!data.startsWith('data:image/webp')) data = cv.toDataURL('image/png');
      if (data.length <= 60000) return data;
    }
    throw new Error('That image is too detailed to use. Try a simpler logo.');
  } finally { URL.revokeObjectURL(url); }
}
// data URLs → short blob: URLs, made once each, so pages can put logos into their HTML as often as they like
const blobUrls = new Map();
export function teamLogoUrls(logos) {
  const out = {};
  for (const [id, data] of Object.entries(logos || {})) {
    if (typeof data !== 'string' || !data.startsWith('data:image/')) continue;
    let u = blobUrls.get(data);
    if (!u) {
      try {
        const [head, b64] = data.split(','), mime = (head.match(/^data:([^;,]+)/) || [])[1] || 'image/png', bin = atob(b64);
        const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        u = URL.createObjectURL(new Blob([arr], {type:mime}));
      } catch (e) { u = data; }
      blobUrls.set(data, u);
    }
    out[id] = u;
  }
  return out;
}
// a team's logo as an <img> to put before its name ('' when it has none)
export const tlogo = (urls, id, cls = 'tli') => urls && id && urls[id] ? `<img class="${cls}" src="${urls[id]}" alt="">` : '';

// Put the logo (a data URL) into every <img data-logo> on the page and use it as the tab icon.
export function showLogo(data) {
  document.querySelectorAll('[data-logo]').forEach(el => {
    el.classList.toggle('hide', !data);
    const img = el.tagName === 'IMG' ? el : el.querySelector('img');
    if (img && data && img.src !== data) img.src = data;
  });
  let icon = document.querySelector('link[rel=icon]');
  if (data) { if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.appendChild(icon); } icon.href = data; }
  else if (icon) icon.remove();
}

// Photos: a Google Drive share link becomes an image address a page can show.
// (The photo must be shared in Drive as "Anyone with the link".)
export function driveId(link) {
  const s = String(link || '');
  const m = s.match(/\/d\/([\w-]{20,})/) || s.match(/[?&]id=([\w-]{20,})/);
  return m ? m[1] : '';
}
// A player photo's addresses at a given width: a Drive link gives Drive's thumbnail and its second address;
// any other https link is used as it is.
export function photoUrls(link, size = 800) {
  const id = driveId(link);
  if (id) return [`https://drive.google.com/thumbnail?id=${id}&sz=w${size}`, `https://lh3.googleusercontent.com/d/${id}=w${size}`];
  return /^https:\/\//i.test(link || '') ? [link] : [];
}
export function photoTag(link, cls, alt, size = 800) {
  const [src, alt2] = photoUrls(link, size);
  if (!src) return '';
  const second = alt2 ? ` data-alt="${esc(alt2)}"` : '';
  return `<img class="${cls}" src="${esc(src)}"${second} alt="${esc(alt || '')}" referrerpolicy="no-referrer">`;
}
// If a photo doesn't load, try Drive's other address, then hide it (its frame shows the player's initials).
export function watchPhotos() {
  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.dataset.alt) { const a = img.dataset.alt; delete img.dataset.alt; img.src = a; }
    else img.classList.add('broken');
  }, true);
}
export const initials = name => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

// Keep a live (Firestore) listener only while the page is on screen. After a while in the background
// (phone locked, other app or tab) it stops, and it starts again with fresh data when the page is back.
// Each update to an open page counts as a database read, so this saves reads on phones in pockets.
export function whileVisible(start, graceMs = 20000) {
  let stop = start(), timer = null;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.hidden) timer = setTimeout(() => { if (stop) { stop(); stop = null; } }, graceMs);
    else if (!stop) stop = start();
  });
}
