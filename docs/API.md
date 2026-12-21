# API

The required contract is in [PLAN.md](PLAN.md) §3. This page covers what exists today and anything the contract leaves open. Errors are always `{ "error": "<code>", "message": "<human text>" }`.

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

Returns `{ "balls": [...] }` with every ball after `since`, oldest first. The ball format is in PLAN §4.3.

- `since` is a whole number of 0 or more. Leaving it out means 0. Anything else is a 400.
- One response holds at most 10,000 balls. If there are more, it also has `"hasMore": true` and `"nextSince": <seq>`; ask again with `since=<nextSince>`.
- An unknown match is a 404 `match_not_found`.
