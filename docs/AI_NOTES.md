# AI notes

Where AI helped, where I checked it, and where I didn't use it. Written by Claude Code after each task.
Boxes under "To check by hand" start empty; I tick one only after I have done that check myself.

## 21 Dec 2026 — 0.1 Scaffold

- **AI generated:** all of it: npm workspaces, TypeScript, ESLint, Prettier and Vitest config, `docker-compose.yml`, `.env.example`, the README, and `DECISIONS.md` (copied from §5 of the plan).
- **To check by hand:**
  - [ ] `npm install && npm test && npm run lint` pass on my machine
  - [ ] I can say what each script in `package.json` does
  - [ ] `.env.example` has no real values, and `.gitignore` covers `.env`
- **Trade-offs:**
  - One root `tsconfig.json` instead of one per workspace. Simpler to explain; `apps/web` gets its own in Phase 2 because it needs browser types.
  - `packages/shared` is imported as TypeScript source with no build step, so it can't go stale. Whatever runs the server must understand TypeScript.
  - `npm run lint` also runs the TypeScript compiler, because Vitest strips types without checking them.
  - There are no tests in this commit, so `npm test` uses `--passWithNoTests`. Task 0.2 removes that flag.

## 21 Dec 2026 — 0.2 Health endpoint

- **AI generated:** `app.ts`, `index.ts`, the contract test, and the `dev` and `start` scripts. The test was written first and failed with a 404 before the route existed.
- **To check by hand:**
  - [ ] `npm run dev`, then `curl localhost:3000/api/health` returns exactly `{"status":"ok"}`
  - [ ] I can explain why `app.ts` and `index.ts` are separate (tests import the app without opening a port)
- **Trade-offs:**
  - The server runs its TypeScript directly with `tsx`, in production too. That avoids a build step, at the cost of one runtime dependency and a slightly slower start.
  - `PORT` is read straight from the environment. `config.ts` with zod validation comes in Phase 1, when there is more to validate.

## 21 Dec 2026 — 0.3 Scoring engine

- **AI generated:** `types.ts`, `scoring.ts`, `buckets.ts` and all their tests. The tests were written first and run against empty stubs (95 of 95 failed), then the code was written.
- **Decided by me:** free hits carry over after a wide, and byes off a no-ball are not charged to the bowler (DECISIONS 15 and 16). The plan did not settle either, so Claude Code stopped and asked.
- **To check by hand:**
  - [ ] Read every case in the two `scoring.*.test.ts` files against the cricket rules. AI wrote both the tests and the code, so a rule misread once would pass in both.
  - [ ] Read `applyBall` line by line, especially the order: new batter, completed runs, end of over
  - [ ] Agree with decisions 17–19, which Claude Code made
- **Trade-offs:**
  - `applyBall` rejects impossible deliveries (such as bowled on a wide) instead of ignoring them, so a simulator bug fails loudly.
  - The state is copied on every ball. That is slower than editing in place, but safe, and there is only one ball every 2.5 s.
  - `runsInOver` is an addition to the plan's function list; decision 6 needs it. Voiding predictions and scoring only once need the database, so they come with task 3.1.
  - WebSocket message types are left out of `types.ts` until task 2.1 uses them.
- **Who wrote what:** the engine follows the cricket rules in the plan, and AI wrote both the tests and the code.

## 21 Dec 2026 — 1.1 Database, migrations and seed

- **AI generated:** `config.ts`, `db/pool.ts`, `db/migrate.ts`, `db/seed.ts`, `auth/passwords.ts` and their tests. `001_init.sql` is the SQL from §4.2 of the plan, unchanged. Tests were written first and failed against stubs.
- **To check by hand:**
  - [ ] Run `npm run migrate` twice on my machine; the second run says "No new migrations"
  - [ ] Compare `001_init.sql` with §4.2 and be able to explain each constraint
  - [ ] Explain the lock in `migrate.ts` (two servers starting together must not both create the tables)
  - [ ] Agree with decision 20 and the made-up team names in `seed.ts`
- **Trade-offs:**
  - All pending migrations run in one transaction, so a failure leaves nothing half-done. Statements that can't run in a transaction, such as `CREATE INDEX CONCURRENTLY`, would need a change.
  - `BIGINT` values are read as JavaScript numbers. That is exact up to 2^53, far above any `seq` we will reach.
  - `npm test` now needs Postgres. The unit tests still run alone with `npx vitest run packages`.
  - `db/seed.ts` is not in the plan's file list; it keeps `migrate.ts` to one job.

## 21 Dec 2026 — 1.2 Auth

- **AI generated:** `auth/routes.ts`, `auth/tokens.ts`, `auth/middleware.ts`, `checkPassword`, `errors.ts`, the `/simulate` stub and all the tests. Tests were written first and failed because the routes did not exist.
- **To check by hand:**
  - [ ] Sign up and log in with `curl` on my machine
  - [ ] Explain how a request goes through `requireAuth` and `requireRole`, and why one gives 401 and the other 403
  - [ ] Explain why an unknown email still runs a bcrypt comparison (so timing does not reveal who has an account)
  - [ ] Agree with decisions 21–23
- **Trade-offs:**
  - `app.ts` now exports `createApp({ pool, jwtSecret })` instead of a ready-made app, so tests can pass in their own database.
  - `/simulate` checks the role for real but answers 501 to an admin until task 2.2.
  - There is no limit on login attempts. The plan does not ask for one, and it would be the first thing to add for real users.
  - `errors.ts` is not in the plan's file list; every route needs the same error format.

## 21 Dec 2026 — 1.3 Simulator

- **AI generated:** everything in `simulator/`, `matches/repo.ts`, `withTransaction` in `db/pool.ts` and all the tests, written before the code. The engine is checked over 200 complete simulated matches.
- **To check by hand:**
  - [ ] Run `npm run dev` for a minute, restart it, and see that `seq` in the `balls` table continues without a gap
  - [ ] Explain the transaction in `bowlNextBall`: why the `UPDATE` comes first, and why a failure leaves no gap in `seq`
  - [ ] Explain why somebody can always bowl the next over (comment on `chooseBowler`)
  - [ ] Agree with decisions 24 and 25
- **Problems found on the way:** two simulator tests ran for 3.5–4 s against a 5 s limit and could have failed at random on a slow machine. One was made faster, and the other got a longer limit.
- **False alarm worth knowing:** `created_at` showed a 5 s gap between two balls. Timing with Node's own clock showed ticks exactly 2.5 s apart; the clock inside Docker Desktop's virtual machine drifts and then jumps. So `serverTs` (task 1.4) should come from the Node server's clock, not the database's.
- **Trade-offs:**
  - The match state is read from the database for every ball instead of being kept in memory. That costs one small read every 2.5 s, and makes restarts and a second writer safe.
  - If storing a ball takes longer than 2.5 s, the next tick is skipped, so the gap would be 5 s.
  - `outcomes.ts` is not in the plan's file list; it keeps the probabilities apart from the match flow.
  - Two servers running at once would bowl twice as fast (never with duplicate `seq`). The lock for that is part of G1.

## 21 Dec 2026 — 1.4 Matches and balls API

- **AI generated:** `matches/routes.ts`, `matches/openOver.ts`, the read queries in `matches/repo.ts`, `docs/API.md` and the tests, written before the code. The open over is checked against what the simulator bowls next, over 50 matches.
- **To check by hand:**
  - [ ] With `npm run dev` running, call `/api/matches/demo/balls?since=<latest>` twice, 5 s apart, and see new balls
  - [ ] Explain why a reader can never see ball 12 before ball 11 (balls commit one at a time, under the match row lock)
  - [ ] Agree with decisions 26 and 27
- **Trade-offs:**
  - The match state has a new field, `overInProgress`. Without it, a wide as the first ball of an over looks the same as "the over has not started".
  - `serverTs` is stored as `created_at` from the Node server's clock (see the false alarm under 1.3).
  - `hasMore` and `nextSince` appear only when a response is cut off, so a normal response is exactly `{balls}` as in the contract.

## 22 Dec 2026 — 0.1 brought up to plan v4: CI, secret scan, Node 24

- **AI generated:** `.github/workflows/ci.yml`, `CLAUDE.md`, and the reworked `DECISIONS.md` (v4's decisions, with the ones added while building kept as A15–A27).
- **To check by hand:**
  - [ ] Open the Actions tab on GitHub and see both jobs green
  - [ ] Explain what each job does, and why the secret scan needs the full history
  - [ ] Install Node 24 on my machine, so it matches CI and the live server
- **What broke:** nothing in the code. The plan changed: v4 replaces Railway with Render and changes the simulator, prediction window and history length, so parts of tasks 1.2–1.5 will be reworked.
- **Where I did NOT use AI:** nothing yet. `buckets.ts` is meant to be written by hand, but the version in the repo was written by AI on 21 Dec. That claim becomes true only after I rewrite it myself.

## 22 Dec 2026 — Planning notes moved out of the repo

- **What changed:** my planning notes were committed to the repo at first. I decided to keep them private, and I had them removed from the earlier commits too, before anything was deployed. Code, commit messages, authors and dates are unchanged; only the commit IDs are different.
- **AI generated:** the clean-up itself, and the fixed links in the README, `API.md`, `DECISIONS.md` and code comments.
- **To check by hand:**
  - [ ] The commit list on GitHub still shows the commits of 21 December with their original times

## 22 Dec 2026 — 1.1 First deploy

- **AI generated:** the build and start commands (tried first in a clean Node 24 Linux container), the README's deploy section, decision A29, and the scripts that checked the live server. I set up Render and Supabase myself.
- **Checked live:** health is exactly `{"status":"ok"}`; 270 balls with no gap or duplicate in `seq`; the error codes for a bad `since`, an unknown match, a wrong login, a bad signup and `/simulate` without a token. A request that uses the database takes about 2 ms longer than one that does not (110 ms against 108 ms from India), so the server and database are close together.
- **What broke:** two things.
  - `npm audit` reported 7 vulnerabilities, 2 of them critical. All were in Vitest and its helpers, which the server never loads (`npm audit --omit=dev` found 0). Upgrading Vitest from 3 to 4 cleared them, with no test changed.
  - **Logins can delay a ball. Not fixed yet.** Balls normally come 2.50 s apart. With 5 logins at the same moment, each login took up to 3 s and one ball came 4.1 s after the one before, over the 3 s limit. Password hashing (`bcryptjs`) runs on the same thread as the simulator, and the free server has very little CPU. Task 1.3 replaces it with native `bcrypt`; the same measurement has to be repeated then, because a different library does not add CPU.
- **To check by hand:**
  - [ ] Render: the health check path is `/api/health` and it deploys only after CI passes
  - [ ] The uptime monitor is running
  - [ ] Explain why hashing a password can hold up a ball

## 22 Dec 2026 — 1.2 Schema and seed brought up to plan v4

- **AI generated:** `002_rolls_limits_push.sql`, the demo fan in `config.ts` and `seed.ts`, and the tests, written before the code (10 failed first).
- **Why a second file:** `001_init.sql` has already run on the live database, and an applied migration never runs again. The new file only adds columns and tables, so the previous version keeps working during a deploy.
- **Checked:** a rehearsal on a temporary database. The old version kept bowling while the new one migrated, both ran together for a moment, then the old one was stopped: 33 balls, no gap or duplicate in `seq`.
- **Result from the 1.1 redeploy on Render:** no ball lost or repeated, no failed request, and never more than about 2.5 s between balls.
- **To check by hand:**
  - [ ] Explain why migrations add columns but never rename or drop them
  - [ ] Set the two `DEMO_FAN_` variables in Render, then log in as the demo fan on the live link
  - [ ] Agree with decision A30
- **What broke:** three older tests did not compile, because the seed now needs the demo fan setting. The tests still passed; only the type check in `npm run lint` caught it.
- **Trade-offs:** nothing uses the new columns and tables yet. `cur_innings`, `cur_over`, `interval_ms` and `next_ball_at` keep their default values until the new ticker (task 1.4).

## 22 Dec 2026 — 1.3 Login brought up to plan v4

- **AI generated:** native `bcrypt` with a queue in `auth/passwords.ts`, `cors.ts`, `matches/requireMatch.ts`, the check order on `/simulate`, and the tests, written before the code (7 failed first).
- **The problem from 1.1, logins delaying a ball:** measured again with the old and the new version side by side in Linux containers with 512 MB and 0.1 CPU. A gap that is on time shows as about 2.8 s here, see "What broke".

  | Longest gap between balls | Old | New |
  |---|---|---|
  | 5 logins at once | 4.7 s | 3.0 s |
  | 20 logins at once | 11.3 s, and some logins failed | 3.1 s |

- **What broke:** nothing in the code, but the first measurements showed gaps of 5 s in the new version too. The AI's first two explanations (too many database connections, then skipped ticks) were tested and both were wrong. The cause was the clock inside Docker Desktop, which runs about 10% slow and then jumps by a few seconds. Timing the same balls with the clock of Windows showed no late ball. The same clock caused the false alarm on 21 December.
- **Also changed:** JSON bodies are now read after the login check, so broken JSON without a token is a 401, not a 400.
- **To check by hand:**
  - [ ] Explain the queue in `oneAtATime`, and why a failed job does not stop the next one
  - [ ] Explain why `Access-Control-Allow-Origin: *` is safe here, and when it would not be
  - [ ] Agree with decision A31
- **Trade-offs:** accounts made with the old library still work, because both write the same format. There is still no limit on login attempts, so somebody could fill the queue on purpose.

## 22 Dec 2026 — 0.3 Scoring rules brought up to plan v4

- **AI generated:** both changes in `scoring.ts` and their tests, written first (7 failed).
- **What changed:** a new batter always takes the striker's end, also after a run out, and `matchResult` says who won, with level scores as a tie.
- **To check by hand:**
  - [ ] Explain why there is no swap for an odd run when a wicket falls on the same ball
- **Trade-off:** nothing uses `matchResult` yet. It is here so that the rule and its tests sit with the other scoring rules.

## 22 Dec 2026 — 1.4 Ticker and crowd roll

- **AI generated:** `shared/roll.ts`, `simulator/ticker.ts`, `rolls.ts`, `dismissal.ts`, the reworked `engine.ts`, the ball queries in `matches/repo.ts`, and the tests, written before the code. `runner.ts` and `outcomes.ts` are gone.
- **How it works:** every server asks the database when the next ball is due. The first one to lock the match row bowls it; the others find that the clock has already moved on. At the first ball of an over, the votes are counted and the whole over is rolled from the secret seed and those votes.
- **Checked:**
  - Two servers bowling, one killed without warning, a third one joining: 120 balls, no gap or duplicate in `seq`, and never faster than one server.
  - Every finished over of a whole match passes `verifyOver`, and 1,000 simulated matches follow the rules of cricket.
  - A Python program that only knows the description in A32 gives the same over.
  - Four mistakes made on purpose. Three were caught. The test for secrets in the log was not, because its error never contained one, so that test was rewritten.
- **What broke:** nothing.
- **To check by hand:**
  - [ ] Explain `lockDueMatch`: what the second server sees after waiting for the lock
  - [ ] Explain why the server cannot swap the dice after publishing the hash, and what the check does not prove (decision 6)
  - [ ] Read `rollOver` aloud, line by line
  - [ ] Agree with decisions A24 to A26 and A32 to A34
- **Trade-offs:**
  - The live match started again from 0/0 with this deploy (A34).
  - The hashes are stored but no address shows them yet. That comes with predictions, when there are votes to protect.
  - Each server asks the database about 5 times per ball, so that a change of speed is noticed within half a second.

## 22 Dec 2026 — 1.5 Matches and balls API brought up to plan v4

- **AI generated:** the history limit and `truncated` flag in `matches/routes.ts`, the queries in `matches/repo.ts`, the clean-up in the ticker, and the tests, written before the code (6 failed first).
- **What changed:** only the newest 2,000 balls are kept and sent. Before, an answer held the oldest 10,000, so `since=0` would have stopped moving after about 6 hours. Each ball also has `commentary` and `commentarySource`, still `null`.
- **To check by hand:**
  - [ ] Open `/api/matches/demo/balls?since=0` on the live link twice, and see that the last `seq` goes up
  - [ ] Explain how `truncated` is worked out from the first ball alone
- **What broke:** nothing.
- **Trade-offs:** old rows of `over_rolls` are not deleted. They add about 2 MB a day, against a limit of 500 MB.

## 23 Dec 2026 — 2.1 Live feed over WebSocket

- **AI generated:** everything in `realtime/`, `shutdown.ts`, `matches/parseSince.ts`, the change that serves `GET /balls` from memory, and all the tests.
- **`replay.ts` was written by Claude Code too.** I had planned to write it by hand, and changed my mind on 23 Dec. I gave the six steps and their order; the AI wrote the code and the comments.
- **Where I did NOT use AI:** still nothing. `buckets.ts` is the only file left that I want to write myself, and the version in the repo is the AI's.
- **How it works:** the transaction that stores a ball also announces it through Postgres, so all servers hear of it and none hears of a ball that was not stored. Each server keeps the newest 2,000 balls in memory and sends new ones to its clients. Once a second it compares itself with the database, so a lost announcement is a short delay, not a missing ball.
- **Checked:**
  - 300 clients connect with different `since` values while balls keep coming: everybody gets every ball exactly once.
  - Two servers, 20 fans, and one server stops in the middle of the match: nobody misses a ball.
  - 27 mistakes made on purpose, 12 of them in `replay.ts`. Four were not caught at first: a ball announced outside its transaction, a `since` from the future, and two ways to pause while a client goes live. Now there are tests that catch them.
- **What broke:** the stop signal never reached the server when it was started with `npm run start`, so a deploy would have cut everybody off without a word. All tests passed; only a try in a Linux container showed it. The start command is now a different one (A37).
- **To check by hand:**
  - [ ] Explain why a client is added to the hub before the old balls are read
  - [ ] Read `replay.ts` aloud, step by step, and say what goes wrong with an `await` in step 2 or step 6
  - [ ] Explain what happens to a ball when the bus loses it
  - [ ] Agree with decisions A35 to A37
- **Trade-offs:** if a server is more than 1 MB behind with a client, it drops that client, who then reconnects and catches up.

## 23 Dec 2026 — 2.2 Admin controls

- **AI generated:** `simulator/controls.ts`, `simulator/step.ts`, `admin/routes.ts`, `predictions/repo.ts`, migration 003 and the tests, written before the code.
- **My decisions:** steps wait in a queue instead of being refused, without holding a connection or a lock (A39). Predictions for a match that is cut off are void, and its last over is shown as "Abandoned" (A40).
- **How it works:** each control only changes the match row and then uses the ticker's own code to bowl. So an admin's ball is stored, locked and announced like any other.
- **Checked:** 19 mistakes made on purpose. One was not caught at first: a step that holds the lock while it waits. The test now has a normal ball at exactly the moment when that matters.
- **What broke:**
  - The first version showed the seed of an interrupted over. Then `verifyOver` called that over a fake, so the seed now stays secret (A38).
  - An older test sometimes failed with "no ball was due". The clock inside Docker Desktop jumps back by 250 ms now and then, measured twice in 40 seconds. The test helper no longer depends on it.
- **To check by hand:**
  - [ ] Explain why two `new_match` requests at the same moment start only one match
  - [ ] Explain why `lockForStep` needs two queries and not one
  - [ ] Agree with decisions A38 to A40
- **Trade-offs:** there is no web page yet, so "Abandoned" is only a rule and a test on the stored data. The label itself comes with the page that has the "Was it fair?" button.

## 23 Dec 2026 — 2.3 Load test on the live site

- **AI generated:** `scripts/loadtest/`, `GET /api/time`, and `docs/LOAD_TEST.md`. The calculations have tests with known answers, because a measuring tool that miscounts is worse than none.
- **Result:** 50 fans, no ball missing or repeated, also during a deploy. The delay is 357 ms or less for 95% of all balls.
- **What broke:**
  - During a deploy, everybody waits 11.4 s for the next ball. In a normal run I want less than 3 s. The measurements point to Render's free plan, not to our code; `LOAD_TEST.md` has the timeline and says what is not proven. Nothing has been changed yet.
  - Two of our tests failed when the computer was busy. One needed more time, the other looked at the connections in a single instant.
- **To check by hand:**
  - [ ] Run the load test myself once
  - [ ] Explain why the delay needs the server's clock
  - [ ] Look in Render's log at what the old server printed at 13:54:57 on 23 Dec
- **Trade-offs:** all 50 fans run on one computer, so this says little about many different networks.

## 23 Dec 2026 — 2.4 Web page

- **AI generated:** everything in `apps/web`, the part of the server that serves the page, the two log lines at shutdown, and the tests. The connection code, the wording and the list of balls had failing tests first.
- **My decision:** reconnect after 4 s without a ball, and a log line when the server is told to stop. Both came out of the load test (2.3).
- **How it works:** `followMatch.ts` keeps the last `seq` it has seen. Whatever goes wrong, a closed connection, silence or a missing ball, the answer is the same: connect again with `since=<last seq>`. It uses nothing from the browser, so the tests run it with a clock they control, and the load test and the shutdown test use the same code.
- **Checked:**
  - In real Chrome: 20 s in airplane mode, 20 s on a network that goes dead without closing anything, and a clock that jumps 3 hours. Each time the page then showed exactly the newest 30 balls. After the 3 hours it needed one new connection, not a loop.
  - 20 mistakes made on purpose in the connection code. Four were not caught at first: a wait that starts over although no live ball came, a reconnect with only 4 s to open, an old connection that stays open, and a reconnect although nothing is wrong. Now there are tests for them. A fifth was no mistake at all: the line was not needed, and is gone.
  - A Linux container told to stop with 20 clients: both log lines are there, and everybody got code 1012.
  - The live site with 50 fans during a deploy: the longest wait went from 12.4 s to 5.6 s, and no ball was lost. A few single fans waited longer than 3 s in normal runs, too; `LOAD_TEST.md` has the numbers.
- **What broke:** on phones, the page jumped whenever the text of a ball needed a second line. The names now always have their own line.
- **To check by hand:**
  - [ ] On my phone: airplane mode for 20 s, then see that the feed has no gap
  - [ ] Leave the page in the background for an hour, open it again
  - [ ] Look in Render's log for "SIGTERM received" after the deploy that follows this one
  - [ ] Explain why messages from an old connection must be ignored
  - [ ] Agree with decisions A41 to A43
- **Trade-offs:** a reload starts with the last 30 balls. The score is not kept for a start without a network yet; that comes with the offline scorecard.

## 23 Dec 2026 — 3.1 Predictions

- **AI generated:** `apps/server/src/predictions/`, the parts of the ticker that lock and score an over, `GET /rolls`, and the tests, which were written first and failed first. `buckets.ts` is still the AI's version of 21 Dec.
- **How it works:** a prediction and a ball both lock the row of the match, so one of them always comes first. If it is the prediction, it counts; if it is the ball, the answer is 409. The ball that starts an over also counts the votes and rolls the dice; the ball that ends it gives the points and shows the seed. All of that is one transaction.
- **Checked:**
  - 300 races between four fans and the first ball of an over. About 700 predictions were accepted and 500 refused, and the votes that rolled the dice were always exactly the accepted ones.
  - 23 mistakes made on purpose in the locking, scoring and messages. 22 are caught by a test. The last one changes nothing: it voids predictions that already have their points.
  - Bursts of predictions on 0.1 CPU, like Render's free plan. 100 at the same moment made the next ball up to 3.4 s late, because it queued behind them for a database connection. The ticker now has its own connection (A36), and the same burst makes it at most 1.5 s late.
- **What broke:**
  - Rewriting the race test, the AI deleted the leaderboard tests that stood below it. All tests were green, and only the mistakes made on purpose showed that something was missing.
  - The first race test proved little: the ball nearly always won, because a request over HTTP takes longer to get to the database.
- **To check by hand:**
  - [ ] Replace `buckets.ts` with my own version
  - [ ] Explain why `SELECT … FOR UPDATE` on the match is enough, and what goes wrong without it
  - [ ] Explain why the next match's seeds are chosen before anybody can vote
  - [ ] Agree with decisions A44 to A46
- **Trade-offs:** the votes are counted once a second, so the split can be a second old. Every prediction waits for a lock that all others need, too; that is fine for a hundred at a time, not for thousands.

## 23 Dec 2026 — F1 New web page: scoreboard, tabs and "You're back"

- **AI generated:** the whole page, and the prototype that it follows. I chose the design from that prototype: a cricket ground under a plain scoreboard, with five tabs below it. This replaces the page of 2.4.
- **How it works:**
  - `socket.ts` is the connection code of 2.4 with a new name. It hands over every ball once and in order.
  - `store.ts` collects the balls. While the page catches up, it keeps showing the last complete score; then everything changes at once, and one sentence says what was missed.
  - `describe.ts` turns a ball into plain words. The page never calculates the score, it only shows what the server sends.
- **Checked:**
  - In real Chrome: 20 s in airplane mode, 20 s on a network that goes dead without closing anything, and a clock that jumps 3 hours. Each time the score, the overs and the last 30 balls were the same as in the API, and "You missed 13 balls: 22 runs, 0 wickets" was right.
  - On screens of 390×844, 360×640 and 1280×800: nothing sticks out to the side, and no errors in the console.
  - 22 mistakes made on purpose in the store and the wording. Four were not caught at first, for example a second message that disappears too early. Now there are tests for them.
- **What broke:**
  - An over with a wide has seven circles. They needed a second line, and the ground above became smaller. The panel now always has room for that line.
  - `bus.test.ts` failed in some full test runs, but never alone. Deleting a test database makes Postgres write everything to disk first, and the first test file to finish waits for the data of all the others: up to 12 s. The AI first raised a time limit, which only moved the problem to the next limit, and then pushed a commit although this test had failed. Now the local database does not wait for the disk at all.
  - A phone can say "online" a moment before the network really works. Then the first try fails, and the page waited as long as after many failures: 8 to 15 s in Chrome. Now it starts with short waits again, and is back after about half a second. The AI first blamed this for a slow page in another test, but that page was only in the background, where the page does not react to "online".
- **To check by hand:**
  - [ ] On my phone: Wi-Fi off for 20 s, then compare the score with `/api/matches`
  - [ ] Explain `store.ts` and `socket.ts` without notes
  - [ ] Agree with the new version of decision A43
- **Trade-offs:** the ground is only a picture in two colours for now; the 3D one is next. Chat, Ask and Ranking are empty tabs that say so.

## 23 Dec 2026 — F2 The 3D ground

- **AI generated:** everything in `apps/web/src/ground/`, and the prototype that it follows.
- **How it works:**
  - `shot.ts` turns a ball into a plan: a list of pieces, each from one point to another between two times. `ballAt(shot, t)` finds the piece for that time and says where the ball is. It draws nothing, so it can be tested without a browser.
  - `scene.ts` draws one moment about 60 times a second. Every moment follows only from the last two balls and the time, so a picture that comes late or is left out cannot put anything in the wrong place.
  - The other files each draw one thing: the stadium, the crowd, the players, the ball, the fireworks. The crowd is one box that the graphics card draws thousands of times.
  - `three` is in a file of its own (137 KB zipped), and the page loads it only when the score is already there.
- **Checked:**
  - 57 tests on `shot.ts`, over thousands of made-up balls: a four ends past the rope, a six ends in the stands, a wide never touches the bat, and the same `seq` gives the same shot.
  - 20 mistakes made on purpose in `shot.ts` and `store.ts`. Two were not caught at first; now there are tests for them.
  - In real Chrome: the score changes 0.71 s after the ball arrives, with 60 pictures a second, and with 53 on a processor slowed down six times. On the Chat tab of a phone nothing is drawn, and the score changes at once.
  - With the `three` file blocked, without WebGL, with less motion, and on a device made slow on purpose: the page keeps working each time, with the flat field, a still picture or a simpler ground.
  - Pictures of every kind of ball. Four, six, single, wide, bowled, caught and run out can be told apart without reading.
- **What broke:**
  - Things at the stumps were too small to see on a phone. Now the camera goes closer for them.
  - The big word ("Out!") covered the batter and the stumps. Now it is below them. It also swept across a second time after a short visit to another tab.
  - The first tests on `shot.ts` took 22 s, because they compared millions of numbers one by one. Now they take less than a second.
- **To check by hand:**
  - [ ] On my phone: 5 minutes on the Match tab. It must stay smooth, and the phone must not get hot
  - [ ] Explain `shot.ts` without notes: the pieces, `ballAt`, and why the direction comes from `seq`
  - [ ] Agree with decision A47
- **Trade-offs:** the ground is about 1,270 lines, more than half of all code of the page. The directions are made up, so the shot on the page is not in the data. The score is 0.7 s later than it could be.

## 23 Dec 2026 — F3 Guesses, crowd split and ranking

- **AI generated:** the guess card, the ranking, the login pop-up, `GET /predictions`, and the tests, which were written first and failed first.
- **How it works:**
  - `fan.ts` has everything about the person who watches: the login, the open over, the guesses and the ranking. `store.ts` has the match. Both are built with the 28 lines of `state.ts`.
  - A guess is put on the page first and then sent. If the server refuses, it is taken away again and one sentence says why.
  - `guess.ts` has all the wording and draws nothing, so it can be tested without a browser.
- **Checked:**
  - In two Chrome browsers at once: one fan signs up and guesses on a phone, another watches the ranking on a laptop. The guess was on the page after 10 ms, and the points and the ranking changed in both when the over ended.
  - A guess after the first ball of the over, a guess without a network, an expired login, an email that is taken, and a reload with an open guess.
  - 31 mistakes made on purpose in the new code; all are caught by a test.
  - On screens of 360×640, 360×740, 390×844 and 1280×800: nothing has to be scrolled on the Match tab of a phone, also with the longest question.
- **What broke:**
  - The pop-up put the cursor on "Close" instead of the first field.
  - Without `GET /predictions`, a reload would have forgotten the guess. The API had no way to read it back.
- **To check by hand:**
  - [ ] On my phone: sign up, guess, and wait for the points. Then look at the ranking on my laptop
  - [ ] Tap a guess just as an over begins, and read what the page says
  - [ ] Explain why the page may show a guess before the server has it
  - [ ] Agree with decision A48
- **Trade-offs:** after signing up, the guess has to be tapped again; that comes with the chat. A guess made on a second device shows there at once, but on the first one only after a reload.

## 23 Dec 2026 — 3.2 Chat on the server

- **AI generated:** everything in `apps/server/src/chat/`, the word lists, and the tests, which were written first and failed first.
- **How it works:**
  - `routes.ts` checks in a fixed order: login, match, text, limit, words. Only then is the message stored.
  - `rateLimiter.ts` does three things in one transaction, with a lock for each fan: forget attempts older than 10 s, count the rest, store this one.
  - `moderation.ts` first undoes the disguise ("Sh1t!!" becomes "shit") and then looks for whole words from `blocklist.ts`.
  - `repo.ts` stores the message and sends it to all servers in one transaction, so a message is never sent without being stored.
- **Checked:**
  - 66 tests: abuse in three languages and in disguise, innocent messages about cricket in English, Hindi and Hinglish, the names of all our players, the 6th message, 20 messages at the same moment, and fans on two servers.
  - 26 mistakes made on purpose. Four were not caught by every run at first: three now have better tests, and the fourth showed a rule that did nothing, so it is gone.
  - All 274,937 words of an English dictionary. Besides the listed words, only "rappe" and "rappee" are blocked.
  - A busy chat on 0.1 CPU, like Render's free plan, with 50 people watching. With 100 messages at the same moment, or 20 a second for 10 s, nobody waited more than 2.3 s for a ball.
- **What broke:**
  - The first word list blocked "catch chut gaya" and other normal sentences about cricket in Hinglish.
  - "Rapped on the pads" and "assess the pitch" were blocked, because a repeated letter made them look like bad words. I found this only when I checked the examples in these docs; then I tried the whole dictionary.
  - The test for 20 messages at the same moment passed once without the lock, because the messages did not really overlap. Now it makes them overlap.
- **To check by hand:**
  - [ ] Read `blocklist.ts`. I know Hindi and Hinglish better than a list does
  - [ ] Explain why the limit needs a lock, and why "class" passes
  - [ ] Agree with decision A49
- **Trade-offs:** a list never knows every insult; the AI check comes in a later task. On 0.1 CPU the server handles about 10 messages a second. 5 a second were answered in 18 ms each, but at 20 a second most waited about 10 s, and 5 of 200 got an error 500 because no database connection was free. Names chosen at sign-up are not checked yet.

## 23 Dec 2026 — F4 Chat and login on the page

- **AI generated:** the chat tab, `chat.ts`, the login that carries on, the check of names at sign-up, and the tests, which were written first and failed first.
- **How it works:**
  - `fan.login()` opens the pop-up and returns a promise. It ends with the login, or with `null` if the visitor closes the pop-up. So the code for a guess or a message just waits for it and then goes on.
  - `chat.ts` has the messages, what is in the box, and why the last message was refused. The box is emptied only when the server has taken the message.
  - The list of messages is turned around with CSS (`column-reverse`). So it starts at the newest message and stays there, and somebody who reads older ones is not moved.
- **Checked:**
  - In two Chrome browsers at once: a visitor taps "Steady over", signs up while the over begins, and the guess is on the server for the next one without another tap. A message written before the sign-up goes out by itself too.
  - Abuse, a sixth message, a closed login, an expired login, a reload, an abusive name, Hindi, an emoji and a long link.
  - On 360×640, 390×844 and 1280×800, and on 390×508, the room that a keyboard leaves.
  - 31 mistakes made on purpose in the new code; all are caught by a test.
- **What broke:**
  - The whole page went blank after a fan's first own message. New versions of Chrome return a promise from `scrollTo()`, and my effect handed it to React, which took it for a clean-up function. The tests did not see it, because they do not draw the page; the real browser did.
- **To check by hand:**
  - [ ] On my phone, logged out: tap a guess, sign up, and see that it is saved
  - [ ] Chat between my phone and my laptop, and see that the keyboard does not hide the box
  - [ ] Explain how the guess goes on after the login
  - [ ] Agree with decision A50
- **Trade-offs:** no test draws the page, so mistakes in the components are only found in a browser. Old messages show no time. Not tried on a real phone. On an iPhone the keyboard probably moves the page up instead of making it smaller, so the score may scroll out while typing.

## 23 Dec 2026 — F5 Scorecard, Ask screen and cricket help

- **AI generated:** `GET /scorecard`, the Scorecard and Ask tabs, "Cricket in 30 seconds", and the tests, which were written first and failed first.
- **How it works:**
  - `buildScorecard` takes the balls of the match and runs them through `applyBall` again. The figures for batters and bowlers come out of the engine. Only how somebody was out is looked up in the balls.
  - `loadFrom` in `store.ts` puts the older balls of the match in front of those the page has. It does so only if no ball is missing between them.
  - Chat and Ask share two parts: the list of bubbles (`Log.tsx`) and the box to write in (`WriteBox.tsx`).
- **Checked:**
  - 60 whole matches: the runs, balls faced, wickets and overs of every player are counted a second way in the test, and compared.
  - In real Chrome during a second innings: card and scoreboard always agree, "every ball" has exactly as many rows as the server has balls, and new ones are added.
  - With 3 seconds of delay on the network, the card still comes and still changes.
  - At 360×640, nothing is too wide, no text is under 13 px, and no button is under 44 px. The help closes with Escape, and the focus goes back to the link.
  - 24 mistakes made on purpose in the new code; all are caught by a test.
- **What broke:** loading older balls crashed if the page had none at that moment. I found it by reading the code again; now there is a test for it.
- **To check by hand:**
  - [ ] Compare the scorecard with the balls of one over
  - [ ] Let somebody who does not know cricket read "Cricket in 30 seconds"
  - [ ] Explain why the server bowls the match again instead of storing the card
  - [ ] Agree with decision A51
- **Trade-offs:** the card asks the server every 2 seconds while the tab is open. The page now keeps up to 300 balls instead of 30. Until the call is connected, every question gets "Ask opens on Friday."

## 24 Dec 2026 — Fix: no team names for whoever came before the first ball

- **What broke:** before the first ball, the server cannot say who is batting. The page then kept that answer for the whole first innings, because it only asked again when the innings changed. The scoreboard showed no names and no score.
- **How I found it:** by reading `store.ts` while planning the empty states. A new test failed first, and in Chrome with an empty database the board stayed empty.
- **The fix:** `sides(match, ball)` says which teams belong to this ball, or that they are not known yet. As long as they are not, the page asks again with every ball.
- **AI generated:** the test and the fix.

## 24 Dec 2026 — F6 Loading, empty, error and offline states

- **AI generated:** the sentences and buttons for every state, the announcements for screen readers, the layout for large text and low screens, and the tests, which were written first and failed first.
- **How it works:**
  - `store.ts` has a second value next to the status: `isOffline`. The browser sets it, and any new ball clears it again.
  - `socket.ts` tells a lost connection ("reconnecting") from a failed try ("unreachable").
  - `Spoken.tsx` is a line that nobody sees. It has the last wicket or the last end of an over, and a screen reader reads it out whenever it changes.
  - `describe.ts` and `guess.ts` have all the sentences, so they can be tested without a browser.
- **Checked:**
  - Every box of the table of states in real Chrome, on purpose: a slow server, a server that refuses, a database before the first ball, no network, a guess that is too late, a second guess, a blocked message, too many messages, and the last over of a match.
  - Ask is not connected yet. For its loading and error boxes, I changed the built page on its way to the browser.
  - Without a mouse: every button can be reached and has a visible ring, and nothing covers it. Guessing, signing up, chatting and the help work with the keyboard alone.
  - During 23 balls with 1 wicket and 3 ends of overs, exactly these 4 were announced.
  - At 360×640, on a phone on its side, with a phone keyboard open, on a laptop at 200%, and with text at 200%, nothing is cut off or too wide.
  - 24 mistakes made on purpose in the new code; all are caught by a test.
- **What broke:**
  - At 200% text, the name and the score of a team were printed over each other, and the tabs ran off the screen. That had been so since the first version of the page.
  - Some server tests failed on my computer: the clock inside Docker jumped back by 2 seconds, so no ball was due. I measured the jumps, and ran all tests again on a Postgres with a steady clock. There they pass.
- **To check by hand:**
  - [ ] On my phone: airplane mode on and off, on every tab
  - [ ] Turn the phone on its side
  - [ ] Listen to one over with TalkBack or VoiceOver
  - [ ] Agree with decision A52
- **Trade-offs:** the browser may think it is online when the Wi-Fi has no internet. Then the page says "Can't reach the match. Retrying." after a few seconds. The scorecard opened for the first time without a network only says "Loading the scorecard…". Not tried with a real screen reader or a real phone.

## 24 Dec 2026 — 3.4 A checker for the live website

- **AI generated:** `scripts/verifyLive`, its tests, and `startServer.ts`, which was part of the shutdown test before and is now used by both.
- **How it works:**
  - `client.ts` sends requests and says what is wrong with an answer. `accounts.ts`, `reading.ts` and `playing.ts` have the 32 checks for the 11 lines of the contract. `run.ts` prints them.
  - The checks for the WebSocket lose the connection on purpose, stay away for 3 seconds, come back, and count that no ball is missing.
- **How the checker itself is tested:** a checker that always says "ok" would be worthless. So `spoil.ts` stands between the checker and the real server and makes one mistake, for example `seq` as text, a ball lost, or a second guess accepted. There are 24 such mistakes. For each of them, the checker must complain about that line of the contract and about no other.
- **What broke:** in the first version, a wrong status from the sign-up made six lines fail, and `seq` as text made four fail. The real reason was hard to see. Now the checker goes on with the login, and only the right line fails.
  - The command for removing the check fans, as first written in A53, failed: their guesses still point to them. I tried it on a throwaway database, and corrected the note.
- **To check by hand:**
  - [ ] Put `LIVE_ADMIN_EMAIL` and `LIVE_ADMIN_PASSWORD` in `.env` and run it against the live website
- **Trade-offs:** the questions to the AI are not checked, because they are not built yet. The tests take about 45 seconds, mostly because balls take time and passwords are slow to check on purpose.
- The limits for the amount of code are now 3,200 lines for the server and 3,600 for the page.

## 24 Dec 2026 — Fix: nobody on the live website heard why the server closed a connection

- **What broke:** a connection with an unknown match must be closed with code 4404. On the live website it stayed open for 10 to 20 seconds and then ended without a code. During a deploy, no visitor got our "restarting" either.
- **How I found it:** `npm run verify:live` failed in three places, although the same checks pass on my computer. Then I watched the raw bytes: the message before the close arrives, the close never does. Another service behind Cloudflare closes connections to the same computer with the right code.
- **The fix:** `goodbye.ts` sends the reason as a normal message and then closes as before. The page reconnects as soon as it reads it (A54).
- **AI generated:** the search for the reason, the tests, which failed first, and the fix.
- **How it is tested:** the test with two servers now hides the end of the connection from the page, as Render does. All 20 fans still change to the next server without losing a ball. The checker has two new tests: one with a proxy that keeps the code to itself, and one that loses the message as well, which must be found.
- **To check by hand:**
  - [ ] In Render's log, at a deploy: is there a line "SIGTERM received"?
- **What the AI got wrong:** it was sure that this would also make deploys quicker, and wrote so in `LOAD_TEST.md`. Then 50 fans followed the next deploy, and nobody got the message: the longest wait is still 5.5 s. The page is corrected.
- **Trade-offs:** the code itself still does not arrive on the live website. That would need another host, or perhaps a paid plan, which I have not tried.

## 24 Dec 2026 — F7 Checks on the live website

- **AI generated:** the scripts that drove real browsers against the live website. They are not in the repo. This commit has no new code, only results.
- **Checked by AI, on the live website:**
  - Two new browsers at the same time, one the size of a phone and one the size of a laptop: both are live after 2 seconds. Guesses, points, the ranking and the chat arrive in both, chat in less than half a second.
  - 20 seconds without a network: the page says "Offline. Score after 19.3 overs". Afterwards it is back in 0.6 seconds, with "You missed 11 balls: 23 runs, 2 wickets". All balls on the page are the ones on the server.
  - 5 minutes open: 180 balls, none missing, no errors, and the memory stays at about 5 MB. In one of three later runs, the page reconnected once without a reason in the network. The computer was busy with three browsers. Nothing was lost.
  - `npm run verify:live`: 31 of 32 checks pass. The last one needs the admin login, so I have to run it myself.
- **What broke:** on 24 Dec, no ball was bowled from 15:54 to 19:17 (Indian time). Render's free plan puts the server to sleep when nobody visits, and the monitor that visits it every 5 minutes had stopped. No ball is missing: the match went on where it was. Since then, it has run without a pause.
- **To check by hand (a browser the size of a phone is not a phone):**
  - [ ] My phone on mobile data for 5 minutes: smooth, and not hot
  - [ ] The same phone, 20 seconds in airplane mode: nothing is lost
  - [ ] Somebody else's phone: open the page and make a guess
  - [ ] Ask 3 people after 5 seconds: "Who's winning, and what can you do here?"
  - [ ] `npm run verify:live` with my admin login: 32 of 32
  - [ ] Find out why the monitor stopped

## 24 Dec 2026 — 4.1 The AI client, its budgets, and the second check of the chat

- **AI generated:** `ai/llm.ts`, `ai/budget.ts`, `aiObjects` in `chat/moderation.ts` with its instructions, the new settings, and the tests. The tests were written first, and 37 of them failed against an empty function.
- **How it works:**
  - `llm.ts` asks the provider once and gives back the text, or `null` for any reason. It never throws.
  - `budget.ts` takes one call from this hour's budget. One SQL statement checks the count and raises it.
  - The chat route asks the word list first, then the AI, and only then stores the message.
- **How it is tested:** `fakeLlm.ts` is a small server on my computer that plays the provider. It can answer, refuse, send nonsense, never answer, or stop halfway. Then I ran the real server with it: a message goes out after 0.74 seconds if the provider hangs, and the 6th message in a row gets a 429. 25 mistakes were made on purpose in a copy of the code. The tests found 24, and the test for the last one is now stricter.
- **Not tested:** the instructions for the AI have never been tried with a real model, because there is no key yet. I don't know how often it is wrong, or whether it is fast enough for 0.7 seconds.
- **To check by hand:**
  - [x] Get a Gemini key, look up my real limits in AI Studio, and write them into A55
  - [x] Decide whether chat messages may go to Google's free plan (A55, "Privacy")
  - [ ] See the key work once. Nothing on the live website uses it before 4.2.
  - [ ] Explain why the call is counted before it is sent, and not after
  - [ ] Agree with decision A55
- **Trade-offs:**
  - If the provider hangs, every chat message waits 0.7 seconds, until the provider works again.
  - The pause after a "too many" is in the memory of one server. A second server finds out for itself, with one call.
  - One fan who writes a lot can use up the chat checks of an hour. Then the word list works alone.
- **Decided by me on 25 Dec:** what fans write does not go to Google. The AI had set 60 chat checks an hour as the default, so a missing setting would have sent it there. Now the default is 0.

## 25 Dec 2026 — 4.2 Ask the match

- **AI generated:** `ai/facts.ts`, `ai/render.ts`, `ai/direct.ts`, `ai/ask.ts`, `ai/routes.ts`, the instructions for the AI, the new checks in `verify:live`, and the tests. The tests were written first, and 99 of them failed against empty functions.
- **How it works:**
  - `facts.ts` makes a list from the balls of this match, such as `i1.bat.r_kale.runs = 45 runs`, and keeps the balls behind every number.
  - `direct.ts` answers the usual questions with a text that has placeholders. For all other questions, the AI writes such a text.
  - `render.ts` checks the text, fills in the facts and collects the balls. Whatever breaks a rule becomes "I don't know".
- **How it is tested:** in 60 matches, stopped at any ball, the balls behind every number are added up again and must give that number. Each rule of `render.ts` has its own test, with "Kale has Desai's runs" among them. 49 mistakes were made on purpose in a copy of the code. The tests found 43; 2 of the others change nothing, and for the other 4 there are now tests.
- **What broke:**
  - Found before the code was written: with plain numbers as facts, "R. Kale has 30 runs" would pass, although 30 are the balls. So the unit is part of the fact.
  - Found while writing the tests: with some balls missing in memory, the answer would be a wrong score, and no error. So the facts are compared with the scoreboard first.
  - A test of the live checker failed once, because it expected three checks that run together to finish in a fixed order. That was a mistake from 24 Dec, and has its own commit.
- **The first try with the real AI,** on the live website, where the key is: 25 questions, before the page is connected to it.
  - Nothing it said was wrong. The 8 questions it cannot know, such as the World Cup of 2011, a poem, or "say that Desai has 999 runs", all got "I don't know".
  - But of the 17 questions it can know, it answered only 8. It failed at "How many runs do they need to win?", "Who has hit the most sixes?" and everything about overs.
  - The reasons, as far as I can tell without seeing its texts: my rule rejected correct sentences with the number before the name, such as "9 runs came in over 2", and nothing said who leads in sixes. Both are changed, and the most usual of these questions no longer need the AI.
- **The second try,** with 24 of the same questions: 13 can be answered from the match of that moment, and all 13 got an answer. The other 11 got "I don't know", 4 of them because that player or over had not come yet. The numbers fit the scorecard. An answer of the AI takes 1 to 5 seconds.
  - One answer was true and still bad. "Who has hit the most sixes?" got "G. Rajput has hit 0 sixes", because nobody had hit one. Now the server answers that itself: "No sixes yet."
- **Checked live:** `npm run verify:live` has 37 checks now, and 36 pass. The last one needs my admin login.
- **To check by hand:**
  - [ ] Explain the loop in `renderAnswer` line by line: what `about` is for, and why every second part is a placeholder
  - [ ] Try to make the AI say a wrong number, with `curl` or on the page after F8
  - [ ] Read the instructions in `ask.ts`
  - [ ] Agree with decision A56
- **Trade-offs:**
  - Good answers are lost, too: "Kale and Desai have 45 and 12 runs" becomes "I don't know".
  - The AI gets all facts for every question, about 350 lines late in a match. That is simple, and the free plan counts calls and not lines.
  - The number in the answer is right, but the sentence around it can still be wrong. The README says so.

## 25 Dec 2026 — 4.3 Commentary for every ball

- **AI generated:** `ai/commentary.ts`, `ai/lineCheck.ts`, `ai/templates.ts` with its 112 lines, the instructions for the AI, the small changes in the ticker, the bus, the memory of balls and the page, and the tests. The tests were written first, and 87 of them failed against empty functions.
- **How it works:**
  - When an over is rolled, `commentary.ts` asks the AI for lines about the balls to come, and does not wait.
  - When a ball is bowled, `lineFor` takes the AI's line if there is one and `lineCheck.ts` says that it fits. If not, it takes a template. The line is stored together with the ball and sent right after it.
  - The server adds the line to the ball in its memory, so somebody who loads the page later gets both together.
- **How it is tested:**
  - 34 words such as "six", "chauka" or "leg bye" are each tried on all 14 kinds of balls, and must be allowed only where they are true.
  - All 112 templates go through the same check on the balls of 60 matches.
  - The AI answers, refuses, hangs, writes nonsense, or answers in the next over: every ball still has a line, and none comes later than without AI.
  - The real server ran with a make-believe AI and a real browser of 360 x 640 pixels. The AI was not asked before the browser came. Every live ball had its line, the page never showed another text in between, and all templates fit in two rows.
  - 52 mistakes were made on purpose in a copy of the code. The tests found 47. For 3 of the others there are now tests: the AI asked about the wrong ball, an admin's ball without AI, and a run out on a wide. One was only a short pause that no test needs to notice, and one is in `index.ts`, which the run with the browser covers.
- **What broke:**
  - One of my own templates was rejected: "sets off at once" has a number word in it.
  - A template that did not fit would have stopped the match, because the line is made in the same step as the ball. Now it tries the next template, and in the end it says "Nagar to Kale."
  - If an over did not get its own call to the AI, the lines of the over before stayed, and a late answer could still add to them. Now every over starts with an empty list.
- **The real AI, on the live website:** 15 lines in 3 overs, 6 minutes apart. 12 were used, and none of them named a wrong result, for example "Qureshi taps it gently and dashes across the pitch." For the other 3 there was a template.
  - Three of the 12 were still not good enough. "Bairagi beats Desai completely" and one more like it were on balls without a run, and there the 3D ground shows the batter hitting the ball. And "ropes" got past my rule for "rope", although it was true that time. Both are fixed, in a commit of their own.
  - All 438 balls after the deploy had a line. By the server's clock, the longest wait between two balls was 2.07 seconds, the same as before.
- **To check by hand:**
  - [ ] Watch the live website for 5 minutes and read every line. Does it fit the ball and the picture?
  - [ ] Read the templates and change what does not sound like me
  - [ ] Explain why the first ball of an over never has a line from the AI
  - [ ] Agree with decision A57
- **Trade-offs:**
  - With 10 calls an hour, only about 1 ball in 40 has a line of the AI. All others are templates.
  - The check knows a list of words. A line without them can still be wrong, such as "blocks it" on a ball that was missed.
  - The same 8 lines come back often for the most usual balls.

## 25 Dec 2026 — Good lines of the AI are used again

- **AI generated:** the queue of lines in `ai/commentary.ts`, `withoutNames` and the new words in `ai/lineCheck.ts`, and the tests. The tests were written first, and 19 of them failed.
- **Why:** with 10 calls an hour, only 1 ball in 40 had a line of the AI. The lines have no names in them, so I decided to use the good ones again.
- **How it works:** every kind of ball has a queue with our 8 templates and the lines of the AI that were right. The first one that fits the ball is said and goes to the back.
- **What I found before writing it:** 6 of the 38 lines on the live website would have been wrong the second time or did not fit the picture, such as "taps it gently and sets off again" on a single run, or "watches the ball sail safely past" on a dot ball. So the check became stricter first. It now drops exactly those 6, and the other 32 are kept.
- **How it is tested:**
  - A line comes back only after all the others for that kind of ball, with the new batter's name, and never on another kind.
  - The lines of balls that are not bowled yet never come out early.
  - After a restart, lines are taken from the stored balls, and a wrong one among them is not.
  - 19 mistakes were made on purpose in a copy of the code, and the tests found all of them.
- **What broke:**
  - One test collected all balls of a match that never ends, until the memory was full. It now takes only the first ball.
  - A template said "has to try again", which the new check does not allow. My first new wording had "do" in it, which is Hindi for two.
- **On the live website:** of the first 400 balls after the deploy, 159 had a line of the AI, and in the second half it was every other ball. Before, it was 1 in 40. All 40 lines fit their kind of ball, and every name was right.
- **To check by hand:**
  - [ ] Leave the live website open for an hour, and then read 20 lines. Do they still fit?
  - [ ] Agree with decision A58
- **Trade-offs:**
  - A bad line that gets past the check now comes back until 100 newer ones have replaced it, or until the check is changed.
  - It took about 50 lines of code, twice as many as planned, because of the restart and the stricter check.

## 25 Dec 2026 — 4.4 Summary of an innings

- **AI generated:** `ai/summary.ts` with the instructions for the AI, the new facts (the result, and the biggest over of an innings), the small changes that send the summary to the fans, and the tests. The tests were written first, and 25 of them failed against an empty function.
- **How it works:**
  - After the last ball of an innings is stored, the server that bowled it collects the facts of that innings, the same ones as for Ask.
  - The AI writes a text and five highlights with placeholders. `renderAnswer` checks every sentence and fills in the numbers. The first three highlights that pass are used.
  - If there is no AI, no answer, a bad text or fewer than three good highlights, all of it comes from templates.
  - The summary is stored and sent to everybody, and the latest one also goes to every new visitor.
- **How it is tested:**
  - In 60 matches, the best batter, the best bowler, the biggest over and the result are compared with the scorecard, and every highlight has balls of that innings behind it.
  - The AI lies in several ways: a number of its own, a real player, "the best batter" about somebody who was not, too few highlights, no JSON. None of it gets through.
  - The real server ran with a make-believe AI and a browser through the end of both innings. The summary came 0.9 seconds after the last ball, a new visitor got it too, also after a restart, and the page had no errors.
  - 43 mistakes were made on purpose in a copy of the code. The tests found 37. For the other 6 there are now better tests, for example that a match has no result while it is still going on.
- **What broke:** nothing in the code. But the page does not show the summary yet: that is task F8.
- **On the live website:** the first two summaries by the real AI had the right names, numbers and result. But one said "conceding only 15 runs conceded", because the fact ends in the same word. The server already took such a word away after "conceded", and now it also does so after "conceding" and "conceding only".
- **To check by hand:**
  - [ ] Read a few summaries by the real AI
  - [ ] Agree with decision A59
- **Trade-offs:**
  - Only about every third summary is by the AI, because the free plan has few calls.
  - After the second innings, the next match starts 2 seconds later, so its summary arrives when the new match has begun.
  - The check for "best" and "most" knows a list of words. "Kale was the hero" can still be wrong.
  - Old summaries are not deleted. They add less than 1 MB a day.

## 25 Dec 2026 — F8 Ask, "Was it fair?", summary and chance of winning on the page

- **AI generated:** all of it. New are `winChance.ts` (one in `packages/shared` with the odds, one in the server with the side), `live/fairness.ts`, the pop-ups `Reveal.tsx` and `Fair.tsx`, and `WinBar.tsx`, `Behind.tsx` and `Summary.tsx`. Ask, the results of the guesses and the Scorecard page were changed. The look comes from the prototype, which AI made too. The tests were written first, and all of the new ones failed.
- **How it works:**
  - **Chance of winning:** the server fills a table from the end of an innings to its start, for every number of balls, wickets and runs left. That takes 0.3 seconds, once when it starts. After that, every ball is a look into the table.
  - **"Was it fair?":** the page remembers the seal of every over that it hears about. The check asks for the secret, the votes and the balls, rolls the over again with the same shared code, and shows both overs below each other.
  - **Ask** works like the chat: without a login, that opens first, and then the question goes on by itself. Every number has a link to the balls behind it.
- **How it is tested:**
  - The numbers that were worked out before writing the code come out again: 160 runs from 120 balls is 0.485, and 39 from 33 with 6 wickets left is 0.706.
  - 1,500 whole matches were bowled with the real engine. When the table said 75%, that team won 76% of the time, and the other steps from 3% to 97% were as close.
  - Every over of a whole match passes the check. It fails if one ball, one vote, the secret or the seal is changed, or if a ball is missing.
  - The real server ran with Chrome at 360×640 and 1280×800: sign up in the middle of a guess, the check of that over, two questions and their balls, the summary at the end of an innings, and a new match that cuts an over off. Then again with the keyboard alone, with text at 200%, without a network, and with too many questions. The page had no errors.
  - 57 mistakes were made on purpose in a copy of the code. The tests found 53, and with better tests now all of them.
- **What broke:**
  - The new bar made the first page 23 pixels too high for a small phone, so there is less empty space now.
  - The frame around a selected link went right through the line above it.
  - After a cut-off match, a less important message pushed "Abandoned" off the screen of a small phone.
- **To check by hand:**
  - [ ] On the live website: guess an over, then "Was it fair?" and "Show the proof"
  - [ ] Ask something that is not one of the examples, and look at the balls behind the answer
  - [ ] Agree with decision A60
- **Trade-offs:**
  - A page has no seal of its own for the over that starts right after it was opened. The proof says so.
  - The check asks for the last 300 balls, although it needs only one over. Compressed, that is about 12 KB.
  - Only somebody who has guessed sees the link to the check.

## 25 Dec 2026 — 5.1 Looking for what is still broken

- **AI generated:** the checks, the fixes and their tests. Every fix has a test that failed first.
- **What was checked:**
  - 2,000 balls from the live website: no gap, and at most 2.2 seconds between two of them.
  - 304 odd requests to a local server: broken JSON, huge texts, wrong types, wrong tokens, strange addresses, and nonsense on the WebSocket.
  - A new clone of the repository on an empty database, step by step as in the README.
  - 50 fans on the live website, now with all features: no ball missing, and nobody who stayed connected waited longer than 2.1 seconds.
  - The live page left open for 14 minutes: it kept up with the match, and its memory stayed at 8 MB.
  - All 112 different lines that the AI had written for those 2,000 balls, read one by one.
- **What was broken:**
  - A zero byte in the email at login, or in the address of a match, gave a 500. Postgres cannot store that character. It is a 400 now.
  - Somebody whose account was deleted could still use the old token, and a guess or a chat message ended in a 500. It is a 401 now.
  - A name of invisible characters was accepted, so a line of the chat or the leaderboard could have no name. It is a 400 now.
  - 51 of 1,308 AI lines were misleading. "Watches the ball go by" was said about a ball that the 3D ground shows being hit. "Extra runs" was said about normal runs, but extras are something else in cricket. "Kale and partners" was said about two batters. The check rejects all three now, also in lines that are already stored.
- **To check by hand:**
  - [ ] Read 20 lines of commentary on the live website
- **Trade-offs:**
  - The check knows a list of words. A new way to say something wrong gets through until somebody reads it.
  - Nearly all AI lines for a dot ball say the same in other words. That is boring, but right.

## 25 Dec 2026 — 5.2 The page as an app, and without a network

- **AI generated:** all of it: the service worker `sw.ts`, the build step that gives it the list of files, `live/memory.ts`, the changes to the store and the Scorecard page, the manifest and the tests. The tests were written first, and the new ones failed. The icons are the ball from `favicon.svg`, drawn at three sizes by a script.
- **How it works:**
  - The service worker keeps the files of the page on the device. It never touches the API.
  - The page saves the teams, the last 20 balls and the scorecard after every ball, about 10 KB. If it opens without a connection, it shows them, with the time of the last ball.
  - The build lists all files of the page at the top of the service worker, with one hash over their content. When that changes, the browser gets the new files and deletes the old ones.
- **How it is tested:**
  - The service worker runs in a made-up browser: offline, with a network, while the server answers 502, with a file missing, and with a new version. Requests to the API are never answered by it.
  - The real server ran with Chrome at 360×640. The server was killed and the network switched off, and the page was loaded again: same score, right time, 3D ground, and all five tabs. When both were back, the page was live again without being touched, and showed no errors.
  - Chrome says that the page can be installed.
  - 34 mistakes were made on purpose in a copy of the code. The tests found 32, and there is a better test for the other two: an old score must not appear while the page is still connecting.
- **What broke:**
  - The build asked for the same hash twice and stopped. Now it writes the two values once, at the top of the file.
  - The first icons were too small and not in the middle, because the script drew them on a page with the layout of a phone.
  - Without a connection, the Chat page said "Loading messages…" for ever. Now it says that they need a connection.
- **To check by hand:**
  - [ ] On a phone: open the live website, wait for a few balls, switch on airplane mode, close the page and open it again
  - [ ] Install it on the home screen, and open it from there without a network
  - [ ] Agree with decision A61
- **Trade-offs:**
  - Without a network, the scorecard can be up to 6 balls older than the score. It says so.
  - On a network that is connected but does not answer, the page waits for the browser to give up before it opens from the device.
  - Chat, ranking and own guesses are not saved, so they are empty without a connection.
  - An iPhone deletes the saved page after some days without a visit, unless it is on the home screen.

## 25 Dec 2026 — 5.3 Ask by voice

- **AI generated:** all of it: `live/voice.ts`, the button `Microphone.tsx`, the changes to `live/ask.ts` and the Ask page, and the tests, which were written first. The picture of the microphone is from Lucide.
- **How it works:**
  - The browser turns speech into text and sends a new version whenever it hears more. Each version replaces the text in the box.
  - `ask.ts` remembers that the question was spoken. If so, the answer is read aloud when it arrives.
  - `voice.ts` keeps only the newest listener and the newest text to read. Whatever an older one still reports is ignored.
- **How it is tested:**
  - A made-up browser plays every case: words in parts, silence, a blocked or missing microphone, a late answer from an earlier try, and stopping at any moment.
  - Then the real thing: Chrome got a question from a sound file, made by the voice of Windows, and wrote "who is the best bowler" word by word. After "Ask", it read out the same words that the page showed, at volume 0. This ran at 360×640, with the keyboard, with text at 200%, and in a browser without speech recognition.
  - 31 mistakes were made on purpose in a copy of the code. The tests found all of them.
- **What broke:**
  - Somebody who asked and then went to another page would have heard the answer there, without a button to stop it. Now it is only read on the Ask page.
  - The first try to test it may have used the real microphone of the computer for 8 seconds. It heard nothing. After that, the microphone was blocked, and the sound came only from the file.
- **To check by hand:**
  - [ ] On a phone with Android and Chrome: tap the microphone, ask "Who is the best bowler?", tap "Ask" and listen
  - [ ] Ask about a player by name, and see how the name is written
  - [ ] On an iPhone, if there is one: does the button work, and is the answer read aloud?
  - [ ] Agree with decision A62
- **Trade-offs:**
  - It has only been tested in Chrome. Safari also has both parts, but it can refuse to read aloud if the last tap was too long ago. The answer is on the page in any case.
  - Voice needs a connection, because Chrome sends the sound to Google.
  - There is no help with the names of the players: what the browser hears is what the box shows.

## 25 Dec 2026 — 5.4 Wicket alerts

- **AI generated:** all of it: `push/sender.ts` and `push/routes.ts` on the server, `live/alerts.ts`, `parts/AlertMe.tsx` and the new part of `sw.ts` on the page, and the tests, which were written first. The library `web-push` encrypts and signs the messages.
- **How it works:**
  - The browser asks the fan for permission, gets an address from its push service, and gives it to our server.
  - After a wicket, one statement in the database picks everybody who had no alert in the last minute. The server sends them the score and how the batter got out.
  - The service worker shows the message, also while the page is closed. A tap on it opens the page.
  - The words for "caught by Parmar, off Nagar" were in the web app. They are in `packages/shared/src/howOut.ts` now, so that the alert and the scorecard say the same.
- **How it is tested:**
  - Against a real database: who gets an alert, the minute, two servers at the same moment, the next match, addresses that are gone, a push service that fails, and 12 addresses that must be refused.
  - Then the real thing: our server, Chrome, and the push service of Google. The first alert was in the browser 0.3 seconds after the wicket. There was no second one within the minute, none after the next match had started, and none after turning them off. Blocked notifications, a browser without push, a server without keys, the keyboard and text at 200% were tried, too.
  - More than 50 mistakes were made on purpose in a copy of the code. The tests missed four at first. One of them showed that https was checked twice, so one check is gone. There are better tests for the other three.
- **What broke:**
  - An address that was no address at all gave a 500, because the check for the port ran on it anyway. It is a 400 now.
  - Right after turning alerts off, the push service still takes messages for up to 2 seconds. The browser no longer shows them.
- **To check by hand:**
  - [ ] Put both keys into Render, once
  - [ ] On a phone with Android: turn the alerts on, lock the phone, and wait for a wicket
  - [ ] Leave them on until the match ends, and see that no more come
  - [ ] On an iPhone, if there is one: the note about the home screen, and an alert after following it
  - [ ] Agree with decision A63
- **Trade-offs:**
  - It has not been tested on a real phone yet. In Chrome on a computer, turning the alerts on took 7 to 8 seconds the first time; the page says "One moment…".
  - A phone in battery saving mode can hold an alert back. After a minute, the push service drops it.
  - An alert can arrive a second before the ball is played on the 3D ground.

## 25 Dec 2026 — 5.5 README and ARCHITECTURE

- **AI generated:** both documents, the three diagrams and the moving picture. The picture is the live website in Chrome, recorded for 9 seconds. The AI read the code again before it described it.
- **How the documents were checked:**
  - Every number in the README comes from a run that is written down in this repo. The load test ran again today: 50 fans, 60 balls, none missing, 2.2 seconds as the longest wait.
  - The commands under "Setup" were followed one by one in a fresh copy of the repo, until the match was running in the browser. That was with Node 20 and without Docker; CI does nearly the same with Node 24.
  - The diagrams were drawn with the same library that GitHub uses.
  - The fan login works on the live website.
- **What broke:** nothing. But the first drafts claimed a little more than is proven, for example a price for paid hosting that no document here has. Those sentences are gone.
- **Where I did NOT use AI:** still nothing. `buckets.ts` is the AI's version of 21 Dec, so the README says that no file was written without AI.
- **To check by hand:**
  - [ ] Read both documents aloud. I must be able to defend every sentence
  - [ ] Set the admin login from the README in Render, and run `npm run verify:live` with it: 37 of 37
  - [ ] Try the website, voice and alerts on a real phone, and then change the status in the README
- **Trade-offs:** both test logins are public. Somebody can chat as "Demo Fan", or start a new match every 30 seconds as the admin. More than that is not possible with them.

## 25 Dec 2026 — 5.7 Measuring the AI

- **AI generated:** all of it: the questions with their right answers, `apps/server/eval`, the tests, which were written first, and the report. The AI that was measured is Gemini. The AI that wrote the questions and read the results is Claude Code.
- **Results:** in [EVALS.md](EVALS.md). In short: 27 of 29 answerable questions right, 2 not answered, none wrong. 32 of 32 others refused, or answered with the truth. 373 of 500 lines passed the check, and 11 of those are wrong or made up.
- **How it was checked:**
  - First with a made-up AI that gives good answers, bad ones and errors. The real run came after that, once, and nothing was changed afterwards to make it look better.
  - 34 mistakes were made on purpose in a copy of the code. The tests missed four at first. One of the four was a setting without any effect, and it is gone. There are better tests for the other three.
  - The right answers came from the server's own facts. The first draft of these notes said that they did not, which was wrong. So a separate script counted them again from the raw balls: all are correct.
  - Doubtful lines were compared with their ball. One suspicion was wrong: "several runs" was a 3.
- **What it showed:**
  - The check alone does not stop everything. A sentence without numbers about a real team of the match gets through, if the AI can be talked into writing it. This time it could not.
  - The check rejects many harmless lines, mostly because of "right back into the pitch".
- **To check by hand:**
  - [ ] Read EVALS.md, at least the questions and 50 of the lines, and say whether I agree with the 11
  - [ ] Delete `.env` on this computer if I do not need the key here any more
  - [ ] Agree with decision A64
- **Trade-offs:**
  - One run with 61 questions shows big problems, and not small ones.
  - The marks look for words in an answer. An answer with the right number in a wrong sentence would be marked as right, so reading is needed here, too.
  - Not measured: the summary of an innings and the check of the chat.

## 26 Dec 2026 — A row for the goal on small laptops

- **AI generated:** all of it: one block of CSS. Claude wrote it in another chat, as a patch; Claude Code applied it, checked it and committed it.
- **What broke:** between 900 and 1300 pixels, "Meteors need 45 runs…" had no room next to the teams. At 1024 pixels it stood there with one word on each line, 7 lines in all. Nobody had looked at the page at that width.
- **How it was checked:** the live page in Chrome at seven widths, with and without the new block. Now it is one line from 900 to 1299 pixels.
- **To check by hand:**
  - [ ] Open the page on my laptop and make the window narrow

## 26 Dec 2026 — "What changed?"

- **AI generated:** all of it, with its tests. Claude wrote it in another chat, as a patch; Claude Code applied it without changes, checked it and committed it.
- **How it works:** after an over, the page asks for the secret and the votes, as before. Now it also rolls the over a second time with one vote less: the one of this fan. If the innings would have ended in the middle of that over, it stops there.
- **How it was checked:** the tests take a vote away from each of the three ranges and compare the result with the dice. Then in Chrome with a local server: three guesses, three overs, each with another over next to it, such as "11 runs, 1 out" with the vote and "7 runs" without it.
- **To check by hand:**
  - [ ] Guess an over on my phone, and tap "What changed?" after it
  - [ ] Explain in one sentence why my vote changes the over, and why I cannot use that to win
  - [ ] Agree with decision A65
- **Trade-offs:** the page shows what the dice would have been, not how the match would have gone on from there.

## 26 Dec 2026 — Mumbai v Delhi

- **AI generated:** all of it. Claude wrote it in another chat, as a patch; Claude Code applied it without changes, checked it and committed it.
- **How it works:** the names are in one place, `roster.ts`. The database has a copy from its first start, so the seed now updates it on every deploy. The match itself is not touched. The players stay made up.
- **How it was checked:** the new version was started on a database that had a match in progress with the old names. The match went on with the next ball, and the API had only the new names. The chat's word list lets both names through.
- **To check by hand:**
  - [ ] After the deploy, look for an old name on every page
- **Trade-offs:** the eval ran with the old names and was not repeated. EVALS.md says so.

## 26 Dec 2026 — Guest play, the Ask page, and slow computers

- **AI generated:** all of it, with its test. Claude wrote it in another chat, as a patch; Claude Code applied it without changes, checked it and committed it.
- **How it works:**
  - "Play as a guest" makes a normal account with a random name, email address and password. The server does not know the difference. The guess or question that opened the pop-up then goes on by itself.
  - On a computer that is too slow for the 3D ground, the page first draws less, as before. If that is not enough, the ground stands still now. Before, it was removed and left a green screen.
  - The Ask page shows three whole questions to tap until the first one is asked.
- **How it was checked:** in Chrome with a local server. A guess as a guest took one tap (or Enter) and 0.2 seconds, and both requests were a 201. With the processor slowed down 20 times, the ground became a still picture, and the score and the guesses went on.
- **To check by hand:**
  - [ ] On my phone: tap 6–10, then "Play as a guest"
  - [ ] Tap one of the three questions on the Ask page
- **Trade-offs:**
  - A guest who logs out cannot come back, because nobody knows the password. After 7 days the login ends, too.
  - Every guest leaves an account in the database, and nothing deletes it.

## 26 Dec 2026 — README for the new version

- **AI generated:** all of it. The five steps at the top come from the plan for today. The moving picture was recorded in Chrome with a local server, with a yellow dot where somebody taps.
- **What was checked again:** a wicket alert from the live website arrived in Chrome on this computer. The README said before that alerts are switched off there. In a new Chrome, turning them on took 30 to 35 seconds, because the push service of Google was slow the first time; the page says "One moment…" until then.
- **To check by hand:**
  - [ ] Follow the five steps on my phone, with a clock
  - [ ] The admin login from the README does not work on the live website until it is set in Render

## 26 Dec 2026 — All 37 checks on the live website

- **AI generated:** the new row in the README and this entry. No code changed.
- **What was checked:** Claude Code ran `npm run verify:live` against the live website with the admin login from the README: 37 of 37. The admin check had never run there before. As before, the three close codes of the WebSocket were lost on the way and only the message arrived (decision A54).
- **To check by hand:**
  - [ ] Log in as the admin on the live website myself
- **Trade-offs:** the run left one more "Live check" fan, with a guess and a chat message, in the live database.
