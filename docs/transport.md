# Encrypted peer links

Use this release with invited peers on a private network. Keep the peer port off the public internet. Upgrade everyone together. A new peer has no plaintext compatibility mode.

## What people can see

| Observer | What remains visible |
| --- | --- |
| A passive observer of the network | Addresses, ports, connection timing, traffic volume and the protocol advertised in the TLS handshake. |
| A device that negotiates a TLS connection | The other device’s certificate includes its stable signing key. A stale address can expose a connecting peer’s public identity. |
| Another member of the group | Group posts, room descriptions and governance records. A peer sees the control messages routed over its own links. |
| An approved mailbox host | Encrypted envelopes with sender and recipient identifiers, timestamps and sizes. Only the intended recipient has the key to open a stored envelope. |
| Someone with a copy of the whole data directory | Local keys, stored room history and the material needed to open this device’s private archive. Protect that directory and backups. |

The TLS connection ends at the next peer. The sender’s signature stays with a forwarded post. [Private messages](../PROTOCOL.md) retain separate end-to-end encryption across mailbox handoffs. No part of this handshake establishes that an identity belongs to a unique human. Verify the group’s initial keys using an independent trusted channel.

## Connection contract

1. Establish TLS 1.3 over TCP with ALPN `common-room/1`. Both sides present an Ed25519 certificate. Each process wraps its existing identity key in a self-issued X.509 certificate in memory. Its name and serial number have no role in identifying the peer.
2. Require a fresh handshake. The reference implementation refuses resumed sessions. OpenSSL verifies possession of the private keys during the handshake. The application then matches the exact raw public key in the peer certificate to the locally approved roster. The caller additionally requires the intended peer's key. The application uses key pinning instead of the platform CA store, so the TLS option `rejectUnauthorized: false` must always be paired with these explicit checks before sending or reading application records.
3. The caller writes the following UTF-8 JSON array followed by a single LF byte. The listener verifies the identities and scope and sends its matching array in the reverse direction. Neither side reports the peer as connected until it checks the other preamble. The smaller signing ID has priority when both devices call at once.

```js
["hello", senderID, recipientID, scope]
```

Compute `scope` as base64url without padding of SHA-256 over the UTF-8 bytes of `JSON.stringify(["common-room.link.v1", group])`. The runtime supplies a versioned group string as described in the [protocol](../PROTOCOL.md). No group ID or application record is sent outside the TLS stream.

Each later line follows one of these forms.

```js
["route", sequence, mode]
["ping", sequence, null]
["data", sequence, frame]
```

Each direction starts at sequence 1 and requires the next consecutive safe integer across all three frame types. An invalid frame closes the connection. Mode 2 requests a public neighbour, 1 a temporary direct session, and 0 releases local interest. Both endpoints closing their interest ends the session. TLS protects records in transit. Signed event IDs and decision IDs handle repeated deliveries after reconnection.

## Bounds and recovery

- A connection has five seconds for TLS and the application preamble. The preamble is at most 1 KiB. Each later line is at most 1 MiB. Both limits include LF.
- The listener admits at most twice the roster size in simultaneous incoming sockets, with a floor of 8 and ceiling of 64. A device allows up to 64 outgoing sockets and starts at most eight simultaneous dials. These are resource limits on one participant, independent of community size.
- The receiver awaits each application handler and yields after 64 frames. The sender closes a slow link before its JavaScript write queue would exceed 8 MiB. Neighbours exchange inventories after reconnecting.
- A quiet peer sends a ping after 15 seconds. A peer with no valid frame for over 45 seconds disconnects. Retry backoff and alternate routes remain active.
- These bounds limit work and memory per link. They cannot prevent an invited member from generating unwanted activity, saturating a connection or filling a disk over time. No independent review has been performed.

## Verification

From the repository root, run the following command.

```sh
node --test test/transport.test.mjs test/link-security.test.mjs test/routing-live.test.mjs
```

The tests use throwaway keys and loopback sockets. They exercise peer pinning, TLS version and protocol agreement, wrong groups, missing certificates, sequence checks, oversized frames, a delayed application handler, relinking and a 16-peer conversation across a network split.

Implementation references include [Node’s TLS API](https://nodejs.org/docs/latest-v22.x/api/tls.html), [TLS 1.3 authentication](https://www.rfc-editor.org/rfc/rfc8446#section-4.4), [X.509 certificate syntax](https://www.rfc-editor.org/rfc/rfc5280#section-4.1) and [Ed25519 certificate identifiers](https://www.rfc-editor.org/rfc/rfc8410#section-3).
