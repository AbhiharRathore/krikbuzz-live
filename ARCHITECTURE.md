# Architecture

One idea holds this project together: **one row in Postgres is the truth about the match.** Whoever bowls a ball, takes a prediction or starts a new match has to lock that row first. So there is no leader, no state that only one server knows, and nothing to hand over when a server stops.

- [The parts](#the-parts)
- [How a ball reaches a fan](#how-a-ball-reaches-a-fan)
- [Coming back without a gap](#coming-back-without-a-gap)
- [A deploy in the middle of a match](#a-deploy-in-the-middle-of-a-match)
- [Predictions, and dice that anybody can check](#predictions-and-dice-that-anybody-can-check)
- [The AI](#the-ai)
- [Data model](#data-model)
- [Trade-offs](#trade-offs)
- [What breaks first with many more fans](#what-breaks-first-with-many-more-fans)
- [Security](#security)
- [Tests](#tests)

## The parts

```mermaid
flowchart LR
  subgraph browser [Browser]
    page[React page]
    worker[Service worker]
  end
  subgraph server [Server: one Node process, and all of them are equal]
    api[REST API]
    hub[Hub: WebSockets]
    ring[Ring buffer: newest 2,000 balls]
    ticker[Ticker: a ball every 2 s]
    bus[Bus: listens]
  end
  db[(Postgres)]
  ai[AI provider]
  push[Push services]

  page -- guess, chat, question --> api
  api <--> db
  ring -- old balls --> api
  ticker -- one transaction for each ball --> db
  db -- NOTIFY after the commit --> bus
  bus --> ring
  ring --> hub
  hub -- balls and news --> page
  api -. question .-> ai
  ticker -. after the ball .-> ai
  ticker -. after a wicket .-> push
  push -.-> worker
```

The dotted lines are never on the way of a ball. If the AI or a push service is slow or gone, the match does not notice.

| Folder | What it does |
|---|---|
| `packages/shared` | Pure functions for the server and the page: scoring, buckets, the dice, the chance of winning, all types |
| `apps/server/src/simulator` | Bowls the balls: `ticker.ts` (when), `rolls.ts` (dice), `engine.ts` (what comes next), `controls.ts` and `step.ts` (admin) |
| `apps/server/src/realtime` | Brings balls to fans: `bus.ts`, `feed.ts`, `ringBuffer.ts`, `hub.ts`, `replay.ts`, `wsServer.ts` |
| `apps/server/src/predictions`, `chat`, `ai`, `push`, `auth` | One folder for each feature: routes, rules and SQL |
| `apps/web/src/live` | What the page knows: `socket.ts` (connection), `store.ts` (match), and one small store for each feature. None of it needs React, so all of it is tested without a browser |
| `apps/web/src/ground` | The 3D ground. `shot.ts` works out where the ball flies, `scene.ts` and the others draw it |

## How a ball reaches a fan

1. Every server runs the same loop. It sleeps until `next_ball_at`, a time in the match row, for at most 500 ms at once.
2. It asks for the row: `SELECT … WHERE next_ball_at <= now() FOR UPDATE`. If two servers ask at the same moment, one waits for the lock. When it gets it, the time has moved on, so it finds nothing to do.
3. In the same transaction, the server stores the ball with its score and its commentary, sets the time of the next ball, and announces the ball with `pg_notify`. After the last ball of an over, it also gives the points. All of this happens or none of it.
4. Postgres sends the announcement only after the commit, and in the right order. So no ball is announced without being stored.
5. Every server listens. It turns the ball into JSON once, keeps it in its ring buffer, and sends the same text to all its fans.
6. A notification can be lost, for example while the connection to the database is down. So once a second, every server compares its newest ball with `last_seq` in the match row and loads what is missing. A lost message becomes a short delay, not a missing ball.

Every ball has a number, `seq`. It goes up by one with every ball and never starts again, also not with a new match. Everything about gaps and repeats rests on that number.

Results on the live website are in [LOAD_TEST.md](docs/LOAD_TEST.md).

## Coming back without a gap

A fan connects with `since`, the number of the last ball they have. The danger is the moment between "read the old balls" and "receive the new ones". `replay.ts` closes it in six steps:

1. The client joins the hub first. From now on, new balls go to a waiting list for this client.
2. Copy the missed balls from the ring buffer. There is no `await` since step 1, so no ball can fall in between.
3. Note whether some balls are too old to be there (`truncated`).
4. Remember the last ball the client has.
5. Send the missed balls in pages of 200, and wait after each page until it has left the server. A slow phone cannot fill the memory.
6. Without an `await`: send what is on the waiting list and newer than the last ball sent, mark the client as live, and say `replay_done`.

The page checks as well (`socket.ts`). It ignores a ball it already has. If a number is missing, it reconnects and asks again. If no ball comes for 4 seconds, the connection is dead, because balls come at least every 2.5 seconds. Then it reconnects, and waits longer after every failure, with a random part, so that not all fans return at the same moment.

## A deploy in the middle of a match

For a while, the old and the new server both run. Both want to bowl, and the lock lets one of them through for each ball. When the old one gets the stop signal, it stops bowling, tells its fans to reconnect, spread over 5 seconds, finishes open requests and exits.

**What we measured:** in three deploys with 50 fans, no ball was lost, repeated or out of order, and the match went on at its normal pace. But fans who were connected had to wait for the next ball: 12 seconds at first, and about 5.5 since the page notices silence after 4. On Render's free plan, the goodbye of the old server does not reach them. The details, and what we still do not know, are in [LOAD_TEST.md](docs/LOAD_TEST.md).

## Predictions, and dice that anybody can check

**The lock.** A prediction and the first ball of its over both lock the match row. So a prediction is stored before that ball and counts, or it is refused with a 409. There is no moment in between. "One guess for each fan and over" is a `UNIQUE` rule in the database.

**The dice.** Each over is rolled from a secret and the votes of the fans:

```mermaid
sequenceDiagram
  participant S as Server
  participant F as Fan's browser
  S->>F: the seal of the over: sha256(secret)
  F->>S: a vote: 0–5, 6–10 or 11+
  Note over S: First ball: the votes are frozen, for example 12-30-7.<br/>Over = HMAC(secret, match, innings, over, votes)
  S->>F: the balls, one every 2 s
  S->>F: after the over: the secret and the votes
  Note over F: Checks that the secret fits the seal, rolls the over again,<br/>and compares it with the balls
```

One vote more gives a completely different over. Both sides use the same code, `packages/shared/src/roll.ts`.

**What this proves:** the dice were not swapped after the seal was published. **What it does not prove:** that nobody looked. The server knows the secret, so its operator could work out an over beforehand, or add a vote.

## The AI

**The AI never writes a number or a name.** It writes `{{i1.bat.r_kale.runs}}`, and the server puts in "45 runs". `ai/render.ts` rejects a text that has a digit, a number word or a name of its own, or a number next to the wrong name. The balls behind an answer are worked out by the server too. The [README](README.md#the-ai-and-its-limits) says what this cannot stop.

| Use | When | If it fails |
|---|---|---|
| Ask the match | a question that has no direct answer | "I don't know. …" |
| Commentary | once for an over, for the balls to come; each line is checked against its ball when it is bowled | a template, or an older line that fits |
| Summary | after an innings | templates |
| Check of the chat | off on the live website, for privacy | the word list alone decides |

One function calls the provider, `ai/llm.ts`. It gives back a text or `null` and never throws, so every use needs exactly one other way to go on. Calls are limited per hour and purpose, and counted in the database.

## Data model

```mermaid
erDiagram
  matches ||--o{ balls : "match_id"
  matches ||--o{ predictions : "match_id"
  matches ||--o{ chat_messages : "match_id"
  matches ||--o{ over_rolls : "match_id"
  matches ||--o{ innings_summaries : "match_id"
  matches ||--o{ push_subscriptions : "match_id"
  users ||--o{ predictions : "user_id"
  users ||--o{ chat_messages : "user_id"
  matches {
    text id PK
    int cycle "goes up with every new match"
    bigint last_seq "never starts again"
    jsonb state "the match so far, and the rest of the over"
    timestamptz next_ball_at "the clock of the match"
  }
  balls {
    text match_id PK
    bigint seq PK
    int cycle
    smallint innings
    smallint over "from 0"
    jsonb score "after this ball"
  }
  over_rolls {
    text match_id PK
    int cycle PK
    smallint innings PK
    smallint over PK
    text seed "secret until the over ends"
    text commit "its hash, public before"
    text counts "the votes, such as 12-30-7"
  }
  predictions {
    bigint id PK
    bigint user_id FK
    int cycle
    smallint innings
    smallint over
    text bucket
    text status "pending, scored or void"
    smallint points
  }
  users {
    bigint id PK
    text email "unique"
    text password_hash
    text role "fan or admin"
  }
```

- **`cycle`** counts the matches. The demo match starts again when it ends, in the same row, with the next `cycle`.
- **`balls`** keeps the newest 2,000, about 67 minutes. Older ones are deleted when a match starts. The score is stored with every ball, so a fan who joins needs no calculation.
- **`matches.state`** has the rest of the over that is already rolled. So any server can go on in the middle of an over. Those balls are never sent or logged before they are bowled.
- **`predictions`** is unique for match, fan, cycle, innings and over. The ranking adds up its points, so there is no second place where points could be wrong.
- **Not every line is a foreign key:** `over_rolls`, `innings_summaries` and `push_subscriptions` only carry the id of the match.
- **Not in the picture:** `llm_usage` counts AI calls per hour. `rate_events` has the last attempts of each fan at chat and Ask, so the limits also hold while two servers run.

The tables are in [`apps/server/src/db/migrations`](apps/server/src/db/migrations), as plain SQL.

## Trade-offs

| Choice | Instead of | Why | What it costs |
|---|---|---|---|
| A lock on the match row | A leader, or a queue | One sentence explains it, and a server can stop at any moment | Every prediction waits for the same row |
| Postgres `NOTIFY` as the bus | Redis | Stored and announced in one step; one service less | All messages go through one database |
| A ring buffer in memory | A query for each reconnect | 20 fans who loaded the full history from the database made the next ball late | Each server needs the same 2,000 balls in memory |
| Plain WebSockets | Socket.IO | Any client can connect | Reconnecting is our own code |
| An answer the AI cannot fake | A second AI as a judge | A rule can be tested | Some good answers are rejected |
| Templates next to the AI | AI for every ball | The free plan allows 500 calls a day | The AI is asked for new lines only about every 6 minutes |
| Small stores without a library | Redux and others | Three functions, easy to test | We keep them tidy ourselves |
| Plain SQL | An ORM | Locks and transactions are visible | More typing |
| Free hosting | A paid plan | It costs nothing | One server, very little CPU, and 5.5 s of silence during a deploy |

The reasons for everything else are in [DECISIONS.md](docs/DECISIONS.md).

## What breaks first with many more fans

Tested: 50 fans. Everything below is reasoning, not measurement.

1. **Connections in one process.** Every fan needs a WebSocket, and every ball is sent to each of them. The next step is more servers. They need nothing from each other, only the bus.
2. **Everybody returns at once** after a crash. The waiting time already has a random part, and old balls come from memory. More would need a limit on new connections per second.
3. **Chat.** Every message goes to everybody, so the work grows with fans times messages. It needs rooms, or a slow mode.
4. **The match row.** All predictions of an over wait for the same lock. They could be checked against the over in memory first, and stored in groups.
5. **The ranking** adds up all predictions each time. It needs a stored total for each fan.
6. **`NOTIFY`** has one channel in one database. Redis, or one channel for each match, would take over.

## Security

- **Passwords** are hashed with bcrypt, one at a time, so that many logins cannot take the CPU the next ball needs.
- **Logins** are signed tokens (JWT) that last 7 days. They travel in a header, never in a cookie, so another website cannot use them. The role is in the token.
- **Order of checks:** login (401), role (403), match (404), body (400), rate limit (429), rules (409 or 422). Every body is checked with a schema, and unknown fields are dropped.
- **SQL** always uses parameters.
- **Secrets** are only in the environment. CI searches the whole history for them. The log never has questions, chat messages, addresses for alerts, or the secret of an over.
- **The admin** can only bowl a ball, change the speed for 10 minutes, or start a new match once in 30 seconds.
- **Known gaps:** there is no limit on login attempts, an email address is not verified, and a token cannot be taken back before it ends.

## Tests

`npm test` runs about 1,200 tests, on every push. The ones that matter most:

- **Real Postgres, no fakes,** for everything that depends on locks: two servers bowling at the same time, one of them killed, a prediction against the first ball of its over, two servers sending alerts.
- **1,000 whole matches** are played from fixed seeds and checked against the rules of cricket.
- **The page without a browser:** connection, store, service worker, voice and alerts run in a made-up world where the network fails at every possible moment.
- **From outside:** `npm run verify:live` checks a running server against the API contract. `npm run loadtest` follows the match with 50 fans.
- **The real AI:** `npm run eval` asks it 61 questions about a fixed match and checks 500 lines of commentary. It is not part of `npm test`, because the AI answers differently every time. The results, with everything that went wrong, are in [EVALS.md](docs/EVALS.md).
- **Mistakes on purpose:** for the later features, dozens of mistakes were put into a copy of the code, to see whether the tests notice. [AI_NOTES.md](docs/AI_NOTES.md) says how many they missed.
