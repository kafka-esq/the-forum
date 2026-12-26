# Common Room 0.5 · Combined system trial

We ran the same incident in 100 independent communities of 30 people per seed. Each run used **3,000 distinct signing identities**. Every group had a public chat, a message board and a governed board. Each person ran the real room, public post, routing, memory, governance and private mailbox modules against a virtual clock and simulated links.

**The strongest result was the limit on authority.** In both runs every group continued exchanging posts within each half during an outage. No half could install its preferred leader. Once connected, all replicas agreed after a 16th member supported one candidate.

**Recovery still depends on who is reachable.** In each community one reader lacked a direct link to the only person who still held a post. All 100 of those requests failed in both runs. A reply from a neighbour who found it brought that post back into all 3,000 top-five feeds in each run. This predictable example illustrates a dependency. It gives no estimate of the general chance of successful recovery.

## The incident

1. **An observer asks for a vote.** Each roster starts with 29 voters and one observer. The founder proposes admission. The observer cannot vote on that question, but 14 other voters join the founder to approve it. The 30th member can now vote on future decisions. Each of the four initial government models appears in 25 communities.
2. **A trusted founder goes offline.** All 29 other members trust the founder for posts on the governed board. The trial checks that this trust does not transfer to the chat. Different groups of readers save a guide, revisit a thread or hide a conversation. Everyone sends a direct private message. A recipient and a random subset of members disconnect and write offline. Two approved peers accept encrypted copies of another message. One host restarts from disk. The recipient returns while the sender is offline and collects exactly one message. The sender later recovers the receipt while the recipient is away.
3. **The community splits in half.** Each side publishes a post that cannot reach the other side. The founder backs an ally, and the other half backs a different candidate. Each side gets **15 of 30** approvals. In a council the competing choices are slates. In a direct democracy each side proposes switching to representative government with its chosen leader.
4. **The links recover.** Both proposals reach every peer through inventories and requests over the sparse graph. Merely reconnecting changes no result. One more voter supports the eastern proposal. Its 16 approvals now suffice. Every peer accepts the new leadership and shows its provisional notice. One attempted late ballot on the superseded motion fails in each community. Council notices require a second councillor. The original founder still has the trust of 29 readers at the decision point.
5. **Capacity runs out.** One approved relay sets its quota to zero and refuses the next deposit. Another stores one encrypted copy. A willing but unapproved host receives none. The recipient stays offline for the seven-day lifetime. The sender records expiry and the surviving relay removes the copy.
6. **People forget.** Only the author still has a quiet post. A reader with no adjacent copy fails to retrieve it. A neighbour of the author succeeds and replies. The trial measures how many other devices then recover the parent and whether it reaches their first five feed positions. After eight more days, the trial checks deliberate saves, repeated visits, authored posts and the leadership decision.

## Measurements

| Observation | [Seed 42](results/system-42.json) | [Seed 17](results/system-17.json) |
| --- | ---: | ---: |
| Offline transitions and returns | 1,103 and 1,103 | 1,110 and 1,110 |
| Maximum public neighbours on one peer | 4 | 4 |
| Signed posts including offline writes | 1,603 | 1,610 |
| Offline writes | 703 | 710 |
| Matching signed copies on all devices before expiry | 45,090 | 45,300 |
| Feed trust grants and revocations | 2,900 and 2,900 | 2,900 and 2,900 |
| Explicit saves still present on day 16 | 600 of 600 | 600 of 600 |
| Newly recovered parent copies after a reply | 2,800 | 2,800 |
| Verified direct messages | 3,000 | 3,000 |
| Mailbox handoffs with receipts returned | 100 | 100 |
| Mailbox refusals at zero quota | 100 | 100 |
| Undelivered messages that expired | 100 | 100 |
| Observer self-votes blocked | 100 | 100 |
| Replayed signed votes ignored | 2,800 | 2,800 |
| Half-supported motions that could not pass | 200 | 200 |
| Peers agreeing on leadership after a majority | 3,000 of 3,000 | 3,000 of 3,000 |
| Transmitted governance frames | 933,153 | 933,405 |
| All transmitted frames | 2,072,876 | 2,075,378 |

Governance accounted for about **45% of frame transmissions** in both runs. Each split and rejoin triggered inventory exchanges and the workload concentrated many approvals in a short period. Measuring bytes on real links would show whether batching these exchanges is worth the added complexity. The frame share alone cannot indicate how much bandwidth governance used.

Before expiry all members had every signed public event issued so far. The final 100 posts in each run were replies sent later to test recovery. Every encrypted relay copy collected by its recipient cleared from its host. No deposit went to the unapproved volunteer.

The altered charter and room descriptor checks change their visible fields before acceptance. The replay checks resubmit a known signed record. The observer and stale vote tests use the normal local action API. Active governance traffic uses the signed record exchange. Each peer counts the signed ballots it receives. A leader’s notice is provisional and carries no extra electoral weight.

## What the measurements cover

- Each run generates fresh Ed25519 identities and separate encryption keys. The groups use the production key and policy validation, post and governance signatures, encrypted private envelopes, mailbox quotas, receipts, encrypted mail archives and signed space files. The test looks for a private plaintext marker in serialized packets, the feed and mailbox archive files. The checks cover these examples only. The implementation still needs an independent security audit.
- The harness sends JSON frames over an in-process queue. The public routing planner uses stable and rotating rings with immediate dial results. Topology changes rebuild the links and exchange inventories. Mail can open temporary direct links. Each phase drains before a new split or time jump. It mirrors the live governance inventory exchange with GOV_HAVE, GOV_WANT, GOV_RECORD and GOV_SYNC. Frame totals count transmissions, including repeated inventory and recovery traffic.
- The relay restart reopens encrypted mail and room declarations from disk, restores the public events and deserializes the governance log and memory checkpoint. Other than mail and room declarations the harness keeps application state in memory. Each group uses disposable local storage and is discarded after the run.
- Four or fewer worker threads run groups in batches. This tests 3,000 participants across separate groups. It does not establish capacity for 3,000 simultaneous TCP connections, a single 3,000-member election or production network latency. The trial assumes a trusted roster of distinct people and does not establish proof of humanity. TCP handshakes, browser installation, server authorization, PWA storage, physical device loss, arbitrary packet loss and real user behaviour are outside this trial. The separate [propagation](README.md) and [memory](Memory.md) workloads isolate different failure modes.

## Reproduce

From the repository root with Node.js 22 or later, run the following commands. A four-group smoke test covers every starting government model.

```sh
npm ci --ignore-scripts
node bench/system.mjs 4 42
node bench/system.mjs 100 42 > system-42.json
node bench/system.mjs 100 17 > system-17.json
```

The first argument chooses the number of independent 30-person communities. The second selects the seeded role assignments, route permutations and attendance draws. Keys, nonces and signatures are generated afresh. The command exits with a failure if an assertion fails. Diagnostics go to standard error and the JSON report to standard output.
