// Counts visits to the site for the organiser (only the organiser's account can see the counts, in the organiser
// view; the server answers this page with nothing). The first time this browser opens the site it makes a random
// ID and keeps it in its storage; when a visit starts, it sends only that ID. A visit is one sitting: refreshing or
// moving between pages doesn't count again, and a new visit starts after 30 minutes away. No name, email or
// sign-in is sent. Counted on the server by worker.js (Visits). A browser the organiser has signed in on
// (bs_novisit, set by app.js) sends nothing: his own visits aren't counted.
(function () {
  var GAP = 30 * 60000, ID = 'bs_vid', SEEN = 'bs_seen', MINE = 'bs_novisit';
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var vid = get(ID);
  if (!vid || !/^[A-Za-z0-9_-]{16,64}$/.test(vid)) {
    try {
      var a = crypto.getRandomValues(new Uint8Array(16)), s = '';
      for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16);
      vid = s;
    } catch (e) { return; }
    put(ID, vid);
    if (get(ID) !== vid) return; // storage is blocked here: every page would look like a new visitor, so count nothing
  }
  function send() {
    if (get(MINE)) return; // the organiser's browser
    var body = JSON.stringify({v:vid});
    try { if (navigator.sendBeacon && navigator.sendBeacon('/api/visit', body)) return; } catch (e) {}
    try { fetch('/api/visit', {method:'POST', body:body, keepalive:true, credentials:'omit'}); } catch (e) {}
  }
  function seen() { put(SEEN, String(Date.now())); }
  // a new visit if this browser hasn't been on the site (in any tab) for 30 minutes
  function check() {
    var last = Number(get(SEEN)) || 0;
    seen();
    if (Date.now() - last >= GAP) send();
  }
  check();
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); else seen(); });
  addEventListener('pagehide', seen);
  setInterval(function () { if (document.visibilityState === 'visible') seen(); }, 60000);
})();
