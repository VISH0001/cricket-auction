// Shared by the auctioneer app (app.js) and the captains' bid page (captain.js).

// This config is public by design: access is controlled by the Firestore rules (see firestore.rules).
export const firebaseConfig = {
  apiKey: 'AIzaSyAsz95y4C_02nJfWThjtnMjku7d9wJ_sCA',
  authDomain: 'cricket-auction-a6eda.firebaseapp.com',
  projectId: 'cricket-auction-a6eda',
  storageBucket: 'cricket-auction-a6eda.firebasestorage.app',
  messagingSenderId: '622008570091',
  appId: '1:622008570091:web:0288b76005ee64bd52eeae'
};

export const THEMES = [
  {id:'royal',    name:'Royal blue',    field:'#163d8f', field2:'#0a1c45', glow:'#2459c4', accent:'#e0312f'},
  {id:'midnight', name:'Midnight',      field:'#1f2330', field2:'#0b0c12', glow:'#353b50', accent:'#e0312f'},
  {id:'maroon',   name:'Maroon',        field:'#6d1027', field2:'#330612', glow:'#921e3b', accent:'#e8a317'},
  {id:'purple',   name:'Purple',        field:'#4a1880', field2:'#200a3d', glow:'#6b2cb3', accent:'#f2b632'},
  {id:'teal',     name:'Ocean teal',    field:'#0b5563', field2:'#052b33', glow:'#14798b', accent:'#f05a28'},
  {id:'saffron',  name:'Saffron',       field:'#a84300', field2:'#4f1f00', glow:'#d4680c', accent:'#1f3c88'},
  {id:'green',    name:'Classic green', field:'#0b4a33', field2:'#06301f', glow:'#12643f', accent:'#c8232b'},
  {id:'bright',   name:'Bright (for daylight)', field:'#1d3557', field2:'#0f1f36', glow:'#ffffff', accent:'#d62828', light:true}
];

export const ROLE_SHORT = {'Batter':'BAT', 'Bowler':'BOWL', 'All-rounder':'AR', 'Wicket-keeper':'WK'};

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
export function photoTag(link, cls, alt, size = 800) {
  const id = driveId(link);
  const src = id ? `https://drive.google.com/thumbnail?id=${id}&sz=w${size}` : /^https:\/\//i.test(link || '') ? link : '';
  if (!src) return '';
  const second = id ? ` data-alt="https://lh3.googleusercontent.com/d/${id}=w${size}"` : '';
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
