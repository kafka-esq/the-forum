# When the person who started it goes offline

**The Forum 2.2.0 · December 26, 2026 · Private beta**

The group can keep talking while its founder is away. Retrieving something that almost everyone has forgotten is a separate problem. We reproduced a missed delivery confirmation during the combined trial, fixed it and ran the trial again. The hardest remaining case is finding an old post when only one unrelated peer has a copy.

## What ran

All live processes ran on one Linux x64 computer with local test data. The larger populations used simulated links or policy models. Seed 121 controls the scheduled samples. Disposable keys and real network timings can vary.

| Exercise | Observation |
| --- | --- |
| [60 running peers](results/live-v22-60.json) | 15 disconnected. After they returned, all 1,593 expected remote copies arrived once. All 60 agreed on the vote. Both private messages received signed receipts, including a mailbox restart. |
| [3,000 peers in one simulated group](results/slow-v22-121.json) | 6,362 departures and returns. All 89,970 expected remote deliveries arrived with zero duplicate stores. Median delay was 1.8 simulated seconds. The slowest 5% waited at least 17.4 seconds. |
| [100 simulated groups of 30](results/system-v22-121.json) | Over 16 simulated days all groups reunited after a split. All 100 offline messages reached their readers and all 100 receipts returned. No relay copies remained after receipt. Another 100 deliberately undelivered messages expired. All 3,000 replicas agreed on their respective decisions. |
| [Memory and feed](results/memory-v22-121.json) | Over 61 simulated days 3,000 people made 133,381 visits. Two visits missed the requested information. Devices kept 61,726 bodies out of 468,829 records seen at the end. |
| [3,000 eligible keys](results/governance-v22-121.json) | 10,000 repeated votes added zero votes. 1,500 keys could not replace leadership. 1,501 could. A late conflicting ballot reversed the narrow result. One eligible key can represent an automated participant. |
| [Finding an old post](results/recall-v22-121.json) | With a reachable author on a healthy network, all 500 searches for a single copy succeeded. With 20% offline including the author, and one unrelated online holder, 3 of 500 succeeded. With 300 such holders, 468 succeeded. |

## Failures that changed the build

- **Private mail.** The first combined run stopped because a returning sender still saw “stored” after delivery. Both relays were waiting longer between calls. The sender now checks confirmed, permitted holders on return. The simulation invokes the same reconnect step as the live peer. The original six-second check still applies. A separate [regression test](../test/mail-routing.test.mjs) covers the sender and relay returning on different schedules.
- **Shared screens.** Losing contact while writing privately could show a shared composer. The new client waits in place or lets the writer explicitly open saved group rooms. Sending a shared draft in another tab clears the matching draft. Private drafts stay out of that shared storage.
- **Website.** A refresh could detach an inline reply. Changing an invitation-only board to public could publish a draft to a wider audience. The form now survives refresh. The server checks the expected audience and the writer must confirm wider publication. The operator can still read submitted text.
- **Decisions and feed.** Reaffirming the same officers no longer lifts protection from an approved notice. Muted replies no longer promote other people's threads. New rosters reject additional ambiguous display names without invalidating existing profiles.

## A storage experiment

The [experiment](preservation.mjs) asks whether members could deliberately preserve selected group posts without publishing a list of personal saves. It makes **no changes to live storage**.

A group has 300 willing volunteers. Each offers eight equal-sized slots. For each of 500 selected posts the participants independently rank volunteers using the post and volunteer identifiers. A reader can try those same candidates later. No author is needed at retrieval time. We modelled three batches with seeds [17](results/preservation-v22-17.json), [42](results/preservation-v22-42.json) and [121](results/preservation-v22-121.json).

| Allocation policy | Copies stored | Found with 20% offline | Found with 20% offline and another 10% withdrawn | Found after replacing the withdrawn volunteers |
| --- | ---: | ---: | ---: | ---: |
| One candidate per post | 1,500 | 1,200 | 1,067 | 961 |
| Three candidates per post | 4,392 | 1,484 | 1,457 | 1,436 |
| Five candidates per post | 6,306 | 1,472 | 1,451 | 1,438 |
| Five candidates in rounds | 6,306 | 1,495 | 1,485 | 1,484 |

Each retrieval column covers 1,500 posts. With five candidates, early arrivals filled slots before later posts got a chance. Giving every post its first attempt before trying second copies kept more posts available at the same storage cost. With every volunteer offline, all four policies recovered zero.

This model assumes a shared roster, consent to hold the selected posts, reachable candidates when online and equal-sized posts. Replacing volunteers changes where a reader looks without moving any existing copy. The model omits actual transport, live changes to capacity, selective refusal, group-wide outages short of total loss, privacy costs of asking a volunteer and abuse of the selection process. These results cannot predict real-world recovery rates. A practical trial needs time-limited consent, byte budgets, an efficient way to find earlier rosters and tests with people leaving mid-transfer. Storage earns no votes.

## Repeat from a source checkout

With locked dependencies installed, run each command from the repository root. The benchmarks use disposable data. The governance test can require substantial memory.

```sh
node bench/live.mjs 60
node bench/propagation.mjs 3000 121 slow
node bench/system.mjs 100 121
node bench/memory.mjs 121 3000
node --max-old-space-size=4500 bench/governance.mjs 121 3000
node bench/recall.mjs 3000 121 500
for seed in 17 42 121; do node bench/preservation.mjs "$seed"; done
```

See [the remaining beta work](../docs/beta-checklist.md) before relying on this software.
