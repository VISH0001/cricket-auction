# Notes for Claude: BidStumps

BidStumps (https://bidstumps.in) is a free cricket player auction web app built for Vishal (GitHub VISH0001). He is usually on his phone, sometimes on a Mac, in India (Asia/Kolkata). How the app works, page by page, is in README.md. Read it before changing anything.

## His standing rules (follow these in every chat)

- **Confirm before building.** If he asks a question ("can it…?", "how does…?"), answer it and don't build anything. Describe the change in plain words and build only once he says yes. When he gives a clear, specific instruction ("add X", "please make these changes"), that counts as his yes. When something about it is unclear, ask one short question first.
- **Never put his contact details** (email, phone, address) on the website, in the privacy policy or anywhere in this repo. The repo is public.
- **The organiser (admin) account** is his email, stored only as the Cloudflare secret `ORGANISER_EMAIL`. Never write it into a file. Tests use `organiser@example.com` instead.
- **Anyone can sign up** without approval (`OPEN_SIGNUP` is "true"), because he wants the site used and shared widely.
- **Secrets stay in Cloudflare** (Workers → cricket → Settings → Variables and Secrets): `ORGANISER_EMAIL`, `RESEND_API_KEY`. Never ask him to paste a key into chat.
- **Talk to him in plain language**, briefly, and tell him how to try each new feature. He reads on a phone.

## Where it runs

- A Cloudflare Worker named `cricket` (worker.js + static files) with the custom domain bidstumps.in. The domain was bought at GoDaddy, with its nameservers pointing to Cloudflare.
- Every push to `main` deploys automatically. Check that a deploy finished:
  `gh api repos/VISH0001/cricket-auction/commits/<sha>/check-runs --jq '.check_runs[] | select(.name=="Workers Builds: cricket") | "\(.status) \(.conclusion)"'`
  Then open https://bidstumps.in/version.json, which shows the version stamp of the live site.
- Old addresses (`*.workers.dev`, `www.`) forward to bidstumps.in, handled at the top of worker.js. A new page must be added to `assets.run_worker_first` in wrangler.jsonc so that old addresses forward it too. Add new pages to sitemap.xml as well.
- Everything in the repo root is served as a public file unless `.assetsignore` lists it. Add anything that isn't part of the site there (as `tests/`, `tools/` and this file are).

## How to make a change

1. Clone the repo to `/home/claude/cricket-auction`. The tests and tools use that path.
2. Make the edits.
3. Run `python3 tools/bump.py` with **no arguments**. It stamps a new `?v=` version on every script and template link, so browsers load the new files. A new .js file that other files import must be added to its list. Every page (all seven .html files) loads `visit.js` in its head; a new page needs it too.
4. Test it (see below), including on a phone-sized screen.
5. Update README.md, and guide.html (the public how-to guide at /guide) if the change is something users see.
6. Commit, push, check the deploy, and tell him what changed and how to use it.

## Testing

Tests use Playwright (Python) with `/usr/bin/google-chrome`, against a local copy of the site run by wrangler.

```
ln -s /home/claude/cricket-auction/tests /home/claude/test      # tests expect /home/claude/test
mkdir -p /tmp/wr && cd /tmp/wr && npm init -y && npm install wrangler@4.177.0
tools/runwr.sh /home/claude/test/t69.py --var CODE_RESEND_WAIT:2  # starts wrangler, runs the test, stops it
```

- `tools/runwr.sh` starts `wrangler dev` on 127.0.0.1:8787 with `DEV_SHOW_CODE` (the sign-in code appears on the page instead of being emailed) and `ORGANISER_EMAIL=organiser@example.com`, using fresh local storage for each test. Each test prints what it checked and ends with `errors: []`.
- Main suite (with `--var CODE_RESEND_WAIT:2`): t54, t56, t58, t59, t62, t63, t65, t66, t67, t68, t69, t70, t71, t72, t73, t74, t75, t76, t77 (t77 is End auction and Reopen; t74 checks the projector fits 22 screen sizes and t75 the squads board with long squads; each takes about 4–5 minutes).
- t78 (visit counts): add `--var VISIT_GAP:5` too (the server's 30-minute visit window, in seconds).
- t50: add `--var OPEN_SIGNUP:false`. t57 (Google sign-in): also add `--var GOOGLE_CLIENT_ID:test-client.apps.googleusercontent.com --var GOOGLE_CERTS_URL:http://127.0.0.1:8799/certs`. t64: no `CODE_RESEND_WAIT`, because it tests the real 3-minute resend wait.
- Older mock suite (no server: it uses the fake back end in `tests/mock/`): run `python3 -m http.server 8765 --bind 127.0.0.1` in the repo root, then `python3 t10.py`, t13, t18, t27, t30, t31, t32, t34, t37, t39 and t40.
- `tests/t3.py` holds the shared helpers (routes for fonts and the mock, and `devcode()` for the sign-in code). Watch out: tests do `exec(open('t3.py').read().split('\nasync def main')[0])`, so when editing test files with a script, match on `async def main():`, not on `\nasync def main`.
- Guide screenshots: `g_shots.py` builds a demo auction (portraits from img/players, teams and logo in tests/demo) and writes PNGs to /home/claude/guide/raw. Convert them to WebP in img/guide (max 1500px wide, 600px for phone shots) and keep the width and height attributes in guide.html matching.
- Player photos come from Google Drive, which the test machine usually can't reach, so photos show as initials in tests unless a test serves its own images (see t68 and g_shots).

## Things that have bitten before

- Element ids must be unique across app.html. The purse form already uses `pfAmt`, `pfTeams`, `pfErr` and `pfCancel`. The player edit dialog uses `pe…` ids for that reason.
- A `<dialog>` must not sit inside a hidden section (for example `#adminView`), or it opens invisibly. Put dialogs at the end of `<body>`.
- `setHTML()` caches the last HTML it set on an element. If you set `innerHTML` directly, reset `el._h = null`.
- Phone layouts matter: he checks everything on his phone first.

## Still open

- Google Search Console: the "Change of address" from the old workers.dev address failed. robots.txt is now served on the old hosts, so ask him to retry.
- www.bidstumps.in may still not load. Fix it with a Cloudflare custom domain, or an AAAA record `www` → `100::` (proxied) plus the route `www.bidstumps.in/*`.
- He hasn't yet confirmed that a real sign-in code email arrives in production (sent through Resend from no-reply@bidstumps.in).
- Optional: Cloudflare Email Routing (for example hello@bidstumps.in) and DNSSEC.
- Asked but not yet answered: should the bid cooldown also hold back the organiser's own team buttons on the control panel? Today only captains' phones wait.
- He planned to look at the live players sheet on a computer and say whether he wants changes.
- Visit counts (added 2 Jan 2027) include the organiser's own visits. Offered, not yet answered: leave his own visits out.
