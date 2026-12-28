# The “She Gone” Cup

Permanent tournament website, built for phones: handicap-adjusted live scoring, a shared leaderboard, statistics,
side games, photos, a shared ledger and an archive of every year.
Plain HTML, CSS and JavaScript on **GitHub Pages**, with **Supabase** holding the scores and photos. No build step.

## Put it online

1. **Supabase**: create a project. Open *SQL Editor*, paste all of `supabase/schema.sql`, and run it.
   It also creates the `sgc-media` storage bucket and its access rules. Then run this with a passcode you choose (6+ characters). All the golfers share it, and it opens everything:
   ```sql
   select sgc.set_passcode('your-code');
   ```
   Do not commit the passcode. Running this again changes it and signs everyone out.
   To keep the Administrator page to yourself, use `select sgc.set_passcodes('golfers-code', 'administrator-code');` instead.
2. Copy the project URL and publishable key from Supabase into `js/config.js`. Both are safe to be public.
   Never put the secret or service_role key in this repository.
3. Run `npm run stamp`, commit and push.
4. **GitHub**: *Settings > Pages > Deploy from a branch*, `main`, `/ (root)`. The `CNAME` file sets the custom domain, shegonecup.com (DNS is at GoDaddy).

## How it works

- Only gross scores and side-game inputs are stored. `js/scoring.js` and `js/sidegames.js` work out everything else.
- Phones check for changes every 4 seconds. With no signal, entries wait on the phone and send themselves later.
  If two phones score the same hole, the entry made last wins and the other golfer is told.
- A round counts on the leaderboard once it is finalized, which needs all 72 scores. It can be reopened from the Administrator page.
- The browser can only call the `sgc_*` database functions. Each checks the caller's session; tables are not reachable.
- `js/stats.js` works out statistics, careers, records, the activity feed, scenarios and who owes whom. Only finalized rounds
  count toward careers and records. Nothing there is typed in or stored.
- Photos and videos go to Supabase Storage under random names, accepted only after a signed-in golfer reserves the name.
  Anyone who has a file's link can open it, even when the tournament is private. The free plan stores 1 GB, 50 MB a file.
- The ledger is only sent to signed-in golfers.
- A new year is created on the Administrator page. Earlier years are never overwritten.
- `js/seed.js` is only the starting data. After setup, edit the tournament on the Administrator page.

## Change it

```sh
npm install
DATABASE_URL=postgresql://localhost/sgc_dev npm run dev         # passcodes: golfers / chairman1
TEST_DATABASE_URL=postgresql://localhost/sgc_test npm test      # wipes that database; name must contain "test"
npm run stamp                                                   # before every push, or phones keep the old version
```

After changing `supabase/schema.sql`, run the whole file again in Supabase. It keeps all tournament data.

`test/reference/` holds the official handoff's scoring file and data; the tests check this site against them.
Fonts are under the SIL Open Font License (see `fonts/`).
