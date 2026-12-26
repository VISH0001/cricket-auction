# Tests

Browser tests (Playwright for Python, with Google Chrome). The setup and the list of suites are in CLAUDE.md, under Testing.

- `t3.py`: shared helpers. Every test loads them first.
- `t50`–`t72`: run against `wrangler dev`, started by `tools/runwr.sh`.
- `t10`–`t40`: the older mock suite, which uses the fake back end in `mock/` and the site served by `python3 -m http.server 8765`.
- `g_shots.py`, `g_signin.py`, `g_check.py`: screenshots for the guide page, and a check of that page.
- `shots_proj.py`, `shots_players.py`, `t60_demo.py`: screenshots for checking layouts.
- `sheet/`: sample players sheets and images. `demo/`: the demo auction's players list, team logos and tournament logo. `fonts/`: local copies of the site's fonts. `mock/`: the fake back end.

The tests sign in as `organiser@example.com`, which `tools/runwr.sh` sets as the organiser. Screenshots and other output files are git-ignored.
