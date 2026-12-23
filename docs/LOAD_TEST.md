# Load test

50 fans follow the live match at the same time, on the real site: a free Render server in Singapore. 10 of them lose their connection once and come back, like a phone in a tunnel. To repeat it:

```bash
npm run loadtest -- https://krikbuzz-live-mpre.onrender.com 120    # seconds
```

## Results, 23 Dec 2026

| Measured | Normal run, 2 min | During a deploy, 6 min 40 s |
|---|---|---|
| Balls bowled | 59 | 199 |
| Balls missing / repeated / out of order | 0 / 0 / 0 | 0 / 0 / 0 |
| Delay from bowled to received: median / p95 / longest | 85 / 357 / 494 ms | 84 / 331 / 2253 ms |
| From the first fan to the last: median / p95 / longest | 13 / 374 / 421 ms | 13 / 458 / 2175 ms |
| Longest time between two balls on the server | 2.0 s | 2.0 s |
| **Longest wait between two balls, for a fan who stayed connected** | **2.4 s** | **11.4 s** |
| Longest wait, for a fan the test cut off | 3.1 s | 11.4 s |

- **Normal run:** nobody misses a ball, and nobody who stays connected waits 3 seconds. The 3.1 s belong to a fan who was cut off just before a ball and needed 1.1 s to come back.
- **During a deploy:** nobody misses a ball, but everybody waits. See below.

## Why a deploy takes 11 seconds

The match itself does not stop: the balls stay 2 seconds apart. What stops is the way from the old server to its fans.

| Time in the run | What happened |
|---|---|
| 158 s | The new server answers its first request. In the same 2 seconds, the last ball from the old server arrives. |
| 158 to 169 s | Silence. The fans are still connected, so they do not know that anything is wrong. |
| 169 s | All connections break, with code 1006: nobody said goodbye. |
| 170 s | The fans are back, and get the 5 balls they missed. |

Our server says goodbye with code 1012 when it is told to stop, and that works in a Linux container. Here, no fan ever got that message. The run before it, with another start command, looked the same: 11.7 s. So the most likely reason is that Render's free plan takes the old server off the network at the moment it switches, and its proxy notices only 10 seconds later. Render's documentation describes 60 seconds in which both servers run, and names no exception for the free plan, so this is our conclusion from the measurements, not a confirmed fact.

## What these numbers do not show

- All 50 fans share one computer and one internet connection in India. Real fans on many networks will differ more.
- The delay is accurate to about 50 ms. The server's clock is read through `GET /api/time`, because the clock of the test computer was 1.3 s off.
- In the deploy run, the network of the test computer itself changed about 25 s after the start, and all fans had to reconnect. That is long before the deploy and did not cause the 11.4 s, but it probably did cause the longest delays of about 2 s.
