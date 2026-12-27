# Can two volunteers connect friends who have no helper in common?

Ash and Mira have checked each other’s contact cards. Ash has a live connection to River. Mira has one to Jo. River and Jo already have a private connection. Nobody needs to send the other person their list of contacts.

**Experimental branch only.** In the [browser trial](volunteers.md#when-there-is-no-common-helper), two volunteers let friends find one another across small lists of eligible contacts. The volunteers connect directly to one another. In a mutual search each friend can connect to their own volunteer directly or via an approved personal site connection. A volunteer can also [use two browser tabs](volunteers.md#help-from-two-browser-tabs). Each friend can [try up to three offers](path-choice.md). The separate fixed-pair experiment below still uses decisions supplied by the test driver.

## Finding a pair without exchanging the lists

River offers to help Ash. Jo offers to help Mira and Kiran. Each volunteer can select up to four connected people. Jo and River agree to help one pair for up to five minutes. Nobody has to give the other volunteer a roster.

1. Kiran chooses Ash from a saved card. Jo passes the temporary request value to River. Ash gets no alert.
2. Ash chooses Mira. River now has two different requests. Both callers keep their opening messages on their devices.
3. Mira chooses Ash. River sees one matching value on opposite sides of the connection. Jo confirms that Mira is still waiting. River commits to this pair. The volunteers release the other offers without naming the winners.
4. Ash and Mira now exchange encrypted packets. They still have to compare the fresh code and both approve before any posts can sync. Kiran learns only that the offer ended.

Each person chooses a particular offer and saved contact. There is no background search, no check of every contact and no switching to a different volunteer on failure. The volunteers know their own eligible contacts and see who requests help locally. River also learns the number and timing of requests Jo passes along. The temporary values can be compared within one offer. Volunteers could cooperate or infer relationships. The search does not prove anyone’s identity or availability.

## How the search ends

The [search controller](pair-window.mjs) takes one request per selected connection. The existing [caller exchange](../src/site-link.mjs) derives the first slot using the saved contact, the shared period and the origin `https://two-match-<lease>.invalid`. This is a session label only. The caller sends just the slot and offer label with the request type. It holds the first encrypted packet locally for up to 20 seconds including confirmation. Each volunteer independently limits the time a request can be used to 20 seconds from receipt, even if a withdrawal notice is delayed. Only opposite sides can match.

- An unused caller can leave without cancelling another pair. A spent slot stays spent. Losing either volunteer ends the offer.
- River reserves the first matching request. Jo confirms the same slot against a live caller. River then commits. Losing a selected caller during this exchange ends the offer. A late reply cannot choose a replacement.
- Keep the original channels, lease, period and deadlines. Both helpers check that the first packet from each caller uses the selected slot and is a 72-byte opening packet. Existing forwarding limits apply.
- Separate search frames use TWOFIND, TWOYES and TWOLIVE between volunteers, TWOWINDOW for local offers, TWOSEEK for requests and TWODROP for withdrawn requests on the middle link. TWOPICK, TWOPICKED and TWOCOMMIT carry the selected slot. TWOMATCH releases the caller’s first packet. TWOSTOP ends an offer without a reason.

## When the two callers see different volunteers

The [caller controller](path-choice.md) tries up to three explicitly reviewed offers together. It checks that both people settle on the same encrypted connection before approval, even if the replies arrive in different orders. It requires the volunteers to have agreed to work together.

## A fixed path

1. River chooses Ash and Jo locally and makes one request to Jo. The request contains a random, temporary label and the starting five-minute period. It contains no caller name. Jo must already have selected River and Mira locally.
2. Jo can decline. An affirmative decision must refer to the original request. River acknowledges it. Each helper now offers the path to their adjacent caller. Both helpers must stay available.
3. Each caller chooses whether to use this particular two-helper offer. The first caller can leave an encrypted hello waiting for the other. Both callers use the same period and a separate exchange origin derived from the offer label. They pin each other’s saved keys, compare the full connection code and approve before application data can sync.
4. Jo passes Mira’s requests to River and matching responses back to Mira. River matches the two encrypted requests by temporary slot. Only the endpoints use the existing [live exchange](../src/site-link.mjs) to open the contents.
5. Either helper can withdraw. Closing any one link ends the path when detected. Nobody tries another contact automatically. The remaining healthy private links can continue to carry their own conversations.

The fixed pair still needs three direct connections and a prior way to agree on who should help. The experiment adds no directory or presence queries. A person without a starting connection still needs an invitation or some other way in. Volunteers learn their adjacent peers, packet sizes and timing. They can coordinate, record or drop traffic. Even one volunteer could infer which friends are communicating. No anonymity or availability guarantee follows from this design.

## Implementation boundaries

The [two-helper adapter](paired-helpers.mjs) accepts immutable handles supplied by a trusted local client after private channel approval. Each volunteer has one role and one other volunteer. Only one local contact on each side can enter the final route. A trusted adapter must never manufacture those handles from a message or let a channel resume under a different identity. This trial uses a single decision per handle. The private connection survives withdrawal, but another trial requires fresh handles.

For a fixed pair the middle link uses TWOASK, TWOYES and TWOLIVE in order. The outer offers are TWOFFER. TWO1 carries one fragment of an existing [volunteer frame](volunteer-frames.mjs). TWOSTOP ends a route. Only the scripted fixed-pair experiment uses TWOASK and TWOFFER. The interactive trial starts with TWOFIND and TWOWINDOW. No destination, group synchronization, offline storage, further forwarding request or service address is accepted inside the data stream.

Callers choose their direction by comparing their own IDs. Those IDs can have a different order from the two neighbours River sees. Each helper fixes the incoming direction on the first valid row. River requires the opposite direction on the other channel and translates only the local bookkeeping bit for the [existing matching gate](volunteer.mjs). The original slot and encrypted data stay intact. No helper has to invent an identity for the far caller.

Each volunteer enforces a five-minute local deadline, at most 512 requests, four pending requests and a 4 MiB budget. River charges both directions conservatively per row. Jo counts the serialized request and reply bodies separately. Transport and framing overhead are extra. The earlier deadline still applies after approval. Limits apply to this path only. Timers cannot force a suspended phone to notify its peers immediately.

## Reproduce

From a source checkout with Node 24, the locked dependencies, Chromium and Python Playwright installed, run the following. Set CHROMIUM to the browser executable if necessary.

~~~sh
node --test research/paired-check.mjs research/window-check.mjs
python3 -Bu browser-tests/volunteer.py
~~~

The [adapter tests](paired-check.mjs) cover all 24 orderings of the four identities, refusals, wrong channels, side changes, expiry, a split packet, loss of each leg and both kinds of withdrawal. The last test runs 750 independent paths in batches of 30 with 3,000 simulated participants. It uses opaque sample rows and scripted failures.

The [two-site check](../browser-tests/team-sites.py) uses two independently served local sites, a volunteer in two tabs of one browser and two friends with direct calls disabled. It checks withdrawal, mutual approval, chat delivery and use of the three original conversations after the temporary route ends.

The [search tests](window-check.mjs) include simultaneous requests, duplicate and withdrawn slots, stale confirmation, cancellation during reservation and a changed opening packet. They also simulate 300 independent offers with two helpers and eight applicants each. One hundred runs include a matching pair, one hundred have no reciprocal request and one hundred lose the middle connection during confirmation. The simulation uses sample rows and 15 offers at a time. It varies the permitted contact types across direct, site and mixed sets using ordered in-memory queues. It does not measure site performance.

The [browser check](../browser-tests/volunteer.py) first exercises one helper. It then runs four Chromium processes, three approved WebRTC links and the real endpoint exchange. A separate five-process test starts Kiran’s request first, checks that only Ash and Mira reach comparison, and verifies that all four private connections remain usable afterward. Linux CI uses `--same-host` to allow private addresses routed by that machine through loopback. The driver supplies the endpoints with each other’s test cards and a sample room. It does not carry any conversation packets between the browsers. It looks for sample content in both helpers’ traces and checks that each original channel works after withdrawal. This is a regression check on one computer. Real carriers, consent with ordinary users, independent review, operating costs and physical device behaviour remain untested.
