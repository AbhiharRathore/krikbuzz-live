# Krikbuzz Live

A live cricket companion: a ball-by-ball match feed that fans can follow in real time, predict overs, chat, and ask questions about.

## Problem

Fans want every ball within a second, no gaps after their connection drops, and AI answers they can trust. This project is built around those three things. The match is simulated and all players are fictional.

**Live:** https://krikbuzz-live-mpre.onrender.com ([health](https://krikbuzz-live-mpre.onrender.com/api/health), [current match](https://krikbuzz-live-mpre.onrender.com/api/matches)). The page shows every ball on a 3D ground, with the live score, the current over, the scorecard, and the basics for people who are new to cricket. With an account, fans guess the runs of the next over, see how the others have voted, climb the ranking, and chat with each other.

> **Status:** early build. The contract below is the target; see [Progress](#progress) for what exists today.

## Stack

| Layer | Choice |
|---|---|
| Language | TypeScript (strict), Node 24 |
| Server | Express + plain WebSockets (`ws`) |
| Database | PostgreSQL 16, plain SQL |
| Web | React + Vite, plain CSS; three.js (MIT) draws the ground, without any downloaded models or pictures; the font is Barlow (SIL Open Font License), the icons are from Lucide (ISC) |
| Tests | Vitest + Supertest |

## Layout

- `packages/shared`: pure TypeScript (types, scoring, prediction buckets) used by the server and the web app
- `apps/server`: API, WebSocket hub and match simulator
- `apps/web`: React app; the server serves the built version
- `docs`: API, decisions and AI notes

## How to run

Needs Node 24 and Docker.

```bash
npm install
cp .env.example .env     # then fill in JWT_SECRET, ADMIN_EMAIL and ADMIN_PASSWORD
docker compose up -d     # local Postgres 16
npm run migrate          # creates the tables, the demo match and the test accounts; safe to repeat
npm run build            # builds the web page, which the server then serves
npm run dev              # everything on http://localhost:3000; starts bowling at once, a ball every 2 s
```

Check it with `curl localhost:3000/api/health`, which returns `{"status":"ok"}`.

To work on the page, also run `npm run dev:web` and open http://localhost:5173: changes show up at once.

```bash
npm test                 # needs Postgres running; each test file uses its own temporary database
npm run lint             # ESLint, Prettier and the TypeScript compiler
```

After every deploy, `npm run verify:live -- https://krikbuzz-live-mpre.onrender.com` checks the live website line by line against the [API contract](#api-contract) below. It uses nothing from the code of the server, and leaves one fan, one guess and one chat message behind.

## How it is deployed

The server is a free Render web service and the database is a free Supabase Postgres. The reasons and limits are in [decision A29](docs/DECISIONS.md).

| Setting | Value |
|---|---|
| Build | `npm ci --include=dev && npm run build --if-present` |
| Start | `npm run migrate && exec node --import tsx apps/server/src/index.ts` (not `npm run start`: npm keeps Render's stop signal to itself) |
| Health check | `/api/health` |
| `DATABASE_URL` | Supabase's **session pooler** address (port 5432) plus `?sslmode=no-verify` |
| `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD` | set in Render's dashboard |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | optional, for the AI; the last two are in `.env.example` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional, for the wicket alerts; `npx web-push generate-vapid-keys` makes a pair |

## The AI

Every use of AI has a way to go on without it, so the app also works with no key at all.

**Ask the match: how does it not make up numbers?** The AI is never allowed to write a number or a name. It only points at facts, and the server fills them in:

1. The server collects the facts from the balls of this match, and for every number the balls that prove it.
2. The usual questions, such as the score or the top scorer, are answered without AI.
3. For any other question, the AI gets the facts and answers with a text like `{{i1.bat.r_kale.name}} has {{i1.bat.r_kale.runs}}.`
4. The server rejects that text if it has a digit, a number word, or a name of its own, or if a number stands next to the wrong name. So "Kale has Desai's runs" cannot get through.
5. What is left becomes "R. Kale has 45 runs.", together with the balls behind it. If anything goes wrong, the answer is "I don't know."

What it cannot stop: words without a number can still be a stretch ("is dominating"), and a number can stand in a sentence that says something wrong about it ("R. Kale is out. The team has 45 runs."). A fan has 10 questions a minute.

**Commentary:** the ball goes out first, and its line follows. Once per over, the AI writes the lines for the balls to come. Each line is checked when its ball is bowled: "six" is allowed only on a six and "out" only on a wicket, names come from the server, and digits are not allowed. A line that does not fit, or comes too late, is replaced by one of 112 templates or by an older line of the AI, so every ball has one. The AI's lines have placeholders instead of names, so a good one can be used again for the next ball of the same kind. The API says which it is (`"source": "ai"` or `"template"`). What the check cannot stop: a line that uses none of these words can still describe the ball in a wrong way. The AI is asked for one over every 6 minutes, and only while somebody is watching, because the free plan has few calls.

**Summary of an innings:** after the last ball of an innings, the AI gets the facts of that innings and writes a short text and five highlights. They go through the same check as the answers above, and the first three that pass are used, each with the balls behind it. It may call somebody "the best" only where the server says so. If anything goes wrong, templates name the best batter, the best bowler and the biggest over. The AI does this for at most 6 innings an hour, and only while somebody is watching.

**Chat:** the AI can also check chat messages, after the word list. That is switched off on the live website, because with the free plan of the provider, people there may read what fans write. For the same reason, do not put anything private into a question.

**By voice:** if the browser can listen and read aloud, the Ask page has a microphone button. It is tested in Chrome; Firefox cannot listen. It writes the question into the box, where it can still be changed, and after "Ask" the browser also reads the answer aloud. The browser may send the sound to the company behind it; this server never gets it ([decision A62](docs/DECISIONS.md)).

Calls are limited per hour, separately for each use, and the limits hold for all servers together. More in [decision A55](docs/DECISIONS.md).

## Fair overs and the chance of winning

**"Was it fair?"** Before every over, the server publishes a seal, the hash of a secret. The secret and the votes of the fans together decide the over. Afterwards the secret is published, and the fan's own device opens the seal, rolls the over again and compares it with the balls that were bowled. This proves that the dice were not swapped after they were announced. It does not prove that nobody looked at them: the server knows the secret, so its operator could work out an over beforehand.

**The chance of winning** is exact for this simulator, not a model of real cricket. The server works backwards from the end of an innings: the chance now is the average of the chances after every ball that could come next ([decision A60](docs/DECISIONS.md)).

## On your phone, and without a network

The website can be installed as an app: in Chrome on Android with "Add to Home screen" or "Install app" in the menu, on an iPhone with "Share" and "Add to Home Screen". After one visit it opens without a network, installed or not, and shows the last score and scorecard with the time they are from: "Offline: score as of 14:32". When the network is back, it catches up by itself. More in [decision A61](docs/DECISIONS.md).

To try it: open the website, wait for a few balls, switch on airplane mode and load the page again.

**Wicket alerts:** "Alert me for this match" on the Match page sends a message to the phone or computer when a wicket falls, also while it is locked or the page is closed. There is at most one a minute, a new one replaces the one before, and they stop when the match ends. No account is needed. On an iPhone, the page has to be on the home screen first, and it says so. More in [decision A63](docs/DECISIONS.md).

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

## Progress

- [ ] Phase 0 (21–22 Dec): foundation and CI
- [ ] Phase 1 (22 Dec): live on Render, auth, simulator
- [ ] Phase 2 (23 Dec): realtime, proven on the live link
- [ ] Phase 3 (24 Dec): predictions, chat, live contract checker
- [ ] Phase 4 (25 Dec): AI features and polish
- [ ] Phase 5 (26 Dec): bonus features, scale-out, evals, final docs
- [ ] Phase 6 (27 Dec): small extras, if the deadline allows
