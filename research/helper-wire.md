# Temporary routes between two contacts

This is the experimental browser extension on the [trial branch](https://github.com/kafka-esq/the-forum/tree/trial/peer-help). The [walkthrough](volunteers.md) covers what each person sees. The trial reuses the [direct connection](../src/direct.js), [meeting exchange](../src/meet.mjs) and [live encrypted exchange](../src/site-link.mjs). It has its own wire format. The design takes the idea of time and traffic limits from [libp2p Circuit Relay v2](https://github.com/libp2p/specs/blob/master/relay/circuit-v2.md).

## Consent and addressing

1. The first authenticated personal READY after code comparison can include numeric help equal to 1. Only two approved, compatible parents can serve as the legs of a new route. Accept this extension on existing private, ordered links only. The direct and optional site links can participate. Group links and routes formed through this extension cannot serve as another helper leg in this trial. Missing support leaves ordinary chat unchanged.
2. For a named pair, one local action chooses two different connected contacts and a mode. Bind both legs to their local handles. Frames provide no destination. Keep the pair and the random offer label in memory. A new offer needs a fresh label. Matching depends on the ordered parent link as well as the label.
3. Each recipient separately picks an existing saved contact and reviews the volunteer’s offer. The client never asks the volunteer for a list, the other contact’s name or a card. Recheck the saved keys during setup and approval. Protect offers from stale clicks by binding controls to the actual offer and local target.
4. The endpoints run the selected exchange with their own keys. Derive the normal exchange context for a named pair using the string formed from https://help- followed by the 32 lowercase hex digits of the offer label and .invalid as its origin, with no path or trailing slash. The room is empty. This string only separates sessions. Never resolve it or fetch it. Carry each exchange row through the chosen leg. A mismatch can time out or terminate the offer. Avoid revealing why.
5. Require the fresh comparison and both READYs before delivering personal chat and board history. Do not negotiate membership, group posts, further help or site END on this inner link. Pair cancellation uses the outer offer. Never select a different person, service or transport automatically.

## Named pairs across a time boundary

Advertise numeric `helpPeriod` equal to 1 alongside `help` in the first approved personal READY. Ignore later capability changes. A helper supporting this extension includes the same `period` in both HELPOFFER frames when both contacts advertise it. This works for meet and carry. `helpMatch` alone is insufficient. If either contact lacks support, omit the field on both legs. Recipients still accept the original offer. Older combinations can miss one another if the callers start on opposite sides of a five-minute boundary.

Use the integer floor of the helper’s Unix milliseconds divided by 300000 when making the offer. Reject a supplied period unless the helper advertised support and the value is a nonnegative safe integer within one period of the local clock. Check at receipt and again at use. Apply it only to the initial exchange and its transcript under the named offer’s origin. It cannot change the clock for signatures, ordinary sites, groups, expiry or traffic limits.

## One return for the same contacts

Add numeric `helpAgain` equal to 1 alongside `help` and `helpPeriod` in the original approved personal READY. The helper can choose one return only for two such live contacts and only for a named carry offer. Set `again` to 1 on its first timed HELPOFFER. This extension is separate from matching and two-volunteer offers.

- Each caller saves the original target locally. Only an explicit decision on an active conversation sends HELPAGAIN with the current lease. One request per leg counts. Never send it on a failure, cancellation or automatic retry. The first request starts a 20-second timer. A timeout ends the route without another offer.
- After both requests the volunteer retires the old traffic and sends each leg HELPNEXT. This uses the timed carry offer fields with a fresh lease, incremented sequence, current period and `previous` equal to the old lease. No caller address travels on either control. Apply it only to the requesting live leg and its previous lease. Keep the new offer restricted to the caller’s original saved contact. Compare a fresh binding and get both decisions before synchronizing. A second offer cannot request another return.
- The original five-minute deadline applies throughout. Deduct all accepted traffic and requests from the original 4 MiB and 512-request allowance before admitting a second turn. Reserve room under the local offer rate limits for both turns at acceptance. A second turn needs at least eight remaining exchanges and 3,900 accounted bytes for the opening and approval packets. This minimum cannot guarantee synchronization. No waiting slots, reply keys or buffered rows survive. HELPSTOP ends permission, including a stop in transit at the transition. No reason for stopping is sent. Both endpoints and the volunteer retain their own withdrawal controls.

See the [browser return exercise](../browser-tests/helper-return.py) and the [budget and expiry checks](helper-check.mjs).

## First mutually requesting pair

This optional extension adds numeric helpMatch equal to 1 alongside help in the first approved personal READY. Never upgrade a running link from a later announcement. A helper can offer a single carried route to three through eight distinct, compatible contacts. Confirm locally before sending. The offer carries no list. Its sequence uses the same per-link counter as a named offer.

1. Send HELPWINDOW with a fresh shared lease and the volunteer’s current five-minute period, the integer floor of Unix milliseconds divided by 300000. Accept only the local period or an immediately adjacent period at receipt and when starting the exchange. Use the supplied period for the initial hello exchange, including the transcript. This lets callers agree across a period boundary. Always enforce expiry with local elapsed and wall clocks.
2. Use the origin string https://match- followed by the lease and .invalid, also without a path, network request or room. A caller chooses one saved contact locally. Prepare the existing live link hello using that context. Send only its slot in HELPSEEK. Hold back the side and encrypted data. Each approved leg can ask once. The caller and volunteer independently limit the wait to 20 seconds.
3. The first two distinct live legs with the same slot win. Send HELPSTOP to unused legs and HELPMATCH to each winner. Before a match a withdrawal, timeout or disconnect removes just its own leg. End the offer if fewer than two remain. Once matched, never replace a winner or restart the clock.
4. Resume the existing exchange using HELP1 only after matching. The first request from each winner must use the agreed slot and contain 72 bytes of encrypted hello data (96 base64url characters). Check the ordinary opposite sides and the saved identities as for a named pair. A match alone proves neither identity nor approval.

The helper observes individual requests and the winning pair. A shared label can reveal a common offer to colluding recipients. A participant can ask about a contact and learn whether they reciprocate. No destination name, contact list or general presence query is required. One winning pair can use up the offer. The volunteer may stop or decline to offer again.

## Finding the same offer

This optional local display rule needs no new fields or exchanges. It adapts [rendezvous hashing](https://github.com/dgryski/go-rendezvous/blob/master/rdv.go) to a conversation and the offers its participants have already received. Do not send either the ordered list or the contact being considered to a helper. A helper sees an actual request only after a caller chooses to connect.

Use compact JSON arrays encoded in UTF-8. Read the first four bytes of SHA-512 as an unsigned big-endian integer. IDs are canonical base64url strings. The lease is the existing lowercase hex string. Mode is `meet` or `carry`. The last value is a boolean, true for HELPWINDOW only.

- For the offer number, use `["forum.offer.v1",helperID,lease,mode,matching]`. Take the remainder modulo one million. Pad to six decimal digits and display in two groups of three. The volunteer and each recipient use the same inputs.
- For the order, sort the two callers’ IDs by ASCII value. Score each offer with `["forum.choice.v1",lowerID,higherID,helperID,lease,mode,matching]`. Sort descending by score and then ascending by helper ID. One live offer per helper is permitted. Never use display names, local arrival order or per-link sequence numbers as inputs.

The common rows retain their relative order even if one person has extra offers. A helper controls the lease and can influence the order and number. Neither is evidence of trust, identity, reachability or consent. Different volunteers can have the same number. Bind controls to the original live offer, link and local target. Never select a row by its number, index or name. Keep the open list still, disable expired choices and require a new decision after withdrawal. Preserve the full connection comparison and both approvals.

See [ordering and collision checks](discovery-check.mjs) and [the simulated comparison](discovery-load.mjs).

## Two volunteers with a direct connection to each other

The [two-helper browser controls](../src/help-together.js) use two optional capabilities. Each requires numeric `help` equal to 1 on the first authenticated personal READY. Identify the transport locally. Ignore a flag for the wrong transport and ignore later changes. Both sides must approve the original connection before handling TWO messages. A group link or a connection via a helper is ineligible.

| Personal connection | Additional numeric flag on READY | Permitted role |
| --- | --- | --- |
| Direct | `helpTeam` equal to 1 | Contact or volunteer partner |
| Via the current site to a verified contact | `helpTeamSite` equal to 1 | Contact in a mutual search |

Only a direct link between volunteers can open or receive a TWOFIND request. A site contact can receive TWOWINDOW, choose an offer and use the selected connection. The fixed-pair experiment requires direct links throughout. A missing capability leaves the original personal chat intact. The extension changes no site request, origin rule, forwarding budget or group permission. Handle TWO-prefixed messages separately from both ordinary posts and the single-volunteer codec.

- Use one offer per approved link. The first volunteer chooses one partner and one to four local contacts. Only the partner receives TWOFIND with a fresh lease and starting five-minute period. The local pending request expires after one minute and can be declined. Approval must refer to that request and a local selection of one to four contacts. Both sides keep their lists private.
- Follow the [matching exchange](paired-helpers.md#finding-a-pair-without-exchanging-the-lists) and [path selection](path-choice.md). Either volunteer can end the route. Losing an unused candidate after a match has no effect on the selected pair.
- The confirmed inner link uses READY with exactly `type` and `binding`. After both approvals, allow HAVE, WANT, NEXT and EVENT only for the saved pair’s chat and board. The room on a signed event must agree with the frame and be verified by the receiving client. Never forward group controls, introductions or a request to choose another route.

The following table describes the single-volunteer extension.

## Ordered JSON frames

Every row below has a type and a lease. The lease is the offer label, 16 random bytes encoded as 32 lowercase hex digits. Numbers are JSON safe integers. Each occurrence of a counter starts at one. Unknown HELP-prefixed frames stay separate from the chat engine. Match the exact fields for this extension.

| Type | Additional fields | Purpose |
| --- | --- | --- |
| HELPOFFER | mode, sequence, optional period | Volunteer to each recipient. Mode is meet or carry. Sequence increases independently on each ordered leg to suppress replay. |
| HELPWINDOW | mode, sequence, period | Volunteer to selected contacts. Mode must be carry. |
| HELPSEEK | slot | Caller to volunteer. Existing hello slot, 32 bytes in canonical unpadded base64url. |
| HELPMATCH | None | Volunteer to each winner. Permit the first encrypted exchange. |
| HELP1 | n, i, last, data | A fragment of packet n. Start each direction and lease with n equal to one. Increment n on every packet. Index i and final index last are zero or one. Data contains a nonempty ASCII substring. |
| HELPCANCEL | key | Cancel a pending exchange row by its local request number. It does not grant another request. |
| HELPSTOP | None | End the matching offer only. Do not include a reason. |

Each request packet is a compact JSON object containing key and row. Keys increase by one for each request on that leg. Row contains slot, side and data in the existing exchange format. The side is 0 for the lexicographically smaller endpoint public ID and 1 for the larger. Compare the original base64url strings case-sensitively. The volunteer checks the side against the authenticated leg. Match only opposite sides on the same slot. The response packet contains key and value. Value is the matching encrypted data string or null on an unmatched wait. No contact card or destination ID is serialized into a packet.

The [fragment codec](volunteer-frames.mjs) accepts up to 87,600 characters per compact packet in one or two consecutive fragments of at most 44,000 characters each. A nonfinal fragment has exactly 44,000 characters. Terminate the offer on a missing second fragment after five seconds, invalid ordering or invalid payload. The parent frame ceiling is 49,152 bytes. Keep processing the parent link while a match is pending. A stopped offer cannot satisfy a later one.

## Independent client check

From the source checkout, install the locked Node dependencies and the Python dependencies in the [terminal guide](../interop/live.md). Run `node research/match-client.mjs` for a mutual request and `node research/match-client.mjs --named` for a named pair with Python 3 on the path. The [JavaScript driver](match-client.mjs) and [Python endpoint](../browser-tests/match-peer.py) use disposable public key pairs, simulated trusted parents and the real encrypted exchange. Neither program loads a saved profile. Python passes the validated offer period to `Exchange.start`. The time input is restricted to personal offers with the exact named or mutual request origin. Ordinary site exchanges continue to use local time.

An ordered channel can batch READY and the first message together when the sender has already received approval. Process every item in order. A receiver must still check the binding and its own consent before accepting the first message. The check uses artificial application frames, not real signed posts, and covers one request at a time on the Python side. It is a wire example for developers. The [terminal client](../interop/live.py) has no user controls for this extension.

## Interruptions on a continuing link

An interruption ends the affected offer or attempt. A pause differs from losing the original connection permanently. When the same authenticated direct link is paused, the browser can retain up to ten distinct HELPSTOP or TWOSTOP controls for that exact handle. Each holds only its type and original lease. The browser also declines new offers arriving on the paused leg. Drop those controls on abort. On recovery send the pending withdrawals before the next inventory. Never copy them to another connection or retry a search, consent decision or payload this way.

An interruption of a retired candidate has no effect on the selected pair. A volunteer who is still able to send an ordinary withdrawal does so even if losing reachability elsewhere. An actual closed leg cannot be notified. The far side can temporarily see stale choices until recovery or expiry.

Recheck both wall time and elapsed time at wake and on use. An active comparison, invitation, five-second fragment, 20-second search or return request and 26-second caller exchange must respect their own existing deadlines even when timer callbacks were suspended. The [browser exercise](../browser-tests/helper-wake.py) covers a one-sided pause and simulated wake.

## Limits and failure

| Per offer | Introduce only (meet) | Carry messages (carry) |
| --- | --- | --- |
| Lifetime from the volunteer’s decision | 60 seconds | 300 seconds |
| Requests across both endpoints | 6, with at most 3 per endpoint | 512 |
| Unmatched rows at once | 1 | 4 |
| Serialized row budget, counting every request twice to allow for replies | 180,000 bytes | 4 MiB |
| After success | Drop the offer after sending both final replies. Allow direct confirmation to finish independently. | A live route lasts only until a stop, disconnect, failure or limit. |

Each unmatched row waits up to 20 seconds. A slow start, a clock difference or an exhausted introduction budget can require a new offer. Incoming and outgoing offers are limited to three per five seconds and six per minute per approved link. Keep stop and reply processing available. A pause invalidates the temporary route without resetting offer sequence checks on a surviving parent. Browser suspension can delay notifications. Recheck expiry on use.

These are application limits. They exclude transport framing, retransmissions and traffic already on the original chats. There is no device-wide cap across different windows. A volunteer may still observe which two contacts are active together. Encryption cannot compel forwarding, honest deletion or accurate availability claims. An introduction limits the bytes the volunteer agrees to carry. The volunteer cannot inspect their encrypted purpose. No offline store, public route directory or general proxy is defined here.

See the [ordered link adapter](helper-links.mjs), [matching rule](volunteer.mjs), [browser controls](../src/peer-help.js), [failure checks](helper-check.mjs) and [mutual request checks](match-check.mjs).
