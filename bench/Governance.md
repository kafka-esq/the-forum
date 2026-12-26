# Can a minority take over?

In the v0.5 trial, a bloc of 1,500 eligible signing keys could not replace the leader in an electorate of 3,000. One additional eligible key changed the outcome. That result depends entirely on who has a vote. In a second charter within the same group, the founder selected only three voters. Two of them could appoint the leader while the other 2,997 participants had no say.

[Decision rules](../GOVERNANCE.md) · [Interactive threshold model](../Governance-Lab.html) · [Signed trial data](results/governance-42.json) · [Combined network trials](System.md)

## Attempts to take power

| Scenario | Observed result |
| --- | --- |
| Coordinated voting | 300, 1,000 and 1,500 of 3,000 approvals failed. At 1,501 and 2,100 the bloc replaced the leader. |
| Repeated records | 10,000 exact replays at the halfway mark added zero votes. |
| Changed choices | A fresh receiver rejected all 1,000 altered ballots. |
| Wrong group | A receiver with one different roster rejected all 1,000 ballots. |
| Application rush | 750 existing observers applied during a recall. All 750 attempts to cast a ballot through the local action interface failed. The electorate remained 2,250. |
| Narrow founding electorate | Two eligible voters could select a leader in a separate three-voter charter. The original charter stayed unchanged. |
| Late contradiction | A second device with the same key signed the opposite choice. Its ballot was spoiled and support fell from 1,501 to 1,500. The decision reversed until another voter supplied a valid yes. |
| Conflicting majorities | Two partial views each showed a different winner. After all records arrived, three independent receivers agreed the round was contested and kept the previous leader. |

The last case requires overlapping supporters. Two disjoint halves cannot both reach an absolute majority. Voters can support more than one motion while a round is open. A contested round allows another vote. The automated tests exercise that rerun. There is no bound on how long disruption or deliberate obstruction could continue.

## Can members remove a leader who stays offline?

We chose 1,575 supporters among 2,250 eligible keys. The remaining 675, including the founder, did not help. The threshold stayed at 1,126. More than two thirds of eligible members supported replacement in the scenario, yet attendance still mattered.

| Supporters who signed | Result |
| ---: | --- |
| 787 | Incumbent stayed |
| 1,102 | Incumbent stayed |
| 1,181 | Replacement elected |
| 1,338 | Replacement elected |
| 1,575 | Replacement elected |

This is the tradeoff of counting the whole electorate. Disconnecting people cannot lower the threshold. An inactive roster can also prevent a legitimate handover.

## Scope and reproduction

The test generated 3,000 fresh signing identities, each with a local instance of the actual decision engine. Participants signed independently from partial views. The harness delivered records to selected tally replicas, including a shuffled delivery with duplicates. The seed selects a repeatable order of participants. It does not fix key material. The thresholds are deliberate test cases, not estimated probabilities of real attacks. This is a functional exercise, not a security audit or a measurement of 3,000 simultaneous live sockets.

The script used separate charter histories for different scenarios. The application surge used local authorization checks. Altered records, duplicates, roster mismatch, conflicting ballots and election tallies exercised the receiver. We model coordinated control of eligible keys. There is no proof-of-personhood mechanism in this experiment.

For a separate [3,000-peer routing run](results/mesh-v05-42.json) using slow virtual links, the 30 signed public posts reached all 89,970 intended remote recipients with no duplicate stores. The simulator recorded 6,380 disconnects and as many returns. The 95th percentile delivery time was 16.55 simulated seconds including outages. The [memory workload](Memory.md) for seed 42 also reproduced its existing results. Those workloads isolate transport and memory. The combined trial exercises both alongside governance and encrypted mail.

Run from the repository root after installing dependencies.

```sh
node --max-old-space-size=4500 bench/governance.mjs 42 3000
node bench/propagation.mjs 3000 42 slow
node bench/memory.mjs 42 3000
node bench/system.mjs 100 42
node bench/system.mjs 100 17
npm test
```

The individual election workload and the 100-community simulations answer different questions. Their participant counts should not be added together as a single concurrent population.
