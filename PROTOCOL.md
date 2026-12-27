# Peer-to-peer conversation protocol

**Signed text · Version 2.0.0**

Independent clients can exchange signed posts and catch up after time apart. The protocol specifies the records, permissions and messages they must agree on. Communities choose their names and rules. Clients choose how to present the conversation.

The Forum is the reference client. A display name, website address or icon grants no authority and never identifies a signing key. Older names inside signed bytes, file prefixes and storage identifiers remain part of their existing formats.

Implement the [signed post](#public-room-posts) once. Then specify how peers agree on a room, its audience and a way to exchange those posts. This document covers desktop peers. The [browser peer](docs/browser-protocol.md) and [hosted board](docs/board-protocol.md) use the same signed post but different membership and transport rules. Sharing the format alone cannot join these networks. A linked browser controls an existing desktop member.

The Forum 2.18 adds [encrypted membership files](docs/browser-protocol.md#membership-files) between an organizer and each invited contact. The browser and terminal can start a three-person group without simultaneous connections. An invitation and a decision use the same consent rules as the live protocol. Group posts travel separately.

The Forum 2.17 adds [group creation and two-stage consent in Python](interop/live.md#start-or-join-a-group). The terminal uses the existing [three-person protocol](docs/browser-protocol.md#three-person-conversations). On a saved direct link both endpoints must advertise group support before exchanging a proposal. A personal link through the site still carries the pair’s chat and board only.

The Forum 2.16.1 terminal exchanges signed browser contact cards and can choose the same optional relay without WebRTC. Both peers check the contact independently and approve each new session. Existing 2.16 browser clients need no protocol change. See [connecting through a private site](interop/live.md#connect-through-a-private-site).

The Forum 2.16 adds an experimental [live browser relay](docs/browser-protocol.md#optional-live-relay) for consenting saved contacts or two members of one group on the same private site. It uses fresh approval, bounded inventory pages and the same signed records. Support is optional. Direct and file exchanges remain available.

The Forum 2.15 adds a [separate Python client](interop/live.md) for live browser conversations. It implements signed descriptions, consent, pair and group inventories, and encrypted owner storage. A personal link carries chat and board only. An active group uses its own scoped link. The client uses Chromium for WebRTC and makes no change to the signed post or invitation formats.

The Forum 2.14 adds an [optional way to reconnect two saved peers](docs/browser-protocol.md#optional-same-site-exchange) without scanning. An operator can pass encrypted connection descriptions on request. Signed descriptions, the comparison, both approvals and all post formats stay the same. Manual exchange still works independently.

The Forum 2.13 supports [encrypted copies of individual posts](docs/browser-protocol.md#file-exchange) and [continuing an existing group in a second client](interop/pocket.md#continue-a-group). Existing signed events, consent records, owner backups and file envelopes stay unchanged. A selected update can be incomplete. It creates no membership, delivery receipt or new private contact.

The Forum 2.12 introduces [optional public board feeds](docs/board-protocol.md#public-following) and an independent implementation kit. A subscription is a private client choice. Operators must opt in before publication. Replies return to the original audience and signing context. Desktop membership and browser links are unchanged.

The Forum 2.11 introduces an optional [owner backup](docs/browser-protocol.md#owner-backup) for independent browser profiles. A second implementation can carry the same identity and pair history offline. The backup is never a peer message, invitation or additional vote.

The Forum 2.10 adds [optional catch-up](docs/browser-protocol.md#resuming-a-live-connection) to mutually approved browser connections. It uses existing inventories to show when another profile reports a copy. No desktop frame or signed record changes.

Client 2.6.0 adds [asking a member for one post](docs/find-post.md) using ordinary private text. A 2.5 client can read and act on it. Peer frames, routing, mailbox and signed file formats are unchanged.

Client 2.5.0 adds [finding an expired group post or reply](docs/find-post.md). The new local restore action accepts only the exact signed event previously indexed by the group profile. No peer messages change.

Client 2.4.0 adds a [single signed post file](docs/personal-controls.md#for-other-clients) and personal controls in the everyday client. The file uses the existing post signature. No new peer messages, group sanctions or voting rights are introduced.

Client 2.3.0 adds [local backup review and recovery](docs/backup.md) for a stopped peer. It reuses the version 1 encrypted file. Recovery copies the existing group identity. It introduces no new network message, account or vote.

Client 2.2.0 adds an [optional device session](docs/linked-devices.md) to the existing peer. Group records, voting identities, contact cards and mailbox envelopes retain their wire formats. See [privacy boundaries](docs/privacy.md).

## Choosing a client

The signed [post format](#public-room-posts) is common to three independent applications. A matching post signature establishes authorship by a key. A receiver still needs to verify the room, author permissions and transport-specific context.

| Application | Exchange and scope | Reference |
| --- | --- | --- |
| Desktop group | Signed membership cards, pinned peer links, group spaces, ballots and opt-in mailboxes | This document and [transport](docs/transport.md) |
| Browser peer | Separate profile per browser origin, direct WebRTC or encrypted files. Each pair has a chat and a board. Three profiles can also approve a separate group | [Browser protocol](docs/browser-protocol.md) |
| Website discussion | Independent HTTP service, signed bylines, operator-readable posts and optional author allowlist | [Website protocol](docs/board-protocol.md) and [installation](board/README.md) |

A linked browser uses the existing desktop peer’s identity, admission and state. Standalone pairs and website boards have their own keys and admission rules. There is no automatic exchange of contacts or history between applications. A browser pairing code, a desktop invitation comparison code and a website admission code serve different purposes and are never interchangeable. The standalone `Common-Room.html` is a simulation.

## Desktop group model

A space belongs to a group of peers. Its creator chooses how the conversation works. Any member holding a post can help a neighbour recover it. The first client is an installable web app. Other clients can interoperate by implementing the documented wire formats. Ranking and storage are local choices.

A private message travels separately. Sam can leave an encrypted message for Alice with Bob. If Sam goes offline, Alice can still collect the message from Bob. Bob can verify who signed the envelope and where it should go. Only Alice’s device has the recipient key needed to open it.

## Devices and trust

Each device holds an Ed25519 signing key and a separate Curve25519 encryption key. Throughout this document, signed or hashed arrays use the UTF-8 bytes of JavaScript’s `JSON.stringify` with no added whitespace or newline. Signatures use Ed25519. Digests use SHA-256. Binary fields use unpadded base64url.

### Signed cards and invitations

The [browser and CLI setup flows](docs/invites.md) share [one implementation](src/invitations.mjs). Discovery can happen offline by copying text or exchanging files. There is no directory or broadcast. Treat cards and invitations as contact information. They contain public keys and addresses in plain text.

A signed `.address.json` card has exactly eight fields, `id`, `name`, `host`, `port`, `box`, `proof`, `revision` and `signature`. The signing public key `id` and encryption public key `box` are each 32 bytes. First verify `proof` over the first array below using `id`. Then verify `signature` over the second array with the same key.

```js
['common-room.box.v1', id, box]
['common-room.address.v1', id, name, host, port, box, proof, revision]
```

The name begins with a Unicode letter or number and contains 1–32 letters, numbers, spaces, hyphens or underscores. The host is an IPv4 address on a private network, loopback, link-local or the shared 100.64.0.0/10 range. The TCP port is an integer from 1 through 65535. Each revision is a positive safe integer.

The desktop app accepts pasted text or files. A participant selects **Start a group** or **Join a group** and shares cards privately. The following commands provide the equivalent terminal workflow.

1. Each participant runs `init NAME LOCAL_IPV4` and sends their signed card to the organizer. Verify each signing key independently with its owner. The legacy `.peer.json` card has only the first six fields and proves the association of the keys alone. It still works with manual `start` but cannot establish a signed invitation or update an address.
2. The organizer runs `invite FILE OTHER.address.json ...`. The resulting object has `type` equal to `common-room.invite.v1`, `organizer` equal to the organizer’s signing ID, `cards` in the supplied order with the organizer’s own card prepended, and `signature` over the array below. A roster needs at least two members with distinct signing keys, encryption keys, case-insensitive names and host/port pairs.
3. Everyone, including the organizer, runs `inspect FILE`, verifies the roster and full organizer key through a separate trusted channel, then runs `join FILE ORGANIZER_PUBLIC_KEY`. The local identity and endpoint must match the invitation. Possessing a file alone cannot enroll a stranger. No organizer needs to remain online after the exchange.
4. Run `start` to connect with the pinned contacts. If a device moves, its owner repeats `init` with the same name and new address. Other devices apply the resulting card using `address OTHER.address.json` before restarting. Each checks the existing name and keys and requires a strictly newer revision. An invitation cannot change a pinned group or roll back an address.

```js
['common-room.invite.v1', organizer,
  cards.map(c => [c.id, c.name, c.host, c.port, c.box, c.proof, c.revision, c.signature])]
```

### Desktop invitation comparison

After verifying the invitation, the setup screen computes a comparison code over the full signed invitation. Construct `records` in the original order, using the nine card fields in the order shown above. Hash the UTF-8 bytes of the following JSON with SHA-256.

```js
JSON.stringify([invite.type, invite.organizer, records, invite.signature])
```

Take the first ten bytes, encode each with two uppercase hexadecimal digits and show five consecutive blocks of four digits. Every participant compares all five blocks and every name in person or over a separate trusted channel. Stop on any disagreement. The organizer’s full key is an optional additional check in the desktop wizard. The terminal command still requires the independently supplied full key. The comparison code is a shared fingerprint of one invitation. It is neither an admission credential nor evidence that each key belongs to a distinct person.

The CLI reads card files up to 4 KiB and invitations up to 4 MiB. The browser setup API accepts requests up to 2 MiB. An organizer could select a biased roster or include several keys controlled by one person. Check the entire list before joining. A signature verifies that the holder of a key signed specific data. The card alone gives no evidence that its owner agreed to join this particular group.

### Group and connection

Every device pins the same fixed membership. The group ID is the digest of the following array, where `pairs` contains each member’s `[id, box]` sorted lexicographically by signing ID.

```js
['common-room.group.v2', pairs]
```

The runtime prepends `common-room-v6/` to this ID to form the versioned group string for routing and link setup. Private messages and archives continue to use the original unprefixed group ID. Address changes preserve this ID.

Use TLS 1.3 over TCP with ALPN `common-room/1`. Both endpoints present Ed25519 certificates and check the exact peer key against the pinned roster. The caller additionally checks the intended member’s ID. Each endpoint confirms the same versioned group inside TLS before exchanging any application records. Either peer can initiate. Simultaneous calls prefer the smaller signing ID. See [the complete link contract](docs/transport.md) for preamble bytes, framing, sequence numbers and resource limits. All peers must upgrade together. There is no plaintext fallback.

### Local browser access

The setup assistant runs on a temporary loopback port and uses its own `#setup=` capability. It closes when it hands the browser a live peer URL. The owner interface listens only on `127.0.0.1`. The loopback owner link includes a fresh random 32-byte token in the URL fragment `#key=`. The client removes the fragment, retains the token for the current browser session and sends it as `Authorization: Bearer <token>`. The optional [private HTTPS listener](docs/linked-devices.md) uses a separate single-use `#link=` ticket. A linked browser receives its own session token after owner approval. The two listeners reject each other’s credentials. Restarting the peer invalidates previous tokens.

Without a valid token, a local `GET /api/state` returns HTTP 200 with only `{"locked":true}`. Authenticated requests return the local view. Writes require a valid token, a matching origin and a JSON body. The service worker caches a fixed list of static assets. API responses never enter that cache.

The desktop launcher opens setup or the saved group. The ordinary conversation list and `advanced.html` share the local peer and authorization session. The latter supplies voting, feed, mailbox and network controls. A desktop app can report `canQuit: true`. Only then can a client request shutdown through an authorized same-origin `POST /api/quit` with `{"confirm":true}`. During setup use the authenticated setup action `quit` with the same confirmation flag. Manual server processes remain under terminal control.

The optional **Keep public rooms offline** setting writes a separate unencrypted browser copy of member names and IDs, room descriptions, up to 200 recent group posts and public drafts. Someone using the same browser profile can access that copy while the peer is unavailable. It contains no private messages, private keys, vote log or bearer token. Reopen the current private link to publish a draft after the peer restarts.

## Selective routing

**Browser trial.** An [optional volunteer route](https://github.com/kafka-esq/the-forum/blob/trial/peer-help/research/helper-wire.md) connects two people through existing private links. The volunteer can choose both people or offer one route to the first mutually requesting pair among three to eight selected contacts. Peers without support continue with their original conversation. The trial has no effect on community membership, voting or custody.

Each peer starts with the same list of participants and addresses. Groups of up to five keep a direct link between every pair, initiated by the smaller ID. Larger groups use two circular orders.

1. **Stable ring.** Sort signing IDs lexicographically. The last wraps around to the first.
2. **Shortcut ring.** Shuffle the sorted list using the shared group scope and the two-minute epoch of the local clock. The exact permutation is defined in `src/routing.mjs`. Members with the same roster and epoch compute the same order independently. Clock differences can temporarily produce extra links.

Every peer calls its successor once per ring. Both directions carry room posts. With all peers online, a peer ordinarily maintains up to two outgoing and two incoming neighbours. Duplicate choices share a connection. This is a target. Overlapping repairs, temporary calls and incoming connections can produce higher counts.

Every 500 ms a peer checks its local connections. After a slow dial, it can try the next candidate in the ring while leaving the first call pending. It can try up to two backups per ring. Failed attempts back off from 1.5 to 30 seconds. A working detour stays open until the preferred replacement authenticates. No peer has a global view of who is online. The handshake times out after five seconds. Established connections send idle pings after 15 seconds and can take 45 seconds to detect a silent failure.

A TLS-protected `route` frame declares local interest in a link. Mode 2 requests a public neighbour, 1 requests temporary contact, and 0 releases the local claim. Room sync starts when either endpoint requests mode 2. When both release the link, the socket closes. A temporary contact by itself never adds a room neighbour.

A connected path suffices for forwarding while members are online. On reconnection the endpoints exchange inventories to repair missing history. An isolated post survives only if at least one copy survives and later reaches a path. The predictable rings give no protection against coordinated malicious neighbours. The project still assumes a trusted roster.

## Spaces

Any member can create a space for the roster. A **chat** follows a timeline. A **board** groups replies under topics and brings active topics to the top. Everyone uses the format chosen at creation. The built-in chat and board retain wire IDs `runs` and `gear`. Independent groups display **General** and **Bulletin board**. The demo and mesh use the original names.

A new space has a signed declaration. Its `id` is the digest of the same bytes its creator signs. The creator trims the name and normalizes it to NFC. Names have 1 to 40 Unicode code points. The allowed formats are `chat` and `board`.

```js
['common-room.space.v1', sortedSigningIds, creator, name, format]
```

A `ROOM` frame carries a `descriptor` with `id`, `name`, `format`, `creator` and `signature`. A peer verifies it against its own roster, saves it in `spaces.json` and announces it to other peers. Peers send declarations before room inventories on connection. A change to the signed format produces a different space ID. The creator can disconnect after sharing the declaration.

## Community governance

A community is a signed charter within one pinned group. Its ID doubles as a home room ID. All group members can read and post. The charter’s electorate governs that community only. Built-in and standalone spaces continue to work independently.

**Every new charter starts with every pinned signing ID as a voter.** A device rejects a new charter with a missing or duplicated voter, including when a peer supplies a valid founder signature. The default government is representative. A founder can instead choose direct democracy, a council or founder-led government. No leadership role adds voting weight.

**Upgrade from v0.5.** A previously stored, signed charter that restricted the electorate can be restored only from the local journal. The derived view marks it `legacyRestricted`. A peer that missed that charter before upgrading will refuse it over the network. For a common history, sync a legacy group before upgrading or create a new full-roster charter afterwards. The old admission actions govern eligibility within a restored community only. They never add identities to the transport roster.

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

A proposal includes its author’s yes vote. Each eligible signing key contributes at most once. Contradictory ballots spoil that key’s vote on the motion. The threshold is `floor(electorate size / 2) + 1`, including offline voters and spoiled ballots in the denominator. A single passing motion advances the base. If multiple motions pass at the same base, the previous government stays in place. Sort the passing IDs lexicographically and start a new round at `retry.<firstID>.<secondID>`. A later record can change the derived outcome. Recalculate from the entire verified record set.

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

### Building a threaded discussion

A board can support replies to comments at any depth. The creator chooses the room format. Each reply names **its immediate parent** in the signed record. No server assigns a thread position. A late reply to a comment joins that branch even after someone has started a different branch.

The reference function `conversationThreads(room, events)` accepts posts **after** the caller verifies signatures, applies room admission and filters out posts the reader should not see. It returns a list of topics. Each has a `root`, `last` activity time, `missingParent` (null when complete) and a list of `replies` with the original `event` and its `depth`. The function never changes signed bytes or fetches content.

1. Select this room and deduplicate IDs. Connect each reply only to a visible parent in this room.
2. Keep a branch whose parent is unavailable. Show the gap. Rebuild when the missing post returns. A reference alone never grants access to a hidden post.
3. Walk each branch in depth-first order. Place siblings in ascending timestamp order and break ties by ascending case-sensitive ID. Detect invalid cycles. Use an explicit stack so depth does not consume the call stack.
4. Order topics by most recent activity, then ascending root ID. The activity time is the largest timestamp in the visible branch. It comes from authors’ clocks. It confers no power, priority for replication or guarantee of freshness.

The same records can support a different ranking. The [website board](docs/board-protocol.md#building-a-comment-tree) uses server arrival order to surface active topics. A client can keep a local list of followed boards, each with its own credentials. A different server or community still needs to grant access. There is no global directory, portable reputation, shared upvote tally or automatic public moderation service.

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

The following defaults are part of the reference client. Version 2.0 retains the public event format. A participant can write another client with a different feed without asking a community to change its rules.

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

A request for an expired thread sends ordinary WANT batches to current room neighbours. Only explicit **Request copy** actions can launch the bounded, one-path [RECALL exchange](docs/recall.md) in addition to the usual requests. Incoming copies require normal post verification. A two-minute window permits requested copies. A new reply asks for missing known ancestors. Later inventories may also repair the path to an existing reply or saved thread after a restart.

The local memory action `mute` takes a post ID. `unmute` takes the original author and room. Muting hides an author in one space. Their replies no longer promote threads or increase visible reply counts. Their signed records follow normal retention rules. Trust and voting remain independent.

**Optional private request in 2.6.** An authenticated screen sends same-origin JSON to `POST /api/request-post` with exactly `{id,to,content,previous,confirm:true}`. The selected group post must be missing and visible in local memory. The target must be another member of that space whose incoming mail is not paused here. The reviewed text must match the server’s rendering. `previous` is the last matching outgoing mail ID for that recipient or null. An obsolete confirmation or pending message cannot enqueue a second request. An intentional repeat after delivery or expiry requires the updated ID. The response is the outgoing private message ID. A lost response calls for checking the conversation first.

[The request format](src/post-request.mjs) uses five lines of ordinary text. The last line carries the full post ID. A different client can display it verbatim. Treat all sender-supplied labels as untrusted. A client may offer a local search by exact ID on request. Use the recipient’s local visibility rules, signed original and local labels. Never start a network search, confirm a holding or release a copy in response to message text alone. The normal signed mail receipt covers only delivery of the question. A returned file is a separate decision.

**Local recovery in 2.5.** A signed-in screen can ask for missing reply metadata with the optional header `X-Forum-Missing: 1` on `GET /api/state`. The response adds `missingReplies` containing the ID, author, space, time and a reply flag for expired replies under known roots. It excludes hidden threads and muted authors. Expired roots remain in `memory.expired`. Clients must apply the hidden list to them. This screen-level index does not travel in the routing protocol. An explicit recall can select a reply. Known missing items in the same thread are requested, skipping muted authors. A request for an item currently hidden or muted is refused.

To restore a file after separate inspection and explicit group-sharing consent, send an authenticated same-origin JSON `POST /api/recover-post` with exactly `{id,event,confirm:true}`. The ID must match the selected item and the signed event. The peer checks room membership, digest, signature, author, room, parent, time and the existing local index. It rechecks access and visibility after verification. Success returns `{ok:true,recovered:true}`, or `recovered:false` if another copy already arrived. A new copy has local source `file`, original signed bytes and a fresh receipt time. Ordinary inventory, context requests, expiry and local saves apply. The source label is local. It confers no new authorship or authority. The original file checker cannot initiate this action.

**Privacy.** The local /api/memory endpoint requires a valid browser token and same-origin JSON POST. The server exposes the personal feed only with the session token. It stores preferences and metadata in memory.enc using a separate archive purpose and fresh nonces. There is no public trust score or transmitted list of opens. Room inventories, requests and the local exchange log can reveal which event IDs a device has or seeks. The optional browser copy is separate and may outlive a local journal entry until the next refresh or manual removal.

## Private messages

The sender chooses one other member and encrypts the UTF-8 text using TweetNaCl’s authenticated `box` operation with a fresh ephemeral key pair, a random 24-byte nonce and the recipient’s pinned encryption key. Private text has the same length limit as a post and must be well-formed Unicode. The sender signs the following array and uses its digest as the envelope ID.

```js
['common-room.dm.v1', group, from, to, time, ephemeral, nonce, cipher]
```

A `MAIL` frame carries an `envelope` with `id`, `from`, `to`, `time`, `ephemeral`, `nonce`, `cipher` and `signature`. The receiver derives `group` from its roster. Relay peers can check the envelope signature and digest without opening the text. Each copy carries the complete envelope.

### Mailbox consent

Each peer publishes a signed `policy` in a `MAIL_POLICY` frame. It contains `owner`, `version`, `enabled`, `approved`, `copies` and `signature`. Peers accept increasing versions for each owner. New, signed policy revisions propagate among roster members. Link establishment exchanges `MAIL_HAVE` lists of up to 128 owner and version pairs. A page containing the recipient’s own entry may also carry its policy signature in `ownerSignature`. This is a hint to request the signed record. See [restoring mailbox permissions](docs/backup-policy.md). A peer requests missing revisions with `MAIL_WANT`. Untouched LAN defaults are omitted. Updates that revoke approval still propagate. This makes approvals visible within the group. The public exchange never includes a private message body or receipt.

```js
['common-room.policy.v1', group, owner, version, enabled, approved, copies]
```

- **enabled** means the owner volunteers to hold mail for others.
- **approved** lists the peers the owner allows to hold incoming mail on their behalf.
- **copies** is the owner’s requested number of relay copies for each incoming message. It defaults to three and accepts any positive safe integer. Actual redundancy depends on eligible, reachable peers with space.

New LAN devices start with hosting off and no approved peers. The local demo starts with hosting on and all other demo peers approved. Each host sets a local storage limit from 0 to 10,240 KiB, initially 1,024 KiB. It covers serialized held envelopes. Policy changes take effect at other peers when they learn the new version. Disabling hosting, withdrawing approval or reducing available space can evict held messages.

### Local unread markers

Opening a visible conversation submits the last incoming ID to the local authenticated `POST /api/seen` with fields `sender` and `through`. The peer advances only through an existing message in the named conversation. It ignores attempts to move the marker backwards. The local count persists in the private archive and never goes on the peer network. A delivery receipt only acknowledges storage.

### Pause and resume

An authenticated local `POST /api/pause` takes a `sender` ID and boolean `paused`. A paused recipient silently declines incoming envelopes from that sender, including mailbox copies. This setting persists in the encrypted local mail archive. No read receipt is generated. On resume the recipient sends `{"type":"MAIL_FETCH"}` to each connected approved host. The host coalesces requests until its next retry and delivers only still-permitted pending envelopes addressed to the authenticated requester. The poll does not name the paused sender. Previous versions ignore this optional frame. A reconnect also retries delivery.

### Delivery and expiry

1. The sender saves the outgoing message and tries direct delivery first. If needed, it requests a temporary connection to the recipient and allows at least 750 ms before offering copies to approved volunteers. Sender and recipient are excluded as hosts. An approved mailbox can be reached by an on-demand connection too. Outstanding offers count toward the target even if the relay disconnects. Without an eligible path the message stays queued.
2. A relay accepts deposits directly from the author. It verifies the envelope, checks permission and quota, and saves it before sending `MAIL_STORED` with the ID. A `MAIL_REFUSED` response lets the sender try another host. Each relay delivers directly to the recipient.
3. The recipient accepts mail from the author or an approved relay. It verifies and decrypts the first copy, records the message and returns a signed receipt in `MAIL_ACK`. Duplicate copies receive the same receipt. **Delivered** means the recipient device acknowledged the message. Reading it is a separate action.
4. A matching receipt stops retries. The sender forwards it to peers offered a copy. Relays remove matching envelopes and can forward receipts to a returning sender. A relay caches up to 256 receipts received from recipients. Reconnecting peers can exchange outstanding mail and receipts.

A temporary connection request lasts 15 seconds. Its first attempt may bypass a previous public probe’s backoff once. Retries still observe backoff. The mailbox limits new requests to four per second, with 5–60 second backoff for each absent contact. Returning recipients poll their approved mailboxes. A returning sender checks the still-approved holders of unexpired pending mail for receipts. An updated volunteer policy triggers a fresh check of storage. The sender can match a late, recipient-signed receipt from a previously offered host without granting that host another copy. Relays can contact recipients or senders directly to hand off pending envelopes and signed receipts. The sender echoes a verified receipt to a relay so it can stop retrying. Private envelopes always travel directly between the endpoints or through a recipient-approved mailbox.

The `receipt` field in `MAIL_ACK` contains the original envelope’s `id`, `from`, `to` and `time` along with the recipient’s `signature` over the following array.

```js
['common-room.received.v1', group, from, to, time, id]
```

Delivery expires seven days after the author’s timestamp. Receivers ignore envelopes dated more than two minutes ahead of their clock. Cleanup runs on startup, during mailbox operations and every five seconds while running. It removes expired relay copies, cached relay receipts and pending delivery envelopes. The participants retain their personal histories. Unreachable devices, clock skew and lost receipts can affect delivery status. Cleanup cannot force a remote peer to erase its own copies.

## Privacy and limits

Use sample text on a trusted network. This experimental implementation has no independent security audit. Network observers can see connection endpoints, timing and traffic volume. TLS keeps group records and routing frames confidential between directly connected peers. Each neighbour sees the records it carries. A negotiating endpoint can see the other device’s public certificate. Mailbox hosts see sender and recipient IDs, times and envelope sizes. The protocol provides no sender anonymity or forward secrecy against later compromise of the recipient’s long-term encryption key.

Private history and relay state are stored in `mail.enc` using NaCl `secretbox`. The local key lives in the same device directory. Protect the entire directory and its backups. The full local browser link grants access to messages and controls until restart. The classic simulation supports group spaces, local feeds and voting with simulated identities. Desktop groups and their mailboxes require a peer process. The separate browser client can exchange messages with another browser independently.

The roster has no fixed upper count in the application. Roster distribution, frame limits, growing local indexes and any protected histories and available resources constrain practical group size. The mailbox quota covers only held envelopes. Keep the TCP listener off the public internet.
