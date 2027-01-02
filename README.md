# BidStumps: cricket player auctions

A web app for running cricket player auctions with a projector.
Live site: https://bidstumps.in/ (Cloudflare Workers, deployed from this repo on every push; settings in wrangler.jsonc and .assetsignore)

- **Accounts:** sign in with Google or with a 6-digit code emailed to you; no passwords, and a new email simply gets an account. Each account has its own auctions, and nobody else can see them (except the organiser, in the organiser view).
- **Setup:** tournament name, number of teams (locked once the auction starts), team names, colours and logos, purse per team, bid increment. Everything else (players list, squad rules, theme, projector and sheet links) is on the control panel.
- **Control panel:** put a player on the block, tap a team to raise the bid, mark them SOLD or Unsold, and undo a bid or a sale if needed.
- **Projector screen:** a full-screen view of the current player, the current bid, the leading team, the last 10 bids as team-coloured plates, the SOLD or UNSOLD result on the player's card, and every team's remaining purse. It updates live, on the same computer or on a different one signed in to the same account.
- **End auction:** closes bidding, the projector and the captain and auctioneer links; the live sheet stays open and says the auction is completed. Players' details can still be edited and exported. **Reopen auction** undoes it.


## Pages

- `/` (`index.html`): the home page everyone lands on, showing how an auction runs, with sign-up and sign-in. Old app links (`/?a=…`, `/?screen=…`, `/#projector`) still open the app.
- `/app` (`app.html` + `app.js`): sign-in and the organiser's app (My auctions, setup, control panel, projector).
- `/guide` (`guide.html`): the step-by-step guide to running an auction, with screenshots (`img/guide/`, made from a demo auction on a local copy). Linked from the home page (nav, hero, footer) and the sign-in screen.
- `/privacy` (`privacy.html`): the privacy policy (needed for Google sign-in).
- `captain.html`, `auctioneer.html`, `sheet.html`: the captains', auctioneer's and live sheet pages.
## Where things run (all on Cloudflare)

- **Website files**: served by Cloudflare Workers from this repo (`wrangler.jsonc`, `.assetsignore`); every push to `main` deploys.
- **Accounts, data and live updates**: `worker.js`. Accounts (email, Google ID, sign-in codes, 90-day sessions) are in the `Accounts` Durable Object, and visit counts in the `Visits` one. The app's data lives in `Store` Durable Objects, one per channel (a person's auctions, an auction's public copies and bids, links, approvals), with the same access rules. Pages talk to it through `cloud-auth.js` and `cloud-db.js` over live connections.
- **Approvals**: with `OPEN_SIGNUP` "false", every new account waits for the organiser (the `ORGANISER_EMAIL` secret) to approve it.

## Players list

Download the blank sheet (`players-template.xlsx`, also linked from the app), fill in one player per row: **Name**, **Details** (shown as a second line), **Unavailability**, and **Photo (Google Drive link)**, then upload it with **Upload players sheet** (`.xlsx` or `.csv`). The sheet's **S.No** column gives each player a serial number (a sheet without it is numbered in row order). **Random player** puts a random player who hasn't been up yet on the block, from the serial-number range set under **Pick at random from serial no.** (or the whole list); when everyone in the range has been up, the panel says so. **Random unsold player** brings back a random unsold player at any time, whatever the range. **Bring by serial no.** brings up a specific player, and any player can also be brought up from the list. Re-uploading an edited sheet keeps who has been sold or unsold.

Photos must be shared in Drive as “Anyone with the link”. They show on the projector, the captains' pages, the control panel and (small, before each name) the live players sheet; if a photo can't load, the player's initials show instead. `players.js` reads the sheet in the browser, with no extra library.

## Changing the players list during the auction

On the Players tab: **Add players from a sheet** appends another sheet's players, numbered after the last (any number of times; the sheet's own S.No is ignored). **Replace with a new sheet** swaps the list; players keep their ids, and so their sales and unsold status, matched by name and number, then name, then number (a player renamed in the app whose old name is still in the sheet). Removed players stay out (each takes out the row with their name, the nearest number when names repeat), and the numbers after them close up. **Add a player** and **Edit** use one dialog (`#pDlg`): name, role, details, unavailability, photo link and **player number** (moving no. 201 to 55 shifts 55–200 down one; moving down shifts the other way; the list is kept sorted by number). For a sold player, **Sale** changes the team or price (checked against the new team's purse and squad size) or cancels the sale. **Remove from the auction** (not for sold players or the one on the block) moves a player to `S.removed`, listed under the list with **Put back**. Numbers never have gaps: removing no. 5 of 10 moves 6–10 up to 5–9 (`renumber` in `app.js`), and **Put back** returns the player to the number they'd have now, moving the players from there down one. The Random player range keeps the same players (5 to 12 becomes 5 to 11), the player on the block shows their new number, and other removed players keep the place they'd come back to. Edits are copied to the name and role kept with sales and unsold entries and to the player on the block, so every page shows them. Players typed in at the auction (not on the list) can be edited from the Sold or Unsold card: name, role and the sale.

## Export for captains (Excel and PDF)

Players tab → **Download Excel** / **Download PDF** (`export.js`, loaded on first use). Squads first (team totals, then each team's players and prices, in the chosen squad order), then every player with their current details, status, team and price; removed players are left out. The .xlsx is written in the browser (a zip of XML files, no library); the PDF uses jsPDF and jspdf-autotable, bundled into `vendor/pdf-4.2.1.js`, with a Latin subset of Poppins (`vendor/*.ttf`, so accents and ₹ print) — licences in `vendor/LICENSES.txt`. Empty columns (no roles, say) are left out of the PDF.

**Squad order** (Projector tab → Order of players in each squad): most expensive first (default) or order bought, used by the projector squads board, the live sheet's Squads view, captains' pages and the exports (`squadSort` in `shared.js`).

## Team colours, bids on the live sheet, cooldown

**Team colours** (Projector tab): two sliders, 0–100% (default 30%). *Squads board on the projector* tints each team's card with its colour (`S.sqTint`); *Bids on the live players sheet* fills each bid plate (`S.bidTint`). The text on a tinted card or plate is dark or white, whichever contrasts more (`tintOn` in `shared.js`). The live sheet's Squads view isn't tinted.

**Bids on the live sheet**: the on-the-block card lists bids top to bottom, newest first (5, then **Show all N bids**), beside the player on a computer and under them on a phone. **Tap a player** (a row or a squad entry, anywhere but the photo) for a box with their bids, winning bid at the top and the base price at the bottom (live for the player on the block). The sheet's copy of the auction carries each sale's bids (`trail`) and base price for this.

**Bid cooldown** is for everyone: after any accepted bid, no captain's bid is accepted until it has passed (checked on the control panel against the last bid's time), and every captain's button waits with "New bid just in". The control panel's own team buttons aren't held back.

## Live players sheet

In the **Players list** card, **Create live sheet link** gives a view-only page (`sheet.html#<liveId>`) laid out like a spreadsheet: every player from the uploaded sheet, green when sold (with team and price), red when unsold, yellow while on the block. It has counts and filters (yet to come, sold, unsold, by team), search, and each team's spend and purse, and it updates as the auction goes. Captains' bid pages link to it too.

At the top, a compact card shows the player on the block (photo, role, current bid and leading team) with the **trail of bids** so far (Base → Hawks 1,200 → Royals 1,400 → …, newest highlighted). Between players it shows the last result (sold with its trail, or unsold). Once the auction is finished (every player on the list sold or unsold, or with no list, every team at its minimum: `isFinished` in `app.js`), the control panel stops sending the last result (`sheetState`), so the top is empty and the page starts with the list (`tests/t76.py`). Opening an auction on the control panel also sends its sheet the current state straight away (`receive`), so an open sheet catches up without waiting for the next sale. Once the auction is ended (**End auction**), the top says **Auction completed** instead (see Ending the auction). The control panel keeps each player's trail with the sale, so undoing a sale brings the bids back. A **Players | Squads** switch (remembered on the device) swaps the list for a card per team: logo, purse left, spent, players bought out of the maximum, slots left, max bid, and the squad with photos, roles and prices, most expensive first. It reads `live/<liveId>` and `live/<liveId>_pool` (the players list, written only when it changes), so it needs no extra database rules.

**Photos open large when tapped** (players list, the on-the-block card and squad cards): the photo alone, full screen. The small photo shows at once, then a sharp copy sized for the screen (Drive photos at its width, 1200–2400px; other links as they are) replaces it, never stretched past its own size. ✕, a tap outside it, Esc or the phone's Back button closes it. Players without a photo, or whose photo won't load, keep their initials and don't open.


The sheet is fed by a small Cloudflare program (`worker.js`): each auction gets a live "room" (a Durable Object) that the control panel sends every change to, and that forwards it to every open sheet. Forwarding is free on Cloudflare, so a big audience costs almost nothing. Pushes need the auction's secret sheet key, checked against `sheetHash` in the auction's public live copy. If a viewer can't reach the room, the sheet falls back to Firebase (`live/<id>_board`, which changes once per player, not per bid). Pages in the background pause after 20 seconds.
## Captain bid links

On the auction screen, **Create captain links** gives each team its own secret link (`captain.html#<token>`). A captain opens it on a phone, with no sign-in, and gets a big BID button that glows while bidding is open. The page shows the player on the block, the current bid and who holds it, and further down their squad, spend and purse left.

Bids are checked and applied by the auctioneer's open control panel: the bid must be for the player still on the block, at the next amount, by a team that can afford it, and outside the team's **bid cooldown** (set on the control panel, to one decimal place). If two captains bid the same amount at the same moment, the first to arrive wins and the other is told. **Replace all links** makes the old links stop working.

## Accounts: Google or an emailed code, and the organiser view

There are no passwords. People sign in with **Continue with Google** or by typing their email, getting a 6-digit code by email and typing it in. A new email simply gets an account; an email that already has one (from Google, a code, or a password from before codes) opens that same account.

- **Codes** are sent through [Resend](https://resend.com) from `EMAIL_FROM` (`no-reply@bidstumps.in`), with the API key in the `RESEND_API_KEY` secret (Cloudflare dashboard → Worker → Settings → Variables and Secrets). The domain is verified in Resend (its DNS records are in Cloudflare). Resend's free plan sends up to 100 emails a day; sign-ins last 90 days per device, so a code is needed only on a new device.
- A code works for 10 minutes and allows 5 tries. A new code can be asked for 3 minutes after the last one (the sign-in screen counts down), at most 5 an hour per email and 20 an hour per network address, so the form can't be used to flood an inbox.
- **Google**: the page gets an ID token from Google and `worker.js` checks it (Google's signature, made for this site's client ID, not expired, email verified). The button shows once `GOOGLE_CLIENT_ID` in `wrangler.jsonc` is set (Google Auth Platform → Clients → Web application, with `https://bidstumps.in` as an authorised JavaScript origin).
- **Testing locally**: `wrangler dev --var DEV_SHOW_CODE:true` shows the code on screen instead of emailing it (only when there's no Resend key); `--var CODE_RESEND_WAIT:2` shortens the wait between codes.

The organiser is the account whose email is the `ORGANISER_EMAIL` secret (kept out of the public code; the server tells the app which account it is). Anyone can sign in and create auctions straight away (`OPEN_SIGNUP` "true"); with "false", new accounts wait on a "New accounts" card for approval.

**Organiser view** (My auctions → Open organiser view, or `app?admin`): visit counts (see Visit counts below), every account (joined, last sign-in and how, number of auctions, last active), each account's auctions, and each auction's full details: settings, squad rules, teams with spending and purse left, sold and unsold players, and the players list. Looking is read-only and invisible to the owner: it reads copies over `/api/admin/…`, which answers only the organiser's session, and never opens the auction's live connection. **Edit details** makes the tournament settings, team names and colours, and players' names, roles, base prices and details editable; nothing is saved until **Save changes** shows the list of changes and the organiser confirms. The server refuses the save if the auction changed in the meantime (for example, they're running it), so an edit never overwrites their work. An open control panel picks up a saved edit straight away.

**Handing an auction to someone** (organiser only): on an auction's page in the organiser view, **Who runs it → Transfer it to someone** takes an email (the organiser's own auctions also have a **Transfer** button on My auctions, which opens that form). After a confirmation, the auction moves into that email's account, made for them if they've never signed in, so it's there the first time they sign in with that email. Its saved copies go with it, and its captain links, projector links and live sheet change owner, so every link already shared keeps working. The new owner can do everything with it: run it, change it, delete it, and remove the organiser's access (a note on the auction, **Remove their access**). The organiser stays a manager (the auction's `mgrs`) and finds it on My auctions under **Shared by you**, where they can open and run it, **Take it back** (it moves back into their account) or **Step away** (it stays with the owner). If the owner removes their access, an open control panel stops at once and the entry says so, with **Remove from list**. The server allows a manager to change the auction (never to add managers), write its public copies in the owner's name, and save the copy made before a reset; `/api/admin/transfer`, `/takeback` and `/leave` answer only the organiser.

## Visit counts (organiser only)

The organiser sees **total visits** and **unique visitors** on My auctions (in the Organiser view card) and, with today, the last 7 days and the last 30 days, at the top of the organiser view (**Visitors**, with **Refresh**). Nobody else can get them: `/api/admin/visits` answers only the organiser's session, and `/api/visit` (where pages report a visit) answers every request with nothing. Signing out, or someone else signing in on the same page, clears the numbers from the page.

- Every page loads `visit.js`. The first time a browser opens the site it makes a random ID (`bs_vid` in its storage); when a visit starts it sends only that ID. No name, email, account or internet address is kept (the address is used only in memory, to stop one address making up more than 100 new visitors an hour).
- **A visit** is one sitting: refreshing or moving between pages doesn't count again, and a new visit starts after 30 minutes away (`bs_seen`, updated while a page is open and when it's closed; a tab coming back into view after 30 minutes counts too). The server also counts at most one visit per ID per 30 minutes.
- **Unique visitors** are the different IDs: one per browser, so the same person on a phone and a laptop counts twice, and a browser whose storage is cleared counts again. A browser that blocks storage isn't counted.
- Not counted: search engines and other bots, link previews (WhatsApp, Telegram and so on), headless browsers, and reports from other websites.
- **The organiser's own visits aren't counted.** When he signs in on a browser, the app marks it (`bs_novisit`), so `visit.js` sends nothing from it, and when it loads the counts it names that browser's ID, so the server forgets every visit it made (earlier ones too) and ignores it from then on. Signing out changes nothing; if someone else signs in on that browser later, it gets a new ID and counts as a new visitor. Visits from a browser he has never signed in on can't be told apart.
- Stored in the `Visits` Durable Object (worker.js): one row per ID (first and last visit, number of visits), per ID per day, and per day (visits, visitors), plus the organiser's IDs (`left_out`), with days running midnight to midnight India time. Counting started on 2 January 2027. `tests/t78.py` checks it.

Nobody else can see or change another account's auctions: the database only lets each account read and write its own (`users/<uid>/…`), and the organiser API checks the organiser's session on every request.

The live sheet link can be replaced ("New link"): the old link stops working, and captains' and the auctioneer's pages link to the new one.

## Auctioneer's phone

The control panel can make one more link, for the auctioneer's own phone. It shows the player on the block and one big button: UNSOLD until the first bid comes in, then SOLD. SOLD stays locked for the wait-before-SOLD time after each new bid, and the control panel ignores a press if a new bid arrived in the meantime. Keep the control panel open, because it applies the presses.

## Ending the auction

**Bidding → End the auction → End auction** (two taps; disabled while a player is on the block) sets `phase` to `'ended'` (with `endedAt`). **Reopen auction** sets it back to `'auction'`; nothing else changes, so every link works again as before. `tests/t77.py` checks both.

- **Control panel:** an **Auction ended** card at the top (when, sold and unsold counts, the live sheet link with Copy / Share / Open, and **Reopen auction**), then only the Players tab, without the tab bar: the players list with **Edit** (name, role, details, unavailability, photo and number, but no Sale, Remove or Add, and no upload, Bring or Put back; `#poolCard.ended`), **Export for captains** (Excel and PDF) and the sold and unsold lists. The projector buttons are hidden. My auctions and the organiser view say **Ended · N sold**, with no Projector screen button.
- **Projector:** the signed-in projector and the three public links show "This auction has ended" and nothing else (`renderProj`). The public copy `live/<screenId>` is cut down to the name, theme and logo while ended (`screenData`), so nothing of the auction is served there.
- **Captains' and auctioneer's pages:** a message that the auction has ended, with a button to the live sheet; no bidding (the control panel also stops listening for bids: `syncBidListener` only runs during `'auction'`).
- **Live sheet:** stays open. The top card says **Auction completed** with the sold and unsold counts, the header badge says "Auction completed" instead of "Live", and players never brought up are **Not auctioned** (filter and rows). It keeps working until the auction is deleted.
- An ended auction counts as finished (`isFinished`), so a copy saved before a reset is kept until deleted.

## Reset safety net

Resetting an auction first saves a copy of it under My auctions → Saved before reset (the setup screen also offers it straight after a reset). Restore brings back the teams, sales, players and the same captain links. Copies are deleted after 7 days, except copies of finished auctions, which stay until you delete them.

## Control panel tabs

**Purse per team during the auction:** **Teams & rules → Teams → Purse per team → Change** sets a new purse for every team. Before it's applied, a confirmation lists each team's purse left before and after. It refuses an amount that would leave a team below what it has already spent, or unable to pay a bid it's leading. Spending and **Add to purse** changes still count on top; the change appears in **Purse changes** with **Undo**, and the projector, captains' pages and live sheet update straight away.

During the auction (until it's ended: see Ending the auction) the control panel has five tabs, grouped by what they affect: **Bidding** (player on the block, random pick and serial no., team bid buttons, SOLD / Unsold / Undo / Take off the block), **Teams & rules** (purses and top-ups, stop a team, squad rules, bid increments, wait before SOLD, bid cooldown, Start over), **Players** (players list, sold, unsold), **Projector** (what the projector window shows, last 10 bids, team-box text size, squads page timer, theme and logo, public projector links) and **Links** (captain bid links, auctioneer's phone, live sheet link). The tab bar stays at the top while scrolling, the last tab used is remembered on each device, starting the auction opens Bidding, and bringing a player up from the Players tab jumps to Bidding.

## Team logos

In setup, each team row has **+ Logo**. Logos are shrunk to at most 160px and kept together in one record per auction (`live/<tlId>`), which the projector, public projector links, captains' and auctioneer's pages read only when it changes; the live sheet gets them through its room. They show before the team's name on the projector (team boxes, leading team, recent bids, SOLD), the squads board, the captains' pages (team, BID button, leader), the live sheet and the control panel's bid buttons. During the auction, **Teams & rules → Team names, colours and logos** changes names, colours and logos, and every screen updates straight away.

## Public projector links

The **Public projector links** card (Projector tab) gives three view-only links that anyone can open on a TV, laptop or phone without signing in: **Auto** (squads board between players, bidding while a player is on the block), **Squads** (always the squads board, with no SOLD card) and **Bidding** (always the bidding view). Each link always shows its own view, whatever **Projector shows** is set to. All three read one copy, `live/<screenId>`, which holds only what the projector shows and is written by the control panel whenever that changes. **New links** replaces all three (the old ones say they aren't active); reset keeps them, ending the auction shows "This auction has ended" on them until it's reopened, and deleting the auction switches them off.

**On a phone** the projector (public links and the signed-in projector view alike) changes layout. Held upright: a slim title bar, then the player, the current bid, the last 3 bids and the teams in two columns, one under the other (the page scrolls if it runs long), and the squads board is every team in one list to scroll instead of rotating pages. Held sideways: a slim title bar and everything sized to the short screen, with the team strip scrolling sideways when there are many teams. Turning the phone switches straight away. Laptops, TVs and projectors keep the full layout.

**On a laptop, TV or projector** the bidding view fits the screen it's on, full screen or in a window. The stage (between the title bar and the team boxes) has a fixed height, set by the screen and the number of team rows, and each part of it (the player's details, the bid box with the last bids, the SOLD card, "Next player coming up") keeps its full size when it fits and otherwise shrinks on its own just enough to fit (`fitStage` in `app.js`, through `--f`, down to 40%), so nothing runs onto the team boxes or the title bar. The photo is never taller than the stage (`--sh`). The last bids list keeps room for the newest 3 bids, unless that would take the bid box below 60%. It fits again when the window changes size, goes full screen or the fonts load. `tests/t74.py` checks 22 screen sizes with 4 to 24 teams.

**The squads board** (`squadPlan` and `fitSquads` in `app.js`) gives each team a card with its squad as one list going down, never split into side-by-side columns. Up to 5 teams share a screen; more are split evenly across pages that take turns (**Switch squads pages every…**), with extra pages if the text would otherwise get too small to read. For the teams on a page it picks the rows and columns that give the biggest text on that screen, so as squads grow it moves from a grid of shorter cards to one row of taller cards, at a point that depends on the screen's shape. Then it fits the text size on the screen itself. A team name too long for its card shrinks on its own (`--ns`), down to the size of the player names, before the whole board does. `tests/t75.py` checks 4, 8 and 12 teams with long squads on 8 screen sizes.

## Running an auction with a projector

**Same laptop:** press Windows key + P and choose Extend. Open the auction, click **Open projector screen**, drag that window onto the projector and click **Full screen**.

**Different devices:** sign in on the projector laptop and click **Projector screen** next to the auction. Then run the bidding from any other device signed in to the same account. Or, with no sign-in on the projector laptop, open one of the public projector links.

## How it's built

- `index.html`: the home page. `app.html`, `app.js`: sign-in, My auctions, setup, control panel and projector.
- `captain.html`/`captain.js`, `auctioneer.html`/`auctioneer.js`, `sheet.html`/`sheet.js`: the captains', auctioneer's and live sheet pages.
- `worker.js`: everything on the server (accounts, Google sign-in check, data with its access rules, live sheet rooms). `cloud-auth.js` and `cloud-db.js` are how pages talk to it.
- `visit.js`: loaded by every page; reports the start of a visit for the organiser's visit counts.
- `shared.js`: themes and helpers used by every page (including Drive photo links). `players.js` reads the uploaded players sheet; `players-template.xlsx` is the blank one.
- `logo.svg`, `favicon.svg`, `apple-touch-icon.png`: the BidStumps logo and icons. `privacy.html`: the privacy policy.
