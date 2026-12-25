# Load test

50 fans follow the live match at the same time, on the real site: a free Render server in Singapore. 10 of them lose their connection once and come back, like a phone in a tunnel. To repeat it:

```bash
npm run loadtest -- https://krikbuzz-live-mpre.onrender.com 120    # seconds
```

## Results, 23 to 25 Dec 2026

| Measured | Normal run, 2 min | Normal run on 25 Dec, 2 min | Deploy, reconnecting only when the connection closes | Deploy, reconnecting after 4 s of silence | Deploy on 24 Dec, with a goodbye message |
|---|---|---|---|---|---|
| Balls bowled | 59 | 60 | 135 | 130 | 74 |
| Balls missing / repeated / out of order | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Delay from bowled to received: median / p95 / longest | 85 / 357 / 494 ms | 95 / 117 / 295 ms | 82 / 290 / 776 ms | 86 / 397 / 1861 ms | 78 / 105 / 329 ms |
| From the first fan to the last: median / p95 / longest | 13 / 374 / 421 ms | 6 / 25 / 202 ms | 9 / 388 / 706 ms | 15 / 875 / 1778 ms | 7 / 44 / 256 ms |
| Longest time between two balls on the server | 2.0 s | 2.0 s | 2.0 s | 2.1 s | 2.0 s |
| **Longest wait between two balls, for a fan who stayed connected** | **2.4 s** | **2.2 s** | **12.4 s** | **5.6 s** | **5.5 s** |
| Longest wait, for a fan the test cut off | 3.1 s | 2.9 s | 12.4 s | 5.5 s | 5.3 s |

- **Normal runs:** nobody misses a ball, and nobody who stays connected waits 3 seconds. The 3.1 s belong to a fan who was cut off just before a ball and needed 1.1 s to come back. On 25 Dec, the website also had the AI, the chat and everything else that is in the README.
- **During a deploy:** nobody misses a ball, but everybody waits. At first that took 12.4 s, for the reason below. Since then, the website reconnects after 4 seconds without a ball (A41), and the test uses the same code. Now the wait is between 4.7 and 5.6 s: 4 s to notice, and about 1 s to connect.

### Not every run is this good

- In another normal run of 90 s, one fan of 50 waited 5.1 s: this connection went silent while all others got their balls. In a run with a deploy, 5 fans had the same a minute after the deploy, and waited up to 8.7 s. In 4 more minutes with 50 fans it did not happen again; the longest wait was 3.2 s. We do not know where on the way those balls got stuck.
- In the first minutes after a deploy, the time from the first fan to the last was about 280 ms (median) in two runs, and 11 ms a few minutes later with the same version. The late balls came in steps of 100 ms. That fits a server that has used up its small share of the CPU and waits for the next slot, but we cannot see that from outside.

## Why a deploy took 12 seconds

The match itself does not stop: the balls stay 2 seconds apart. What stops is the way from the old server to its fans.

| Time in the run | What happened |
|---|---|
| 157.7 s | The last ball from the old server arrives. |
| 157.7 to 168.8 s | Silence. The fans are still connected, so they do not know that anything is wrong. |
| 168.8 s | All 50 connections break within the same tenth of a second, with code 1006: nobody said goodbye. |
| 170.1 s | The fans are back, and get the balls they missed. |

Our server says goodbye with code 1012 when it is told to stop, and that works in a Linux container. Here, no fan ever got it. We know one reason for sure, and it is not enough:

- **The code never arrives.** No close from our server reaches a visitor of the live website, also without a deploy. `npm run verify:live` found that on 24 Dec. Most likely the proxy of Render's free plan keeps it to itself. So the server now says why in a normal message first, and that message does arrive ([decision A54](DECISIONS.md)).
- **During a deploy, the message does not arrive either.** In the run of 24 Dec, all fans got their last ball at the same moment, then nothing. So the old server cannot reach its fans any more when it is told to stop, or it is never told. The line "SIGTERM received" in Render's log would show which. Until we know, the 4 seconds of silence (A41) are what brings everybody back.

For an hour, this page said that the first reason explains the deploys, too. That was a guess, and the run above showed that it was wrong.

## What these numbers do not show

- All 50 fans share one computer and one internet connection in India. Real fans on many networks will differ more.
- The delay is accurate to about 50 ms. The server's clock is read through `GET /api/time`, because the clock of the test computer was 1.3 s off.
