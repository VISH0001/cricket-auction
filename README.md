# Cricket player auction

A web app for running cricket player auctions with a projector.
Live site: https://vish0001.github.io/cricket-auction/

- **Accounts:** anyone can create an account with an email and password. Each account has its own auctions, and nobody else can see them.
- **Setup:** tournament name, number of teams (locked once the auction starts), team names and colours, purse per team, bid increment.
- **Control panel:** put a player on the block, tap a team to raise the bid, mark them SOLD or Unsold, and undo a bid or a sale if needed.
- **Projector screen:** a full-screen view of the current player, the current bid, the leading team, a SOLD stamp and every team's remaining purse. It updates live, on the same computer or on a different one signed in to the same account.

## Running an auction with a projector

**Same laptop:** press Windows key + P and choose Extend. Open the auction, click **Open projector screen**, drag that window onto the projector and click **Full screen**.

**Different devices:** sign in on the projector laptop and click **Projector screen** next to the auction. Then run the bidding from any other device signed in to the same account.

## How it's built

- `index.html`: page layout and styles
- `app.js`: app logic, using Firebase Authentication (email and password) and Cloud Firestore
- `firestore.rules`: the database rules. Each user can read and write only `users/{their uid}/auctions/*`. Paste them into Firebase console → Firestore → Rules.

The Firebase config in `app.js` is public by design. The rules are what protect the data.
