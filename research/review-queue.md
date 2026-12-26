# Can a reviewer hear the next person?

A reviewer reconnects. A member needs help. Someone else is appealing a restriction. Thousands of reports arrived first.

The [deputy experiment](../bench/Deputies.md) asks who can act. This separate experiment asks who gets heard. Both are research. The client has no report inbox, appeal queue or deputy authority.

## How long before someone reads the statement?

Run `node research/review-queue.mjs` from a checkout. One reviewer reads one statement per turn. We put the member’s report and the other person’s appeal last, in that order. Each backlog contains 3,000 distinct statements unless indicated. The scheduler has no knowledge of who needs help most. A number is the position of the member's statement in the order of review.

| Backlog before the member asks for help | Arrival order | By post | By who opened the case | Alternate post and reporter |
| --- | ---: | ---: | ---: | ---: |
| 3,000 accounts report one unrelated post | 3,001 | 3 | 3 | 4 |
| One account sends 3,000 statements about the same post as the member | 3,001 | 3 | 3 | 3 |
| One account reports 3,000 other posts | 3,001 | 3,002 | 3 | 3 |
| 30 accounts report 3,000 other posts | 3,001 | 3,002 | 32 | 33 |
| 3,000 accounts report 3,000 other posts | 3,001 | 3,002 | 3,002 | 3,002 |
| 3,000 accounts report the same post as the member | 3,001 | 3,002 | 3,002 | 3,002 |
| One account reports 3,000 posts. The member adds context to the first | 3,001 | 3,002 | 3,002 | 3 |

**There is a cost to being a witness.** A rule that rotates cases by their first reporter lets someone open many cases and bury a later witness inside one. Alternating between posts and reporters reduces that risk. It can still leave someone last if many different accounts speak first. Opening a case must never mark every statement as heard.

## What the queues do

- Arrival order takes statements as they come. All policies ignore identical retries, preserve distinct statements and separate groups and spaces.
- Each other policy reserves the first turn in four for appeals and lends unused turns to the other queue. Appeals take turns by contested decision. In every row above, the sole appeal moves from turn 3,002 to turn one. With 3,000 earlier eligible appeals the newest appeal is still 3,002nd. With 3,000 reports and 3,000 appeals ahead of it, it is 6,002nd.
- The post policy takes turns by post and within each post by reporter. The opener policy orders the posts by taking turns among accounts that opened cases before rotating through the posts. The last policy alternately selects the next unread statement from the post order and an order that takes turns by reporter across all posts.
- On each run the [model](review-queue.mjs) checks that every distinct statement survives once even when the entire batch arrives again in reverse. Another 200 variations check the first turn of a new reporter after different arrival orders and concentrations of reports.

[RFC 8290 §6.1](https://www.rfc-editor.org/rfc/rfc8290.html#section-6.1) describes the related problem of dividing network service between flows or customers. Here a case and a person compete for attention in different ways. No moderation rule follows from a packet scheduler.

These are deliberately difficult examples. We assume a finite, already delivered batch, equal reading costs, a single authorized reviewer with no conflict and previously validated statements. A key may represent only one of several identities controlled by one person. There is no limit on the memory used by this experiment. The one-in-four allocation is an experimental choice. A case count conveys no truth, penalty or voting power.

Before building a live inbox, test bounded storage, continued arrivals, restarting mid-round, appeal deadlines, consent to a replacement reviewer and [access to the underlying decision](custody.md). Keep unread statements distinct from an unseen case, and delivery distinct from review.
