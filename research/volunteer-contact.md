# What if the reader asks a volunteer directly?

**Simulation only.** A workshop keeps its minutes with willing volunteers. A member once received a decision, has since lost its text and knows three people who offered to help. The reader can try them in order, stopping after the first verified copy. Nobody has to say which posts they saved for themselves.

A person can also send a private message and wait for someone to offer a signed file. That human exchange is outside the simulation. These numbers describe a hypothetical direct request for a copy, with no mailboxes or automatic enrolment.

The [previous routing trial](volunteer-routes.md) found the record in **652 of 1,500** searches when half the relays used the old author hint. With agreement at every relay it found **1,461**. Asking volunteers directly found **1,487** when every online volunteer supported the exchange and could be reached. In **13** searches, nobody online had a willing copy. The direct trial skips the ordinary neighbour request and uses no intermediate relays. Its connection attempts and the earlier trial’s message counts measure different costs.

**The risk moves to the two ends.** When half of all online members lacked support as recipients, the result fell to **1,185**. Losing a quarter of possible reader-to-volunteer paths gave very different results depending on who lost them. Blocking the same quarter of readers at every volunteer cost **268 more recoveries** than drawing a different quarter at each volunteer. Three willing people cannot help a reader with no direct path to any of them.

## Results

Each row covers the same 1,500 searches. **Unavailable** means no willing holder had the record online. **Missed** means there was a willing online copy that the reader could not recover. Each **attempt** is one simulated connection to a single candidate. **Failed dials** count offline and blocked destinations. **No answer** counts connections that reached an incompatible endpoint, a full volunteer without this record or a holder withholding it. Only the simulation knows these causes.

| Scenario | Found | Unavailable | Missed | Attempts | Failed dials | No answer |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All online candidates reachable and compatible | 1,487 | 13 | 0 | 1,846 | 350 | 9 |
| Different quarter blocked per volunteer | 1,383 | 13 | 104 | 2,330 | 933 | 14 |
| Same quarter blocked at every volunteer | 1,115 | 13 | 372 | 2,519 | 1,398 | 6 |
| Half of online members lack support as recipients | 1,185 | 13 | 302 | 2,966 | 554 | 1,227 |
| First online holder withholds each record | 1,338 | 162 | 0 | 3,526 | 662 | 1,526 |
| Handoff, all readers have old assignments | 1,461 | 13 | 26 | 1,868 | 394 | 13 |
| Handoff, half the online population has old assignments | 1,475 | 13 | 12 | 1,857 | 371 | 11 |
| Handoff, all readers have current assignments | 1,487 | 13 | 0 | 1,846 | 350 | 9 |

The first candidate supplied 1,214 copies under ideal connectivity. A second attempt recovered 226 more and a third added 47. A sensible interface could offer another willing source after a failed attempt. A silent volunteer might have lost connectivity. Silence alone carries no penalty.

## Conditions and safeguards

- Start with a specific group record, prior receipt by the reader and permission to contact each candidate. Keep a private save outside the arrangement. Volunteering grants no authority. A shortlist reveals likely custodians to whoever has it.
- Show the person and record before contact. A direct connection can disclose the reader’s identity, address, timing and interest in that record to the recipient. Ask separately before widening a search to other group members. Retain the option of a [signed file](../docs/find-post.md) when a direct path fails.
- A successful handoff needs a new holder who can actually return the right copy. In the trial, 30 online volunteers per seed transferred 433 copies in total. The new holders accepted and verified the originals before the old holders released them. Even readers with outdated assignments knew who had withdrawn and skipped them. This assumes current consent information can travel separately. The trial supplies no mechanism for distributing it.

## Reproduce

Run `node research/volunteer-contact.mjs`. The [script](volunteer-contact.mjs) prints one line of JSON for each seed and a final aggregate. Add `offline` and `blocked` for failed dials, and `unsupported`, `empty` and `silent` for no answer. A skipped retiree never counts as a dial. Node 24.24.0 and 26.15.1 produced identical output.

1. Reuse the [relay trial’s sampling method](volunteer-routes.mjs) with seeds 17, 42 and 121. Sort 3,000 fresh signing identities and use their ranks to repeat placements. The same 500 signed records are used across seeds with a different reader per record within each seed. Each of 300 volunteers accepts up to eight records. The three offers per record fill 4,394 of 4,500 slots across all runs. Take 600 peers offline per seed, including the author and 60 volunteers.
2. Every reader can initiate the modeled exchange. The compatibility condition uses the same sample of 1,200 online peers as the earlier mixed trial, here affecting only their ability to answer directly. In the loss conditions each online volunteer is unreachable from exactly 125 of the 500 readers. In the refusal condition treat each record as a separate dispute. The first online holder keeps the copy but declines to supply it.
3. For successful connections to cooperative, compatible endpoints, use the [group core](../src/core.mjs) to serve a single-ID `WANT` and check each returned `EVENT` against the intended sender, room, author and ID. The reader verifies the original signature and group membership. Check the stored record against the original and then evict it before the next trial.

The 2.5 runtime ignores group `WANT` on a mail-only link. This exercise connects core handlers in memory, assumes authenticated sessions and suppresses ordinary inventory exchange. It measures no live sockets, TLS handshakes, capability negotiation, retries, congestion, time, disk persistence or device behaviour. Before adopting a direct exchange, test consent withdrawal, version negotiation and the ability to limit a session to one authorized item without exposing other history.
