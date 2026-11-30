# Pickleball 3D on Supabase

The game uses your Supabase project for four things:

| Feature | What it does | Needs |
|---|---|---|
| **Accounts** | Email + password sign-in (optional: everything offline works without an account) | Step 1 |
| **Saved profile** | Your username, character look and settings follow you to any computer | Steps 1 + 2 |
| **Stats + leaderboard** | Every finished match is saved; Account → Stats / Leaderboard | Steps 1 + 2 |
| **Quick match** | Play → Find match searches a Realtime lobby for another player (1v1); after 30 s with nobody around you play the AI | Step 3 (usually already on) |
| **Play a friend** | The 6-character code for private online matches goes through your project's Realtime | Step 3 (usually already on) |

Your project is already wired into the game (in `src/cloud.js`):

- Project URL: `https://bzpugqbtftdnrxbgesjk.supabase.co`
- Publishable key: `sb_publishable_MMw24RXd49hNcGnxROXF6Q_Pz53m0Ks`

The publishable key is designed to be public, so it's fine inside the game file. What each player can read or write
is controlled by the row-level security rules in `schema.sql`. **Never put a secret key (`sb_secret_…`) or the
`service_role` key in the game.**

You do the steps below once, in the Supabase dashboard. It takes about 5 minutes.

---

## Step 1 · Turn on email + password sign-in

1. Go to <https://supabase.com/dashboard> and open your project (`bzpugqbtftdnrxbgesjk`).
2. In the left sidebar click **Authentication**.
3. Click **Sign In / Providers** (older dashboards call it **Providers**).
4. Under **User Signups**, make sure **Allow new users to sign up** is **on**.
5. Click **Email** in the provider list and make sure **Enable Email provider** is **on**.
6. Turn **Confirm email** **off**, then click **Save**.

Why step 6: the game is a file you double-click, so a "confirm your email" link has no web page to come back to.
With Confirm email off, an account works the moment it's created. If you'd rather keep it on, that also works:
players click the link in the email (it confirms the account even if the page it then opens doesn't load), and then
sign in from the game.

Optional, same area:

- **Password rules** (under Email): currently at least **10 characters** with lowercase, uppercase, a digit and a
  symbol. The game's sign-up form shows and checks the same rules (`PASS_RULE` at the top of the auth section in
  `src/cloud.js`). If you change them here, change `PASS_RULE` too and rebuild, or the form's hint will be out of
  date (Supabase still enforces whatever is set here). Existing players keep signing in with their old passwords.
- **Leaked password protection**: turn it on if your plan offers it.

You don't need to set a Site URL or any redirect URLs. The game never uses them.

---

## Step 2 · Create the tables (paste the SQL)

1. In the left sidebar click **SQL Editor**.
2. Click **New query** (or the **+** button).
3. Open `supabase/schema.sql` from this folder in any text editor, select everything (Cmd+A / Ctrl+A), and copy it.
4. Paste it into the query box and click **Run** (or press Cmd+Enter / Ctrl+Enter).
5. You should see **Success. No rows returned**.

Notes:

- If Supabase asks you to confirm because the query contains `drop policy` / `drop trigger` lines, click
  **Run this query**. Those lines only remove an *older copy of this script's own* rules before recreating them, which
  is what lets you run the file again safely after updating the game.
- To check it worked: click **Table Editor** in the sidebar. You should see two tables, **profiles** and **matches**
  (both empty for now). Each shows a "RLS enabled" badge.

What the script creates:

| Object | Purpose |
|---|---|
| `profiles` table | One row per player: username, `look` (character), `settings`. Made automatically when someone signs up. Players can only edit their own. Signed-in players can see usernames (for the leaderboard and online names). |
| `matches` table | One row per finished match: win/loss, score, opponent, map, difficulty, longest rally, duration. Players can only add and read **their own** matches. |
| `get_leaderboard()` | Returns the top players' totals (never anyone's individual matches). Signed-in players only. |
| `username_available()` | Lets the sign-up form check a name before creating the account. |
| `on_auth_user_created` trigger | Creates the profile when an account is made. If the name is taken it picks a free one, e.g. `alex2`. |

---

## Step 3 · Check Realtime (online matchmaking)

Quick match (the `pb3d-lobby` channel) and friend codes use Realtime **presence + broadcast** channels. They don't need
any tables, so step 2 isn't required for online play.

1. In the left sidebar open **Project Settings** (the gear), then **Realtime**. On some dashboards it's
   **Realtime → Settings**.
2. Make sure **Allow public access** (channel access) is **enabled**. That's the default.
   - If you turn it off, Quick match always goes straight to the AI, and friend codes fall back to the free public
     PeerJS server.

You don't need to turn on "Realtime" for any table.

---

### How online matches use Realtime

Players first try a direct connection between their computers. If their networks don't allow that (common with
strict home routers, phone hotspots and some internet providers), the game automatically carries the match through
your project's Realtime instead. That uses about **25 Realtime messages per second** per match, so the free plan
(100 messages per second, 2 million per month) covers roughly **20 hours of such matches a month** in total. Matches
on a direct connection use almost none. **Project Settings → Usage** shows how many you've used.

---

## Step 4 · Try it

1. Double-click `pickleball.html`.
2. Main menu → **Account** → **Create an account**. Pick a username (3-20 letters, numbers or `_`), enter an email and
   password, then click **Create account**. You should see "Welcome, …!".
   - In Supabase: **Authentication → Users** shows the new user, and **Table Editor → profiles** shows their row.
3. Change your shirt colour in **Customize**. A couple of seconds later the `look` column in **profiles** updates.
4. Play a match vs the AI to the end. **Account → Stats** shows it, and **Table Editor → matches** has the row.
5. **Account → Leaderboard** lists you once you've finished a match vs the AI or online.
6. Online: **Play → Online → Host a game** on one computer and **Join a game** with the code on another. If both
   players are signed in, each sees the other's username instead of "Friend".

---

## How the leaderboard ranks players

Score = online win **3** points · hard AI win **2** · medium AI win **1** · easy AI win **½**. Losses don't subtract.
Matches with 2 players on one computer don't count, and neither does the tutorial. Ties are broken by wins, then win rate.
The ranking rules live in `get_leaderboard()` in `schema.sql`: change the numbers there and run the file again.

Results are reported by the game itself, so a determined player could, in theory, submit fake results to your
project with their own login. For a friends-and-family leaderboard that's normally fine. If it ever matters, you can
remove a player's rows (see below).

---

## Housekeeping

| Task | How |
|---|---|
| Delete a player and all their data | **Authentication → Users** → the user's **⋯** menu → **Delete user**. Their profile and matches are deleted with them. |
| Reset the whole leaderboard | SQL Editor: `truncate public.matches;` |
| Rename a player | **Table Editor → profiles** → edit `username` (3-20 letters, numbers or `_`, unique). Players can also do it themselves: Account → Change username. |
| Update after a new game version | If the new version includes an updated `schema.sql`, paste and run it again. It's safe to run repeatedly. |
| Use a different Supabase project | Edit `CLOUD_URL` and `CLOUD_KEY` at the top of `src/cloud.js`, run `python3 tools/build.py`, then repeat steps 1-3 on the new project. |

What's stored: email address and password hash (managed by Supabase Auth), username, character look, game settings,
and match results. Online matchmaking only passes connection details through Realtime for a few seconds. Nothing
about the match itself goes through Supabase, because the game runs directly between the two computers.

---

## Troubleshooting (messages you might see in the game)

| Message | Fix |
|---|---|
| "The database isn't set up yet: paste supabase/schema.sql…" | Do step 2. |
| "Account created. Check your email to confirm it…" | **Confirm email** is still on (step 1.6). Either turn it off, or click the link in the email, then sign in. |
| "Confirm your email first…" | Same as above. |
| "Wrong email or password" | Check them. To reset a password, use **Authentication → Users → ⋯ → Send password recovery**, or just delete the user and sign up again. |
| "Signups not allowed for this instance" | Turn on **Allow new users to sign up** (step 1.4). |
| "That username is taken" | Pick another. Names are unique ignoring capitals. |
| "Can't reach the server (are you online?)" | No internet, or something (school/office network, ad blocker) blocks `*.supabase.co`. Offline play still works. |
| Online code says "No game found" | Check the code. The host must keep the Online window open until the friend joins. |
| Online won't connect even though the code is found | Some networks (school/office Wi-Fi, some mobile hotspots) block direct connections between computers. Try another network. The **Can't connect? Use manual codes** option has the same limitation. |
| Supabase pauses the project | Free projects pause after about a week with no activity. Open the dashboard and click **Restore project**. |
