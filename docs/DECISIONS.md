# Decisions on ambiguities

Copied from §5 of [PLAN.md](PLAN.md). New decisions are added at the end as they come up.

1. **Over numbering is 0-based**, the same in the ball JSON and the prediction body. The first over is `over: 0` and the scoreboard shows `"0.1"` after its first legal ball. `GET /api/matches` and the WS `hello` expose `predictionWindow: {innings, over}` so no client ever has to guess.
2. **Looping and cycles.** Every loop of the demo match increments `matches.cycle`. `seq` is **never reset**, and predictions are unique per `(user, cycle, innings, over)`. The API body stays `{innings, over, bucket}` and the server fills in the current cycle. Without this, "one prediction per over" would block fans in the second loop.
3. **No break between innings or matches.** The brief requires a ball at least every 3 seconds, forever. The simulator ticks every **2.5 s** and starts innings 2 or a new cycle on the very next tick.
4. **Prediction window.** Fans may predict exactly one over: the next over that has not started yet. While over N is in progress, the open over is N+1 (or innings 2 over 0 during the last over of innings 1). Anything else returns 409 `over_locked`, or 400 if it is not the open over at all.
5. **Locking without races.** The simulator's insert transaction runs `UPDATE matches SET last_seq = last_seq + 1 ... RETURNING` first, which takes the match row lock. The prediction insert transaction runs `SELECT ... FROM matches WHERE id=$1 FOR UPDATE` and checks that the over hasn't started. Both take the same lock, so "lock when the over starts" is exact.
6. **Scoring.** After the over's last ball, runs in the over = Σ(`runs_bat + extra_runs`) over all its deliveries. Buckets map to an index: `0-5`=0, `6-10`=1, `11+`=2. An exact match scores 10 points, an adjacent bucket (distance 1, on either side) scores 3, otherwise 0. If an innings ends mid-over, that partial over is scored on its runs. Predictions for an over that never starts become `void` with 0 points. Scoring is idempotent: `UPDATE ... WHERE status='pending'`.
7. **Leaderboard** = sum of points per user for the match, across all cycles. Order: points desc, then exact hits desc, then earliest signup.
8. **Admins** are created only by a seed from env vars `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Signup ignores any `role` field, so nobody can make themselves an admin.
9. **WS needs no token.** The contract URL has none, and score data is public. Chat and predictions go through authenticated REST, and chat is broadcast over WS.
10. **`/simulate` body:** `{}` or `{"action":"step"}` bowls one extra ball now. `{"action":"speed","intervalMs":500..3000}` changes the pace. `{"action":"new_match"}` starts a new cycle. There is no "pause", because the match must stay live.
11. **`GET /balls` size cap.** After weeks of looping there will be about 1M balls. A response returns at most 10,000 balls, plus `hasMore` and `nextSince` when it is capped. Document this trade-off. Typical replays are tiny.
12. **Chat moderation fails open to the blocklist.** If the LLM is down or times out, the deterministic blocklist alone decides, so obvious abuse is still a guaranteed 422 and chat never stalls.
13. **Rate limit order for chat:** auth → validate → rate limit (every attempt counts, blocked ones included) → moderation → store → broadcast. The limit is 5 messages per sliding 10 s per user. The 6th gets 429 with a `retryAfterMs` field.
14. **Commentary may be AI or template.** Each line records its `source`. Templates are used when no one is watching, when the LLM fails, or when the daily budget is spent (§7.1). Say this openly in the README.

## Added while building

15. **Free hits carry over (21 Dec).** A free hit lasts until a legal ball is bowled, so a wide does not use it up. This is the ICC playing condition for T20s; the MCC Laws have no free hit.
16. **Byes run off a no-ball (21 Dec).** They count as extras, but the bowler is charged only the 1-run penalty plus runs off the bat, as in the MCC Laws. On a wide, everything is charged to the bowler.
17. **Who is on strike after a wicket (21 Dec).** The new batter takes the place of the batter who is out. Then strike rotates for odd completed runs, and again if the over ended. On a run out this is a simplification: the real Laws look at which end the wicket was broken, and our ball data does not record that.
18. **Required rate at the edges (21 Dec).** `0` once the target is reached, `null` if runs are still needed with no balls left, and `null` throughout innings 1.
19. **The sample ball in PLAN §4.3 has a wrong `requiredRate` (21 Dec).** It shows 11.30, but 39 runs from 33 balls is 7.09 by the formula in §4.1. The code follows the formula.
20. **The environment owns the admin account (21 Dec).** Every `npm run migrate` sets the admin's password from `ADMIN_PASSWORD`. If a fan already signed up with `ADMIN_EMAIL`, that account becomes the admin and the fan's password stops working. Changing `ADMIN_EMAIL` later does not demote the old admin.
21. **Signup limits (21 Dec).** Passwords are 6 characters to 72 bytes (bcrypt ignores anything longer), and names are 1 to 50 characters. The contract gives no numbers, so the minimum is on the low side to avoid rejecting a reasonable test account.
22. **Login with a missing field is 400, not 401 (21 Dec).** §3 lists only 401 for login, but §1 rule 5 says every body is validated. A login that is complete but wrong is always 401, including when the email is not a valid address.
23. **The role is read from the token (21 Dec).** This saves a database query on every request. The cost is that a token keeps its role until it expires after 7 days, and changing a password does not cancel old tokens. Changing `JWT_SECRET` cancels all of them.
24. **Simulator details the plan leaves open (21 Dec).** The toss is random for each cycle. The kinds of dismissal, runs added to a wide, runs off a no-ball and number of byes use rough T20 proportions, listed in `simulator/outcomes.ts`. On a free hit, a dismissal other than a run out becomes a dot ball.
25. **The random seed is part of the saved match state (21 Dec).** So the engine is called as `nextDelivery(state)`, not `nextDelivery(state, rng)` as in PLAN §6.1. A restart then continues exactly the match that would have been played.
26. **The prediction window during the last over of innings 2 (21 Dec).** Decision 4 covers the end of innings 1 but not of innings 2. Following "the next over that has not started", the open over is then innings 1, over 0 of the next cycle, so there is always something to predict.
27. **`GET /balls` without `since` (21 Dec)** means `since=0`. A `since` that is present but empty, negative or not a whole number is a 400.
