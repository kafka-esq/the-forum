# Temporary routes between two contacts

This is the experimental browser extension on the [trial branch](https://github.com/kafka-esq/the-forum/tree/trial/peer-help). The [walkthrough](volunteers.md) covers what each person sees. The trial reuses the [direct connection](../src/direct.js), [meeting exchange](../src/meet.mjs) and [live encrypted exchange](../src/site-link.mjs). It has its own wire format. The design takes the idea of time and traffic limits from [libp2p Circuit Relay v2](https://github.com/libp2p/specs/blob/master/relay/circuit-v2.md).

## Consent and addressing

1. The first authenticated personal READY after code comparison can include numeric help equal to 1. Only two approved, compatible parents can serve as the legs of a new route. Accept this extension on existing private, ordered links only. The direct and optional site links can participate. Group links and routes formed through this extension cannot serve as another helper leg in this trial. Missing support leaves ordinary chat unchanged.
2. One local action chooses two different connected contacts and a mode. Bind both legs to their local handles. Frames provide no destination. Keep the pair and the random offer label in memory. A new offer needs a fresh label. Matching depends on the ordered parent link as well as the label.
3. Each recipient separately picks an existing saved contact and reviews the volunteer’s offer. The client never asks the volunteer for a list, the other contact’s name or a card. Recheck the saved keys during setup and approval. Protect offers from stale clicks by binding controls to the actual offer and local target.
4. The endpoints run the selected exchange with their own keys. Derive the normal exchange context using the string formed from https://help- followed by the 32 lowercase hex digits of the offer label and .invalid as its origin, with no path or trailing slash. The room is empty. This string only separates sessions. Never resolve it or fetch it. Carry each exchange row through the chosen leg. A mismatch can time out or terminate the offer. Avoid revealing why.
5. Require the fresh comparison and both READYs before delivering personal chat and board history. Do not negotiate membership, group posts, further help or site END on this inner link. Pair cancellation uses the outer offer. Never select a different person, service or transport automatically.

## Ordered JSON frames

Every row below has a type and a lease. The lease is the offer label, 16 random bytes encoded as 32 lowercase hex digits. Numbers are JSON safe integers. Each occurrence of a counter starts at one. Unknown HELP-prefixed frames stay separate from the chat engine. Match the exact fields for this extension.

| Type | Additional fields | Purpose |
| --- | --- | --- |
| HELPOFFER | mode, sequence | Volunteer to each recipient. Mode is meet or carry. Sequence increases independently on each ordered leg to suppress replay. |
| HELP1 | n, i, last, data | A fragment of packet n. Start each direction and lease with n equal to one. Increment n on every packet. Index i and final index last are zero or one. Data contains a nonempty ASCII substring. |
| HELPCANCEL | key | Cancel a pending exchange row by its local request number. It does not grant another request. |
| HELPSTOP | None | End the matching offer only. Do not include a reason. |

Each request packet is a compact JSON object containing key and row. Keys increase by one for each request on that leg. Row contains slot, side and data in the existing exchange format. The side is 0 for the lexicographically smaller endpoint public ID and 1 for the larger. Compare the original base64url strings case-sensitively. The volunteer checks the side against the authenticated leg. Match only opposite sides on the same slot. The response packet contains key and value. Value is the matching encrypted data string or null on an unmatched wait. No contact card or destination ID is serialized into a packet.

The [fragment codec](volunteer-frames.mjs) accepts up to 87,600 characters per compact packet in one or two consecutive fragments of at most 44,000 characters each. A nonfinal fragment has exactly 44,000 characters. Terminate the offer on a missing second fragment after five seconds, invalid ordering or invalid payload. The parent frame ceiling is 49,152 bytes. Keep processing the parent link while a match is pending. A stopped offer cannot satisfy a later one.

## Limits and failure

| Per offer | Introduce only (meet) | Carry messages (carry) |
| --- | --- | --- |
| Lifetime from the volunteer’s decision | 60 seconds | 300 seconds |
| Requests across both endpoints | 6, with at most 3 per endpoint | 512 |
| Unmatched rows at once | 1 | 4 |
| Serialized row budget, counting every request twice to allow for replies | 180,000 bytes | 4 MiB |
| After success | Drop the offer after sending both final replies. Allow direct confirmation to finish independently. | A live route lasts only until a stop, disconnect, failure or limit. |

Each unmatched row waits up to 20 seconds. A slow start, a clock difference or an exhausted introduction budget can require a new offer. Incoming offers are limited to three per five seconds and six per minute per approved link. Keep stop and reply processing available. A pause invalidates the temporary route without resetting offer sequence checks on a surviving parent. Browser suspension can delay notifications. Recheck expiry on use.

These are application limits. They exclude transport framing, retransmissions and traffic already on the original chats. There is no device-wide cap across different windows. A volunteer may still observe which two contacts are active together. Encryption cannot compel forwarding, honest deletion or accurate availability claims. An introduction limits the bytes the volunteer agrees to carry. The volunteer cannot inspect their encrypted purpose. No offline store, public route directory or general proxy is defined here.

See the [ordered link adapter](helper-links.mjs), [matching rule](volunteer.mjs), [browser controls](../src/peer-help.js) and [failure checks](helper-check.mjs).
