# API

The full contract is the table in the [README](../README.md#api-contract). This page covers what exists today and anything the contract leaves open. Errors are always `{ "error": "<code>", "message": "<human text>" }`.

If a request has several problems, the first of these decides the answer: no valid login (401), wrong role (403), unknown match (404), bad input (400), too many requests (429), then the rules of the game (409 or 422).

Any website may call `/api` from the browser (`Access-Control-Allow-Origin: *`). That is safe because logins travel in the `Authorization` header, never in cookies.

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
