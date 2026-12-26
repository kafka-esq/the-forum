# Request a missing copy

When you choose **Request copy**, your peer first asks its neighbours for the missing posts. If a neighbour has one, that signed copy can come straight back. For a post still missing after a short wait, your peer can ask one neighbour to look farther away.

The most useful clue is often the author. They normally keep their own post, and a reader may remember who wrote it long after discarding the text. Each person along the way can use that clue independently. No participant publishes a directory of who saves what.

**This works best when the author is reachable.** Across two 3,000-peer simulations, the author was the only remaining holder in 1,000 attempts on a healthy network. Asking immediate neighbours alone recovered the post twice. Adding a single search path recovered it all 1,000 times. With the author away and one unrelated holder left online, just 6 of 1,000 searches succeeded. Save material you cannot afford to lose.

## The exchange

1. Keep the ordinary `WANT` requests for all missing IDs. Only an explicit recall starts a wider lookup. Opening a thread, loading the feed, saving, receiving replies and automatic repair do not trigger one. A device with no neighbours, or one already adjacent to every member, skips the wider lookup.
2. Give immediate neighbours at least 750 ms to respond. The next maintenance tick skips copies that have already arrived. Each remaining lookup chooses one live room neighbour and sends a `RECALL` frame. It opens no new connections.
3. A holder answers with the original signed post in a `RECALL_REPLY`. Otherwise the relay can ask one other neighbour, reducing the remaining hop count. Every node checks its local store before forwarding. A relay that has retained the author's ID predicts the shortest path using the [two scheduled rings](../PROTOCOL.md#selective-routing). A relay lacking that clue selects one continuation using the random lookup token. A loop or broken path can end the request.
4. A reply retraces the same path. Each hop checks the token, expected downstream neighbour, event ID, bounded event fields and any retained author and room information. The relay forwards at most one answer. It never puts the returned body in its room history as part of this operation.
5. The reader passes the answer through the same signed `EVENT` verifier as ordinary deliveries. A valid copy can then enter local memory and ordinary inventory sync. A later direct response still works if the wider search fails.

### Frames and limits

Each object below travels inside a [TLS-protected neighbour link](transport.md). The placeholders describe types and fields.

```json
{"type":"RECALL","token":"<16 random bytes, base64url>","id":"<post ID>","left":19}
{"type":"RECALL_REPLY","token":"<same token>","event":"<original seven-field event object>"}
```

The actual `event` is a JSON object in the [public post format](../PROTOCOL.md#public-room-posts). A query contains no post text, author, requester, path, room name or signing key. Each relay sees its adjacent peers and the post ID. A member with prior knowledge can infer which post was sought. The same token links hops, and relays handling an answer can read the public post. This is a group feature and never searches private mail.

- One lookup has at most 20 outward hops and 20 returning hops. The sender starts with a budget no greater than the roster size minus one. The `left` integer is the budget after that transmission. A receiver may answer at zero but cannot forward the request.
- There are four local lookup slots, up to 16 incoming requests from any one neighbour and 128 pending or recent records per peer. Direct requests remain available for every missing post in a large thread.
- Each device forgets a route after 30 seconds by its local clock or immediately when the peer switches offline. Repeated tokens are ignored while remembered. The wider lookup state lives only in memory. The normal local post index, receipt source and any recovered post follow the existing retention rules.
- The route predictor uses the same roster and epoch as the ordinary routing planner. It searches the predicted graph backwards from the author for at most 4,096 vertices, then falls back to stable ring distance. It can only choose an actual connected neighbour. Outages, differing clocks and incomplete histories make predictions imperfect.
- These limits apply to conforming implementations. A dishonest neighbour can drop an answer or originate new queries. The local caps bound accepted work but cannot ensure availability or anonymity.

## Measurements

Each row combines 500 independent attempts from [seed 42](../bench/results/recall-42.json) and 500 from [seed 17](../bench/results/recall-17.json). Both success columns count recoveries per 1,000 attempts using identical placements within a row. The last column counts mean **additional** query and reply frames per attempt, including failures and direct hits that needed no extra frames.

| Network | Online copies | Direct only | With fallback | Extra frames |
| --- | ---: | ---: | ---: | ---: |
| All online | 1 | 2 | 1000 | 13.17 |
| All online | 30 | 46 | 1000 | 12.30 |
| All online | 300 | 326 | 1000 | 7.33 |
| 20% offline | 1 | 0 | 917 | 17.04 |
| 20% offline | 30 | 43 | 939 | 15.56 |
| 20% offline | 300 | 413 | 992 | 6.98 |
| 20% offline, partial index | 1 | 0 | 281 | 20.23 |
| 20% offline, partial index | 30 | 42 | 459 | 19.24 |
| 20% offline, partial index | 300 | 422 | 967 | 8.13 |
| 20% offline, author away | 0 | 0 | 0 | 19.32 |
| 20% offline, author away | 1 | 0 | 6 | 19.34 |
| 20% offline, author away | 30 | 49 | 261 | 18.74 |
| 20% offline, author away | 300 | 399 | 939 | 9.23 |

Each run uses 3,000 newly generated signing identities, one signed post and one author. Each attempt samples a reader who lacks the post and places the specified number of copies among online members. The author always has a copy when online. The partial-index case gives half the online devices the author clue. The reader always has the clue. All other rows give every relay the clue. In the final four rows the author is among the 600 offline devices.

The benchmark exercises the real routing schedule, lookup handlers, direct request generator and signed event verifier. It simulates links after routes have settled, skipping offline members on both rings. No link changes mid-request. It models each attempt independently, with fresh lookup state and no accumulation of new copies. It measures neither concurrent demand on one author nor network bandwidth. Frame counts exclude TLS, routine inventory gossip after recovery and control traffic. An answer carrying a post can be much larger than a query.

To reproduce from the repository root, run the following commands.

```sh
node --test test/recall.test.mjs
node bench/recall.mjs 3000 42 500
node bench/recall.mjs 3000 17 500
```
