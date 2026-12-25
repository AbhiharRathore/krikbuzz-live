# API

The full contract is the table in the [README](../README.md#api-contract). This page covers what exists today and anything the contract leaves open. Errors are always `{ "error": "<code>", "message": "<human text>" }`.

If a request has several problems, the first of these decides the answer: no valid login (401), wrong role (403), unknown match (404), bad input (400), too many requests (429), then the rules of the game (409 or 422).

Any website may call `/api` from the browser (`Access-Control-Allow-Origin: *`). That is safe because logins travel in the `Authorization` header, never in cookies.

## POST /api/auth/signup

The body is `{ "email": "asha@example.com", "password": "secret-pass", "name": "Asha" }`. The password has 6 to 72 bytes and the name 1 to 50 characters. Everybody can read the name in the chat and the ranking, so a name with abuse in it is a 400 `name_blocked`. All other mistakes in the form are a 400 `invalid_request`.

## GET /api/time

`{ "now": 1766338200123 }`: the server's clock in milliseconds, the same one that makes `serverTs`. The clock of a phone or laptop is often wrong by a second or more, so compare with this one before saying how old a ball is.

## GET /api/matches

```json
{
  "matches": [
    {
      "id": "demo",
      "title": "Konkan Comets v Malwa Meteors",
      "teamA": "Konkan Comets",
      "teamB": "Malwa Meteors",
      "teams": [
        { "name": "Konkan Comets", "shortName": "Comets", "color": "#e2452b" },
        { "name": "Malwa Meteors", "shortName": "Meteors", "color": "#1f55e0" }
      ],
      "cycle": 1,
      "latestSeq": 87,
      "innings": 1,
      "battingTeam": "Malwa Meteors",
      "scoreboard": {
        "runs": 132, "wickets": 4, "overs": "14.3", "legalBalls": 87,
        "runRate": 9.1, "target": null, "requiredRate": null
      },
      "firstInnings": null,
      "predictionWindow": { "cycle": 1, "innings": 1, "over": 15 }
    }
  ]
}
```

- `predictionWindow` is the next over that has not started, the one a page should offer. Overs count from 0. During the last over of a match it is the first over of the next one, so `cycle` is one higher.
- `battingTeam` is `null` until the first ball.
- `firstInnings` is the final scoreboard of the first innings, in the same format as `scoreboard`. It is `null` until the second innings starts.

## GET /api/matches/:id/balls?since=&lt;seq&gt;

Returns `{ "balls": [...] }` with every ball after `since`, oldest first. Each ball looks like this:

```json
{
  "type": "ball", "seq": 1042, "matchId": "demo", "cycle": 3,
  "innings": 2, "over": 14, "ballInOver": 3,
  "batter": "R. Kale", "nonStriker": "A. Desai", "bowler": "H. Nagar",
  "runsBat": 4, "extraType": null, "extraRuns": 0,
  "isLegal": true, "freeHit": false, "wicket": null,
  "score": {
    "runs": 132, "wickets": 4, "overs": "14.3", "legalBalls": 87,
    "runRate": 9.1, "target": 171, "requiredRate": 7.09
  },
  "winChance": 0.75,
  "commentary": null, "commentarySource": null,
  "serverTs": 1766338200123
}
```

`over` counts from 0. `ballInOver` is the number of legal balls in the over after this one. `serverTs` is when the ball was bowled, in milliseconds. `commentary` is `null` on a new ball and is filled in a little later; `commentarySource` is then `"ai"` or `"template"`.

`winChance` is the chance that `teamA` wins this match, after this ball and whoever is batting: 0.01 to 0.99, and only once the match is over 0, 1, or 0.5 for a tie. It is worked out from the score and the odds of the simulator, never from balls that are already rolled.

- `since` is a whole number of 0 or more. Leaving it out means 0. Anything else is a 400.
- Only the newest 2,000 balls are kept, about 67 minutes. If balls after `since` are already gone, the answer starts at the oldest one left and also has `"truncated": true`. A client should then forget the balls it has and start again from this answer.
- `since` above the latest ball gives an empty list.
- An unknown match is a 404 `match_not_found`.

## GET /api/matches/:id/scorecard

The batting and bowling of the current match. It needs no login.

```json
{
  "asOfSeq": 1042, "firstSeq": 911,
  "innings": [
    {
      "innings": 1, "battingTeam": "Konkan Comets",
      "score": { "runs": 132, "wickets": 4, "...": "as in GET /api/matches" },
      "extras": 6,
      "batting": [
        {
          "name": "R. Kale", "runs": 36, "balls": 22,
          "out": { "kind": "caught", "fielder": "O. Parmar", "bowler": "H. Nagar" }
        },
        { "name": "A. Desai", "runs": 27, "balls": 12, "out": null }
      ],
      "bowling": [{ "name": "H. Nagar", "overs": "3.2", "runs": 17, "wickets": 3 }]
    }
  ]
}
```

- `innings` has only what has begun, so it is empty before the first ball. The batters are in the order in which they came in.
- `kind` is `bowled`, `caught`, `lbw`, `stumped` or `runout`. A run out is not a wicket for the bowler. `fielder` is left out if there is none.
- `asOfSeq` is the ball after which the card was made. `firstSeq` is the first ball of this match, so `GET /balls?since=<firstSeq - 1>` has all of them.

## WS /ws?matchId=&lt;id&gt;&since=&lt;seq&gt;

The live feed. It needs no login, and every message is JSON. After connecting, a client gets:

1. One `hello` with the state of the match right now:

   ```json
   {
     "type": "hello", "matchId": "demo", "latestSeq": 1042, "oldestSeq": 1,
     "scoreboard": { "runs": 132, "wickets": 4, "...": "as in GET /api/matches" },
     "predictionWindow": { "cycle": 1, "innings": 1, "over": 15 }
   }
   ```

2. Every ball after `since`, oldest first, in the same format as above.
3. One `{ "type": "replay_done", "lastSeq": 1042, "truncated": false }`. `truncated` has the same meaning as in `GET /balls`: some balls after `since` are gone, so forget the older ones you have.
4. From then on, every new ball the moment it is bowled, and the commentary, summaries and news below.

Between 1 and 2, there may be one `crowd_split` and one `innings_summary`, the latest ones.

`seq` goes up by exactly 1 from ball to ball, also from step 2 to step 4. To reconnect without a gap or a repeat, connect again with the last `seq` you received as `since`.

- Without `since`, or with a `since` above the latest ball, step 2 is empty.
- The server closes the connection with one of these codes:

  | Code | Meaning | What to do |
  |---|---|---|
  | 4400 | `matchId` is missing, or `since` is not a whole number of 0 or more | fix the address |
  | 4404 | there is no such match | do not try again |
  | 1012 | the server is restarting | reconnect with your last `seq` |

- The connection is also dropped, without a code, if a client does not answer two pings in a row (25 s apart), falls more than 1 MB behind, or sends a message over 1 KB. Clients never need to send anything.

### Commentary

`{ "type": "commentary", "ballSeq": 1042, "text": "Kale finds the gap, and nobody can stop it.", "source": "template" }` follows every live ball. `source` is `"ai"` or `"template"`. A good line of the AI may be used again for later balls, with other names.

- The ball itself comes first, with `commentary: null`, and never waits for its line.
- The text never repeats the result, so show it next to the ball. It has no digits.
- It is not sent again after a reconnect, because every older ball already has its line in `commentary`. If you get a line for a ball that you do not have yet, ignore it: the ball will bring its line along.

### Summary of an innings

Comes a moment after the last ball of an innings, for example:

```json
{
  "type": "innings_summary", "cycle": 1, "innings": 1,
  "text": "Konkan Comets made 164 for 7 in 20.0 overs.",
  "highlights": [
    { "text": "Most runs in this innings: R. Kale with 57 runs from 41 balls.", "sources": [1003, 1004, 1009] },
    { "text": "...", "sources": [1021] },
    { "text": "...", "sources": [1088, 1089] }
  ],
  "source": "template"
}
```

- There are always three highlights. `sources` are the balls that the numbers come from, as in `POST /ask`.
- `source` is `"ai"` or `"template"`. In both cases, the server fills in all numbers and names.
- With AI, it can take up to 8 seconds. By then the next innings or match may have begun, so look at `cycle` and `innings`.
- The latest summary is sent again after every `hello`. An innings that is cut off by a new match has none.

### News about predictions

These messages have no `seq` and are not repeated after a reconnect: ask `GET /leaderboard`, `GET /rolls` and `GET /predictions` instead. `cycle`, `innings` and `over` always say which over is meant.

| `type` | Other fields | When |
|---|---|---|
| `crowd_split` | `counts`, `locked` | right after `hello`, and when the votes for the open over have changed, at most once a second; with `"locked": true` once, when that over starts |
| `prediction_window` | `commit` | another over can be predicted now |
| `over_scored` | `actualRuns`, `bucket`, `counts`, `seed`, `commit` | right after the last ball of an over |
| `leaderboard` | `leaderboard` | after an over that somebody predicted; the top 20, as in `GET /leaderboard` |

- `counts` is the number of votes for `0-5`, `6-10` and `11+`, such as `"12-30-7"`.
- `commit` is the SHA-256 hash of the `seed`. With both and the `counts`, anybody can roll the over again and compare it with the balls: `verifyOver` in `packages/shared/src/roll.ts`.

### Chat messages

`{ "type": "chat", "message": {...} }` for every new message, in the format of `POST /chat` below. It goes to everybody, also to the fan who wrote it. Like the news about predictions it has no `seq` and is not repeated: after connecting, ask `GET /chat`.

## POST /api/matches/:id/predictions

Needs a login. The body is `{ "innings": 1, "over": 15, "bucket": "6-10" }`, and `bucket` is `"0-5"`, `"6-10"` or `"11+"`. The answer is a 201:

```json
{
  "prediction": {
    "id": 7, "matchId": "demo", "userId": 3, "cycle": 1, "innings": 1, "over": 15,
    "bucket": "6-10", "status": "pending", "actualRuns": null, "points": null,
    "createdAt": 1766338200123
  }
}
```

- Every over that has not started can be predicted, also one of innings 2 during innings 1.
- During the last over of a match, innings 1 is the one of the next match. The `cycle` in the answer says so.
- An over that has started is a 409 `over_locked`. A second prediction for the same over is a 409 `already_predicted`.
- `status` is `pending`, then `scored`, or `void` with 0 points if the over never started or was cut off by a new match. The right bucket gets 10 points, the one next to it 3.

## GET /api/matches/:id/predictions

Needs a login. `{ "predictions": [...] }` with the caller's own predictions for the match before, this one and the next, the newest over first, in the same format as above.

## GET /api/matches/:id/leaderboard

`{ "leaderboard": [{ "rank": 1, "userId": 3, "name": "Asha", "points": 23 }] }` with everybody who has predicted something, best first. Equal points: more exact hits come first, then the earlier signup. With `?scope=match`, only the current match counts.

## GET /api/matches/:id/rolls

The dice behind the overs of this match and the one before, and of the next one as soon as it can be predicted:

```json
{
  "rolls": [
    {
      "cycle": 1, "innings": 1, "over": 0, "status": "finished",
      "commit": "9f86d0…", "counts": "12-30-7", "seed": "5e8848…"
    }
  ]
}
```

| `status` | Meaning | `counts` | `seed` |
|---|---|---|---|
| `upcoming` | not started | `null` | `null` |
| `live` | being bowled | yes | `null` |
| `finished` | can be checked | yes | yes |
| `abandoned` | cut off by a new match | yes | `null` |
| `not_played` | the innings ended before it | `null` | `null` |

## POST /api/matches/:id/chat

Needs a login. The body is `{ "text": "What a shot!" }`. The answer is a 201:

```json
{
  "message": {
    "id": 12, "user": { "id": 3, "name": "Asha" }, "text": "What a shot!",
    "createdAt": 1766338200123
  }
}
```

- `text` has 1 to 280 characters. Spaces at both ends are removed first. An emoji counts as 2 or more.
- A message with abuse is a 422 `message_blocked`. Nobody else sees it, and it is not stored. A word list decides. A server can also ask an AI after that, which takes up to 0.7 seconds; the live website does not.
- A fan has 5 attempts in any 10 seconds, and blocked messages count too. The next one is a 429 `rate_limited` with `retryAfterMs`, the time after which there is room again.
- Show `text` and `name` as plain text, never as HTML. They are stored as they were written.

## GET /api/matches/:id/chat

`{ "messages": [...] }` with the newest 50 messages, the oldest of them first, in the same format as above. It needs no login.

## POST /api/matches/:id/ask

Needs a login. The body is `{ "question": "How is Kale doing?" }`, with 1 to 500 characters. The answer is a 200:

```json
{ "answer": "R. Kale has 45 runs from 30 balls.", "sources": [1012, 1015, 1021], "asOfSeq": 1042 }
```

- `sources` has the `seq` of every ball that the numbers come from. The server works them out; the AI never does. The list is empty if the answer has no numbers.
- `asOfSeq` is the latest ball when the question was asked. An answer is only about the current match.
- If the balls do not have the answer, or the AI fails, `answer` says "I don't know. …", and that is a 200 too.
- The score, the runs needed, the run rates, the wickets, the extras, the last over, the fours and sixes, the top scorer and the best bowler never need the AI, so they come at once. Everything else can take up to 8 seconds.
- A fan has 10 questions a minute. The next one is a 429 `rate_limited` with `retryAfterMs`.

## GET /api/matches/:id/alerts

`{ "key": "BPa3…" }` is the public key that a browser needs before it can get alerts, or `null` if this server cannot send any. It needs no login.

## POST /api/matches/:id/alerts

Turns on the wicket alerts of the match that is played now. It needs no login. The body is what the browser's `pushManager.subscribe()` returns:

```json
{ "endpoint": "https://fcm.googleapis.com/fcm/send/…", "keys": { "p256dh": "…", "auth": "…" } }
```

The answer is a 201 with the number of the match: `{ "alerts": { "cycle": 12 } }`. No alert comes after that match, and the server deletes the address.

- `endpoint` must be an https address of the push service of Google, Mozilla, Apple or Microsoft. Anything else is a 400.
- With 500 fans in one match, the next one is a 503 `alerts_full`. A server without keys answers 503 `alerts_off`.
- The message for the service worker is `{ "title": "Out! Comets 88/7", "body": "Kale is caught by Parmar, off Nagar. After 15.3 overs." }`. A browser gets at most one a minute.
- To turn the alerts off, the browser calls `unsubscribe()`. The server finds out at the next wicket, because the push service then answers 404 or 410, and deletes the address.

## POST /api/matches/:id/simulate

Only for an admin (`Authorization: Bearer <token>`). Without a valid login it is a 401, and for a fan a 403.

| Body | What it does | Answer |
|---|---|---|
| nothing, `{}` or `{"action":"step"}` | bowls one extra ball, at least 500 ms after the latest one; the next normal ball follows a full interval later | `{ "action": "step", "ball": {...} }` |
| `{"action":"speed","intervalMs":500}` | sets the time between balls, from 500 to 2500 ms, for 10 minutes; then it is 2000 again | `{ "action": "speed", "intervalMs": 500, "resetsAt": 1766338800123 }` |
| `{"action":"new_match"}` | drops the current match and bowls the first ball of the next one; `seq` goes on | `{ "action": "new_match", "ball": {...} }` |

- `ball` has the same format as everywhere else, and all live clients get it too.
- Unknown fields are ignored. An unknown `action`, or `speed` without a valid `intervalMs`, is a 400.
- Steps that come together are bowled one by one, and each answer comes when its ball is bowled. A step that would have to wait more than 5 seconds is a 429 `rate_limited` with `retryAfterMs`, the time after which there is room again.
- `new_match` works once every 30 seconds. Sooner, it is a 429 `rate_limited`.
