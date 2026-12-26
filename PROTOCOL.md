# Common Room · Text protocol 0.5

A space belongs to a group of peers. Its creator chooses how the conversation works. Any member holding a post can help a neighbour recover it. The first client is an installable web app. Other clients can interoperate by implementing the documented wire formats. Ranking and storage are local choices.

A private message travels separately. Sam can leave an encrypted message for Alice with Bob. If Sam goes offline, Alice can still collect the message from Bob. Bob can verify who signed the envelope and where it should go. Only Alice’s device has the recipient key needed to open it.

## Devices and trust

Each participant uses a device with an Ed25519 signing key and a separate Curve25519 encryption key. A public card contains `id`, `box`, `proof`, `name`, `host` and `port`. The first two fields are the raw 32-byte signing and encryption public keys. The device signs the following array to produce `proof`.

```js
['common-room.box.v1', id, box]
```

Throughout this document, signed or hashed arrays use the UTF-8 bytes of JavaScript’s `JSON.stringify` with no added whitespace or newline. Signatures use Ed25519. Digests use SHA-256. Binary fields use unpadded base64url.

The proof binds the two keys. Verify the signing key with the person through a trusted channel before accepting a card. The display name and address are outside the proof. A valid signature alone says nothing about the humanity or uniqueness of a participant.

Every device pins the same fixed membership. The group ID is the digest of the following array, where `pairs` contains each member’s `[id, box]` sorted lexicographically by signing ID.

```js
['common-room.group.v2', pairs]
```

The TCP handshake uses the scope `common-room-v5/` followed by the group ID. Fresh challenges and signed proofs bind both parties to the session and direction using `relay/tcp/2`. The initiating peer can be on either side of the ID ordering. Simultaneous connection attempts prefer the call from the smaller signing ID. Peers exchange signed, sequenced frames over newline-delimited JSON. The link carries room posts and routing information in cleartext.

## Selective routing

Each peer starts with the same list of participants and addresses. Groups of up to five keep a direct link between every pair, initiated by the smaller ID. Larger groups use two circular orders.

1. **Stable ring.** Sort signing IDs lexicographically. The last wraps around to the first.
2. **Shortcut ring.** Shuffle the sorted list using the shared group scope and the two-minute epoch of the local clock. The exact permutation is defined in `src/routing.mjs`. Members with the same roster and epoch compute the same order independently. Clock differences can temporarily produce extra links.

Every peer calls its successor once per ring. Both directions carry room posts. With all peers online, a peer ordinarily maintains up to two outgoing and two incoming neighbours. Duplicate choices share a connection. This is a target. Overlapping repairs, temporary calls and incoming connections can produce higher counts.

Every 500 ms a peer checks its local connections. After a slow dial, it can try the next candidate in the ring while leaving the first call pending. It can try up to two backups per ring. Failed attempts back off from 1.5 to 30 seconds. A working detour stays open until the preferred replacement authenticates. No peer has a global view of who is online. The handshake times out after five seconds. Established connections send idle pings after 15 seconds and can take 45 seconds to detect a silent failure.

A signed `route` frame declares local interest in a link. Mode 2 requests a public neighbour, 1 requests temporary contact, and 0 releases the local claim. Room sync starts when either endpoint requests mode 2. When both release the link, the socket closes. A temporary contact by itself never adds a room neighbour.

A connected path suffices for forwarding while members are online. On reconnection the endpoints exchange inventories to repair missing history. An isolated post survives only if at least one copy survives and later reaches a path. The predictable rings give no protection against coordinated malicious neighbours. The project still assumes a trusted roster.

## Spaces

Any member can create a space for the roster. A **chat** follows a timeline. A **board** groups replies under topics and brings active topics to the top. Everyone uses the format chosen at creation. The two built-in spaces are `runs` for chat and `gear` for a board.

A new space has a signed declaration. Its `id` is the digest of the same bytes its creator signs. The creator trims the name and normalizes it to NFC. Names have 1 to 40 Unicode code points. The allowed formats are `chat` and `board`.

```js
['common-room.space.v1', sortedSigningIds, creator, name, format]
```

A `ROOM` frame carries a `descriptor` with `id`, `name`, `format`, `creator` and `signature`. A peer verifies it against its own roster, saves it in `spaces.json` and announces it to other peers. Peers send declarations before room inventories on connection. A change to the signed format produces a different space ID. The creator can disconnect after sharing the declaration.

## Community governance

A community is a signed charter within one pinned group. Its ID doubles as a home room ID. All group members can read and post. The charter’s electorate governs that community only. Built-in and standalone spaces continue to work independently. Use the v0.5 handshake scope throughout a group.

Records have a signed author, an action and fields in the order below. Serialize the ordered `fields` object using the same JSON conventions as posts. Lists of keys must be sorted lexicographically with no duplicates. The scope is the base64url SHA-256 digest of the UTF-8 JSON array `["common-room.voters.v1", sortedSigningIds]`. Hash and sign the following bytes separately to obtain the record ID and the Ed25519 signature.

```js
['common-room.governance.v1', scope, fields]
```

| Action | Ordered keys of fields |
| --- | --- |
| create | action, author, name, format, model, voters, leaders |
| apply | action, author, community |
| propose | action, author, community, base, type, optional attempt, value, leaders only for a model change |
| vote | action, author, proposal, yes |

Each record includes these fields plus `id` and `signature`. The reference client reconstructs the fields before verification. Names use the space naming convention. Notices are at most 240 Unicode code points. The payload ceiling is 480,000 bytes. Approved changes use the proposal ID as the next base. The initial base is the charter ID. An identical motion from the same author can be retried after rejection. The first attempt omits `attempt`. Each retry increments the number starting at 1.

- `model` has a value of `representative`, `founder`, `direct` or `council` and a complete leader list. A `leadership` proposal carries the replacement list as its value. Direct communities have no leaders. The two single-leader models have one each. A council needs at least two eligible members unless only one voter exists.
- `notice` has a string value. An empty string clears it. `admit` has a candidate’s key as its value. A signed application from the candidate must be known. Ballots have a boolean `yes`.
- Each receiver verifies group membership and signature before storing a record. The reducer checks authorization against the electorate at the named base. Signed dependencies may arrive out of order. A stored record by itself confers no authority. See [decision rules](GOVERNANCE.md) and [the reference reducer](src/governance.mjs).

On connection, neighbours exchange `GOV_HAVE` inventories. A neighbour answers with `GOV_WANT` for unknown IDs. Both carry arrays of up to 128 IDs in `ids`. Each `GOV_RECORD` carries a single signed `record`. New records are announced to other neighbours. Installing a charter triggers `GOV_SYNC` with the home `room` ID, requesting a fresh ordinary post inventory in case posts arrived before their charter. Signed records persist separately from feed expiry in `governance.jsonl` and are verified again at startup.

The local authenticated endpoint `POST /api/governance` accepts the actions above and returns `{id}`. The peer supplies its own author, signature and record ID. Clients should submit the current base with proposals. A stale base is rejected. Authenticated `GET /api/state` includes the derived community list. Ballots, leadership and voter lists are visible to participants. This protocol supports reversible decisions only. It cannot guarantee finality under delayed or conflicting votes.

## Public room posts

The room event retains the seven fields used in version 0.1.

| Field | Meaning |
| --- | --- |
| id | SHA-256 digest of the signed bytes |
| room | Space ID |
| author | Author’s public signing key |
| time | Author’s integer timestamp in milliseconds since the Unix epoch |
| parent | Another post ID in the space, or null for a new message or topic |
| content | Nonblank text up to 2,000 UTF-16 code units |
| signature | Ed25519 signature over the signed bytes |

```js
['relay.post.v1', room, author, time, parent, content]
```

Authors advance their local timestamp on rapid consecutive writes. Peers order events by timestamp and break ties by ID. A reply can arrive first and attach when its parent appears in the same space. A peer records the immediate source locally as `via`. Forwarding preserves every field of the original post.

### Catching up

These examples use placeholders for keys, digests and signatures.

```json
{"type":"HAVE","room":"runs","ids":["<id>"]}
{"type":"WANT","room":"runs","ids":["<id>"]}
{"type":"EVENT","room":"runs","event":{"id":"<id>","room":"runs","author":"<public key>","time":17810000,"parent":null,"content":"Meet at nine?","signature":"<signature>"}}
```

1. **HAVE** announces known post IDs in batches of up to 128 per space. An empty space sends an empty list.
2. **WANT** requests missing IDs. The other peer answers with one **EVENT** per available post.
3. **EVENT** carries the signed post. The receiver checks the space, both memberships, fields, digest and signature. It stores each valid post once and advertises new arrivals only to connected room neighbours other than the source.

Offline peers merge the posts they choose to retain. Missing IDs never signal deletion. Startup rechecks the local journal. Private messages never enter these inventories or the room journal.

## Local memory and feed

The following defaults are part of the reference client. Version 0.5 retains the public event format. A participant can write another client with a different feed without asking a community to change its rules.

| Input | Effect on the receiving device |
| --- | --- |
| New public post | Keep a working copy for seven days after local receipt. Serve the original signed event to neighbours on request. |
| Your own post or reply | Keep your contribution and its available ancestor chain. A reply does not pin unrelated branches. |
| Deliberately open a thread in My feed | Extend its cache to at least 14 days after the visit. Every return at least 24 hours after the last counted visit adds seven days, up to 42 days from that visit. |
| Display, scroll, poll or receive a repeated announcement | No reinforcement. |
| Save | Protect available posts and replies in this thread until unsaved. Request missing known parts. Unsave restores ordinary expiry. |
| Hide or restore | Suppress the thread in this reader’s feed or reverse that choice. Neither action deletes a public copy. |
| Trust or revoke | Change this viewer’s ranking of a root author’s posts in one space only. No effect on membership, storage rights, other readers, private mail or voting. |

**Feed.** The client groups replies by following parents in the same space. It ranks available roots using the age of the latest activity, recent replies from up to three distinct other authors, recent opens and returns, a modest bonus for participating, and a viewer’s explicit trust in this space. Each card explains a reason. An unfamiliar recent conversation outside the top five can take the fifth slot. New replies can bring a discussion back. This prototype makes no attempt to prove a distinct author key represents a distinct person. See [the reference implementation](src/memory.mjs) for weights.

**Expiry and recall.** On startup and every minute a live peer removes expired bodies and signatures from its room journal after checkpointing a private index. Receipt times are local. Pre-v0.4 journal entries without receipt times remain protected. The index keeps IDs, authors, room, parent and timestamps so repeated inventories cannot silently restore expired copies. It also holds the local preferences. It contains no post text. The journal and index are rewritten separately. An interrupted compaction can leave extra verified copies until the next sweep.

A request for an expired thread sends ordinary WANT batches to current room neighbours. A two-minute window permits incoming copies. A new reply asks for missing known ancestors. Later inventories can still repair the path to an existing reply or saved thread after a restart. A neighbour must have the relevant signed copy. Delivery and permanent availability are never guaranteed. A reader can keep a local copy even if others stop carrying it.

**Privacy.** The local /api/memory endpoint requires a valid browser token and same-origin JSON POST. The server exposes the personal feed only with the session token. It stores preferences and metadata in memory.enc using a separate archive purpose and fresh nonces. There is no public trust score or transmitted list of opens. Room inventories, requests and the local exchange log can reveal which event IDs a device has or seeks. The optional browser copy is separate and may outlive a local journal entry until the next refresh or manual removal.

## Private messages

The sender chooses one other member and encrypts the UTF-8 text using TweetNaCl’s authenticated `box` operation with a fresh ephemeral key pair, a random 24-byte nonce and the recipient’s pinned encryption key. Private text has the same length limit as a post and must be well-formed Unicode. The sender signs the following array and uses its digest as the envelope ID.

```js
['common-room.dm.v1', group, from, to, time, ephemeral, nonce, cipher]
```

A `MAIL` frame carries an `envelope` with `id`, `from`, `to`, `time`, `ephemeral`, `nonce`, `cipher` and `signature`. The receiver derives `group` from its roster. Relay peers can check the envelope signature and digest without opening the text. Each copy carries the complete envelope.

### Mailbox consent

Each peer publishes a signed `policy` in a `MAIL_POLICY` frame. It contains `owner`, `version`, `enabled`, `approved`, `copies` and `signature`. Peers accept increasing versions for each owner. New, signed policy revisions propagate among roster members. Link establishment exchanges `MAIL_HAVE` lists of up to 128 owner and version pairs. A peer requests missing revisions with `MAIL_WANT`. Untouched LAN defaults are omitted. Updates that revoke approval still propagate. This makes approvals visible within the group. The public exchange never includes a private message body or receipt.

```js
['common-room.policy.v1', group, owner, version, enabled, approved, copies]
```

- **enabled** means the owner volunteers to hold mail for others.
- **approved** lists the peers the owner allows to hold incoming mail on their behalf.
- **copies** is the owner’s requested number of relay copies for each incoming message. It defaults to three and accepts any positive safe integer. Actual redundancy depends on eligible, reachable peers with space.

New LAN devices start with hosting off and no approved peers. The local demo starts with hosting on and all other demo peers approved. Each host sets a local storage limit from 0 to 10,240 KiB, initially 1,024 KiB. It covers serialized held envelopes. Policy changes take effect at other peers when they learn the new version. Disabling hosting, withdrawing approval or reducing available space can evict held messages.

### Delivery and expiry

1. The sender saves the outgoing message and tries direct delivery first. If needed, it requests a temporary connection to the recipient and allows at least 750 ms before offering copies to approved volunteers. Sender and recipient are excluded as hosts. An approved mailbox can be reached by an on-demand connection too. Outstanding offers count toward the target even if the relay disconnects. Without an eligible path the message stays queued.
2. A relay accepts deposits directly from the author. It verifies the envelope, checks permission and quota, and saves it before sending `MAIL_STORED` with the ID. A `MAIL_REFUSED` response lets the sender try another host. Each relay delivers directly to the recipient.
3. The recipient accepts mail from the author or an approved relay. It verifies and decrypts the first copy, records the message and returns a signed receipt in `MAIL_ACK`. Duplicate copies receive the same receipt. **Delivered** means the recipient device acknowledged the message. Reading it is a separate action.
4. A matching receipt stops retries. The sender forwards it to peers offered a copy. Relays remove matching envelopes and can forward receipts to a returning sender. A relay caches up to 256 receipts received from recipients. Reconnecting peers can exchange outstanding mail and receipts.

A temporary connection request lasts 15 seconds. Its first attempt may bypass a previous public probe’s backoff once. Retries still observe backoff. The mailbox limits new requests to four per second, with 5–60 second backoff for each absent contact. Returning recipients poll their approved mailboxes. Relays can contact recipients or senders directly to hand off pending envelopes and signed receipts. The sender echoes a verified receipt to a relay so it can stop retrying. Private envelopes always travel directly between the endpoints or through a recipient-approved mailbox.

The `receipt` field in `MAIL_ACK` contains the original envelope’s `id`, `from`, `to` and `time` along with the recipient’s `signature` over the following array.

```js
['common-room.received.v1', group, from, to, time, id]
```

Delivery expires seven days after the author’s timestamp. Receivers ignore envelopes dated more than two minutes ahead of their clock. Cleanup runs on startup, during mailbox operations and every five seconds while running. It removes expired relay copies, cached relay receipts and pending delivery envelopes. The participants retain their personal histories. Unreachable devices, clock skew and lost receipts can affect delivery status. Cleanup cannot force a remote peer to erase its own copies.

## Privacy and limits

Use sample text on a trusted network. This experimental implementation has no independent security audit. Relays and network observers can see identifiers, addresses, timing, message sizes and routing activity. The protocol provides no sender anonymity or forward secrecy against later compromise of the recipient’s long-term encryption key.

Private history and relay state are stored in `mail.enc` using NaCl `secretbox`. The local key lives in the same device directory. Protect the entire directory and its backups. The full local browser link grants access to messages and controls until restart. The standalone browser simulation covers public rooms only.

The roster has no fixed upper count in the application. Roster distribution, frame limits, growing local indexes and any protected histories and available resources constrain practical group size. The mailbox quota covers only held envelopes. Keep the TCP listener off the public internet.
