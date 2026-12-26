# What survives when people lose interest?

We ran three 61-day simulations of one 3,000-person group. We used the same memory and feed code as the live peer. All 500 people who saved a quiet guide still held it on day 60 in each run. The author held the only other copy. A discussion about a festival followed a different path.

![Copies of the festival thread fall from 3,000 to 522, rise after a new reply to 2,986 and fall to 66. The saved guide settles at 501 copies.](memory.svg)

## One conversation, seed 42

On day 34, the festival post still existed on 522 devices. It appeared in zero active readers’ first five feed positions. On day 35 a returning participant replied. The post moved into 1,504 active readers’ top five, including people who recovered the original from a neighbour. People who hid it continued to have it excluded.

Recovery took time. Of 1,771 online peers missing the original on day 35, **1,185 recovered it in that round**. The other 586 had no online neighbour with a copy at the start of that round. A second day brought different contacts. By day 41, 2,986 devices had the original again. After the conversation fell quiet the extra copies expired. On day 60, 66 remained.

| Day | Online | Festival copies | Guide copies | Festival in top five among online readers |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 3,000 | 3,000 | 3,000 | 3,000 |
| 7 | 2,203 | 672 | 627 | 425 |
| 34 | 2,179 | 522 | 502 | 0 |
| 35 | 2,229 | 1,707 | 502 | 1,504 |
| 36 | 2,179 | 2,555 | 502 | 1,862 |
| 41 | 2,146 | 2,986 | 501 | 5 |
| 60 | 2,156 | 66 | 501 | 0 |

## All runs

| Seed and raw data | Feed sessions | Disconnects | Reconnects | First recall round | Bodies retained at day 60 | Fewer bodies than keeping every delivery once |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [17](results/memory-17.json) | 132,998 | 31,470 | 30,612 | 1,212 of 1,720 | 61,471 of 468,426 | 86.88% |
| [42](results/memory-42.json) | 133,170 | 31,313 | 30,469 | 1,185 of 1,771 | 61,422 of 468,309 | 86.88% |
| [91](results/memory-91.json) | 133,132 | 31,401 | 30,567 | 1,180 of 1,754 | 61,121 of 468,369 | 86.95% |

The denominator counts unique (peer, event) pairs ever received, including replies. One body is one copy of a post or reply. **These percentages measure counts, not disk space.** The metadata index, keys, preferences, signatures on retained messages and any browser copies consume storage. A few short posts may cost more to index than their text saves. The trials did not measure human satisfaction, disk usage, network throughput or resilience to hostile membership.

## Workload

Each cohort has 500 people. Everyone sees the opening day. Later days use independent attendance draws. Each online person gets a ranked feed before choosing actions. Daily sessions count people, regardless of extra inspections used for assertions.

| Behaviour | Daily attendance | Rule |
| --- | ---: | --- |
| Passive | 72% | Read the feed without opening anything |
| Occasional | 41% | 45% chance of opening a random top-five thread |
| Returning | 86% | Try to revisit the festival every third day through day 18 |
| Collectors | 78% | Save the guide on day 0, then a 13% chance per visit of saving a top-five thread |
| Social | 93% | Contribute most new posts, trust one author in one space until the first visit from day 10 onward, open a top-five thread on 70% of visits |
| Filters | 64% | Hide the festival on day 0, with a 25% daily chance of hiding another top-five thread |

The generator delivered 158 distinct events per run, including two new roots per day and regular replies. Ordinary posts were supplied to online peers, with up to six previous days of catch-up. Devices aged their caches daily. On days 35–41, the test used the stable and rotating rings with offline members bypassed. Each online reader who had the new reply but lacked its parent could recover that parent from an immediate neighbour. Holdings were frozen at the start of each round. The simulation samples a single topology per day and assumes functioning links.

Assertions checked that no authored post or explicit save was evicted, trust stayed local to the right reader and space, revoked trust cleared, hidden topics stayed out of the feed, and delivered bodies balanced with evictions. A planned visit that missed an expired copy counted as a miss. There were zero in seed 17 and two each in seeds 42 and 91. The harness does not grant a copy just because the reader wants one.

The loopback integration test exercises actual signature checks, journal pruning, restart, manual recovery and repair on reply. The [separate propagation trials](README.md) cover routing. The interactive network lab uses a smaller illustrative scenario and shares the production memory policy.

## Reproduce

Run from the repository root with Node.js 22+.

```sh
npm ci --ignore-scripts
npm test
for seed in 17 42 91; do
  node bench/memory.mjs "$seed" 3000 > "memory-$seed.json"
  diff -u "bench/results/memory-$seed.json" "memory-$seed.json"
done
```

Use `npm run stress:memory` for the default seed 42.
