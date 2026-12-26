# Decisions

## From the plan

From version 4 of the project's plan (22 Dec), which is kept as a private document.

1. **Overs are 0-based** in the ball JSON and the prediction body. The brief does not say which to use. 0-based is the safer choice together with decision 4: if a client counts from 1, its "next over" is our next-but-one, which is still open. The other way round, a 0-based client would hit the over in progress and get a 409.
2. **Cycles.** Each loop increments `cycle`. `seq` never resets. Predictions are unique per `(user, cycle, innings, over)`, and the server fills in the cycle.
3. **Pace: one ball every 2.0 s,** no breaks. The brief's limit is 3 s, so this leaves a full second for database or network delay. The next innings or cycle starts on the very next tick.
4. **Which overs can be predicted: any over of the current match that has not started,** not only the next one. A client cannot always be sure which over is next, and rejecting a future over would have no benefit. The UI still offers only the next over.
   - `over` outside 0–19, or `innings` not 1 or 2 → 400.
   - Over already started or finished → 409 `over_locked`.
   - Innings 2 overs are open during innings 1.
5. **Exact lock.** The ball transaction and the prediction transaction both take the match row lock, so a prediction is stored either before the over starts or not at all.
6. **The crowd rolls the dice** (verifiable overs).
   - **Before:** at the start of a cycle, create a random 32-byte secret `seed` for each of the 40 overs and publish only `commit = sha256(seed)`.
   - **At the lock:** in the transaction that bowls the over's first ball, count the predictions per bucket, freeze them (`"12-30-7"`), and roll the over from `HMAC(seed, "cycle.innings.over.12-30-7")`. One more vote gives a completely different over.
   - **After:** publish the `seed`. The fan's own browser checks `sha256(seed) === commit`, rolls the over again with the same shared code, and compares it with the balls that were bowled.
   - **Interface** (`packages/shared/roll.ts`, runs in Node and in the browser through `crypto.subtle`): `rollOver(seed, ctx): Promise<Outcome[]>` rolls until 6 legal balls; `verifyOver(seed, commit, ctx, balls): Promise<boolean>`. The balls must match the *start* of the roll, because an innings can end mid-over. A `W` rolled on a free hit counts as a dot, in both the engine and the check.
   - **Prototype result:** same inputs give the same over; one extra vote changes it; a tampered seed fails; 20,000 rolled overs match the simulator's odds; 0.3 ms per over.
   - **What it does not prove, stated openly:** the server knows the seed, so its operator could work out the over for a given set of votes, or cast a vote of their own. It proves the dice were not swapped after they were announced.
   - Never send an unrevealed `seed` or planned deliveries anywhere: not in API responses, WS messages, `/status` or logs. A test searches all public responses for them.
   - `GET /api/matches/:id/rolls` returns the current and previous match: `commit` for every over, plus `seed` and `counts` for finished ones, so a check still works after a page reload.
7. **Scoring.** Over runs = Σ(`runs_bat + extra_runs`). Exact bucket 10 points, adjacent 3, otherwise 0. A partial over that ends the innings is scored on its runs. Overs that never start are `void`, 0 points. Scoring is idempotent (`WHERE status='pending'`) and runs **in the same transaction as the over's last ball**, so a crash cannot skip it.
8. **Leaderboard** = total points across all cycles; ties by exact hits, then earliest signup. The UI also shows a "This match" view through `?scope=match`, so a newcomer can compete. The default response stays as the contract says.
9. **Admins** come only from the seed (`ADMIN_EMAIL` / `ADMIN_PASSWORD`). Signup ignores `role`. The README must list **test logins, so it publishes one fan and one admin demo login.** Both use throwaway passwords I use nowhere else. The admin can only call `/simulate`, so a stranger can do little harm: `new_match` is limited to once every 30 s and `speed` resets by itself.
10. **`/simulate`:** `step` bowls one ball now; `speed` accepts `intervalMs` 500–2500 and returns to 2000 after 10 minutes; `new_match` starts a new cycle. No pause, because the match must stay live.
11. **History keeps the newest 2,000 balls** (about 67 minutes, 8 matches). Older rows are deleted at the start of each cycle. REST and WS apply the same floor, `last_seq − 2000`.
    - Why: a cap that returns the *oldest* balls freezes `GET /balls?since=0` once the cap is reached, so it looks as if the match has stopped. An unlimited WS replay would send hundreds of MB after two weeks.
    - If `since` is below the floor, send from the floor and set `truncated: true`. The client then resets instead of reconnecting forever.
    - If `since` is above `latestSeq`, treat it as live only.
12. **Chat moderation fails open to the blocklist.** Known abuse is always 422; an LLM failure never blocks chat.
13. **Chat limit:** 5 attempts per sliding 10 s per user, blocked attempts included; the 6th is 429 with `retryAfterMs`. The LLM check has a **700 ms timeout**. With a 2 s timeout, six slow messages would take longer than 10 s and the 6th would wrongly pass.
14. **The LLM never blocks a message as "spam".** Repeating "test message" is normal; the rate limit handles flooding.
15. **Commentary is AI or template,** and each line says which.
16. **WS needs no token.** Scores are public; writes go through authenticated REST.

## Added while building

Numbered from A15. Notes written before 22 Dec call them 15 to 27.

- **A15. Free hits carry over (21 Dec).** A free hit lasts until a legal ball is bowled, so a wide does not use it up. This is the ICC playing condition for T20s; the MCC Laws have no free hit.
- **A16. Byes run off a no-ball (21 Dec).** They count as extras, but the bowler is charged only the 1-run penalty plus runs off the bat, as in the MCC Laws. On a wide, everything is charged to the bowler.
- **A17. Who is on strike after a wicket (changed 22 Dec).** The new batter always takes the striker's end, also after a run out. If it was the last ball of the over, the ends then swap as usual. On a run out this is a simplification: the real Laws look at which end the wicket was broken, and our ball data does not record that. Until 22 Dec the new batter took the place of the batter who was out.
- **A18. Required rate at the edges (21 Dec).** `0` once the target is reached, `null` if runs are still needed with no balls left, and `null` throughout innings 1.
- **A19. The sample ball in the plan had a wrong `requiredRate` (21 Dec).** It shows 11.30, but 39 runs from 33 balls is 7.09 by the plan's own formula. The code follows the formula.
- **A20. The environment owns the admin account (21 Dec).** Every `npm run migrate` sets the admin's password from `ADMIN_PASSWORD`. If a fan already signed up with `ADMIN_EMAIL`, that account becomes the admin and the fan's password stops working. Changing `ADMIN_EMAIL` later does not demote the old admin.
- **A21. Signup limits (21 Dec).** Passwords are 6 characters to 72 bytes (bcrypt ignores anything longer), and names are 1 to 50 characters. The contract gives no numbers, so the minimum is on the low side to avoid rejecting a reasonable test account.
- **A22. Login with a missing field is 400, not 401 (21 Dec).** The contract lists only 401 for login, but this project validates every request body. A login that is complete but wrong is always 401, including when the email is not a valid address.
- **A23. The role is read from the token (21 Dec).** This saves a database query on every request. The cost is that a token keeps its role until it expires after 7 days, and changing a password does not cancel old tokens. Changing `JWT_SECRET` cancels all of them.
- **A24. Simulator details the plan leaves open (changed 22 Dec).** The two teams take turns to bat first, and the 6 bowlers of a team take turns to bowl, always in the same order. So nobody bowls two overs in a row or more than 4, and neither needs a random number that fans could not check. The kinds of dismissal use rough T20 proportions, listed in `simulator/dismissal.ts`.
- **A25. The rest of the over is part of the saved match state (changed 22 Dec).** An over is rolled at its first ball and stored in `matches.state`, so after a restart exactly the same balls follow. That makes `state` a secret: it must never be sent to a client or written to a log.
- **A26. The over the UI offers during the last over of innings 2 (21 Dec).** It is innings 1, over 0 of the next match, so there is always something to show. Which overs can really be predicted is decision 4, with A44 for this case.
- **A27. `GET /balls` without `since` (21 Dec)** means `since=0`. A `since` that is present but empty, negative or not a whole number is a 400.
- **A28. Node 24, not 20 (22 Dec).** Node 20 stopped getting security fixes in April 2026. Node 24 gets them until April 2028.
- **A29. Free hosting: Render's free web service with a free Supabase Postgres (22 Dec).** Render's own free Postgres is deleted after 30 days, and Neon's free compute hours would run out in about 17 days with a match that never stops. What this costs us:
  - Render can restart a free service at any time. No ball is lost, because the match is in the database, but bowling stops until the server is back.
  - The service sleeps after 15 minutes without requests, so an uptime monitor has to call `/api/health` every 5 minutes.
  - Only one instance can run, and the free database has no backups.
  - The CPU share is very small. See the login measurement in the AI notes for 22 Dec, task 1.1.
  - `sslmode=no-verify` encrypts the database connection but does not check the server's certificate.
- **A30. The demo fan is optional (22 Dec).** `DEMO_FAN_EMAIL` and `DEMO_FAN_PASSWORD` create a public test login with the normal fan role. The server starts without them, so a missing test login can never take the live match down; `npm run migrate` prints a line saying so. Setting only one of them, or using the admin's email, is an error. As with the admin (A20), every deploy sets the password and role again.
- **A31. Passwords are hashed one at a time (22 Dec).** Hashing is slow on purpose, and the free server has very little CPU. Native `bcrypt` keeps it off the main thread, and the queue in `auth/passwords.ts` stops many logins at once from taking the CPU the next ball needs. The cost: in a rush, logins wait for each other. With 20 at the same moment on 0.1 CPU, the last one took about 14 s. The balls matter more, because everybody watches them.
- **A32. How a ball is rolled (22 Dec).** Ball n of an over uses `HMAC-SHA256(seed, "cycle.innings.over.counts.n")`, with the seed as text. The first 4 bytes pick the outcome, the next 4 decide how a wicket falls. A few lines in any language can repeat this; the test compares our code with the same over worked out in Python. The check covers runs, extras and whether a wicket fell, but not who took the catch.
- **A33. "A wicket on a free hit is a dot" is part of the roll (22 Dec).** An over ends only with a legal ball, which also uses up a free hit, so a free hit never carries into the next over. The roll therefore knows everything it needs, and the rule exists in one place.
- **A34. A match saved by an older version is not continued (22 Dec).** If a deploy changes the format of the saved match, the next ball starts a new match with the next cycle number. `seq` goes on without a gap. Converting a match halfway would be code that runs only once.
- **A35. Old balls come from memory, also over REST (22 Dec).** Each server keeps the newest 2,000 balls as ready-made JSON, so `GET /balls` and a reconnect never touch the database. Before, 20 visitors asking for the full history at the same moment delayed the next ball to 3.3 s. The cost: a server can answer with a ball less for a moment, until the bus or the watchdog has brought it the newest one.
- **A36. At most 6 database connections per server (22 Dec, changed on 23 Dec): 4 for visitors, one for the bus, one for the ticker.** The free database allows about 15 in total, and during a deploy two servers run at the same time. The ticker has its own since a rush of predictions made the ball queue behind them: with 100 at the same moment on 0.1 CPU, the longest wait between two balls went from 4.1–5.4 s to 2.1–3.5 s. With 50 it is 2.3 s.
- **A37. Render starts Node directly, not through `npm run start` (22 Dec).** Tested in a Linux container: npm keeps the stop signal to itself, so the server was killed without saying goodbye to anybody. Started directly, it closes 20 clients over 5 s with code 1012 and exits by itself.
- **A38. Details of the admin controls (22 Dec).**
  - After a `step`, the next ball comes one full interval later. If the extra ball were simply added to the schedule, fans would then wait almost 4 s.
  - An unknown `action` is a 400, so a typing mistake never bowls a ball.
  - The 30 s between two `new_match` count for the match, whoever asks. A match that starts by itself does not count.
  - `new_match` can interrupt an over. The seed of that over stays secret and the over cannot be checked: `verifyOver` refuses an over with balls missing, which is how it notices a hidden ball.
- **A39. An admin's `step` waits in a queue (22 Dec).** The admin login is public, so without a limit anybody could bowl whole matches in seconds.
  - A step is bowled at least 500 ms after the latest ball, the same as the fastest `speed`. Steps that come together take turns, and each still answers 200.
  - A step that would have to wait more than 5 s is a 429 with `retryAfterMs`, so at most about 11 can wait at once. Nearly all others are refused at once.
  - The turns are in the match row and the latest ball is read from the database, so two servers share one queue. A waiting step holds no connection and no lock, so a normal ball is never delayed. If one comes first, the step waits 500 ms from that ball.
  - What this does not prevent: an admin who keeps going can still bowl 2 balls a second, and then the 2,000 balls we keep cover 17 minutes instead of 67.
- **A40. A match cut off by `new_match` (22 Dec).**
  - All its open predictions become `void` with 0 points, for the over that was cut off and for the overs that never started. This happens together with the first ball of the next match. Predictions already made for the next match stay.
  - The over that was cut off is shown as **"Abandoned"**, without the "Was it fair?" button, because it cannot be checked (A38). It is recognised by three things: its votes were counted, its seed was never shown, and a later match has started. No extra column is needed, and it also works when a deploy ends a match (A34).
- **A41. Four seconds without a ball mean the connection is dead (23 Dec).** Balls come at least every 2.5 s, also when an admin has changed the speed. A connection can die without a word, for example when a phone changes from Wi-Fi to mobile data, or during a deploy on Render. So the website reconnects after 4 s of silence instead of waiting for the browser to notice.
  - A connection that is still opening gets 10 s, because on a slow network that alone can take long.
  - If the match itself stops, all pages reconnect without need. They wait longer each time, up to 10 s, and a random part keeps them from all coming at once.
  - The load test uses the website's own code for this, so it measures what a visitor really gets.
- **A42. After more than 30 minutes away, the page starts fresh (23 Dec).** It then shows the newest 30 balls, like for a new visitor, instead of loading up to 2,000 old ones. After a shorter time it catches up on every ball. If the server no longer has the missed balls, the page starts again from the oldest one it can get.
- **A43. The web page (23 Dec).**
  - The server that has the API also serves the built page, so there is one address and no cross-origin setup. `index.html` is checked on every visit. The other files have a new name whenever they change, so browsers keep them for a year.
  - While the page reconnects, it keeps showing the last score, with "Reconnecting…" at the top. Balls it missed appear all together, not one after the other.
  - After a lost connection, the page says what was missed: "You're back. You missed 6 balls: 4 runs, 0 wickets." It adds up the runs of the missed balls for this sentence only. The score itself always comes from the server.
  - The names, short names and colours of the teams come from `GET /api/matches`, not from the page. A ball does not name the teams, so the page asks again when a new innings starts.
  - A wide or no-ball has the number of the ball that is bowled again: after 14.4, a wide is 14.5.
  - The page uses words instead of signs that only cricket fans know: "Out" instead of "W", "Wide" instead of "wd".
- **A44. Predictions around the end of a match (23 Dec).**
  - Once no over of a match is left, a prediction for innings 1 counts for the next match. Innings 2 still means the one being bowled, so it is locked. The answer contains the `cycle`, so a client can see which match it is for.
  - The 40 seeds of the next match are chosen, and their hashes published, at that same moment, before anybody can vote. Seeds chosen after the first votes would prove nothing.
  - An early win also locks the over that was open until then. Its predictions become void at once, not only when the next match starts.
- **A45. News about predictions (23 Dec).**
  - Everything a ball causes happens in the transaction that stores the ball: locking the votes, giving the points, showing the seed. So a crash cannot leave an over bowled but not scored.
  - The server counts the votes of the open over once a second, and sends them only if they have changed. That is cheaper than a message for every vote, and it includes votes that arrived at another server during a deploy.
  - Only balls have a `seq` and are repeated after a lost connection. A client that was away asks `GET /leaderboard` and `GET /rolls` again. The current votes come right after `hello`.
  - `prediction_window` has no field for "open" or "closed": there is always exactly one over to offer (A26), and the message says which.
  - The live leaderboard has the top 20, and is sent only after an over that somebody predicted. `GET /leaderboard` has everybody.
- **A46. What `/rolls` says about an over (23 Dec).** `upcoming`, `live`, `finished`, `abandoned` (cut off by a new match, A39) or `not_played` (the innings ended before it). Only a finished over has a `seed`. The next match appears in the list as soon as it can be predicted.
- **A47. The 3D ground (23 Dec).**
  - The server says what a ball did, not where it went. The page makes up the direction of every shot from the ball's `seq`, so everybody sees the same shot, also after a reload. A four always crosses the rope, and a six always lands in the stands.
  - The page has every ball as soon as it arrives. While the ground is playing, the scoreboard changes 0.7 s later, when the bat has met the ball; otherwise the score would give the shot away. Without the ground, on another tab of a phone, and after a lost connection it changes at once.
  - Balls never queue. If the next one comes early, it starts at once. A ball takes 2 s, like on the server, so the camera is back in time for the next one.
  - The ground is extra. Visitors who ask their device for less motion get a picture that does not move. A slow device first gets fewer pixels and half the crowd, and then a flat field. The flat field is also there if the browser cannot draw in 3D or the file does not load.
- **A48. Guessing on the page (23 Dec).**
  - The page says "guess" where the API says "prediction", and "range" for `bucket`.
  - A guess shows at once and is undone if the server refuses it. The server alone decides whether it was in time.
  - `GET /predictions` gives fans their own guesses. The page needs it after a reload, on a second device and after a lost connection; otherwise "You picked 0–5, +10 points" would be lost. It asks once per connection and once when an innings ends.
  - When an over ends, the page works out the points of the fan's own guess with the same `pointsFor` as the server, instead of asking for them. The ranking always comes from the server.
  - News that comes with a ball waits like the score until the bat has met the ball (A47), so the result of an over is never on the page before its last ball. In these 0.7 s, a guess for the next over can come too late. Then the page says "Over 16 just locked. Over 17 is open."
  - The votes of the others are hidden until the fan has picked.
  - The live ranking has 20 places. If all are taken, there may be more fans, so a page that shows the ranking asks for the full list.
  - The login is kept in the browser's local storage for the 7 days the token is valid. A script injected into the page could read it there. The page loads no scripts from elsewhere, and React shows names as text, never as HTML.
- **A49. The chat (23 Dec).** Adds to decisions 12 to 14.
  - The limit of 5 attempts counts messages that were posted or blocked. It does not count empty or too long ones, nor those that the limit itself refused; otherwise a fan who keeps tapping would never get back in.
  - An attempt is stored before the words are checked, so a blocked message or a crash cannot give it back. Attempts are in the database, and a lock for each fan makes 20 messages at the same moment count as 20. This also holds while two servers run during a deploy.
  - The blocklist has whole words and short phrases in English, Hinglish and Hindi. "Class" and "Scunthorpe" pass, because the bad word is only a part of them. "Rapped on the pads" passes too: `INNOCENT` in `blocklist.ts` has the words that only look like a bad word with a letter repeated.
  - Some words are left out on purpose, because in this chat they are mostly innocent: "chakka" is a six, "catch chut gaya" is a dropped catch, and an innings has a "fag end". A real insult with such a word can pass.
  - It sees through repeated letters, accents, "sh1t", "f**k", "f.u.c.k" and "f u c k". It does not see "fu ck", letters of other alphabets that look the same, or new insults. More rules for these would block more innocent words.
  - Everybody can read the chat, and only fans with a login can write.
  - Chat messages reach the other fans in the same way as the news about predictions (A45). A page that was away asks `GET /chat`.
- **A50. Login in the middle of something (23 Dec).**
  - A visitor without a login can tap a guess or press "Send". The login opens, and afterwards the guess or the message goes on by itself. The same happens if an old login has expired. Closing the login stops it; a message then stays in the box.
  - Signing up usually takes longer than an over. The guess is then for the over that is open after the login, with the same range, and the page says "That over has started. Your guess counts for over 18." If that over begins at the same moment, the page waits for the next one and tries once more.
  - A message leaves the box only when the server has taken it. If it was refused, it stays there with the reason below the messages.
  - The page asks for the chat only while somebody has it open. It keeps the newest 50 messages, as many as the server sends, so none can be missing in the middle after a lost connection.
  - On a laptop, a chat message waits like the score until the bat has met the ball (A47), so "SIX!" is never there before the six.
  - Names are checked with the same blocklist as the chat, at sign-up only. This is a 400, because the contract has no 422 there. A real name that is also an insult, such as "Lund", is refused too.
- **A51. Scorecard, Ask screen and help (23 Dec).**
  - The server makes the scorecard by bowling the match again through the engine that keeps the score. So the two can never disagree, and there is only one place with the rules of cricket.
  - It uses the balls in memory and not the database. The card is made once for every ball, in about 7 ms on my computer, and all visitors get the same text.
  - The page asks for the card again after every ball while the tab is open. It never adds anything up itself.
  - The page has the balls since it was opened, plus the 30 before. "Show every ball of this match" loads the rest, up to about 250 balls. They are not loaded without asking: a whole match is about 100 KB for the phone to read, although only about 5 KB travel over the network.
  - The scorecard says "caught by Parmar, off Nagar" and not "c Parmar b Nagar", so that nobody has to learn it first.
  - Until the server can answer questions, the Ask screen says "Ask opens on Friday." It never shows an answer that it does not have, and it does not ask for a login just to say so.
- **A52. Loading, empty, error and offline (24 Dec).**
  - There are four different cases, and the scoreboard names each of them. "Reconnecting…" means that the connection was just lost. "Can't reach the match. Retrying." means that a try has failed. "Offline. Score after 14.4 overs" means that the browser has no network at all. "First ball coming up" means that everything works and nothing has happened yet.
  - Offline is what the browser says, but a new ball counts more. A server on the same computer works without any network.
  - Without a network, the last score stays, the buttons are off, and what was typed stays in the box. When the network is back, everything is on again without a reload.
  - While the page loads, both scores show "–" and the guess card is already there, greyed. So nothing moves when the match arrives. The names of the teams come in the same answer as the score, so they cannot be shown earlier.
  - In the last over of a match, the guess card says "Last over. No more guesses in this match". The question above it is already about over 1 of the next match, which can be guessed from then on (A44).
  - Screen readers read out wickets and the end of an over, with the score and what is left to do. Nobody can listen to a sentence every 2 seconds. The ground is hidden from them.
  - A button that is off keeps the keyboard focus (`aria-disabled` instead of `disabled`). Otherwise somebody without a mouse would lose their place whenever the network goes.
  - If the screen is too low for the ground, the panel and the tabs, the whole page scrolls. That is a phone on its side, a laptop at 200%, or very large text. In the chat, the messages then get less room, so the box to write in stays on the screen.
- **A53. Checking the live website (24 Dec).**
  - `npm run verify:live -- <url>` goes through the API contract like somebody who has only read the README. It shares no code with the server, so a mistake in our own types cannot hide a mistake in an answer.
  - Every run makes a new fan with an address like `check-…@example.com`. That fan stays, with one guess and one chat message. The four rude messages are blocked, so nobody sees them. To remove these fans later, first delete their rows in `predictions` and `chat_messages`, then the rows in `users` with `email LIKE 'check-%@example.com'`.
  - Without the admin login, one check is skipped and the command does not count as passed. The login comes from the git-ignored `.env`, never from the command line, which the terminal would remember.
  - It never starts a new match and never changes the speed, because real people may be watching. It does bowl two balls.
- **A54. Before it closes a connection, the server says why in a normal message (24 Dec).**
  - On the live website, our close codes never arrive. A visitor with a wrong address hears nothing for 10 to 20 seconds, and then the connection breaks with 1006, which means "no code". The same checks pass on my computer, and close codes of another service behind Cloudflare do arrive. So it is most likely the proxy of Render's free plan. That proxy also answers pings itself, and lets every normal message through.
  - So the server first sends `{"type":"closing","code":4404,"message":"There is no such match"}`, and then closes with the same code as before. The contract has not changed: whoever gets the code gets the right one.
  - The same goes for a restart (code 1012), and the page reconnects as soon as it reads the message. That works with two servers on my computer. During a deploy on Render, nobody got the message, so there the page still needs its 4 seconds of silence (A41). `LOAD_TEST.md` has the numbers.
  - `verify:live` accepts the message if the code is lost, and says so in its output. A wrong code is still a failure.
  - A client that is too slow or no longer answers gets no message. It would not read it.
- **A55. The AI client, and the AI as a second check of the chat (24 Dec).**
  - One function asks the AI. It gives back the text, or `null` for any reason: no answer in time, a wrong key, an error, or an empty budget. It never throws. So everything that uses AI needs exactly one other way to go on, and without a key the app works without AI.
  - **Provider:** Google Gemini, `gemini-3.5-flash-lite`. It costs nothing, and it hardly "thinks" before it answers, so it is fast. Groq's free plan allows 100 calls a day, which is too few. Google no longer publishes its free limits, but AI Studio shows mine: **15 calls a minute, 500 a day and 250,000 tokens a minute** (25 Dec). Any other provider with an API like OpenAI's works with three other settings.
  - **Budgets:** 60 questions and 10 overs of commentary an hour. A page left open all day uses at most 240 of the 500 calls, for commentary. If people also ask 60 questions every hour, the day is used up after about 7 hours. That is a risk I take: questions with a direct answer will not need the AI, and without calls the app goes on without AI until the next day. Google's day starts at midnight in California, which is 13:30 in India in winter. A call is counted in the database before it is sent, in one statement, so two servers cannot go over it. Failed calls count, because the provider counts them too.
  - **If the provider says "too many":** commentary and summaries stop for 10 minutes and the chat check for one minute. Questions are always tried.
  - **Chat:** the word list comes first and works alone. The AI only sees what the list lets through, and answers with one word. Only "abuse", "hate" and "sexual" block a message. Any other answer, or none after 0.7 seconds, lets it through (decision 12). So somebody who tricks the AI is where they would be without it.
  - Six messages in a row while the AI hangs take about 4 seconds, so the 6th is still inside the 10 seconds and is refused (decision 13).
  - **Privacy:** the provider gets the text of a message and nothing about the fan. But on Gemini's free plan, Google may use the text, and people may read it. Its terms say not to send personal information, not to offer it in Europe without paying, and not to use it in an app for people under 18. A fan can write anything in a chat. **So I decided on 25 Dec that the chat does not go to Google.** `LLM_HOURLY_MODERATION` is 0 unless somebody sets it, so a forgotten setting cannot change that. The check stays in the code for a provider that keeps nothing.
  - The log says why a call failed, but never what was asked, what came back, or the key. A key with characters that do not belong in a header stops the server at the start, because `fetch` would print it.
- **A56. Ask the match (25 Dec).**
  - The AI writes a text with placeholders, and the server fills in the numbers and names. `render.ts` rejects everything that could be made up; the README has the list. Our own direct answers go through the same check.
  - **Every number brings its unit:** the fact is "30 balls" and not 30, so the AI cannot say that somebody has 30 runs when it was 30 balls. In the same way, a bowler has "20 runs conceded".
  - **Every number belongs to the last name before it.** If there is no name yet, it belongs to the first one that comes. This is one rule for players, teams and overs, and any other number is rejected. It also rejects some good sentences, such as "Kale and Desai have 45 and 12 runs". I prefer an "I don't know" too many to a wrong number.
  - Only a short list of words may have a capital letter. That is how a player from the real world is found, also at the start of a sentence. Names in small letters are only found if they are from our two teams.
  - An answer needs at least one ball behind it. A text without facts, such as "It is a great match", is rejected.
  - Two players with the same number of runs both lead: "R. Kale and A. Desai with 45 runs each". Bowlers with as many wickets are told apart by the runs they conceded.
  - **Direct answers** need the whole question to be known. "What is the score?" has one, and "What is the score of Kale?" goes to the AI, because one word is left. Fours and sixes are direct too, because the page has a button for them. So are the runs needed, "Who is winning?" (the score and what is needed) and who bowled the last over, because the real AI often failed there.
  - **The AI never works out who is best.** The server says who has the most runs, wickets, sixes and fours, and which over had the most runs.
  - Before it answers, the server compares its facts with the scoreboard on the latest ball. If balls are missing, it says that it does not know, instead of a wrong score.
  - Answers are always in English. Questions may be in any language, but only an English answer can be checked for number words.
  - The provider gets the question and the facts, but not who asks. A question goes to Google's free plan, and the README warns about it. The log says why an answer was rejected, but not the question or the answer.
- **A57. Commentary (25 Dec).**
  - **Every ball gets its line in the transaction that stores the ball.** It is the AI's line if one is there by then and it fits, and otherwise a template. So no ball can end up without a line, nothing waits for the AI, and a line never changes while somebody reads it. This costs one more short message to the database for every ball.
  - The AI is asked once per over, right after the over is rolled, about the balls that are still to come. The first ball of an over goes out in the same moment, so it always has a template.
  - **Every line is checked against the ball that was really bowled,** when it is bowled. Words such as "four", "six", "out", "caught" or "bye" are allowed only on such a ball, and so are "chauka" and "chhakka". Digits, number words and names are not allowed: the AI writes `{{batter}}`, and the server fills in the name. Templates go through the same check.
  - A line must not say where the ball went, that a catch was dropped, or who wins. The match has no such data, and the 3D ground makes up its own direction for every shot (A47), so the text would contradict the picture.
  - "Out! What a moment!" does not say who is out, so every line has to name the batter. In a run out, that is the one who is out.
  - Two rows on a phone 360 pixels wide have room for 75 characters. Longer lines are rejected, so the page does not jump.
  - **The rest of the over is a secret.** Until a ball is bowled, its line exists only in the memory of the server that rolled the over: not in the database, a message or the log. The provider does see the results of these balls, but no names, no seed and no vote. By then, the votes for this over are closed, so nobody could gain from it.
  - If two servers take turns with the balls, only the one that rolled the over has the lines of the AI. The other one uses templates.
  - **Calls are spread over the hour.** An over takes about 13 seconds, so 10 calls in a row would be used up after 2 minutes, and nobody who comes later would see the AI. Now there is one call every 6 minutes, and only while somebody is watching. That also means that the AI writes only about 1 line in 40. A58 makes more of them.
  - Screen readers still read out how somebody was out, in the page's own words, because a line of commentary may only be about the drama.
- **A58. Good lines of the AI are used again (25 Dec).**
  - The AI writes `{{batter}}` instead of a name, so a line that was right for one four is right for every four. For each kind of ball, the 8 templates and the lines that passed the check take turns: whatever was said longest ago comes next. This needs no extra calls, and the lines repeat less the longer the server runs.
  - Because of that, **a line has to be true for every ball of its kind,** and not only for its own. "Again" and "another" are allowed only when the batters ran more than once, "next" only on a no-ball, and "the over", "last" or "finally" never. On a dot ball, nobody "leaves it", because the 3D ground shows the ball being hit.
  - A line is kept only after its own ball was bowled, so the rest of the over stays a secret.
  - After a restart, the server finds the lines in the balls it has stored: it puts the placeholders back where the names are, and checks each line again. So nothing new has to be stored, and a stricter check also cleans up old lines.
  - The 100 newest lines are kept for each kind of ball. A line that is said again still counts as `"source": "ai"`.
- **A59. The summary of an innings (25 Dec).**
  - The server that bowls the last ball writes the summary, after the ball is stored. So the match never waits, and two servers do not write two.
  - It uses the same facts and the same check as Ask (A56). A sentence with "best", "most" or "top" is also rejected if it does not use a fact that says so.
  - **The AI writes five highlights, and the first three that pass are used.** So one bad sentence does not cost the whole summary. If the text is bad, or fewer than three are left, all of it comes from templates, and `source` says so.
  - The templates name the best batter, the best bowler and the over with the most runs. If there is no wicket or no run, the fours and sixes, the extras or the run rate take their place, so there are always three.
  - The result ("won by 38 runs") is a new fact, so the AI does not have to work it out. A tie is a result too.
  - **Every highlight has the balls behind it.** The text has none, because it is only the score and the result.
  - The latest summary is stored, and sent to everybody who connects. Without that, a fan who comes in the second innings would never see the first one's.
  - **6 calls an hour, 10 minutes apart.** An innings takes about 4 minutes, so about every third summary is by the AI. With 10 calls for commentary, a page left open all day uses 384 of the 500 calls a day.
  - If the server stops in the seconds between the last ball and the summary, that innings has none. The next one comes 4 minutes later.
- **A60. Chance of winning, "Was it fair?" and Ask on the page (25 Dec).**
  - **The chance of winning is exact for this simulator.** A table has every state of an innings: balls left, wickets left, runs still needed, and free hit or not. It is filled from the end of the innings to its start. The chance now is the average of the chances after every possible ball. The odds are the ones the overs are rolled with, so it says nothing about real cricket.
  - It is worked out on the server, once when it starts, because a phone would freeze meanwhile.
  - `winChance` is always the chance of `teamA`. So the bar never swaps sides when the teams change, and the page does not need to know who is batting.
  - **A tie counts as half a win for both,** so that the two numbers always add up to 100%. The page shows 1% to 99% until the match is over, because until then nothing is certain.
  - It is not stored. Every ball already has the score it needs, so balls from before this change have it too.
  - **"Was it fair?" is checked on the fan's own device.** It asks for the secret, the votes and the balls, and rolls the over again. If the page was open before the over, it uses the seal it got then, so a server that changes seal and secret afterwards is found out. Otherwise it has to take the seal that the server sends now, and the proof says which one it was.
  - The check is offered next to the result of a guess. An over that was cut off by a new match says "Abandoned" there (A40), and one that was never bowled says so.
  - **Ask needs a login,** because there is a limit for every fan. The login opens by itself, and the question goes on after it. The page says that some questions go to Google, before anybody writes one.
  - "See the 20 balls behind this" asks the server for the balls, because the page keeps only the newest 300.
  - The summary of an innings is on the Scorecard page: at the top during the second innings, and below the scores once a new match has begun. A short message says when a new one is there. On a phone, the first page has no room for it.
- **A61. The page without a network (25 Dec).**
  - **The service worker keeps the files, and the page keeps the score.** The service worker has the page, the scripts, the fonts and the icons. The page saves the teams, the last 20 balls and the scorecard in the browser's own storage, after every ball. A service worker could also keep the answers of the API, but it only starts to work after the first visit has loaded, and it does not see the balls, which come over the WebSocket. This way the score on the device is never more than one ball old, from the first visit on.
  - So nothing under `/api` goes through the service worker, neither reading nor writing.
  - **The time next to an old score is that of its last ball,** not of the last connection: "Offline: score as of 14:32". On another day, the date is there, too. With a network but without the server it says "Retrying. Score as of 14:32".
  - An old score only appears when there is no connection. While the page is still connecting, it would only confuse.
  - Every page asks for the scorecard after 6 balls, also if the fan never opens it. So offline, it can be a few balls older than the score, and it says after how many overs it was made. Asking after every ball would be six times as much work for the server.
  - **The page comes from the network if there is one,** so everybody gets a new version at once. Only files with their version in the name come from the device first. If the server answers with an error, the page opens from the device.
  - The build writes the list of files into the service worker. All of them are stored or none, so that they always fit together.
- **A62. Asking by voice (25 Dec).**
  - The browser does all of it: `SpeechRecognition` writes what the fan says into the box, and `speechSynthesis` reads the answer. The server gets the same question as from the keyboard, so every rule about answers and limits is the same.
  - **Nothing is sent before the fan taps "Ask".** Names are often heard wrong ("Kelly" for "Kale"), so the text stays in the box and can be changed.
  - **Only an answer to a spoken question is read aloud,** also if a word was corrected. Nobody who types is surprised by a voice.
  - One button does everything: ask by voice, stop listening, stop reading. Typing, asking or leaving the page also ends both.
  - The button is only there if the browser can listen and read. Firefox cannot listen, so there is no button.
  - The language is Indian English, because the players have Indian names.
  - The browser may send the sound to the company behind it: Chrome sends it to Google. The page says so before the first question. Our server never gets the sound.
- **A63. Wicket alerts (25 Dec).**
  - **They are for one match and then stop by themselves.** Every address is stored with the number of its match, the `cycle`. The first wicket of the next match deletes it. Nobody has to remember to turn anything off.
  - **At most one a minute for each browser.** The match is quick: a wicket falls about every 48 seconds. The first wicket after the minute is told; the ones in between are not told later, because the score in the next alert includes them.
  - **One statement in the database chooses who gets an alert** and writes down the time at once. So two servers can never send the same one twice. The server that bowled the ball sends it.
  - The next ball never waits for the alerts. The server sends 5 at the same time, and has room for 500 fans in a match.
  - **No login is needed,** because the address of the browser is all that the server has to know. Who has that address can send messages only together with our private key, and it never appears in the log.
  - The server sends requests to addresses that anybody can give it. So it takes only https addresses of the four push services that browsers use, and never a port.
  - Turning them off happens in the browser, which works at once. The push service then tells our server at the next wicket that the address is gone (404 or 410), and it is deleted. This needs no extra request, and it also cleans up after somebody who has removed the app.
  - The button is only there if everything is: the keys on the server, a browser that can show alerts, and a running service worker. An iPhone shows them only for a page on the home screen, so there the page says how to do that.
  - A phone that is off for more than a minute does not get the alert later. It would be old news.
- **A64. How the AI is measured (25 Dec).**
  - **Always the same match, asked at the same moment.** The seed is fixed, so the right answers stand in a list, written before the AI saw the questions. They were read from the server's own facts, and then counted again from the raw balls with a separate script, so that a mistake in the facts could not hide.
  - The eval uses the same code as the server for the facts, the instructions and the checks. Only the hourly limit is left out.
  - **"I don't know" is a mistake for an answerable question,** and always right for the others.
  - A call without a reply is repeated and counted. Otherwise a lost connection would look like a correct "I don't know".
  - **A program cannot see everything.** It finds missing numbers, but not a line such as "races to the rope" about a batter. So somebody has to read the answers and lines, and the report is unfinished until then.
  - What was found is published and not repaired in the same step. Otherwise the numbers would describe code that has never been measured.
  - Redis between two servers (task 5.6) is not built. Postgres already passes the balls between them, so `REDIS_URL` is gone from `.env.example`.
- **A65. "What changed?" shows the over without the fan's vote (26 Dec).**
  - **Every vote goes into the dice,** because the over is rolled from the secret and the number of votes for each range. So one vote less gives another over. The fan's own device rolls it again with that one vote taken away, and shows both.
  - **A vote cannot aim for a result.** Nobody outside the server knows the secret before the over ends, so nobody can work out what a vote will do. A vote for 11+ does not make a big over more likely.
  - Sometimes both overs are the same by chance. Then the page says "The same over, this time".
  - The proof from before ("Was it fair?", A60) is in the same pop-up, below the two overs. If the over does not match its seal, the pop-up shows only that.
