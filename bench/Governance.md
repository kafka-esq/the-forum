# Can a minority take over?

A coordinated bloc of **1,500 of 3,000 eligible keys** could not replace the leader. One more eligible key changed the result. The new test also checks who gets to vote in the first place.

[Decision rules](../GOVERNANCE.md) · [Interactive threshold model](../Governance-Lab.html) · [v0.6 trial data](results/governance-v06-42.json) · [Combined network trials](System.md)

## Can a founder choose just three voters?

In the [v0.5 baseline](results/governance-42.json), a founder chose three eligible voters from a group of 3,000. Two of them could appoint the leader while the other 2,997 had no say.

In v0.6, the same local request failed. Another device independently refused a correctly signed charter naming only those three voters. Its existing community retained all 3,000 voters. A separate device that started with the earlier three-voter charter in its local archive verified and retained that history. A device without that archive cannot accept the restricted charter over the network.

This change protects members of an agreed group. Whoever chooses the invitation list can still form a different group. Several keys might belong to one person.

## Attempts to take power

| Scenario | Observed result |
| --- | --- |
| Coordinated voting | 300, 1,000 and 1,500 of 3,000 approvals failed. At 1,501 and 2,100 the bloc replaced the leader. |
| Repeated records | 10,000 exact replays at the halfway mark added zero votes. |
| Changed choices | A fresh receiver rejected all 1,000 altered ballots. |
| Wrong group | A receiver with one different roster rejected all 1,000 ballots. |
| Archived community | 750 existing observers applied during a recall in a v0.5 community restored under v0.6. All 750 attempts to cast a ballot through the local action interface failed. The electorate remained 2,250. |
| Late contradiction | A second device with the same key signed the opposite choice. Its ballot was spoiled and support fell from 1,501 to 1,500. The decision reversed until another voter supplied a valid yes. |
| Conflicting majorities | Two partial views each showed a different winner. After all records arrived, three independent receivers agreed the round was contested and kept the previous leader. |

The last case requires overlapping supporters. Two disjoint halves cannot both reach an absolute majority. Voters can support more than one motion while a round is open. A contested round allows another vote. The automated tests exercise that rerun. There is no bound on how long disruption or deliberate obstruction could continue.

## Can members remove a leader who stays offline?

For comparison with v0.5 we restored an earlier charter with 2,250 voters and 750 observers. We chose 1,575 supporters among those 2,250 eligible keys. The remaining 675, including the founder, did not help. The threshold stayed at 1,126. More than two thirds of eligible members supported replacement in the scenario, yet attendance still mattered.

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

The script used separate charter histories for different scenarios. The application surge used local authorization checks. An additional unit test supplies a signed ballot from an observer on their own admission and checks that it has zero weight. Altered records, duplicates, roster mismatch, conflicting ballots and election tallies exercised the receiver. We model coordinated control of eligible keys. There is no proof-of-personhood mechanism in this experiment.

In the separate v0.5 [3,000-peer routing run](results/mesh-v05-42.json) using slow virtual links, the 30 signed public posts reached all 89,970 intended remote recipients with no duplicate stores. The simulator recorded 6,380 disconnects and as many returns. The 95th percentile delivery time was 16.55 simulated seconds including outages. The [memory workload](Memory.md) for seed 42 also reproduced its existing results. Those workloads isolate transport and memory. The combined trial exercises both alongside governance and encrypted mail.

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
