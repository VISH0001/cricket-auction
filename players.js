// Reads the players sheet (.xlsx or .csv) in the browser, with no extra library.
// Columns are found by their headings: S.No, Name, Details, Role, Unavailability, Photo (Google Drive link).
// Each player gets a serial number (sn): the sheet's S.No if it has one, otherwise their order in the sheet.

export async function readPlayersFile(file) {
  const name = file.name || '';
  if (/\.xls$/i.test(name)) throw new Error('This is an old-style Excel file (.xls). In Excel, choose File → Save As → Excel Workbook (.xlsx), then upload that.');
  if (/\.numbers$/i.test(name)) throw new Error('This is a Numbers file. In Numbers, choose File → Export To → Excel, then upload the .xlsx file.');
  if (/\.ods$/i.test(name)) throw new Error('This is an OpenDocument file (.ods). Save it as Excel (.xlsx) or CSV, then upload that.');
  const isCsv = /\.(csv|txt)$/i.test(name) || /csv/.test(file.type);
  const rows = isCsv ? parseCSV(await file.text()) : await readXlsx(await file.arrayBuffer());
  return toPlayers(rows);
}

/* ---------- rows → players ---------- */
const COLS = {
  sn: /^\s*((s|sr|sl)\.?\s*no\.?|serial(\s*(no\.?|number))?|#|no\.?)\s*$/i,
  name: /^\s*(player('?s)?\s*)?(full\s*)?name\b|^\s*players?\s*$/i,
  details: /detail|info|about|descr|second/i,
  role: /^\s*(role|category|type|speciali[sz]ation|skill)/i,
  unavail: /unavail|not\s*avail|availab/i,
  photo: /photo|image|picture|pic|drive|link/i
};
function toPlayers(rows) {
  // the heading row is the first one (of the first 10) that has a "Name" cell
  let h = rows.slice(0, 10).findIndex(r => r && r.some(c => COLS.name.test(c || '')));
  const col = {sn:-1, name:0, details:1, role:2, unavail:3, photo:4};
  if (h < 0) throw new Error('Couldn’t find a column headed “Name”. Keep the first row as headings (S.No, Name, Details, Role, Unavailability, Photo).');
  {
    const head = rows[h].map(c => String(c || '')), used = new Set();
    for (const k of ['sn', 'name', 'role', 'unavail', 'photo', 'details']) {
      col[k] = head.findIndex((c, j) => !used.has(j) && COLS[k].test(c));
      if (col[k] >= 0) used.add(col[k]);
    }
  }
  const out = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r]; if (!row) continue;
    const get = k => col[k] >= 0 ? String(row[col[k]] ?? '').replace(/\s+/g, ' ').trim() : '';
    const name = get('name');
    if (!name || /^example\b/i.test(name)) continue;
    let photo = get('photo');
    const link = row.links && col.photo >= 0 ? row.links[col.photo] : '';
    if (link && !/^https?:/i.test(photo)) photo = link; // a cell showing text but linking to the photo
    const sn = parseInt(get('sn'), 10);
    out.push({sn:sn > 0 ? sn : null, name:name.slice(0, 80), details:get('details').slice(0, 200), role:cleanRole(get('role')), unavail:get('unavail').slice(0, 160), photo:photo.slice(0, 500)});
  }
  // serial numbers must be unique: keep the sheet's where they are, number the rest after the highest
  const seen = new Set();
  for (const p of out) { if (p.sn && seen.has(p.sn)) p.sn = null; if (p.sn) seen.add(p.sn); }
  let next = seen.size ? Math.max(...seen) + 1 : 1;
  out.forEach((p, i) => { if (!p.sn) { if (!seen.size) p.sn = i + 1; else { while (seen.has(next)) next++; p.sn = next; seen.add(next); } } });
  return out;
}

// Common ways of writing the four roles become the app's names for them; anything else is kept as typed.
function cleanRole(r) {
  const k = r.toLowerCase().replace(/[^a-z]/g, '');
  if (!k) return '';
  if (/^(wk|wicketkeeper|keeper|wkbat|wkbatter|wkbatsman|wicketkeeperbatter|wicketkeeperbatsman)$/.test(k)) return 'Wicket-keeper';
  if (/^(ar|allrounder|allround)$/.test(k)) return 'All-rounder';
  if (/^(bat|batter|batsman|batsmen|batting)$/.test(k)) return 'Batter';
  if (/^(bowl|bowler|bowling)$/.test(k)) return 'Bowler';
  return r.slice(0, 30);
}

/* ---------- CSV ---------- */
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/* ---------- XLSX (a zip of XML files) ---------- */
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
async function inflate(u8) {
  try {
    const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (e) { // older browsers: fall back to the fflate library
    const { inflateSync } = await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');
    return inflateSync(u8);
  }
}
async function unzip(buf, wanted) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This doesn’t look like an Excel (.xlsx) file.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true), name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!wanted(name)) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const data = u8.subarray(start, start + size);
    out[name] = method === 0 ? data : method === 8 ? await inflate(data) : null;
  }
  return out;
}
const relId = el => el.getAttributeNS(REL_NS, 'id') || el.getAttribute('r:id') || [...el.attributes].find(a => a.localName === 'id')?.value;
const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

async function readXlsx(buf) {
  const files = await unzip(buf, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml|worksheets\/_rels\/[^/]+\.rels)$/.test(n));
  const xml = name => files[name] ? new DOMParser().parseFromString(new TextDecoder().decode(files[name]), 'application/xml') : null;
  const wb = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('This doesn’t look like an Excel (.xlsx) file. Save it as Excel Workbook (.xlsx) or CSV and try again.');

  const strings = [];
  const sst = xml('xl/sharedStrings.xml');
  if (sst) for (const si of tags(sst, 'si')) {
    strings.push(tags(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join(''));
  }

  // cells Excel stores as dates (e.g. "12 Jan" typed into a cell): which cell styles are date formats
  const dateStyle = [];
  const styles = xml('xl/styles.xml');
  if (styles) {
    const custom = {};
    for (const f of tags(styles, 'numFmt')) custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || '';
    const xfs = tags(styles, 'cellXfs')[0];
    if (xfs) [...xfs.children].filter(x => x.localName === 'xf').forEach((x, i) => {
      const id = +x.getAttribute('numFmtId'), code = custom[id];
      const plain = String(code || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      const isDate = code ? /[dy]|m{3,}/i.test(plain) && !/^[hms:.\s0]+$/i.test(plain) : (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
      if (isDate) dateStyle[i] = {year:code ? /y/i.test(plain) : id !== 16};
    });
  }
  const wbPr = tags(wb, 'workbookPr')[0];
  const epoch = wbPr && /^(1|true)$/.test(wbPr.getAttribute('date1904') || '') ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const asDate = (serial, year) => new Date(epoch + Math.round(serial * 86400000)).toLocaleDateString('en-IN', {day:'numeric', month:'short', year:year ? 'numeric' : undefined, timeZone:'UTC'});

  // use the sheet called "Players" if there is one, otherwise the first sheet
  const sheets = tags(wb, 'sheet').map(s => ({name:s.getAttribute('name') || '', rid:relId(s)}));
  const pick = sheets.find(s => /player/i.test(s.name)) || sheets[0];
  const rel = tags(rels, 'Relationship').find(r => r.getAttribute('Id') === pick.rid);
  let target = rel.getAttribute('Target');
  target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  const sheet = xml(target);
  if (!sheet) throw new Error('Couldn’t find the players sheet in that file.');

  // links behind cells (e.g. a "photo" cell that links to the Drive file)
  const links = {};
  const srels = xml(target.replace(/worksheets\/([^/]+)$/, 'worksheets/_rels/$1.rels'));
  if (srels) {
    const byId = {};
    for (const r of tags(srels, 'Relationship')) byId[r.getAttribute('Id')] = r.getAttribute('Target');
    for (const hl of tags(sheet, 'hyperlink')) { const url = byId[relId(hl)]; if (url) links[hl.getAttribute('ref')] = url; }
  }

  const rows = [];
  for (const row of tags(sheet, 'row')) {
    const r = row.getAttribute('r') ? +row.getAttribute('r') - 1 : rows.length;
    const cells = []; cells.links = {};
    let next = 0;
    for (const c of tags(row, 'c')) {
      const ref = c.getAttribute('r'), i = ref ? colIndex(ref) : next;
      next = i + 1;
      const t = c.getAttribute('t'), v = tags(c, 'v')[0];
      let val = '';
      if (t === 's') val = strings[+(v && v.textContent)] ?? '';
      else if (t === 'inlineStr') val = tags(c, 't').map(x => x.textContent).join('');
      else if (v) {
        val = v.textContent;
        const ds = dateStyle[+(c.getAttribute('s') || 0)];
        if (ds && (!t || t === 'n') && val !== '' && isFinite(val)) val = asDate(+val, ds.year);
      }
      cells[i] = val;
      if (ref && links[ref]) cells.links[i] = links[ref];
    }
    rows[r] = cells;
  }
  return rows;
}
