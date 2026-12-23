# API

The full contract is the table in the [README](../README.md#api-contract). This page covers what exists today and anything the contract leaves open. Errors are always `{ "error": "<code>", "message": "<human text>" }`.

If a request has several problems, the first of these decides the answer: no valid login (401), wrong role (403), unknown match (404), bad input (400), too many requests (429), then the rules of the game (409 or 422).

Any website may call `/api` from the browser (`Access-Control-Allow-Origin: *`). That is safe because logins travel in the `Authorization` header, never in cookies.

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
      "cycle": 1,
      "latestSeq": 87,
      "innings": 1,
      "battingTeam": "Malwa Meteors",
      "scoreboard": {
        "runs": 132, "wickets": 4, "overs": "14.3", "legalBalls": 87,
        "runRate": 9.1, "target": null, "requiredRate": null
      },
      "predictionWindow": { "innings": 1, "over": 15 }
    }
  ]
}
```

- `predictionWindow` is the only over that can be predicted now. Overs count from 0.
- `battingTeam` is `null` until the first ball.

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
  "commentary": null, "commentarySource": null,
  "serverTs": 1766338200123
}
```

`over` counts from 0. `ballInOver` is the number of legal balls in the over after this one. `serverTs` is when the ball was bowled, in milliseconds. `commentary` is `null` on a new ball and is filled in a little later; `commentarySource` is then `"ai"` or `"template"`.


- `since` is a whole number of 0 or more. Leaving it out means 0. Anything else is a 400.
- Only the newest 2,000 balls are kept, about 67 minutes. If balls after `since` are already gone, the answer starts at the oldest one left and also has `"truncated": true`. A client should then forget the balls it has and start again from this answer.
- `since` above the latest ball gives an empty list.
- An unknown match is a 404 `match_not_found`.

## WS /ws?matchId=&lt;id&gt;&since=&lt;seq&gt;

The live feed. It needs no login, and every message is JSON. After connecting, a client gets:

1. One `hello` with the state of the match right now:

   ```json
   {
     "type": "hello", "matchId": "demo", "latestSeq": 1042, "oldestSeq": 1,
     "scoreboard": { "runs": 132, "wickets": 4, "...": "as in GET /api/matches" },
     "predictionWindow": { "innings": 1, "over": 15 }
   }
   ```

2. Every ball after `since`, oldest first, in the same format as above.
3. One `{ "type": "replay_done", "lastSeq": 1042, "truncated": false }`. `truncated` has the same meaning as in `GET /balls`: some balls after `since` are gone, so forget the older ones you have.
4. From then on, every new ball the moment it is bowled.

`seq` goes up by exactly 1 from ball to ball, also from step 2 to step 4. To reconnect without a gap or a repeat, connect again with the last `seq` you received as `since`.

- Without `since`, or with a `since` above the latest ball, step 2 is empty.
- The server closes the connection with one of these codes:

  | Code | Meaning | What to do |
  |---|---|---|
  | 4400 | `matchId` is missing, or `since` is not a whole number of 0 or more | fix the address |
  | 4404 | there is no such match | do not try again |
  | 1012 | the server is restarting | reconnect with your last `seq` |

- The connection is also dropped, without a code, if a client does not answer two pings in a row (25 s apart), falls more than 1 MB behind, or sends a message over 1 KB. Clients never need to send anything.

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
