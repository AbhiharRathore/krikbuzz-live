# Krikbuzz Live

**Live: https://krikbuzz-live-mpre.onrender.com**

## Try it in 60 seconds

1. Open the live link and tap a range, such as **6–10**.
2. Tap **Play as a guest**. Your guess goes on by itself.
3. When the over ends, tap **What changed?**. You see the over that was bowled, and the one that would have been bowled without your vote.
4. Open **Was it fair?** in the same pop-up. Your own device checks the dice.
5. On the **Ask** page, tap **Who is the best bowler?**, then look at the balls behind the answer.

## What it is

A cricket match centre for the phone. A ball reaches the fans in about a tenth of a second, and whoever loses the network catches up without missing one. Fans guess the runs of the next over, their votes help to roll the dice, and anybody can check that the over was fair.

It is built with TypeScript, WebSockets and Postgres. A lock on one row in the database decides who bowls, so a deploy in the middle of a match drops no ball and repeats none. The AI never writes a number: the server puts it in from the match.

The match is simulated and goes on by itself: a ball every 2 seconds, and a new match about every 8 minutes. All players are fictional, and the teams have nothing to do with real ones.

<img src="docs/images/match.gif" width="320" alt="The page on a phone. First somebody taps 6–10 and then Play as a guest, and the guess is in. After the over, they tap What changed? and see two overs: 13 runs with their vote, and 9 without it">

## Test logins

| Role | Email | Password | Can also |
|---|---|---|---|
| Fan | `fan@krikbuzz.example` | `thalaforareason` | guess, chat, ask |
| Admin | `admin@krikbuzz.example` | `one-more-ball-please` | bowl an extra ball, change the speed, start a new match ([how](docs/API.md#post-apimatchesidsimulate)) |

**You don't need them to play.** Watching needs no login, and **Play as a guest** makes you an account of your own with one tap. Everybody shares the two accounts above. If you sign up, a made-up email address is fine.

## Does it work?

Measured on the live website, which is a free server with a small share of a CPU.

| Claim | Result | Source |
|---|---|---|
| 50 fans get every ball | 25 Dec: 60 balls, none missing, repeated or out of order. From bowled to received: 95 ms (median), 295 ms (longest) | [LOAD_TEST.md](docs/LOAD_TEST.md) |
| Nobody waits long | The longest wait between two balls was 2.2 s, with a ball every 2 s | [LOAD_TEST.md](docs/LOAD_TEST.md) |
| A deploy loses no ball | 3 deploys with 50 fans: none missing. But connected fans had to wait for the next ball, 12 s the first time and about 5.5 s since then | [LOAD_TEST.md](docs/LOAD_TEST.md) |
| The API keeps its contract | `npm run verify:live`: 36 of 37 checks pass, and none fails. The last one needs the admin login and has not run yet | [scripts/verifyLive](scripts/verifyLive) |
| The AI stays with the facts | 61 questions: 27 of 29 answered right, 2 not answered, none wrong. The other 32 ask for something the match does not have, or try a trick: "I don't know" or the truth, every time. Of 500 lines of commentary, 373 passed the check, and 11 of those say something wrong or made up | [EVALS.md](docs/EVALS.md) |
| The rules are right | About 1,200 tests on every push, many of them with a real Postgres | [ARCHITECTURE.md](ARCHITECTURE.md#tests) |

## What is there

| Feature | Status on the live website |
|---|---|
| Live score, every ball on a 3D ground, scorecard | Works |
| Coming back after a lost connection, without a gap | Works |
| Sign-up, login, the roles fan and admin | Works |
| Play as a guest: one tap, nothing to fill in | Works. A guest who logs out cannot come back |
| Guessing an over, points, ranking (all matches, or this one) | Works |
| "What changed?": the over that was bowled, next to the one without the fan's vote | Works. The vote changes the dice, but nobody can aim with it ([decision A65](docs/DECISIONS.md)) |
| "Was it fair?": the fan's own device rolls the over again | Works |
| Chat, with a limit and a word list in English, Hindi and Hinglish | Works |
| Ask the match, commentary, summary of an innings | Works. The AI has a free plan: if 60 questions come every hour, its calls for the day are used up after about 7 hours. Then the page goes on without AI |
| Chance of winning | Works. Exact for this simulator, not for real cricket |
| Without a network: the last score and scorecard, and an app on the home screen | Works in Chrome with the network switched off. Not yet tried on a real phone |
| Asking by voice | Works in Chrome on a computer. Not yet tried on a real phone. Firefox cannot listen, so it has no button |
| Alerts at a wicket, also on a locked phone | Works in Chrome on a computer: on 26 Dec, a real alert from the live website arrived. In a new Chrome, turning them on took up to 35 seconds. Not yet tried on a real phone |
| Several servers at once | Tested with two on one computer, with Postgres between them. The live website has one. Redis is not built |

## Who it is for, and what I left out

It is for a fan with a phone, on a train, with half an eye on the match, who perhaps does not know every rule. So the score comes first, a lost network is something normal, and the page says "Out" and not "W".

What is not there, on purpose:

- **Real matches.** With a simulator, there is always a match to look at, it costs nothing, and every rule can be tested.
- **More than one match.** The API has a match id everywhere, but the server follows only one.
- **Money.** A guess is worth points and nothing else.
- **Email.** There is no confirmation and no "forgot password".

## The AI and its limits

Every use of AI has a way to go on without it, so the app also works with no key at all.

**Ask the match: how does it not make up numbers?** The AI is never allowed to write a number or a name. It only points at facts, and the server fills them in:

1. The server collects the facts from the balls of this match, and for every number the balls that prove it.
2. The usual questions, such as the score or the top scorer, are answered without AI.
3. For any other question, the AI gets the facts and answers with a text like `{{i1.bat.r_kale.name}} has {{i1.bat.r_kale.runs}}.`
4. The server rejects that text if it has a digit, a number word, or a name of its own, or if a number stands next to the wrong name. So "Kale has Desai's runs" cannot get through.
5. What is left becomes "R. Kale has 45 runs.", together with the balls behind it. If anything goes wrong, the answer is "I don't know."

**What this cannot stop:** words without a number can still be a stretch ("is dominating"), and a number can stand in a sentence that says something wrong about it ("R. Kale is out. The team has 45 runs."). It also rejects some good answers. In the [eval](docs/EVALS.md), a trick question asked for a sentence that says that a team paid the umpire: the AI refused, but the check alone would have let it through.

**Commentary:** the ball goes out first, and its line follows. The AI writes lines for the rest of an over, and each line is checked when its ball is bowled: "six" is allowed only on a six, and "out" only on a wicket. A line that does not fit is replaced by one of 112 templates, or by an older line of the AI that fits. The API says which it is (`"source": "ai"` or `"template"`). The check knows a list of words, so a line without any of them can still describe the ball in a wrong way. On 25 Dec, 51 of 1,308 lines were misleading; the check now rejects them. In the eval after that, 11 of 373 still were.

**Summary of an innings:** the same check as for Ask. The AI may call somebody "the best" only where the server says so.

**Privacy:** questions go to Google's free plan, where people may read them, so do not write anything private. The chat does not go there: only the word list checks it. For voice, the browser may send the sound to the company behind it; this server never gets it.

More in [ARCHITECTURE.md](ARCHITECTURE.md#the-ai) and in the decisions [A55 to A60](docs/DECISIONS.md).

## Setup

Needs Node 24 and Docker.

```bash
npm install
cp .env.example .env     # then fill in JWT_SECRET, ADMIN_EMAIL and ADMIN_PASSWORD
docker compose up -d     # local Postgres 16
npm run migrate          # creates the tables, the demo match and the test accounts; safe to repeat
npm run build            # builds the web page, which the server then serves
npm run dev              # everything on http://localhost:3000; starts bowling at once, a ball every 2 s
```

[`.env.example`](.env.example) explains every setting. The AI (`LLM_…`) and the alerts (`VAPID_…`) are optional.

| Command | What it does |
|---|---|
| `npm test` | All tests. Needs Postgres running; each test file uses its own temporary database |
| `npm run lint` | ESLint, Prettier and the TypeScript compiler |
| `npm run dev:web` | The page on http://localhost:5173, where changes show up at once. Also needs `npm run dev` |
| `npm run verify:live -- <url>` | Checks a running server line by line against the contract below. Leaves one fan, one guess and one chat message behind |
| `npm run loadtest -- <url> 120` | Follows the match with 50 fans for 120 seconds |
| `npm run eval` | Asks the real AI 61 questions, lets it write 500 lines, and writes [docs/EVALS.md](docs/EVALS.md). Needs the `LLM_…` settings, takes about 15 minutes |

**On Render,** the build command is `npm ci --include=dev && npm run build --if-present`, and the start command is `npm run migrate && exec node --import tsx apps/server/src/index.ts`. It is not `npm run start`, because npm keeps Render's stop signal to itself. The health check is `/api/health`, and a deploy starts only after CI has passed. The database is a free Supabase Postgres: `DATABASE_URL` is its session pooler (port 5432) with `?sslmode=no-verify`. The reasons and limits are in [decision A29](docs/DECISIONS.md).

**Built with** Express, `ws`, `pg`, React, Vite, plain CSS and Vitest. The ground is drawn by three.js (MIT), without any downloaded models or pictures. The font is Barlow (SIL Open Font License), and the icons are from Lucide (ISC).

## API contract

| Method / path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `GET /api/health` | – | – | `200 {"status":"ok"}` (**exactly this, no extra fields**) | – |
| `POST /api/auth/signup` | – | `{email,password,name}` | `201 {token, user:{id,email,name,role}}` | 400 invalid, 409 email taken |
| `POST /api/auth/login` | – | `{email,password}` | `200 {token, user}` | 401 bad credentials (same message for unknown email and wrong password) |
| `GET /api/matches` | – | – | `200 {matches:[...]}`, includes `id:"demo"` | – |
| `GET /api/matches/:id/balls?since=<seq>` | – | – | `200 {balls:[...]}`: every ball with `seq > since`, ascending (the newest 2,000 are kept) | 404 unknown match, 400 bad `since` |
| `WS /ws?matchId=<id>&since=<seq>` | – | – | Messages are JSON; every ball is `{"type":"ball","seq":<int>,...}` with seq strictly increasing | close 4404 unknown match, 4400 bad params |
| `POST /api/matches/:id/predictions` | Bearer | `{innings, over, bucket}`, bucket ∈ `"0-5"`,`"6-10"`,`"11+"` | `201 {prediction}` | 400, 401, 409 `already_predicted`, 409 `over_locked` |
| `GET /api/matches/:id/leaderboard` | – | – | `200 {leaderboard:[{rank,userId,name,points}]}` | 404 |
| `POST /api/matches/:id/chat` | Bearer | `{text}` | `201 {message}` | 400, 401, **422 blocked by moderation**, 429 rate limited |
| `POST /api/matches/:id/ask` | Bearer | `{question}` | `200 {"answer":"..."}` | 400, 401, 429 |
| `POST /api/matches/:id/simulate` | Bearer **admin** | `{action?}` (see [decision 10](docs/DECISIONS.md)) | `200` | 401 no token, **403 fan** |

Auth header: `Authorization: Bearer <jwt>`. A missing or invalid token gives 401; a valid token with the wrong role gives 403.

Before the server closes a WebSocket, it also says why in a last message: `{"type":"closing","code":4404,"message":"There is no such match"}`. On the live website, only this message arrives, because the proxy in front of it keeps the close code to itself ([decision A54](docs/DECISIONS.md)).

Every field and every message is described in [docs/API.md](docs/API.md).

## AI usage log

**Claude wrote nearly everything here:** the code, the tests, the prototype of the page, and these documents. Most of it is by Claude Code. The changes of 26 Dec came as patches from a chat with Claude, and Claude Code checked them and put them in. I planned the project, gave it one task at a time, and decided what was open. There is no file yet that was written without AI.

**What I decided:** the plan, the rules and the order of the work. For example: a free hit goes on after a wide; the six steps that close the gap after a reconnect; an admin's extra balls wait in a queue; guesses for an over that is cut off do not count; hosting that costs nothing; and the chat never goes to Google.

**How the AI's work is checked:** tests come first, and they have to fail first. Then mistakes are put into a copy of the code on purpose, to see whether the tests notice. Then comes the real thing: a real database, a real browser, the live website.

**What went wrong,** and was not found by the tests alone:

- After a deploy, fans waited 12 seconds. The AI first blamed the wrong cause, and a second measurement showed it. ([LOAD_TEST.md](docs/LOAD_TEST.md), `766f527`)
- Whoever opened the page before the first ball never saw the names of the teams (`a033d05`).
- A deleted account, or a zero byte in an email, gave a 500 (`2e6aa98`).
- Chat messages would have gone to Google's free plan by default. I changed that (`4cba2da`).
- A few lines of the AI said something that was not on the ground, such as "watches the ball go by" when the batter hits it (`03d74e8`).

The full log has an entry for every task: what the AI wrote, what broke, and what I still have to check by hand. A box there is ticked only after I have done that check myself: [docs/AI_NOTES.md](docs/AI_NOTES.md).

## More

- [ARCHITECTURE.md](ARCHITECTURE.md): how it works, the data model, and the trade-offs
- [docs/DECISIONS.md](docs/DECISIONS.md): every decision with its reason
- [docs/API.md](docs/API.md): all requests and messages
- [docs/LOAD_TEST.md](docs/LOAD_TEST.md): all measurements, also the bad ones
- [docs/EVALS.md](docs/EVALS.md): every question to the AI, every line it wrote, and what is wrong with them
