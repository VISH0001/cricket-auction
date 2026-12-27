// Excel and PDF exports of an auction's final squads and players list (control panel → Players → Export).
// The control panel builds the model (exportModel in app.js); this file only turns it into files.
//   model = {title, unit, when (Date), order ('price'|'bought'), ended (the auction was ended), counts:{players, sold, unsold, left},
//            teams:[{name, color, count, spent, left, maxBid|null, players:[{sn, name, role, details, unavail, photo, price}]}],
//            players:[{sn, name, details, role, unavail, photo, status, team, price|null}]}
// Excel: written here as a plain .xlsx (a zip of XML files), no library. PDF: jsPDF + jspdf-autotable
// (vendor/pdf-4.2.1.js), loaded only when a PDF is asked for, with a small copy of the Poppins font so names
// with accents and the ₹ sign come out right.

import { withUnit } from './shared.js?v=202612272232';
const when = d => d.toLocaleString('en-IN', {day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit'}).replace(/\b(am|pm)\b/gi, s => s.toLowerCase());
const orderText = o => o === 'bought' ? 'in the order they were bought' : 'most expensive first';
// a file name made of letters, digits, spaces, dots, dashes and underscores only
export const fileName = (title, ext) => `${(String(title || 'Auction').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Auction').slice(0, 80)} - final squads.${ext}`;

/* ---------- Excel ---------- */
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// a zip with every file stored as it is (no compression): small enough for a players list
function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const [name, text] of files) {
    const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), nm, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const xesc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// styles: 0 normal · 1 header (bold, shaded, border) · 2 title · 3 bold · 4 number with thousands · 5 bold number · 6 muted note · 7 wrapped text
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="5"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="16"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FF5B6170"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF163D8F"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFDDE1E7"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="4" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
// rows: arrays of cells; a cell is a string, a number, null, or {v, s} with a style
function sheetXml(rows, widths, freeze) {
  const out = rows.map((r, ri) => `<row r="${ri + 1}">${(r || []).map((c, ci) => {
    if (c == null || c === '') return '';
    const v = typeof c === 'object' ? c.v : c, s = typeof c === 'object' && c.s ? ` s="${c.s}"` : (typeof v === 'number' ? ' s="4"' : '');
    if (v == null || v === '') return '';
    const ref = col(ci) + (ri + 1);
    return typeof v === 'number' ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const pane = freeze ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${pane}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${out}</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}
export function buildXlsx(m) {
  const u = m.unit ? ` (${m.unit})` : '', H = t => ({v:t, s:1}), B = t => ({v:t, s:3}), BN = n => ({v:n, s:5});
  const ruled = m.teams.some(t => t.maxBid != null);
  // Sheet 1: squads. Totals per team, then every team's players.
  const sq = [
    [{v:m.title, s:2}],
    [{v:`Final squads, exported ${when(m.when)} · ${m.counts.sold} sold, ${m.counts.unsold} unsold, ${m.counts.left} ${m.ended ? 'not auctioned' : 'yet to come'} · players listed ${orderText(m.order)}`, s:6}],
    [],
    [H('Team'), H('Players'), H('Spent' + u), H('Purse left' + u), ...(ruled ? [H('Max bid' + u)] : [])],
    ...m.teams.map(t => [t.name, t.count, t.spent, t.left, ...(ruled ? [t.maxBid] : [])]),
    [],
    [H('Team'), H('#'), H('Player'), H('Role'), H('Price' + u), H('S.No'), H('Details'), H('Unavailability')]
  ];
  for (const t of m.teams) {
    if (!t.players.length) { sq.push([B(t.name), null, {v:'No players bought', s:6}]); continue; }
    t.players.forEach((p, i) => sq.push([i ? t.name : B(t.name), i + 1, p.name, p.role, p.price, p.sn === '' ? null : p.sn, p.details, p.unavail]));
    sq.push([null, null, B(`Total: ${t.count} player${t.count === 1 ? '' : 's'}`), null, BN(t.spent)]);
  }
  // Sheet 2: every player, as the list is now
  const all = [[H('S.No'), H('Name'), H('Role'), H('Details'), H('Unavailability'), H('Status'), H('Team'), H('Price' + u), H('Photo link')],
    ...m.players.map(p => [p.sn === '' ? null : p.sn, p.name, p.role, p.details, p.unavail, p.status, p.team, p.price, p.photo])];
  const sheets = [['Squads', sheetXml(sq, [24, 8, 30, 16, 14, 8, 36, 30], 0)], ['All players', sheetXml(all, [7, 28, 15, 36, 30, 13, 22, 12, 44], 1)]];
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xesc(m.title)}: final squads</dc:title><dc:creator>BidStumps</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${m.when.toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map(([n], i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map(([, x], i) => [`xl/worksheets/sheet${i + 1}.xml`, x])
  ]);
}

/* ---------- PDF ---------- */
let kit = null;
async function loadKit() {
  if (kit) return kit;
  const base = new URL('./vendor/', import.meta.url);
  const font = async f => { const b = new Uint8Array(await (await fetch(new URL(f, base))).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const [mod, reg, bold] = await Promise.all([import(new URL('pdf-4.2.1.js', base).href), font('Poppins-Regular-latin.ttf'), font('Poppins-Bold-latin.ttf')]);
  kit = {jsPDF:mod.jsPDF, autoTable:mod.autoTable, reg, bold};
  return kit;
}
const rgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const n = m ? parseInt(m[1], 16) : 0x163d8f; return [n >> 16, (n >> 8) & 255, n & 255]; };
export async function buildPdf(m) {
  const {jsPDF, autoTable, reg, bold} = await loadKit();
  const doc = new jsPDF({unit:'pt', format:'a4', compress:true});
  doc.addFileToVFS('Poppins-Regular.ttf', reg); doc.addFont('Poppins-Regular.ttf', 'Poppins', 'normal');
  doc.addFileToVFS('Poppins-Bold.ttf', bold); doc.addFont('Poppins-Bold.ttf', 'Poppins', 'bold');
  doc.setProperties({title:`${m.title}: final squads`, creator:'BidStumps (bidstumps.in)'});
  const W = doc.internal.pageSize.getWidth(), M = 40, ink = [20, 23, 31], mute = [91, 97, 112], navy = [22, 61, 143];
  const money = n => withUnit(n, m.unit);
  const base = {theme:'plain', styles:{font:'Poppins', fontSize:9, cellPadding:{top:4, bottom:4, left:5, right:5}, textColor:ink, lineColor:[221, 225, 231], lineWidth:{bottom:0.5}, overflow:'linebreak', valign:'top'},
    headStyles:{font:'Poppins', fontStyle:'bold', fillColor:navy, textColor:255, lineWidth:0}, margin:{left:M, right:M, top:M, bottom:46}};
  let y = M;
  // columns with nothing in them anywhere (no roles, say) are left out
  const everyone = [...m.players, ...m.teams.flatMap(t => t.players)];
  const has = {role:everyone.some(p => p.role), details:everyone.some(p => p.details), unavail:everyone.some(p => p.unavail)};
  // cols: [heading, value(player, i), style] (falsy = left out); numbers line up on the right
  const table = (rows, cols, extra = {}) => {
    cols = cols.filter(Boolean);
    const columnStyles = {}; cols.forEach(([, , st], i) => { const {status, ...rest} = st; columnStyles[i] = rest; });
    autoTable(doc, {...base, startY:y, ...extra, head:[cols.map(c => c[0])], body:rows.map((p, i) => cols.map(c => c[1](p, i))), columnStyles,
      didParseCell:d => {
        const st = cols[d.column.index][2];
        if (d.section === 'head' && st.halign === 'right') d.cell.styles.halign = 'right';
        if (d.section === 'body' && st.status) d.cell.styles.textColor = d.cell.raw === 'Sold' ? [22, 122, 64] : d.cell.raw === 'Unsold' ? [196, 43, 28] : mute;
      }});
  };
  // title
  doc.setFont('Poppins', 'bold'); doc.setFontSize(22); doc.setTextColor(...ink);
  const tl = doc.splitTextToSize(m.title, W - 2 * M); doc.text(tl, M, y + 18); y += 18 + (tl.length - 1) * 26 + 10;
  doc.setFont('Poppins', 'normal'); doc.setFontSize(10); doc.setTextColor(...mute);
  doc.text(`Final squads · exported ${when(m.when)}`, M, y + 6); y += 18;
  doc.text(`${m.counts.players} players: ${m.counts.sold} sold, ${m.counts.unsold} unsold, ${m.counts.left} ${m.ended ? 'not auctioned' : 'yet to come'}. Squads list players ${orderText(m.order)}.`, M, y + 4); y += 20;
  // totals per team
  const ruled = m.teams.some(t => t.maxBid != null);
  autoTable(doc, {...base, startY:y, head:[['Team', 'Players', 'Spent', 'Purse left', ...(ruled ? ['Max bid'] : [])]],
    body:m.teams.map(t => [t.name, String(t.count), money(t.spent), money(t.left), ...(ruled ? [money(t.maxBid)] : [])]),
    columnStyles:{1:{halign:'right'}, 2:{halign:'right'}, 3:{halign:'right'}, 4:{halign:'right'}},
    didParseCell:d => { if (d.section === 'head' && d.column.index > 0) d.cell.styles.halign = 'right'; },
    didDrawCell:d => { if (d.section === 'body' && d.column.index === 0) { doc.setFillColor(...rgb(m.teams[d.row.index].color)); doc.rect(d.cell.x, d.cell.y + 3, 3, d.cell.height - 6, 'F'); } }});
  y = doc.lastAutoTable.finalY + 22;
  // each team's squad
  for (const t of m.teams) {
    if (y > doc.internal.pageSize.getHeight() - 140) { doc.addPage(); y = M; }
    doc.setFillColor(...rgb(t.color)); doc.rect(M, y, 5, 22, 'F');
    doc.setFont('Poppins', 'bold'); doc.setFontSize(14); doc.setTextColor(...ink); doc.text(t.name, M + 12, y + 16);
    doc.setFont('Poppins', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...mute);
    doc.text(`${t.count} player${t.count === 1 ? '' : 's'} · spent ${money(t.spent)} · ${money(t.left)} left`, W - M, y + 15, {align:'right'});
    y += 28;
    if (!t.players.length) { doc.setFontSize(10); doc.text('No players bought.', M + 12, y + 8); y += 30; continue; }
    table(t.players, [['#', (p, i) => String(i + 1), {cellWidth:22, textColor:mute}], ['Player', p => p.name, {cellWidth:110, fontStyle:'bold'}], has.role && ['Role', p => p.role, {cellWidth:64}],
      has.details && ['Details', p => p.details, {}], has.unavail && ['Unavailability', p => p.unavail, {}], ['Price', p => money(p.price), {cellWidth:62, halign:'right', fontStyle:'bold'}]],
      {headStyles:{...base.headStyles, fillColor:rgb(t.color), textColor:(() => { const [r, g, b] = rgb(t.color); return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? 20 : 255; })()}});
    y = doc.lastAutoTable.finalY + 22;
  }
  // every player
  doc.addPage(); y = M;
  doc.setFont('Poppins', 'bold'); doc.setFontSize(16); doc.setTextColor(...ink); doc.text('All players', M, y + 14);
  doc.setFont('Poppins', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...mute); doc.text('Details as they are now, including any changes made during the auction.', M, y + 30);
  y += 40;
  table(m.players, [['No.', p => p.sn === '' ? '–' : String(p.sn), {cellWidth:26, textColor:mute}], ['Name', p => p.name, {cellWidth:92, fontStyle:'bold'}], has.role && ['Role', p => p.role, {cellWidth:52}],
    has.details && ['Details', p => p.details, {}], has.unavail && ['Unavailability', p => p.unavail, {}], ['Status', p => p.status, {cellWidth:62, status:true}], ['Team', p => p.team, {cellWidth:66}],
    ['Price', p => p.price == null ? '' : money(p.price), {cellWidth:52, halign:'right'}]], {styles:{...base.styles, fontSize:8.5}});
  // footer on every page
  const n = doc.getNumberOfPages(), H = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('Poppins', 'normal'); doc.setFontSize(8); doc.setTextColor(...mute);
    doc.text(`${m.title} · page ${i} of ${n}`, M, H - 22);
    doc.text('Made with BidStumps · bidstumps.in', W - M, H - 22, {align:'right'});
  }
  return doc.output('blob');
}
