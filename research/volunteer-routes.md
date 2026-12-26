# Can a reader find a volunteer without a directory of saved posts?

**Research only.** The released group client uses the [author hint](../docs/recall.md). This experiment changes a temporary copy of its route predictor. It gives volunteers no special rights. A personal save never places anyone on a volunteer list.

Imagine a workshop preserving its meeting minutes. The author leaves. A reader knows which decision they want. Can they and each relay work out three places to ask from an agreement about who volunteered? How badly does that break during an upgrade or a change of volunteers?

## What happened

Each row represents 1,500 searches. **Unavailable** means no willing copy remained online. **Missed** means at least one willing copy existed online but the reader did not recover it. **Extra frames** counts the mean number of additional requests and responses per search, including failed attempts. It excludes direct neighbour exchanges, later gossip, distribution of volunteer agreements and handoff traffic.

| Scenario | Found | Unavailable | Missed | Extra frames |
| --- | ---: | ---: | ---: | ---: |
| Existing author hint | 32 | 13 | 1,455 | 19.5 |
| Perfect list of online holders | 1,461 | 13 | 26 | 18.5 |
| Shared volunteer roster | 1,461 | 13 | 26 | 23.4 |
| Half use the author hint | 652 | 13 | 835 | 49.2 |
| Same mix, prefer compatible neighbours | 504 | 13 | 983 | 52.4 |
| 30 withdraw, everyone keeps old ranking | 1,427 | 39 | 34 | 26.0 |
| 30 withdraw, everyone re-ranks | 1,403 | 39 | 58 | 26.0 |
| 30 withdraw, half re-rank | 1,319 | 39 | 142 | 28.8 |
| 30 withdraw, half substitute in place | 1,427 | 39 | 34 | 26.2 |
| 30 hand off, half substitute in place | 1,435 | 13 | 52 | 25.6 |
| 30 hand off, everyone substitutes in place | 1,461 | 13 | 26 | 23.5 |
| First online holder refuses each disputed record | 1,283 | 162 | 55 | 34.6 |

**A mixed deployment lost more than half the successful lookups.** With every relay using the same volunteer roster, readers recovered records in 1,461 searches, matching the total for perfect knowledge of online copies at a higher traffic cost. With half the relays using the author hint, the reader found only 652 from the same placements. Favouring compatible neighbours made that worse at 504 and used more messages. This evidence weighs against enabling the new predictor on the strength of a few capable neighbours. A nearby upgraded peer cannot guarantee a compatible path.

**Keep assignments stable when a volunteer leaves.** Half the peers re-ranking everyone lost 108 recoveries compared with replacing just the departing volunteers in their original positions. The surviving storage was identical. Both trials left 39 records without any willing copy online. A graceful handoff reduced that number to 13, but readers still missed 52 records while half the mappings were stale. Complete agreement after handoff reduced misses to 26.

A useful next test would keep a versioned assignment for each preserved record, require a checked handoff before claiming that a replacement has a copy, and explicitly report a missing assignment if someone has already left. Test what happens when one volunteer repeatedly changes their availability or lies about supporting a route. A failed request alone cannot distinguish a dead battery from deliberate refusal.

The experiment filled **4,394 of 4,500** initial slots. Across the three trials **433** signed copies moved in the graceful scenario. The script produced identical output with Node 24.24.0 and 26.15.1.

## Reproduce the comparison

From a full Git checkout run `node research/volunteer-routes.mjs`. The [script](volunteer-routes.mjs) emits one JSON line per seed, in table order within each line. Sum `found`, `unavailable` and `frames` across lines by policy. Subtract the first two totals from 1,500 for misses. Divide total frames by 1,500 for traffic per search.

1. For each of seeds 17, 42 and 121, use the same 3,000 synthetic signing identities and 500 distinct signed records from a single author. The records are reused across seeds with fresh placements. Every record has a different reader outside the volunteer pools. Each seed takes 600 peers offline including the author and 60 of 300 volunteers. The remaining peers follow the two ordinary routing rings after detecting the outage.
2. An agreed record number, member rank and seed determine a shortlist of three volunteers per record. Ranks stand in for fresh random identities to make the run repeatable. Allocate one offer per record in each of three rounds. Each volunteer accepts at most eight equal-sized records. A full volunteer declines without referral. All placement happens before the outage.
3. Try ordinary neighbours first. A willing holder encountered anywhere along the path can answer. The current predictor tries one extra path toward the author. The perfect-list control knows exactly which online volunteers have copies and skips the others. Experimental predictors try up to three paths, each allowing 20 outward and 20 returning hops. The simulation uses a deterministic query token to identify the attempt number. No holder list travels on a query. The original event checks still apply when the reader accepts the answer.
4. In the mixed trials an upgraded reader starts each query. Half the online population is designated to run the original relay logic, except when acting as the reader. The preference variant assumes upgraded peers know which of their current neighbours can use the experimental predictor. They favour those links unless the intended volunteer is adjacent or there is no compatible option. No additional links are made.
5. In the withdrawal trials 30 reachable volunteers release their copies while remaining available to relay. Re-ranking uses a revised pool with 30 empty replacements. Substitution preserves the other two positions when one volunteer changes. With partial updates, half the online population keeps the old mapping. The graceful variant pairs each outgoing holder with one consenting replacement of equal capacity. It feeds the original signed events to each recipient’s real in-memory event handler and models the resulting placement. No one has to keep serving after departure.
6. In the refusal trial each record is a separate dispute. The first online holder in its original ranked order withholds that record and drops requests for it. Other holders cooperate. This measures targeted refusal under a stated assumption. It estimates neither motives nor the prevalence of collusion.

## What this cannot establish

Every relay already knows the group roster and the mapping from signed posts to agreed record numbers. The model assumes voluntary participation, correct assignments, unchanged permissions and honest capability information. An observer with the agreement could predict who is likely to hold a record. Relays can see the requested ID. This exercise provides no anonymity guarantee.

Lookups run one at a time with cleared route state and a fixed topology. The graceful handoff assumes permission, a working route and delivery before withdrawal. The test measures acceptance in memory. It does not verify durable storage, agreement distribution, churn during a transfer, congestion, elapsed recovery time or physical devices. See also [custody and withdrawal](custody.md) and [incentives for volunteers](incentives.md).
