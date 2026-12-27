# Can two volunteers connect friends who have no helper in common?

Ash and Mira have checked each other’s contact cards. Ash has a live connection to River. Mira has one to Jo. River and Jo already have a private connection. Nobody needs to send the other person their list of contacts.

**This is a laboratory experiment.** The test driver supplies the three existing links, names and decisions. It does not find a path for a user. The [browser trial](volunteers.md) still offers one helper at a time. Its single-helper offers cannot become links in this experiment.

## A fixed path

1. River chooses Ash and Jo locally and makes one request to Jo. The request contains a random, temporary label and the starting five-minute period. It contains no caller name. Jo must already have selected River and Mira locally.
2. Jo can decline. An affirmative decision must refer to the original request. River acknowledges it. Each helper now offers the path to their adjacent caller. Both helpers must stay available.
3. Each caller chooses whether to use this particular two-helper offer. The first caller can leave an encrypted hello waiting for the other. Both callers use the same period and a separate exchange origin derived from the offer label. They pin each other’s saved keys, compare the full connection code and approve before application data can sync.
4. Jo passes Mira’s requests to River and matching responses back to Mira. River matches the two encrypted requests by temporary slot. Only the endpoints use the existing [live exchange](../src/site-link.mjs) to open the contents.
5. Either helper can withdraw. Closing any one link ends the path when detected. Nobody tries another contact automatically. The remaining healthy private links can continue to carry their own conversations.

The participants need a prior way to agree on who should help. The experiment adds no directory or presence queries. A person without a starting connection still needs an invitation or some other way in. Volunteers learn their adjacent peers, packet sizes and timing. They can coordinate, record or drop traffic. Even one volunteer could infer which friends are communicating. No anonymity or availability guarantee follows from this design.

## Implementation boundaries

The [two-helper adapter](paired-helpers.mjs) accepts immutable handles supplied by a trusted local client after private channel approval. It has one role, one local contact and at most one other volunteer. A trusted adapter must never manufacture those handles from a message or let a channel resume under a different identity. This trial uses a single decision per handle. The private connection survives withdrawal, but another trial requires fresh handles.

A request on the middle link uses TWOASK, TWOYES and TWOLIVE in order. The outer offers are TWOFFER. TWO1 carries one fragment of an existing [volunteer frame](volunteer-frames.mjs). TWOSTOP ends a route. These frames are confined to the lab. No destination, group synchronization, offline storage, further forwarding request or service address is accepted inside the data stream.

Callers choose their direction by comparing their own IDs. Those IDs can have a different order from the two neighbours River sees. Each helper fixes the incoming direction on the first valid row. River requires the opposite direction on the other channel and translates only the local bookkeeping bit for the [existing matching gate](volunteer.mjs). The original slot and encrypted data stay intact. No helper has to invent an identity for the far caller.

Each volunteer enforces a five-minute local deadline, at most 512 requests, four pending requests and a 4 MiB budget. River charges both directions conservatively per row. Jo counts the serialized request and reply bodies separately. Transport and framing overhead are extra. The earlier deadline still applies after approval. Limits apply to this path only. Timers cannot force a suspended phone to notify its peers immediately.

## Reproduce

From a source checkout with Node 24, the locked dependencies, Chromium and Python Playwright installed, run the following. Set CHROMIUM to the browser executable if necessary.

~~~sh
node --test research/paired-check.mjs
python3 -Bu browser-tests/volunteer.py
~~~

The [adapter tests](paired-check.mjs) cover all 24 orderings of the four identities, refusals, wrong channels, side changes, expiry, a split packet, loss of each leg and both kinds of withdrawal. The last test runs 750 independent paths in batches of 30 with 3,000 simulated participants. It uses opaque sample rows and scripted failures.

The [browser check](../browser-tests/volunteer.py) first exercises one helper. It then runs four Chromium processes, three approved WebRTC links and the real endpoint exchange. Linux CI uses `--same-host` to allow private addresses routed by that machine through loopback. The driver supplies the endpoints with each other’s test cards and a sample room. It does not carry any conversation packets between the browsers. It looks for sample content in both helpers’ traces and checks that each original channel works after withdrawal. This is a regression check on one computer. Real carriers, consent with ordinary users, independent review, operating costs and physical device behaviour remain untested.
