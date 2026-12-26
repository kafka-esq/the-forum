# Common Room · Text protocol 0.1

Each device keeps a set of signed posts. Two devices exchange the posts missing from each set, room by room. A third device can deliver a post while its author is unavailable.

## Room and identity

A room has an ID and a fixed set of authorized signing keys. The sender of a frame and the author of a post must both belong to that room. The sender can be different from the author. The local setup uses one pinned roster and the room IDs `runs` and `gear`. Treat a keypair as dedicated to this group and never reuse those IDs for unrelated rooms with the same keys.

A public key is the unpadded base64url encoding of the raw 32-byte Ed25519 public key. Display names come from the local roster. They are not part of the signed event.

## Event

The only event in this version is a text post. Its wire object has exactly seven fields.

| Field | Meaning |
| --- | --- |
| id | SHA-256 digest of the signed bytes |
| room | Room ID |
| author | Author’s public key |
| time | Author’s integer timestamp in milliseconds since the Unix epoch |
| parent | Another post ID in the room, or null for a new topic |
| content | Nonblank text up to 2,000 UTF-16 code units |
| signature | Ed25519 signature over the signed bytes |

To make serialization independent of object property order, the signed bytes are UTF-8 of the following JavaScript expression with no extra whitespace or newline.

```js
JSON.stringify(['relay.post.v1', room, author, time, parent, content])
```

Encode the digest and signature with unpadded base64url. A timestamp guides presentation and has no authority over another user. The author increments their timestamp if two local writes occur within the same millisecond. The client sorts by timestamp with event ID as a deterministic tie-breaker. A post with a missing parent stays visible and attaches when the parent arrives in that room.

## Exchange

When a link is established, each side sends its own inventory per shared room. Each inventory frame contains at most 128 IDs. A peer with an empty room sends an empty list. Missing IDs in an inventory never delete local posts.

```json
{"type":"HAVE","room":"runs","ids":["<id>"]}
{"type":"WANT","room":"runs","ids":["<id>"]}
{"type":"EVENT","room":"runs","event":{"id":"<id>","room":"runs","author":"<public key>","time":17810000,"parent":null,"content":"Meet at nine?","signature":"<signature>"}}
```

The placeholders above show structure only. The interface displays actual events beneath the signature icon.

1. **HAVE** advertises known IDs. The receiver requests only unknown IDs with **WANT**.
2. **WANT** asks for specific IDs. A peer answers with one **EVENT** per available post in the requested room.
3. **EVENT** delivers a signed post. The receiver checks the room, both memberships, fields, content digest and signature, then stores the event once. A newly accepted post is advertised to other members. Duplicate delivery is harmless.

The receiving peer can record its immediate source separately as `via`. A forwarded event retains its original ID, author, signature and content.

## What requires agreement

For two offline text posts the merge is a set union. Both remain valid. A shared ledger is unnecessary. Conflicting votes, membership changes or moderation decisions need their own policy before those features can be implemented. Message timestamps alone cannot settle those questions.

## Transport scope

The adapter in src/transport.mjs establishes a TCP connection between each pair of present peers. The lexicographically smaller public key initiates. A session uses fresh challenges and signed proofs bound to the roster and direction, then signed, sequenced frames over newline-delimited JSON. The simulator replaces those sockets with local queues. The sync commands have the same semantics in both.

This is an experimental transport without confidentiality or an independent security review. It assumes cooperative peers on a trusted network. Per-message and per-frame bounds do not limit total disk use. Initial sync and the local web interface read the complete history, suitable only for small groups. Restart restores the journal and verifies every event again.
