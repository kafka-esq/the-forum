# Common Room · Text protocol 0.2

A space belongs to a group of peers. Its creator chooses how the conversation works. Every member keeps a copy of the room posts and can bring another member up to date.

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

Each pair of peers can establish a TCP link. The smaller signing ID initiates. Fresh challenges and signed proofs bind the session to the group and direction. Peers then exchange signed, sequenced frames over newline-delimited JSON. The link carries room posts and routing information in cleartext.

## Spaces

Any member can create a space for the roster. A **chat** follows a timeline. A **board** groups replies under topics and brings active topics to the top. Everyone uses the format chosen at creation. The two built-in spaces are `runs` for chat and `gear` for a board.

A new space has a signed declaration. Its `id` is the digest of the same bytes its creator signs. The creator trims the name and normalizes it to NFC. Names have 1 to 40 Unicode code points. The allowed formats are `chat` and `board`.

```js
['common-room.space.v1', sortedSigningIds, creator, name, format]
```

A `ROOM` frame carries a `descriptor` with `id`, `name`, `format`, `creator` and `signature`. A peer verifies it against its own roster, saves it in `spaces.json` and announces it to other peers. Peers send declarations before room inventories on connection. A change to the signed format produces a different space ID. The creator can disconnect after sharing the declaration.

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
3. **EVENT** carries the signed post. The receiver checks the space, both memberships, fields, digest and signature. It stores each valid post once and advertises new arrivals to other members.

Offline histories merge by taking the union of valid posts. Missing IDs never delete posts. Startup rechecks the local journal. Private messages never enter these inventories or the room journal.

## Private messages

The sender chooses one other member and encrypts the UTF-8 text using TweetNaCl’s authenticated `box` operation with a fresh ephemeral key pair, a random 24-byte nonce and the recipient’s pinned encryption key. Private text has the same length limit as a post and must be well-formed Unicode. The sender signs the following array and uses its digest as the envelope ID.

```js
['common-room.dm.v1', group, from, to, time, ephemeral, nonce, cipher]
```

A `MAIL` frame carries an `envelope` with `id`, `from`, `to`, `time`, `ephemeral`, `nonce`, `cipher` and `signature`. The receiver derives `group` from its roster. Relay peers can check the envelope signature and digest without opening the text. Each copy carries the complete envelope.

### Mailbox consent

Each peer publishes a signed `policy` in a `MAIL_POLICY` frame. It contains `owner`, `version`, `enabled`, `approved`, `copies` and `signature`. Peers accept increasing versions for each owner. An approved relay can pass along the owner’s signed policy while the owner is offline.

```js
['common-room.policy.v1', group, owner, version, enabled, approved, copies]
```

- **enabled** means the owner volunteers to hold mail for others.
- **approved** lists the peers the owner allows to hold incoming mail on their behalf.
- **copies** is the owner’s requested number of relay copies for each incoming message. It defaults to three and accepts any positive safe integer. Actual redundancy depends on eligible, reachable peers with space.

New LAN devices start with hosting off and no approved peers. The local demo starts with hosting on and all other demo peers approved. Each host sets a local storage limit from 0 to 10,240 KiB, initially 1,024 KiB. It covers serialized held envelopes. Policy changes take effect at other peers when they learn the new version. Disabling hosting, withdrawing approval or reducing available space can evict held messages.

### Delivery and expiry

1. The sender saves the outgoing message and tries direct delivery first. Otherwise it offers copies to connected, approved volunteers, excluding sender and recipient. Outstanding offers count toward the target even if the relay disconnects. Without an eligible path the message stays queued.
2. A relay accepts deposits directly from the author. It verifies the envelope, checks permission and quota, and saves it before sending `MAIL_STORED` with the ID. A `MAIL_REFUSED` response lets the sender try another host. Each relay delivers directly to the recipient.
3. The recipient accepts mail from the author or an approved relay. It verifies and decrypts the first copy, records the message and returns a signed receipt in `MAIL_ACK`. Duplicate copies receive the same receipt. **Delivered** means the recipient device acknowledged the message. Reading it is a separate action.
4. A matching receipt stops retries. The sender forwards it to peers offered a copy. Relays remove matching envelopes and can forward receipts to a returning sender. A relay caches up to 256 receipts received from recipients. Reconnecting peers can exchange outstanding mail and receipts.

The `receipt` field in `MAIL_ACK` contains the original envelope’s `id`, `from`, `to` and `time` along with the recipient’s `signature` over the following array.

```js
['common-room.received.v1', group, from, to, time, id]
```

Delivery expires seven days after the author’s timestamp. Receivers ignore envelopes dated more than two minutes ahead of their clock. Cleanup runs on startup, during mailbox operations and every 30 seconds while running. It removes expired relay copies, cached relay receipts and pending delivery envelopes. The participants retain their personal histories. Unreachable devices, clock skew and lost receipts can affect delivery status. Cleanup cannot force a remote peer to erase its own copies.

## Privacy and limits

Use sample text on a trusted network. This experimental implementation has no independent security audit. Relays and network observers can see identifiers, addresses, timing, message sizes and routing activity. The protocol provides no sender anonymity or forward secrecy against later compromise of the recipient’s long-term encryption key.

Private history and relay state are stored in `mail.enc` using NaCl `secretbox`. The local key lives in the same device directory. Protect the entire directory and its backups. The full local browser link grants access to messages and controls until restart. The standalone browser simulation covers public rooms only.

The roster has no fixed upper count in the application. Pairwise connections, frame limits, complete local histories and available resources constrain practical group size. The mailbox quota covers only held envelopes. Keep the TCP listener off the public internet.
