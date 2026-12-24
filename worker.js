// Cloudflare Worker for the site. Files (pages, scripts) are served by Cloudflare directly; this code only
// runs for /api/... addresses. It gives each auction a "room" (a Durable Object) for the live players sheet:
//   GET  /api/sheet/<liveId>/ws    a viewer's live connection (WebSocket); gets the sheet now and every update
//   POST /api/sheet/<liveId>/push  the control panel sends the latest sheet (state, players list, logo)
// Sending updates out to viewers is free on Cloudflare, so the size of the audience doesn't cost anything.
// A push must carry the auction's secret sheet key. The room checks it against the key's SHA-256 hash,
// which the control panel writes into the sheet's board copy in Firebase (live/<sheet id>_board, which only
// the owner can write), so the room fetches the hash from Firebase the first time and when the key changes.
// A push with {closed:true} retires a sheet link: open copies are told, and new visitors get the same.
import { DurableObject } from 'cloudflare:workers';

const ID_OK = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_BODY = 1_500_000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/api\/sheet\/([^/]+)\/(ws|push)$/);
    if (!m) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status:404});
    const [, liveId, what] = m;
    if (!ID_OK.test(liveId)) return new Response('Bad auction id', {status:400});
    if (what === 'push' && request.method === 'OPTIONS') return new Response(null, {status:204, headers:cors()});
    const room = env.ROOMS.get(env.ROOMS.idFromName(liveId));
    return room.fetch(request);
  }
};

function cors() {
  return {'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Methods':'POST, OPTIONS', 'Access-Control-Allow-Headers':'Content-Type'};
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class SheetRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    // viewers' keep-alive "ping" is answered without waking the room
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const liveId = url.pathname.split('/')[3];
    if (url.pathname.endsWith('/ws')) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', {status:426});
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      // everything the sheet needs, straight away
      if (await this.ctx.storage.get('closed')) server.send('{"hello":1,"closed":true}');
      else {
        const [state, pool, logo] = await Promise.all(['state', 'pool', 'logo'].map(k => this.ctx.storage.get(k)));
        server.send(`{"hello":1,"state":${state || 'null'},"pool":${pool || 'null'},"logo":${logo || 'null'}}`);
      }
      return new Response(null, {status:101, webSocket:client});
    }
    if (request.method !== 'POST') return new Response('Method not allowed', {status:405, headers:cors()});
    const text = await request.text();
    if (text.length > MAX_BODY) return new Response('Too big', {status:413, headers:cors()});
    let body;
    try { body = JSON.parse(text); } catch (e) { return new Response('Bad JSON', {status:400, headers:cors()}); }
    if (!body || typeof body.key !== 'string' || !(await this.allowed(liveId, body.key))) return new Response('Forbidden', {status:403, headers:cors()});
    if (body.closed) {
      await this.ctx.storage.delete(['state', 'pool', 'logo']);
      await this.ctx.storage.put('closed', true);
      for (const ws of this.ctx.getWebSockets()) { try { ws.send('{"closed":true}'); ws.close(4000, 'link replaced'); } catch (e) {} }
      return new Response('{"ok":true}', {headers:Object.assign({'Content-Type':'application/json'}, cors())});
    }
    if ('state' in body) await this.ctx.storage.delete('closed');
    const out = {};
    for (const k of ['state', 'pool', 'logo']) {
      if (!(k in body)) continue;
      const json = JSON.stringify(body[k] ?? null);
      await this.ctx.storage.put(k, json);
      out[k] = json;
    }
    const keys = Object.keys(out);
    if (keys.length) {
      const msg = '{' + keys.map(k => `"${k}":${out[k]}`).join(',') + '}';
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch (e) {} }
    }
    return new Response(JSON.stringify({ok:true, viewers:this.ctx.getWebSockets().length}), {headers:Object.assign({'Content-Type':'application/json'}, cors())});
  }

  // Is this the auction's sheet key? Compared with the hash in the auction's live copy in Firebase.
  async allowed(liveId, key) {
    const h = await sha256(key);
    if (h === await this.ctx.storage.get('hash')) return true;
    // new room, or the key changed: look the hash up again (at most every few seconds)
    const now = Date.now();
    if (now - (this.lastLookup || 0) < 4000) return false;
    this.lastLookup = now;
    try {
      const r = await fetch(`${this.env.FIRESTORE_BASE}/live/${encodeURIComponent(liveId)}_board?key=${encodeURIComponent(this.env.FIREBASE_API_KEY)}`);
      if (!r.ok) return false;
      const d = await r.json();
      const fresh = d && d.fields && d.fields.sheetHash && d.fields.sheetHash.stringValue;
      if (!fresh) return false;
      await this.ctx.storage.put('hash', fresh);
      return fresh === h;
    } catch (e) { return false; }
  }

  webSocketMessage(ws, msg) {} // viewers don't send anything but keep-alive pings
  webSocketClose(ws, code, reason) { try { ws.close(code, reason); } catch (e) {} }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}
