# BidStumps: cricket player auctions

A web app for running cricket player auctions with a projector.
Live site: https://cricket.bidstumps.workers.dev/ (Cloudflare Workers, deployed from this repo on every push; settings in wrangler.jsonc and .assetsignore)

- **Accounts:** anyone can create an account with an email and password. Each account has its own auctions, and nobody else can see them.
- **Setup:** tournament name, number of teams (locked once the auction starts), team names, colours and logos, purse per team, bid increment. Everything else (players list, squad rules, theme, projector and sheet links) is on the control panel.
- **Control panel:** put a player on the block, tap a team to raise the bid, mark them SOLD or Unsold, and undo a bid or a sale if needed.
- **Projector screen:** a full-screen view of the current player, the current bid, the leading team, the last 10 bids as team-coloured plates, the SOLD or UNSOLD result on the player's card, and every team's remaining purse. It updates live, on the same computer or on a different one signed in to the same account.


## Pages

- `/` (`index.html`): the home page everyone lands on, showing how an auction runs, with sign-up and sign-in. Old app links (`/?a=…`, `/?screen=…`, `/#projector`) still open the app.
- `/app` (`app.html` + `app.js`): sign-in and the organiser's app (My auctions, setup, control panel, projector).
- `/privacy` (`privacy.html`): the privacy policy (needed for Google sign-in).
- `captain.html`, `auctioneer.html`, `sheet.html`: the captains', auctioneer's and live sheet pages.
## Where things run (all on Cloudflare)

- **Website files**: served by Cloudflare Workers from this repo (`wrangler.jsonc`, `.assetsignore`); every push to `main` deploys.
- **Accounts, data and live updates**: `worker.js`. Accounts (email + scrambled password, 90-day sessions) are in the `Accounts` Durable Object. The app's data lives in `Store` Durable Objects, one per channel (a person's auctions, an auction's public copies and bids, links, approvals), with the same access rules. Pages talk to it through `cloud-auth.js` and `cloud-db.js` over live connections.
- **Approvals**: with `OPEN_SIGNUP` "false", every new account waits for the organiser (the `ORGANISER_EMAIL` secret). That account can only be created with the one-time setup code (its hash is in `wrangler.jsonc`). There are no emails yet: a forgotten password gets a temporary one from the organiser's "New accounts" card.

## Players list

Download the blank sheet (`players-template.xlsx`, also linked from the app), fill in one player per row: **Name**, **Details** (shown as a second line), **Unavailability**, and **Photo (Google Drive link)**, then upload it with **Upload players sheet** (`.xlsx` or `.csv`). The sheet's **S.No** column gives each player a serial number (a sheet without it is numbered in row order). **Random player** puts a random player who hasn't been up yet on the block, from the serial-number range set under **Pick at random from serial no.** (or the whole list); when everyone in the range has been up, the panel says so. **Random unsold player** brings back a random unsold player at any time, whatever the range. **Bring by serial no.** brings up a specific player, and any player can also be brought up from the list. Re-uploading an edited sheet keeps who has been sold or unsold.

Photos must be shared in Drive as “Anyone with the link”. They show on the projector, the captains' pages, the control panel and (small, before each name) the live players sheet; if a photo can't load, the player's initials show instead. `players.js` reads the sheet in the browser, with no extra library.

## Live players sheet

In the **Players list** card, **Create live sheet link** gives a view-only page (`sheet.html#<liveId>`) laid out like a spreadsheet: every player from the uploaded sheet, green when sold (with team and price), red when unsold, yellow while on the block. It has counts and filters (yet to come, sold, unsold, by team), search, and each team's spend and purse, and it updates as the auction goes. Captains' bid pages link to it too. It reads `live/<liveId>` and `live/<liveId>_pool` (the players list, written only when it changes), so it needs no extra database rules.


The sheet is fed by a small Cloudflare program (`worker.js`): each auction gets a live "room" (a Durable Object) that the control panel sends every change to, and that forwards it to every open sheet. Forwarding is free on Cloudflare, so a big audience costs almost nothing. Pushes need the auction's secret sheet key, checked against `sheetHash` in the auction's public live copy. If a viewer can't reach the room, the sheet falls back to Firebase (`live/<id>_board`, which changes once per player, not per bid). Pages in the background pause after 20 seconds.
## Captain bid links

On the auction screen, **Create captain links** gives each team its own secret link (`captain.html#<token>`). A captain opens it on a phone, with no sign-in, and gets a big BID button that glows while bidding is open. The page shows the player on the block, the current bid and who holds it, and further down their squad, spend and purse left.

Bids are checked and applied by the auctioneer's open control panel: the bid must be for the player still on the block, at the next amount, by a team that can afford it, and outside the team's **bid cooldown** (set on the control panel, to one decimal place). If two captains bid the same amount at the same moment, the first to arrive wins and the other is told. **Replace all links** makes the old links stop working.

## Accounts: Google or email and password, and approval

The organiser (admin) is the account whose email is the `ORGANISER_EMAIL` secret, set in the Cloudflare dashboard (Worker → Settings → Variables and Secrets) so it isn't in the public code; the server tells the app which account that is, so the email isn't in any page. Anyone can sign up and create auctions straight away (`OPEN_SIGNUP` "true" in `wrangler.jsonc`); the organiser has a "Reset a password" box under My auctions for people who forget theirs. With `OPEN_SIGNUP` "false", new accounts wait for the organiser on a "New accounts" card (Approve, Decline, Remove access, New password).

People sign in with **Continue with Google** or with an email and password. With Google, the page gets an ID token from Google and `worker.js` checks it (Google's signature, made for this site's client ID, not expired, email verified) before opening the account, so nobody can use someone else's email. The organiser's email needs no setup code when signing in with Google. A Google sign-in with an email that already has a password account opens that same account (the password keeps working). Someone who forgets a password asks the organiser, whose "New password" button gives a temporary one. The Google button shows only once `GOOGLE_CLIENT_ID` in `wrangler.jsonc` is set to the site's OAuth client ID from Google Cloud (Google Auth Platform → Clients → Web application, with `https://cricket.bidstumps.workers.dev` as an authorised JavaScript origin).

The live sheet link can be replaced ("New link"): the old link stops working, and captains' and the auctioneer's pages link to the new one.

## Auctioneer's phone

The control panel can make one more link, for the auctioneer's own phone. It shows the player on the block and one big button: UNSOLD until the first bid comes in, then SOLD. SOLD stays locked for the wait-before-SOLD time after each new bid, and the control panel ignores a press if a new bid arrived in the meantime. Keep the control panel open, because it applies the presses.

## Reset safety net

Resetting an auction first saves a copy of it under My auctions → Saved before reset (the setup screen also offers it straight after a reset). Restore brings back the teams, sales, players and the same captain links. Copies are deleted after 7 days, except copies of finished auctions, which stay until you delete them.

## Control panel tabs

During the auction the control panel has five tabs, grouped by what they affect: **Bidding** (player on the block, random pick and serial no., team bid buttons, SOLD / Unsold / Undo / Take off the block), **Teams & rules** (purses and top-ups, stop a team, squad rules, bid increments, wait before SOLD, bid cooldown, Start over), **Players** (players list, sold, unsold), **Projector** (what the projector window shows, last 10 bids, team-box text size, squads page timer, theme and logo, public projector links) and **Links** (captain bid links, auctioneer's phone, live sheet link). The tab bar stays at the top while scrolling, the last tab used is remembered on each device, starting the auction opens Bidding, and bringing a player up from the Players tab jumps to Bidding.

## Team logos

In setup, each team row has **+ Logo**. Logos are shrunk to at most 160px and kept together in one record per auction (`live/<tlId>`), which the projector, public projector links, captains' and auctioneer's pages read only when it changes; the live sheet gets them through its room. They show before the team's name on the projector (team boxes, leading team, recent bids, SOLD), the squads board, the captains' pages (team, BID button, leader), the live sheet and the control panel's bid buttons. During the auction, **Teams & rules → Team names, colours and logos** changes names, colours and logos, and every screen updates straight away.

## Public projector links

The **Public projector links** card (Projector tab) gives three view-only links that anyone can open on a TV, laptop or phone without signing in: **Auto** (squads board between players, bidding while a player is on the block), **Squads** (always the squads board, with no SOLD card) and **Bidding** (always the bidding view). Each link always shows its own view, whatever **Projector shows** is set to. All three read one copy, `live/<screenId>`, which holds only what the projector shows and is written by the control panel whenever that changes. **New links** replaces all three (the old ones say they aren't active); reset keeps them, and deleting the auction switches them off.

## Running an auction with a projector

**Same laptop:** press Windows key + P and choose Extend. Open the auction, click **Open projector screen**, drag that window onto the projector and click **Full screen**.

**Different devices:** sign in on the projector laptop and click **Projector screen** next to the auction. Then run the bidding from any other device signed in to the same account. Or, with no sign-in on the projector laptop, open one of the public projector links.

## How it's built

- `index.html`: the home page. `app.html`, `app.js`: sign-in, My auctions, setup, control panel and projector.
- `captain.html`/`captain.js`, `auctioneer.html`/`auctioneer.js`, `sheet.html`/`sheet.js`: the captains', auctioneer's and live sheet pages.
- `worker.js`: everything on the server (accounts, Google sign-in check, data with its access rules, live sheet rooms). `cloud-auth.js` and `cloud-db.js` are how pages talk to it.
- `shared.js`: themes and helpers used by every page (including Drive photo links). `players.js` reads the uploaded players sheet; `players-template.xlsx` is the blank one.
- `logo.svg`, `favicon.svg`, `apple-touch-icon.png`: the BidStumps logo and icons. `privacy.html`: the privacy policy.
