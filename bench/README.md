# Common Room 0.3 · Public message propagation

**3,000 simulated peers, 90 signed posts and 269,910 confirmed deliveries** in the three slow-connection runs with the shipping routing policy. Every intended recipient eventually stored each post once. A delivery is one recipient storing one verified post. The author's local copy is excluded.

The clearest improvement came when every other member of the stable ring went offline. Trying a backup after 500 ms raised five-second delivery among the peers who stayed online from **69.9% to 100%**. The tradeoff was more connection attempts.

![Active links in the seconds after every other peer went offline](propagation.svg)

## Who received a message within five seconds?

Each row pools all eligible deliveries over three runs. The two columns use identical schedules, authors and link delays. **Wait** is the control that waits for a failed call to time out. **Backup** is v0.3 with up to two additional calls per ring. The denominator counts peers who were online at publication and remained online for the following five seconds. It includes peers across a partition.

| Public message scenario | Wait | Backup |
| --- | ---: | ---: |
| Stable, initial posts | 24,741 / 24,741 | 24,741 / 24,741 |
| 150 peers leave and 150 return every two seconds | 48,516 / 48,574 | 48,574 / 48,574 |
| Half the roster offline, two posts per run | 6,288 / 8,994 | 8,994 / 8,994 |
| Two disconnected halves | 8,994 / 17,994 | 8,994 / 17,994 |
| Twelve simultaneous posts per run | 107,964 / 107,964 | 107,964 / 107,964 |
| Author writes while offline | 0 / 4,500 | 0 / 4,500 |
| Author leaves before sharing a copy | 0 / 8,997 | 0 / 8,997 |

**A path still matters.** Each half of the split received its own posts and none from the other half. Once the partition lifted, the last missing copy arrived within 1.30 simulated seconds with backups, versus 3.60 seconds for the control. When the author disconnected before the first hop, nobody received the post until the author returned. The slowest such recovery took 3.25 seconds after return.

**Count offline recipients too.** During churn, 66,564 of 80,973 total recipient deliveries completed within five seconds under v0.3, or 82.2%. Some recipients reconnected during that window. The longest wait across all scenarios was 78.55 seconds. No post can be recovered if the last device holding it disappears permanently.

## Timing and cost

The following timings include offline waits, partitions and the twelve-post burst. Each run represents 180 seconds of virtual time.

| Backup run | Deliveries | Median | 95th percentile | 99th percentile | Links at second 4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Seed 17 | 89,970 | 1.95 s | 16.70 s | 23.85 s | 6,000 |
| Seed 42 | 89,970 | 1.80 s | 16.55 s | 23.85 s | 5,997 |
| Seed 91 | 89,970 | 1.95 s | 16.55 s | 23.85 s | 5,996 |

- At full attendance, every initial post reached all 2,999 other peers within 2.55 seconds. A complete graph of this size would have 4,498,500 simultaneous links.
- The three backup runs included 19,143 departures and as many returns. They opened 132,868 links over time versus 111,565 for the control, about 19% more. This counts reconnections, distinct from simultaneous link count.
- Backup runs emitted 455,431 EVENT frames. Redundant arrivals and frames lost on disconnect consume capacity even though the application stored zero duplicate posts.
- Three additional runs with immediate connection success or refusal delivered all 161,946 expected copies. These omit the burst. The delayed control, delayed backup and immediate runs together recorded 701,766 recipient deliveries across nine runs.

## What the test exercises

The harness instantiates the production room engine for each peer with its own Ed25519 identity and event store. It uses the same neighbour selection, signature verification, inventory exchange, deduplication and reconnect sync as live peers. Immutable roster data is shared in memory. The planner learns of failures through attempts and link closures. It has no global list of online members.

Virtual links carry application frames in order with 50, 100 or 150 ms of one-way latency per pair. A broken link discards queued frames. Successful dials in the two delayed profiles take 250 ms and failed calls take five seconds. The control hides pending call age from the planner. The backup policy permits another call after 500 ms. Both profiles have identical membership transitions and per-pair latency. Timing uses 50 ms steps.

| Virtual time | Event |
| --- | --- |
| 0–15 s | All peers start, three posts |
| 16–77 s | 750 offline, swap 150 every two seconds, nine posts |
| 78–95 s | Every other member offline, two online posts and one offline author |
| 96 s | All peers return |
| 110–134 s | Block all cross-half links, one post on each side, shortcuts rotate at 120 s |
| 135 s | Rejoin both halves |
| 145 s | Twelve authors post simultaneously in the delayed runs |
| 155–164 s | A writer posts and immediately disconnects for nine seconds |
| 180 s | Check every expected delivery and duplicate count |

**Limits.** Timings are simulated. Existing links close immediately on disconnect. The test omits silent failures, socket setup costs beyond modelled delays, bandwidth contention, packet-level losses, CPU time, disk writes, metadata replication and private mailbox traffic. The 3,000 peers did not run as separate devices. Separate tests exercise 16 real TCP peers on loopback and encrypted private messaging in independent processes. No network load was sent to external hosts.

## Repeat from a source checkout

Use Node.js 22+ with dependencies installed. The saved runs used Node.js 24.24.0. Fresh identities are generated each time. The seed controls topology and churn. No private keys are written into the result files.

```sh
for seed in 17 42 91
do
  node bench/propagation.mjs 3000 "$seed" immediate > "bench/results/run-$seed.json"
  node bench/propagation.mjs 3000 "$seed" serial > "bench/results/serial-$seed.json"
  node bench/propagation.mjs 3000 "$seed" slow > "bench/results/slow-$seed.json"
done
node bench/report.mjs
```

[Raw readings and per-post timings](https://github.com/kafka-esq/common-room/tree/main/bench/results) · [Simulation code](https://github.com/kafka-esq/common-room/blob/main/bench/propagation.mjs)

In the JSON, `posts[].by5s` uses the continuously online cohort and `by5sAll` includes everyone except the author. Per-second `readings[].received` counts all stored copies including the local original. The top-level delivery counts exclude originals. All fields ending in `Ms` or `ms` are milliseconds.
