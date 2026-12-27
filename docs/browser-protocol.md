# Browser peer protocol · Version 2

The Forum is one implementation. Other apps, sites and communities choose their names independently. The fields and encodings below determine compatibility.

Two people can exchange signed messages without running desktop software. Each pair has a chat and a board. They can connect directly on a private network, or exchange encrypted files with both devices offline. A file can carry the pair’s history or just the sender’s most recent messages. Neither path needs a shared account, directory, signaling server or relay.

The browser peer implementation is called **Pocket** in the source. It shares the [signed post format](../PROTOCOL.md#public-room-posts) and inventory messages with the desktop peer. Its identity store, room IDs and transport are separate. A browser contact card cannot join a desktop group or a website board. The 2.8.0 browser pilot adds a separate [three-person chat or board](#three-person-conversations). Members can pass along signed posts within that group. Pocket has no group election, mailbox relay, group discovery or automatic expiration of posts. The desktop client can also control a local desktop peer, which uses the [desktop protocol](../PROTOCOL.md).

## Which path should I use?

| Situation | Exchange | What can travel |
| --- | --- | --- |
| Both people have a private network and can leave the app open | Signed invitation, then a signed reply | Live WebRTC exchange plus missing chat and board posts |
| People can transfer files at different times | Each person approves the other’s signed contact card, then exchanges encrypted updates | Signed events, including replies. Each person exports an update to send their own changes. |
| Two saved contacts want to meet | Exchange introductions and approvals on live links with the organizer, together or at different times | Once all three join, share group posts on approved links or by encrypted file. |
| Both already know each other on a site offering [optional reconnection](#optional-same-site-exchange) | Both request a short-lived exchange, compare the code and approve | Same direct connection as QR or text. No posts travel through the helper. |
| Saved contacts on different networks have access to the same [private relay](#optional-live-relay) | Both select the site, compare the code and approve | Private chat and board. Both can also opt in to [pending invitations](#pending-invitations-over-a-relay) for this session. |
| Two members return to the same active group | Both choose Connect together from inside the group on 2.9 or later | Only that group’s posts, without creating a personal contact |
| Neither person can reach the other | Write locally | The device keeps its own changes until the next successful exchange. |

**Check the first contact independently.** A signature ties a record to a key. People may share a name or have several keys. Compare the signing key directly with its owner in person or through a separate trusted channel. Anyone can create a new identity. Treat a new key as a new contact. Share codes privately, especially when using a third-party messaging app or shared clipboard.

## QR and email

Select **Show QR code** for an invitation, reply or contact card. On the other device choose **Use an invitation → Scan QR code**. Use the camera or pick an image. The camera opens only on request. Keep codes private. Opening a scan follows the same review as pasting. Both people must still compare and approve the safety code for a direct connection.

The app can instead open a mail draft without an address. Names, public keys and connection details may be visible to email providers. For long codes, download and attach the file manually. An HTTPS invitation link still requires a recipient with access to that site. For a private site, exchange a file or QR code using the other person's own installation. The 15-minute lifetime applies across all carriers. For slower exchanges use cards.

A printable ASCII payload of at most 1,500 characters can go into a QR as-is. For longer or non-ASCII input, encode UTF-8 as unpadded base64url and slice the result into pieces of at most 1,400 characters. A narrow screen can use this multipart form for shorter inputs too. Keep the split fixed for the entire scan. If the part count changes between attempts, close and restart the scanner. Each code is `CRQ2.ID.NUMBER.TOTAL.DATA`. ID is the first 12 bytes of SHA-256 of the unsplit ASCII base64url string, encoded as unpadded base64url. Use decimal part numbers from 1 through TOTAL without leading zeroes. The reference reader supports up to 24 pieces. Use a file beyond that. Ignore duplicate copies, reject mixed IDs and validate the complete signed record before acceptance. The display code is separate from the safety code. QR images provide no secrecy.

## Encoding and keys

The following notation defines the exact bytes a second client needs.

- `J(x)` is the UTF-8 encoding of the compact JavaScript `JSON.stringify(x)` representation. Preserve array order, whitespace within strings, Unicode and the exact received spelling when checking a signature. No extra whitespace or final newline.
- `B(bytes)` is canonical unpadded base64url. Binary fields below are strings in that encoding. `H(x) = B(SHA-256(J(x)))`.
- `S(payload)` is the 64-byte Ed25519 signature of `J(payload)`, encoded with `B`. Use the sender’s signing key. A signed pair is the JSON array `[payload, S(payload)]`. Check exact array lengths and domain strings.
- A profile has four public fields. `id` is a 32-byte Ed25519 public key. `name` is the display name. `box` is an independent 32-byte NaCl box public key. `proof = S(["common-room.box.v1", id, box])` binds the two keys. Validate this proof separately from each enclosing signature.
- Received names must be nonblank, at most 64 Unicode code points and free of controls, surrogate code points, bidirectional control characters, line separators and paragraph separators. The reference client trims and normalizes new local names to NFC. The entry form may use a shorter limit. Treat text as data when displaying it.
- Pocket refuses its own signing or encryption key as a contact, an invalid box key that produces a zero shared result, and changes of name or box key under an already pinned signing ID. Keep the full public identity when approving a contact.

### Two rooms per pair

Sort both signing ID **strings** in ascending ASCII order. Use the encoded strings, without locale rules or binary decoding. Derive the room IDs independently for the two formats.

```js
members = [myId, theirId].sort()
chat  = H(["common-room.pocket.room.v2", members, "chat"])
board = H(["common-room.pocket.room.v2", members, "board"])
```

Each event is an object with exactly seven fields. The content has 1–2,000 UTF-16 code units and must contain non-whitespace text. Time is an integer count of milliseconds since the Unix epoch from 0 through 8640000000000000. A root has `parent = null`. A reply names a 32-byte event ID. Only attach a reply to a parent in the same room. Replies can arrive first.

```js
payload = ["relay.post.v1", room, author, time, parent, content]
event = {id: H(payload), room, author, time, parent, content, signature: S(payload)}
```

Require the room to belong to this pair, the author to be one of its two members, the hash to match and the signature to verify with that author’s key. Store each event ID once. Display events by ascending time and then ascending ID. Times come from participants’ clocks. A missing ID never commands deletion.

### Author updates on boards

The main client in 2.22.0 can show a signed correction at the head of a board topic. This optional convention adds no fields. After verification, look for a direct reply to a known root in the same board by the same signing ID. Its content must begin with the exact ASCII line `Topic update:` followed by one LF and a nonblank body. A matching reply written by hand has the same effect. Choose the greatest (time, ID) using the order above. Clock skew can affect this choice. Use the first line of the trimmed body as the new heading and show the rest beneath it.

Show the original on request and retain all replies, including earlier updates. Keep the original ID as the target of topic replies. A person sharing a single post sends only the selected event. Without the original, leave an update as an ordinary reply until the root arrives. Never infer permission from display names. A client that does not implement the convention simply displays the signed reply. This cannot retract a message or change anyone else's copy of the original.

### Interoperability example

The following record uses throwaway public identities. Recompute both room IDs, the event ID and the signature check. Changing the content invalidates the record.

```json
{
  "members": [
    "7CJKNmS2NrVP8qFNgnFMjmpAlcAdT3jsUzJfBih8l0A",
    "coZYMGmEV6iuDuaQZfvvrJBOPs-AwRimeD_3buUUVnE"
  ],
  "board": "OepJIgCpZjC3XuAbvU2JJtWRwXfvdAjsoJb_p0SGIRE",
  "chat": "M-Ppfzcy16dcfeQPjMvM6d6yu1kn8DSH6MOxJUsU-Sk",
  "event": {
    "id": "rTdUIGZ7HCww9CrQGjMl8g15_UQbsCie6dEPtPiTzM4",
    "room": "M-Ppfzcy16dcfeQPjMvM6d6yu1kn8DSH6MOxJUsU-Sk",
    "author": "7CJKNmS2NrVP8qFNgnFMjmpAlcAdT3jsUzJfBih8l0A",
    "time": 1770000000000,
    "parent": null,
    "content": "Meet at the footbridge?",
    "signature": "-jPhIskEaeoFTuFAiOME_NK2FvYwSX_p8AX6Wljt3eyn-M0b4cWkNEZMiIMtj2GmO55fFyas1j-TaNI0mOgPCA"
  }
}
```

## File exchange

### Signed contact card

```js
payload = ["common-room.pocket.contact.v2", id, name, box, proof]
card = "CRC2." + B(J([payload, S(payload)]))
```

The maximum input is 4,096 characters. The contact comparison code is the first 10 decoded bytes of the signing ID, rendered in uppercase hexadecimal and split into five groups of four characters. Compare all five groups with the other person. Underlying storage and signature checks always use the full signing ID. Verify the proof and the outer signature before showing the card for approval. A card contains public identity information. It has no network address, conversation history or expiration time. Pin each other’s cards once. An approved live pairing can also establish a contact.

#### Contact links

**Make a contact link** appends `#join=` and the unchanged `CRC2.` card to the browser’s HTTPS address at `/` or `/index.html`. It omits the query. QR codes and files still carry just the card. Share links privately. They also reveal the site, which the card signature does not authenticate.

For pasted links, accept a canonical HTTPS origin with an optional path of ASCII letters, digits and `-._~/`. Reject credentials, queries, control characters, repeated slashes in the path and `.` or `..` path segments. Verify the card offline without fetching the URL. Opening the link in a browser can load the site, so use a trusted installation.

Ask before saving a new contact. If the full saved profile matches, offer **Open conversation** or cancel. Never replace a saved identity or start a connection from the link.

### Encrypted message file

```js
domain = "common-room.pocket.exchange.v2"
plain = J([domain, from, to, events])
nonce = B(randomBytes(24))
cipher = B(nacl.box(plain, decode(nonce), recipientBoxPublicKey, senderBoxSecretKey))
payload = [domain, from, to, nonce, cipher]
file = "CRP2." + B(J([payload, S(payload)]))
```

Here `from` and `to` are signing IDs. The reference implementation uses TweetNaCl `box` with raw box keys, a fresh random 24-byte nonce per export and the combined authenticated ciphertext. The file limit is 2,000 events **and** 2,097,152 characters including the prefix and encoding overhead. These limits apply after selecting events. A direct connection can sync larger histories.

**Choose the size before exporting.** All three options use the same signed and encrypted `CRP2.` envelope.

- `book.packPost(roomId, postId, peerId)` looks up one stored signed event by its exact room and ID. Either pair member may have written it. Never accept supplied event contents, a post from the other room or an unspecified selection. Do not fall back to a broader export when the method is absent or fails.
- `book.pack(peerId)` exports the whole available chat and board for this contact, including both authors’ posts.
- `book.pack(peerId, {latest: 5})` exports up to five posts written by this device for this contact. The accepted counts are 1, 5 and 20. Combine both rooms, keep only events signed by this device and take the last N in time and ID order. Preserve that order in the file. If the sender has no posts or the option is invalid, the export fails. Omit the options argument for the full history.

With `{showRoom:true}`, the browser import methods return the post ID in `post` for a file with one verified distinct event, including a repeat delivery. Pair imports return its `room` and group imports already return the room as `id`. The receiving app can open the exact message without creating a duplicate.

A small update can carry a reply without its parent. Preserve the signed reply and wait for the parent in the same room. A later full file or live sync can fill gaps, including earlier replies. The file has no selection marker, automatic follow-up or deletion instruction. Repeated updates may overlap. Sending a file does not change what is retained on either device.

1. Require `to` to match this profile and `from` to be an approved contact. Verify the outer signature using `from`.
2. Open the box with the sender’s pinned public box key and recipient’s private box key. Verify the inner domain, sender and recipient match the outer values.
3. Check every event before importing any. Reject invalid fields, foreign rooms, foreign authors, bad hashes or bad signatures. A preview counts distinct event IDs, including previously stored items.
4. On approval, merge only missing IDs in one transaction. Reimporting the same file adds zero records. The file neither replaces an identity nor removes older events.

Observers can see signing IDs and file size. Exports have no expiry, revocation mechanism or forward secrecy against later compromise of either static box secret. A message file cannot restore a profile. Recipients can retain or redistribute what they receive.

## Owner backup

An optional offline migration format for the owner. Keep these files out of all invitation, update and peer synchronization paths. Never send one to a contact or upload it to a board. The [move guide](first-conversation.md#move-your-browser-profile) shows the user workflow. The [Python implementation](https://github.com/kafka-esq/the-forum/blob/main/interop/travel.py) preserves pairs, active groups, pending invitations and departures. The [terminal client](https://github.com/kafka-esq/the-forum/blob/main/interop/live.md) updates that encrypted format in its own working directory. A reader unable to preserve every record must refuse the file.

| Part | Encoding in order |
| --- | --- |
| Header | Five bytes `43 52 42 31 0a` in hex |
| Nonce | 24 fresh random bytes |
| Body | NaCl [secretbox combined mode](https://doc.libsodium.org/secret-key_cryptography/secretbox) over `J(record)`, 16-byte authenticator first |
| Recovery key, kept separately | 32 random bytes as 64 hexadecimal digits. Display in groups of eight. Accept either case and ignore ASCII whitespace in up to 256 input characters. |

Each new browser snapshot generates a fresh key. A tool editing an existing snapshot can keep its key but must choose a fresh random nonce for every output. Never derive a key from a person's name, invitation code or chosen password. Reject files larger than 16 MiB including the header. Require an exact header, successful authentication and a byte-for-byte compact JSON round trip before interpreting the data.

```js
record = ["common-room.pocket.backup.v1", created, lastTime, device, contacts, events, groups]
device = [owner, signingKey, boxSecret]
group = [id, state, targets, posts]
```

- Use integer milliseconds from 0 through 8640000000000000 for the snapshot time and last local posting clock. Preserve the clock across moves. Require it to cover every local post. A date is a display hint and cannot prove freshness.
- `owner` and each contact are four-field public profiles. Encode the 48-byte Ed25519 PKCS#8 private key and raw 32-byte box secret with `B`. Reproduce the owner's box proof and public box key from the private keys. Validate every pin, including the contact checks above. Reject duplicate contact IDs. An owner file preserves local contact choices. It cannot establish that someone else approved those choices.
- `events` contains the complete signed pair posts in local journal order. Derive both rooms per contact. Require each post's room and author to match an approved pair. Verify all signed events, including group posts. Reject duplicate event IDs and duplicate room IDs. A missing parent can arrive later.
- `groups` contains one row per group. For the organizer, save their private sorted roster in `targets` and the full local nonce in `state`, even during introductions. Guests use `targets = null` and the consent state they actually hold. Verify the [consent records](#consent-records), the local profile when disclosed and the organizer's contact pin for a guest. The organizer must retain both matching contact pins. Preserve a guest's separate personal contact choices. Accept group posts only after unanimous approval, in that group and by one of the three members. Use `[id, null, null, []]` for a local dismissal or departure. Never infer consent from a post.
- Maximum 500 contacts, 500 group rows including dismissals and 20,000 total posts. Refuse oversize profiles intact. Omit drafts, report flags, open links, preferences and the old local storage key.

In the browser use `await book.backupProfile()` to obtain `{bytes,key,info}`. Review with `await book.reviewProfile(bytes,key)`. On an existing profile this can only verify a backup for its owner. Show the returned name, fingerprint, time and counts. After confirmation call `await book.restoreProfile(bytes,key,info)` with the exact review object. A review permits one attempt for five minutes and is bound to the encrypted file digest. Cancel with `book.cancelProfileReview()`. Revalidate, seal under a fresh local key and check that all stores are empty inside the same write transaction that installs the data. Never merge, silently overwrite or automatically reconnect.

A copied identity can still sign. Local review, timing and duplicate checks cannot revoke it, merge later changes or tell which snapshot is newest. Use one active copy. The format provides no protection against a compromised client, screen capture or possession of both the key and file. The app cannot promise erasure of immutable strings or copies made by the runtime.

## Live pairing

Build an `RTCPeerConnection` with `iceServers: []`. The initiator creates one reliable ordered data channel labeled `common-room.v2`. Use no audio or video. Exchange the descriptions manually using the two signed codes below. Keep each original browser session alive until the exchange completes.

```js
payload = ["common-room.direct.v2", type, expires, previous, id, name, box, proof, sdp]
pair = [payload, S(payload)]
plainCode = "CR2.p" + B(J(pair))
gzipCode  = "CR2.g" + B(gzip(J(pair)))
```

1. The initiator sets `type = "offer"`, `expires = Date.now() + 900000` and `previous = ""`.
2. The recipient verifies the profile, signed code and expiry, confirms the contact and applies the remote offer. The recipient produces a fresh local answer with `type = "answer"`, the **same expiry** and `previous = H(offerPair)`. Hash the signed pair before compression or text encoding.
3. The initiator verifies the recipient, answer signature, expiry and offer digest before applying the answer to the same pending connection. A different or consumed invitation cannot accept the reply. Both clients can compare `H(answerPair)` as a session fingerprint.
4. A code is valid only before its expiration. Reject times more than 20 minutes ahead of the local clock. The initiator waits up to 45 seconds after applying the reply, bounded by the invitation expiry. The expiration limits connection setup. An established channel can remain open longer.

The input limit is 32,768 characters before removing whitespace. The decoded JSON may occupy up to 16,384 bytes after decompression. Support both formats when possible. Clients without gzip decoding need plain codes. The reference sender uses gzip when both compression stream APIs work and falls back to plain encoding if unavailable. It has no automatic capability negotiation.

The HTTPS client can share a link to its own page with the fragment `#join=<code>`. The underlying code contains only URL-safe characters. Read the fragment locally and remove it from the visible address. If a reply opens a different browser, paste it back into the original invitation tab. Plain-text files and copied codes contain the raw code, without a URL. The UI expects one uninterrupted code.

The codes are signed, readable session information. They include names, keys, local endpoint information, a certificate fingerprint and temporary ICE credentials. Never add private identity keys. Keep codes out of server logs and avoid publishing them. No STUN or TURN service is configured.

### Returning to a saved contact

The direct path under **Connect together** is an optional user interface over the same two signed descriptions. It requires two already saved profiles, two explicit starts and a working direct route. Use the existing invitation workflow with earlier versions. The manual path requires no additional services. Starting in 2.14 an operator may also offer the encrypted exchange below. It changes neither WebRTC messages nor group membership.

1. Locally select the other profile. Whichever signing ID sorts first sends the offer. Compare the canonical unpadded base64url strings in ascending ASCII order, case-sensitive, without locale sorting. The other side waits for the offer. This ordering only decides who shows a code first.
2. Keep the pending exchange tied to that selection. Accept only the expected kind of signed description and compare the remote signing ID, name, box key and proof against the saved profile before applying it. An unexpected link or reply in another tab must never switch this contact. QR and pasted codes follow the same checks. The sender verifies the reply belongs to the pending offer.
3. Require the same independent comparison and matching READY frames below. Recheck local storage and the saved profile at attachment. Never enroll or replace a contact on this path. Close or cancel ends a pending attempt. The reference client also cancels an unfinished attempt after 15 minutes.
4. A signed offer is readable and contains no recipient ID. Someone with a copy can inspect and attempt to answer it until it expires. Treat only a validated reply as a candidate for the selected connection. Closing ends this local attempt and cannot erase already shared codes.

### Optional same-site exchange

**Experimental, version 1.** This is a carrier for the signed codes above. Require explicit selection by each participant on each attempt, an existing pinned contact or existing member of one active group, and a trusted site. Never start on launch, navigation, group selection or reload. Accept no host URL from invitations or peer input. The reference site advertises support with `<meta name="forum-meet" content="1">` at its root. The static client does not advertise it. QR, pasted codes and encrypted files remain independent.

Use canonical unpadded base64url for binary fields. Compare the two signing IDs as above, assigning side 0 to the smaller ID. Reject matching signing IDs or box keys. Use a fresh attempt for each contact and group. Define `origin` as the exact serialized HTTPS origin with no path (HTTP loopback for local testing only), `room` as the active group ID or the empty string for a personal link.

1. Use the existing local box secret and pinned remote box public key with TweetNaCl `scalarMult`. Reject an all-zero result. Use those 32 bytes as HKDF input with SHA-256, salt UTF-8 `common-room.meet.v1` and info the UTF-8 compact JSON array `[origin,room,lowerId,higherId,phase,...arguments]`. Derive 96 bytes separately for each phase. Split into three 32-byte fields in order, the slot, side 0 sending key and side 1 sending key.
2. For each exchange choose a fresh random 24-byte nonce. Send a JSON object with exactly `slot` (encoded), `side` (number) and `data` (encoded concatenation of nonce and TweetNaCl secretbox output under this side’s sending key). Use same-origin `POST /meet`, `application/json`, no credentials, redirects or caching, maximum 45,000 bytes. Set the referrer policy to strict-origin. Send no raw names, keys, room IDs or descriptions.
3. Match opposite sides at equal slots. Hold a single unmatched request for up to 20 seconds, dropping on disconnect. On a match answer each request with status 200 and only the other side’s `{"data":"…"}`. Status 204 means no match, 409 means duplicate side, 429 means full. Only retry a 204 during phase 0. Fail closed on a malformed, oversized, unexpected or unauthenticated response. The packet before encoding occupies 72 to 32,808 bytes. Open it with the opposite sending key.
4. Phase 0 arguments contain only `floor(UnixMilliseconds/300000)`. Both send independent random 32-byte challenges. Reject identical challenges. Allow at most three attempts, recalculating the time window and generating a fresh challenge each time. For each later phase use the two encoded challenges as separate arguments in side order.
5. Phase 1 carries the signed offer from side 0 and exactly 32 zero bytes from side 1. Phase 2 carries exactly 32 zero bytes from side 0 and the signed answer from side 1. Encode the complete ASCII `CR2.g…` or `CR2.p…` string, appending zero bytes to the smallest multiple of 2,048 that fits, at most 32,768 bytes. Require canonical padding and exact placeholders. Apply all existing signature, pin, role, scope, description and response-binding checks. A challenge alone proves no new identity.
6. Stop on cancellation, loss of scope or request failure. The client bounds signaling and initial connection together at 90 seconds. Only offer comparison after completing all three exchanges and opening the direct channel. Require both approvals before reconciling any posts. A retry or manual fallback starts over.

The operator can correlate addresses, timing, sizes and identical first slots in a five-minute interval. Key compromise can expose recorded descriptions. Operator-supplied client code must itself be trustworthy. A meeting never establishes presence elsewhere, grants membership or authorizes sending posts. There is no offline queue. The original manual path works across sites and versions.

### Optional live relay

**Experimental, browser 2.16.** A site may opt in with `<meta name="forum-relay" content="1">` at the root. Each person must choose this route explicitly, including after a direct connection fails. Start with a saved, verified peer or two members of the same active group. Use the origin, room, IDs, side order and binary encoding above. A direct link and a relayed link are separate attempts. Never silently switch. There is no WebRTC description on this path.

1. For each round use HKDF-SHA-256 as above, but salt it with the UTF-8 domain `common-room.site-link.v1`. Use compact UTF-8 JSON `[origin,room,lowerId,higherId,...parameters]` as info. Split the 96 bytes into slot, side 0 key and side 1 key. Send the same three fields as above to `POST /relay` with the same HTTP and credential rules, an independent random nonce per request, at most 90,000 bytes of JSON and a packet of 72 to 65,576 bytes before encoding. Use opposite keys to send and open. Match only within this path. Require a 200 and a valid authenticated response except for the initial 204 retry below. A request times out on the host at 20 seconds and the client at 26.
2. **Hello.** The initial HKDF input is the same long-term box key agreement as for meeting. Parameters are `["hello",window]`, where `window=floor(UnixMilliseconds/300000)`. Exchange a fresh raw 32-byte NaCl box public key on each side. Only on 204 repeat this round up to two more times with a new key pair and recalculated window. Reject identical ephemeral keys and all-zero agreement results. Hash the compact UTF-8 JSON `[domain,origin,room,lowerId,higherId,window,lowerEphemeral,higherEphemeral]` with SHA-256. Ephemeral keys use base64url in signing ID order. Encode the digest as the session `binding`.
3. **Open.** For all subsequent rounds use the raw ephemeral X25519 agreement result as HKDF input. Parameters `["open",binding]` carry the raw 32-byte digest in each direction. Require equality. Discard the ephemeral secret. Bound initial connection to 85 seconds. Compare the first ten digest bytes as five hexadecimal groups of four characters through another trusted channel. Require local confirmation and matching `READY` with `binding` before exchanging history. Include `resume:1` and, for a group only, the chosen `room`. Never negotiate `groups:1` on this route. A personal link carries the pair’s chat and board, with an optional [exchange of pending decisions](#pending-invitations-over-a-relay). A group link can carry that one group’s posts only. Recheck the saved keys and membership before attachment.
4. **Transfer.** Open two independent streams. For each sending side start a counter at zero. Use parameters `["data",binding,sendingSide,counter]` and increment after each successful round, stopping before unsafe integers. The sender submits a compact UTF-8 JSON array of zero to 32 frame objects. Each frame fits 49,152 bytes. Pad the array with zero bytes to the smallest multiple of 256 that fits, up to 65,536 bytes. Send an empty array after ten idle seconds. The receiver submits 32 zero bytes on this slot, processes frames in order and then waits on the next slot. Reject unexpected contents, padding or order. A match proves only that a request waited. It gives no evidence the post reached storage. Limit the outgoing queue to 256 frames and 1 MiB.
5. **History.** Send `HAVE` inventories in pages of at most 128 IDs with an additional positive safe integer `page` starting at 1 and increasing across rooms and fresh inventories on this connection. Include a page for an empty room. Allow one page outstanding per direction. After processing the inventory and draining the missing-post requests, reply `{type:"NEXT",room,page}`. Advance only on the exact outstanding pair of room and page. A timed-out request can be retried at the next reconciliation. NEXT grants flow control only. Keep live announcements unnumbered and group adjacent announcements only within the same room. A new synchronization request during paging schedules one further pass. Direct transports retain their existing frames.
6. **Stop.** Cancel pending requests and discard the session immediately on failure, cancellation, shutdown or loss of scope. A deliberate disconnect can use the bounded closing exchange below. Never reuse a slot after an interrupted transfer. Reconnect with a fresh exchange and both approvals.

#### Ending a live site connection

Starting with 2.22.2, peers may include numeric `end:1` on the first matching relay `READY` in either scope. A missing field, a boolean or any other value leaves the existing timeout in place. Repeated approvals cannot change support for this session. Direct links keep their existing close behaviour.

Only after mutual approval and attachment, if both peers offered this option, an explicit **Disconnect** or `/quit` may send a final encrypted frame. Use `{type:"END",binding}` on a personal link or `{type:"END",binding,room}` for the active single group. Require the exact fields, current binding and scope. No reason, name or timestamp travels in the frame. Process any earlier valid frames in order. End only this session without an answering frame. The relay never receives a special cleartext request.

Stop local activity immediately and discard unsent work. If the local approval is still queued, close silently. Allow at most one second for the existing writer to finish an in-flight round and send the final frame alone in the next ordinary padded batch. Never start a second writer, retry a slot or submit a fresh batch of posts after disconnect. A lost connection, older client or closed tab may leave the other device waiting for its original timeout. A notice provides no evidence that a post arrived or was saved.

The helper forwards ciphertext, without durable storage. It can observe both addresses, correlate first slots for a five-minute window, estimate sizes and traffic direction, and interrupt traffic. A site able to replace the client could read its data. There is no independent review of this composition. Treat this as an experimental extension. The independent Python terminal in 2.16.1 supports the same exchange and inventory pages, including connection to a 2.16 browser or another terminal. The terminal obtains the site from a user-entered origin on each attempt. It initiates no discovery requests or background connections. The linked desktop does not implement forwarding.

#### Pending invitations over a relay

A saved pair can agree to exchange signed [consent records](#consent-records) on their personal relay. Each person chooses on every connection. This extends the encrypted frame exchange on `/relay`. It requires no new server capability, endpoint or file format.

| Local choice | First confirmation after comparing the code |
| --- | --- |
| Private chat and board, the default | `{type:"READY",binding,resume:1}` |
| Also exchange pending invitations and decisions with this contact | `{type:"READY",binding,resume:1,membership:1}` |
| One existing active group only | `{type:"READY",binding,resume:1,room}` |

Require the expected binding and scope. A personal confirmation has no `room` field. Use only the first matching `READY` from the peer. Enable this exchange only after both approvals and only when both personal relay confirmations carry numeric `membership:1`. Missing, boolean, string or unknown values leave the chat and board available without invitations. A repeated confirmation cannot upgrade the session. Ignore this capability on direct and single-group connections. Never set `groups:1` on a relay or retain the choice for the next session.

Send exactly `{type:"GROUP",state}` with the same verified records and recipient restrictions as [membership files](#membership-files). Omit the file envelope, local target list and all posts. Limit each exchange to the organizer and one pinned guest. Never route decisions between two guests on this relay, even if they have saved each other as contacts. Apply the following rules at attachment, during an authorized `RESYNC` and after saving a change.

| Sender | Eligible pending state for this recipient |
| --- | --- |
| Organizer | Send an offer with only the organizer’s records to a guest who has yet to introduce themselves. Never echo a two-person fragment. After both introductions, send the full roster and nonce only to a guest whose join is still missing. |
| Guest | Send nothing for viewing an offer. After local approval, return the two introductions to the organizer with the organizer’s join and `nonce:""`. Once the full roster arrives, send it back only after reviewing everyone and signing the local join. |

Verify every signature and saved profile before merging. Save a decision before announcing it to eligible connected contacts. Preserve local dismissals. A restored guest profile must still approve its own introduction and review the roster locally, even when another copy previously joined.

Do not enumerate completed memberships at attachment or on `RESYNC`. When a group first becomes active, the organizer can pass the final agreement to its guests and a guest whose own join completes the group can return it to the organizer. A member who already has the final agreement may also answer a verified pending state for that group. The organizer can answer a guest’s introduction or pending signed join. An active guest can answer a complete roster missing that guest’s join. A lone offer or a completed agreement never triggers a final reply.

Track at most eight distinct group IDs per organizer per connection across sends and receives. Allow later steps for tracked IDs. Coalesce repeated copies of the same visible introduction and join signers. Keep the separate limit of eight unanswered offers per organizer across sessions. To continue after an interruption or reach additional proposals, resolve outstanding invitations, reconnect with fresh approvals or send a membership file.

The pair’s only inventory rooms remain its chat and board. Even unanimous approval gives this relay no group post route. For group posts, [connect inside the active group](#connect-inside-a-group), use a direct link with negotiated group support or exchange encrypted group updates.

### Description handling

The reference filter in [direct.js](https://github.com/kafka-esq/the-forum/blob/main/src/direct.js) waits up to six seconds for ICE gathering. It canonicalizes the local SDP before signing and requires received SDP to equal its canonical form. Apply these rules before passing a verified description to the WebRTC implementation.

- Use printable ASCII and CRLF line endings, including a final CRLF. Begin with `v=0`. Each line starts with a lowercase letter and `=`, followed by at most 1,024 characters. Include a SHA-256 certificate fingerprint as 32 colon-separated hexadecimal octets.
- Use a single `m=application <port> UDP/DTLS/SCTP webrtc-datachannel` section. Replace each connection line with `c=IN IP4 0.0.0.0`. Remove `a=remote-candidates` lines.
- Keep 1–16 UDP host candidates using `a=candidate:<foundation> 1 udp <priority> <address> <port> typ host`. Strip trailing candidate attributes. Foundations use 1–64 ASCII letters, digits or characters from `_+/.-`. Priority has 1–10 decimal digits and port is in 1–65535.
- Accept a single local mDNS label ending in `.local`, loopback, private IPv4, IPv4 link-local, shared IPv4 in `100.64.0.0/10`, IPv6 unique-local or IPv6 link-local. Discard other candidates. The browser must still be able to reach the endpoint. Address filtering alone cannot prove proximity or trust.

### Confirm before synchronization

An open channel first enters a comparison step. Compute `binding = H(answerPair)`. Show the first 10 decoded bytes of this **session digest** as five groups of four uppercase hexadecimal characters. The session comparison changes with each new pairing. Ask the two people to compare all five groups directly. On a mismatch, close the session.

Each client sends the following control message over the channel only when its own user confirms the match. Include the full 43-character base64url digest, preserving case.

```js
{type:"READY", binding}
```

On a direct personal connection, clients opting into shared group synchronization send `{type:"READY", binding, groups:1}`. Enable group frames on this connection only if both sides advertise the numeric value `1`. Use the first matching confirmation from the peer. A missing or unknown value keeps the connection pair-only. Reject a `room` field on a personal connection.

Require local approval **and** a matching incoming `READY` before attaching the remote contact or synchronizing any history. A remote confirmation can arrive first. Close on a mismatched binding or premature conversation frames. This control step belongs to [the client](https://github.com/kafka-esq/the-forum/blob/main/src/client.js) above the WebRTC transport and storage modules. An alternate client must implement it to work with the supplied interface.

### Live interoperability in 2.15

A second implementation can participate by implementing the above exchange. Python and the reference browser use manual codes and each performs independent verification and approval. The [Python implementation](https://github.com/kafka-esq/the-forum/tree/main/interop) uses a blank Chromium page only for WebRTC. It advertises `resume:1` on personal and group links. The 2.17 terminal offers `groups:1` only when the user selects **Connect and sync shared groups** for a saved direct contact. Earlier terminals and the default personal route omit it. Check the first matching confirmation on both sides. New contacts, single-group sessions and links via the site never negotiate this option in the terminal. An existing group member can instead choose a group-specific link. Never interpret a working personal link as permission to sync group history. No wire changes are required.

### Synchronizing a connected pair

Send one UTF-8 JSON string per [WebRTC data channel](https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel) message. Use the [common inventory frames](../PROTOCOL.md#catching-up) with the room IDs above.

```js
{type:"HAVE", room, ids:[id]}
{type:"WANT", room, ids:[id]}
{type:"EVENT", room, event}
```

Exchange inventories in both directions after attachment. Announce each room, including an empty list for an empty room. Each list holds up to 128 IDs. Request missing IDs and return one signed event per available ID. The reference receiver allows 16 requests in flight and up to 16,384 waiting IDs per link. It releases slots as writes complete or after 20 seconds. Repeating the inventory after interruption recovers gaps. An exceptionally large backlog may need multiple passes.

The reference transport accepts frames up to 48 KiB. At 1 MiB of buffered data, the sender holds up to another 1 MiB or 256 frames locally. At 512 KiB or less it drains the queue in order. Overflow or a 15-second stall ends the connection. Re-pair to repeat the inventory. It processes incoming frames serially and fails the link on more than 256 queued frames, invalid JSON or an unhandled receive error. Neither a local save nor a queued send confirms remote receipt. The channel uses WebRTC transport encryption. The signed posts themselves contain readable text at the endpoints.

### Resuming a live connection

A saved contact identifies a person’s profile. A WebRTC link supplies a temporary route. The two approvals authorize one connection and its original scope. Never persist or reuse the offer, reply or session approval as a way to open a new channel.

Both sides may include numeric `resume:1` in their first matching `READY`. Preserve the original scope and any negotiated direct `groups:1` or relay `membership:1` permission. After mutual approval on that live connection, peers supporting this option may ask for an inventory in the other direction.

```js
{type:"RESYNC", binding}        // personal link
{type:"RESYNC", binding, room}  // link limited to one group
```

Use the original session digest and exact scope. Ignore unsupported requests, a mismatched binding, a missing or wrong group, or a room on a personal request. Recheck stored membership. Respond only with the ordinary synchronization for this link. Never answer a request with another request. The reference client coalesces outgoing requests and responses independently to at most one of each per five seconds, retaining one trailing attempt.

- A transient disconnected route pauses outbound delivery and request timeouts for up to 45 seconds while the original channel stays open. The comparison step still requires both approvals. A failed, closed, timed-out or explicitly disconnected channel cannot resume.
- When the route recovers, the page returns from the background or the browser signals connectivity, refresh storage, retry outstanding missing IDs and repeat the approved inventory. Preserve waiting requests. A wake-up alone cannot add a contact, start an offer or expand the audience.
- Ask the peer to do the same only if it negotiated the option. Older peers still receive ordinary inventory. A missed announcement in the other direction can require another sync. A closed link needs a fresh exchange or an encrypted file. There is no background discovery service.

The Direct module exposes `info().interrupted` and `onInterrupted(boolean)`. Binding, channel and status stay unchanged during a pause. The reference owner calls the attachment’s `pause()` and resumes with `book.sync(id,true)` or `book.syncGroup(room,id,true)` once the route is healthy. Detach on terminal closure.

### What a copy report means

Announce a post with `HAVE` only after committing and checking it locally. This includes a post received from the connected peer. When a validated inventory contains the exact room and ID of a post written here, the sender can record a local flag. An approved import of the original signed post from an authorized peer can supply the same evidence, even without adding a new row. Ignore previews, sends, requests, connection state and unrelated IDs. An inventory is a peer’s assertion. A peer might know the ID without holding the text.

The Forum exposes `book.hasCopy(roomId,postId)` for the current browser profile’s posts. It stores sealed flags keyed by room and event ID in the device store and a bounded revision hint for adjacent tabs. Failed writes leave the status unconfirmed. A reported copy can disappear. The flag carries no read time, reporter identity, count or power over the post. A local group departure removes its flags. This feature introduces no receipt frame or change to signed content.

## Three-person conversations

A group has exactly three profiles and one fixed format. The organizer chooses two saved contacts and a title. Both guests see the title in their offers, so leave identifying details out of it. Each guest separately authorizes sharing their profile and then decides whether to join after seeing everyone. Reusing a profile links that identity across conversations. Membership never adds a personal contact.

### Consent records

Send a JSON object `{type:"GROUP", state}` on a compatible approved link. Use exactly these fields for the state, each record and each profile. In the formulas below, `S_p` uses the signing key of profile `p`.

```js
state = {id, creator, name, format, nonce, introductions, joins}
p = {id, name, box, proof}  // member fields, independent of the group ID and title
P = p => [p.id, p.name, p.box, p.proof]
id = H(["common-room.pocket.group.v1", nonce, creator, name, format, roster.map(P)])
introduction = {profile:p, signature:S_p(["common-room.pocket.introduce.v1", id, creator, name, format, P(p)])}
join = {id:p.id, signature:S_p(["common-room.pocket.join.v1", id, p.id])}
```

- `creator` is the organizer’s signing ID. Use `"chat"` or `"board"` for `format`. Require trimmed NFC names with the character exclusions above, 1–40 Unicode code points for the title and 1–64 for each profile.
- Sort the three profiles in `roster` and both record arrays independently by ascending ASCII signing ID. Reject duplicates, unknown signers, reused box keys, noncanonical box keys and all-zero shared results. Verify each profile proof and signature. Match the sender to the saved contact on this link.
- The organizer generates `nonce = B(randomBytes(32))`, computes the group ID and signs both records. Keep the target list local. Each offer carries only the organizer’s two records and `nonce:""` in place of the secret nonce. Accept a new offer only from its organizer. Pocket retains up to eight unanswered offers per organizer.
- Send no group response just for reading an offer. On approval a guest returns the same partial state with their own introduction added. Before all three introductions exist, include only the organizer’s join, omit the other guest’s profile and keep the nonce field empty on the wire. The organizer checks guests against the original list. A guest cannot verify the complete roster commitment at this stage.
- The organizer sends all three introductions and the original nonce once both guests agree. A guest must have authorized introduction and receive the first complete roster from the organizer. Recompute the ID from the introduced profiles and verify the local profile. Show all three profiles before adding the guest’s join signature.
- Merge verified records by signer for the same proposal. Reject conflicting profiles or changed terms. Preserve prior approvals when replaying older states. On direct links with negotiated group support, resend current state on reconnection and after changes. On personal relays follow the narrower [pending invitation rules](#pending-invitations-over-a-relay). Require all three introductions and all three joins locally before exchanging inventory, writing posts or accepting updates.

The browser and terminal store a decision before announcing it. If an old profile is restored before its local join, a later signature returned by a peer does not replace a fresh roster review in that profile. Ignore posts until the local decision is recorded. After rejoining on a direct link with group support, the terminal can use a negotiated `RESYNC` to request inventory missed while awaiting consent. Restoring an old copy cannot recall earlier disclosures or restore later local dismissal markers. Use one active copy.

### Membership files

Version 2.18 lets saved contacts exchange exactly one visible consent state without a live link. This is optional. Earlier clients can still exchange live `GROUP` frames. Neither an ordinary contact card nor a group post file can convey membership.

Reuse the [three-person consent records](#consent-records) and the signed NaCl box envelope for one recipient. `from` and `to` are distinct signing IDs. Verify the complete saved profile, including its encryption key and proof. Use the sender’s secret box key, the recipient’s pinned public box key and a fresh random 24-byte box nonce. This nonce is separate from the organizer’s roster nonce.

```js
domain = "common-room.pocket.group-consent.v1"
plain = J([domain, from, to, state])
payload = [domain, from, to, B(boxNonce), B(ciphertext)]
file = "CRJ2." + B(J([payload, S(payload)]))
```

- Encode as compact UTF-8 JSON, preserving object field order with no duplicate keys. Use unpadded base64url. Limit the ASCII code including the prefix to 16,384 characters. Allow surrounding ASCII whitespace within a total of 16,512 bytes. Require the exact array lengths and the same domain and endpoints inside and outside. Check the recipient and pinned sender, verify the envelope signature and open the box before processing the records.
- Only the organizer can issue an offer. Send it to one of the two pinned targets. Omit the local target list and posts. Until both guests have signed introductions, omit the other guest and use the empty string for the roster nonce. A guest may reply only to the organizer with the organizer’s records and the guest’s signed introduction. Once all introductions exist, share the full state with the nonce. A full guest reply must include that guest’s signed decision to join. Never exchange these files directly between guests.
- Preview the proposed merge without saving it. After explicit confirmation recheck the original bytes, saved profiles and latest group state, including local dismissal and the per-organizer invitation limit. A preview is never consent to disclose a name or to join. Verify each signature even on a replay. Keep existing decisions on older valid records. Require local approval for the guest’s own introduction and join. Never apply a newer copy of that guest’s join to bypass roster review on a restored device.
- An organizer can resend the final agreement to either guest. A group can be active on only one device while the others wait. Membership files provide no receipt or delivery service. An active group can separately exchange posts via `CRG2.` or an approved link. Public sender and recipient IDs, timing and approximate file size can link people across transfers. Use a private channel. Anyone with a copy of the relevant private keys may be able to read recorded files.

### Group delivery and departure

On personal direct links with negotiated `groups:1`, send the consent state before the group inventory. Use the group ID as `room` in the ordinary signed events and inventory frames. Keep group history separate from each pair’s two rooms. Send to approved connected members only. Require both the immediate sender and the event author to belong to the group. Any member can forward another’s verified event. After activation the guests can continue without the organizer through a separately approved single-group link, a direct personal connection with group support or encrypted files.

For a file, use the encrypted message envelope above with these substitutions. Generate a fresh box nonce for every file.

```js
domain = "common-room.pocket.group-update.v1"
plain = J([domain, from, to, id, events])
file = "CRG2." + B(J([payload, S(payload)]))
```

Include posts from this group only. Use `book.packGroup(roomId, peerId)` for available history or `book.packPost(roomId, postId, peerId)` for a single original signed event. This may be a reply or another member’s post. Leave other messages out, including parent text. The member receiving a file may sync that event with the rest of this group. Sending one encrypted file never makes a group post private. Apply the same size limits, signature checks and privacy cautions as for `CRP2.`. Require distinct sender and recipient profiles in this active group. Use their roster keys even if they have no personal link. Verify the inner identifiers and every author, room and event before approval and merge. A file cannot convey membership. Pair files never contain group posts.

Leaving or declining deletes local group state and history and keeps a dismissal marker to ignore replays. It sends no notice, revokes no signatures and cannot erase other copies. To change membership, start a new group.

### Connect inside a group

In 2.9 two members who already hold the complete, active group can connect without a personal contact. Each selects the same group and the other member locally. Verify the active roster and exact public profile, including the name, ID, box key and proof. Use the order of signing IDs from [returning to a saved contact](#returning-to-a-saved-contact). This path never sends an invitation to join a group.

Use the same WebRTC data channel, description checks, expiry, compression, code prefixes and offer/answer sequence as [live pairing](#live-pairing). Both offer and answer change as follows. Here `id` is the signer's ID and `room` is the canonical 32-byte group ID encoded as base64url.

```js
payload = ["common-room.direct.group.v1", type, expires, previous, id, name, box, proof, sdp]
pair = [payload, S([...payload, room])]
```

Only the nine payload fields and the signature travel in the code. Append the locally selected group ID as the tenth field **only** when signing or verifying. Compute `previous = H(offerPair)` on the answer and `binding = H(answerPair)` on the session using the transmitted pairs. Reject a different domain, group or signer before applying a description. Never retry a failed group code as a personal connection. The code exposes the sender's profile and connection details. A party who knows a candidate group ID can check whether the signature matches it.

Show both the chosen member and group at comparison. After local confirmation send `{type:"READY",binding,room}` over the channel. Require the same room and binding from the other party. Recheck the active roster before attaching. Carry only `HAVE`, `WANT` and `EVENT` for this room. Exclude consent records, personal data and other rooms. Use separate request queues per group and remote member. Reply on the requesting link. Newly stored group posts may travel over any other independently approved link to that group's members.

A disconnect ends this link only. A local group departure must also end this group’s links in other tabs. Verify persisted membership on refresh and before serving requests. Existing personal connections remain separate.

## Building another client

An independent implementation can start with signed cards and encrypted files. Test the example above and the complete file round trip before adding live transport. Use established implementations of Ed25519, SHA-256 and NaCl box. Keep parsing, signature checks, membership and user approval separate.

The reference browser modules share a scope with [core.mjs](https://github.com/kafka-esq/the-forum/blob/main/src/core.mjs) and the bundled TweetNaCl dependency. [pocket.js](https://github.com/kafka-esq/the-forum/blob/main/src/pocket.js) is the storage and per-contact protocol layer. [direct.js](https://github.com/kafka-esq/the-forum/blob/main/src/direct.js) handles signaling and the channel.

| Call | Behavior |
| --- | --- |
| `await openPocket({onChange})` | Open the profile and verify saved history. Use `self()` and `contacts()` to render current public profiles. |
| `await register(name)` | Create one identity in an empty browser store. A second tab cannot overwrite it. |
| `await makeCard()`, `await readCard(code)`, `await add(profile)` | Export, preview and explicitly pin a contact. |
| `room(peerId, format)`, `events(peerId, format)`, `await post(peerId, format, text, parent)` | Look up a room, read ordered events and commit a new signed event. Omit the parent for a root. |
| `await packPost(roomId, postId, peerId)` | Send one selected event to a contact or active group member. The current room determines the admission rules, keys and envelope. |
| `await pack(peerId)`, `await unpack(code)`, `await importPack(code)` | Export, preview and merge. Import returns `{profile, count, added}`. |
| `createDirect({sign: book.sign, onFrame, onStatus})` | Create a link. Keep the signer private to trusted client code. Preview a code with `await readDirect(code)` before accepting it. |
| `await link.offer(book.self())`, `await link.answer(code, book.self())`, `await link.accept(reply)` | Produce the invitation, create a reply on the other device, and consume it on the original device. |
| `await book.attach(profile, link.send, groups)` | Pin an approved profile and attach its channel. Pass `true` only for negotiated group support. For an existing pin use `book.attachSaved(peerId, profile, link.send, groups)`. Keep the returned detach function. Queue incoming frames until attachment finishes. |
| `await book.attachSaved(peerId, profile, send, false)` on a relay | Set `send.paged = true` for relay inventory. Set `send.membership = true` only after [both approvals](#pending-invitations-over-a-relay) for this connection. Use a fresh send function for each connection. |
| `await book.receive(peerId, frame)`, `await book.sync(peerId)` | Deliver each frame with the authenticated peer ID and start inventory exchange. Never derive the peer ID from an incoming frame. |
| `groups()`, `await newGroup([id1, id2], name, format)` | List proposals and active groups, or create a proposal and return its ID. |
| `await introduceGroup(id)`, `await joinGroup(id)`, `await leaveGroup(id)` | Authorize introduction, accept the reviewed roster, or dismiss locally. |
| `createDirect({sign, onFrame, onStatus, scope:room})`, `await readDirect(code, room)` | Produce and verify group descriptions. Omitting the scope selects the personal format. |
| `await checkGroupMember(room, id, profile)`, `await attachGroup(room, id, profile, send)` | Check the active member and attach only after both confirmations. Retain the returned detach function. |
| `await syncGroup(room, id)`, `await receiveGroup(room, id, frame)` | Exchange inventory for this room with the authenticated member. Derive both IDs from the approved session. |
| `groupEvents(id)`, `await postGroup(id, text, parent)` | Read or write within an active group. |
| `await packConsent(id, to)`, `await unpackConsent(code)`, `await importConsent(code)` | Export a membership file, preview, then merge after approval. Preview and import report the group ID, title, format, sender profile and whether the file adds any decisions. |
| `await packGroup(id, to)`, `await unpackGroup(code)`, `await importGroup(code)` | Export to one member, preview, then merge on approval. |

Link states are `idle`, `waiting`, `connecting`, `connected`, `closed` and `failed`. Handle the session comparison and both READY confirmations before attaching. The raw transport alone opens the channel without this UI step. Call the detach function on closure or failure. Use `link.close()` and `book.close()` on teardown. An app can keep separate link instances for separate contacts.

## Local storage and compatibility

Use a dedicated, trusted HTTPS origin and a modern browser with [Web Crypto Ed25519](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey) and [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API). Loopback is useful for development. Support for downloaded files, installation, persistent storage, network permission and background activity varies. Decide which installed app or browser profile to keep **before** creating a long-lived identity. A new origin or separate browser storage container can create another identity.

The browser stores one identity in IndexedDB database `common-room-pocket-v2`. The device record includes signing and box secrets, an archive key and a public profile. The contact store holds public profiles keyed by signing ID. Each journal row has an increasing sequence number, unique event ID, contact ID, random nonce and NaCl secretbox ciphertext. Group records and events use separate secretbox ciphertexts in the device store. Group IDs, event IDs and counts can be visible in storage. Tabs reserve posting times transactionally. BroadcastChannel signals a refresh without copying messages, and returning to a visible tab triggers another read.

Room navigation hints in localStorage consist of the last selected room ID and a board preference keyed by the derived board ID. They can reveal usage patterns. They are optional and never authorize access. Two tabs in the same storage partition can exchange updates through the same journal. A tab without its own link can post through another tab. An approved file with new records in one room opens that room. Otherwise the app returns to the last room for this contact, defaulting to chat.

**Protect the entire browser profile.** Keys share the storage origin with ciphertext. Other scripts served from that origin, a compromised update or someone controlling the browser can read messages or act as the user. Do not host unrelated scripts alongside this client. Clearing site data, private mode or [browser eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction) can permanently remove keys. Only a previously saved [owner backup](#owner-backup) and its recovery key can restore an independent browser profile. There is no reset service. The local journal grows with use and reload verifies stored events. Long histories can slow startup or exhaust quota.

Direct sessions require WebRTC, working local UDP routes and often mDNS. Guest Wi-Fi isolation, firewalls, sleeping devices and browser restrictions may block them. Keep both apps awake during sync. For saved contacts try Connect together after an interruption, or use a fresh invitation or an encrypted file. There is no automatic internet traversal, background push or guaranteed delivery. This implementation has received no independent security audit.

### Full shutdown

Quitting ends a live link. Reopen the same installation and browser storage to recover the identity, last room, contacts, posts and any opted-in drafts. A fresh connection still requires mutual confirmation. A sleeping tab, an exited browser, an evicted origin and a lost device are different recovery cases.

The independent browser peer keeps drafts off by default. With consent, store a sealed local record for the owner and exact room with its text and immediate reply target. Check current consent, group state and the previous draft revision in the same transaction as a write. Clear only a matching local draft as part of the successful outgoing post. Disabling storage deletes draft rows. A stale tab cannot restore them with an old consent token. Drafts cannot be sent automatically or included in an exported profile.

## Reproduce the browser checks

From a Git checkout, install the locked dependency with `npm ci --ignore-scripts`. The portable source bundle already contains it. Use Python with Playwright and a Chromium executable. Set `CHROMIUM` to the executable path or use Playwright’s installed Chromium.

```sh
python3 -B browser-tests/direct.py
python3 -B browser-tests/pocket.py
python3 -B browser-tests/copies.py
npm run build:web
python3 -B browser-tests/travel-storage.py
# Live and offline Python clients also need POSIX, Python cryptography and libsodium.
python3 -B -m unittest discover -s interop -p 'test_*.py'
python3 -B browser-tests/live-interop.py
python3 -B browser-tests/live-terminal.py
python3 -B browser-tests/travel.py
python3 -B browser-tests/group-travel.py
python3 -B browser-tests/one-post.py
# Use two extracted website builds for the interrupted-upgrade check.
# python3 -B browser-tests/profile-upgrade.py /path/to/2.15/web /path/to/2.16/web
python3 -B browser-tests/resume.py
python3 -B browser-tests/cold-start.py
python3 -B browser-tests/web-drafts.py
python3 -B browser-tests/follow.py
python3 -B browser-tests/return.py
python3 -B browser-tests/together.py
node packaging/build-web.mjs
python3 -B browser-tests/meet.py
node bench/meet.mjs
python3 -B browser-tests/relay.py
python3 -B browser-tests/group-relay.py
python3 -B browser-tests/relay-invitations.py
python3 -B browser-tests/relay-pages.py
# New Python relay clients need aiohttp, cryptography and libsodium on POSIX.
python3 -B browser-tests/relay-terminal.py
python3 -B browser-tests/relay-interop.py
python3 -B browser-tests/relay-membership-interop.py
# These local HTTPS checks use OpenSSL.
python3 -B browser-tests/contact-link.py
python3 -B browser-tests/relay-cards.py
# Linux, with a disposable local certificate from OpenSSL.
python3 -B browser-tests/relay-https.py
# Install the matching Playwright engines before these private browser trials.
python3 -B browser-tests/relay-host.py chromium
python3 -B browser-tests/relay-host.py firefox
python3 -B browser-tests/relay-host.py webkit
node bench/relay.mjs
python3 -B browser-tests/groups.py
python3 -B browser-tests/group-chat.py
python3 -B browser-tests/group-sync.py
python3 -B browser-tests/group-return.py
python3 -B browser-tests/last-room.py
python3 -B browser-tests/qr-grid.py
```

The tests create disposable browser contexts. The default fixture supplies an actual local UDP socket’s loopback address when the test machine cannot enumerate adapters. The channel itself uses real WebRTC. Set `NATIVE_LAN=1` to omit the fixture on a machine with accessible network adapters. These scripts exercise a single host. They cannot establish reliability across physical phones, networks or operating systems.

The recovery check simulates route and page visibility events over a real local channel. It withholds one announcement and one request to exercise repair. The copy check aborts real IndexedDB writes, tests a 40-post partially completed download without a second inventory and suppresses a departure signal to a stale tab.

The direct and Pocket module tests bypass the user interface and its manual READY confirmation. The direct test checks signed pairing, a mismatched reply, tampering, expiration, ordered messages, closure and a new session. The Pocket test uses three identities and a second tab for one identity. It checks encrypted file import, all three small handoff sizes, replay, later arrival of a missing parent, rejection of foreign records, storage across reload and simultaneous writes. A 310-message backlog spans three inventory pages, followed by live posts in both directions.

The UI tests use the normal comparison controls. They cover simultaneous starts, cancellation, a stale reply, a different identity with the same name, fallback invitations, cross-tab posting and returning to a board. The group checks exercise the two consent steps, separate pair histories, group chat replies, a shared board, departure and encrypted updates with the organizer offline. Returning members also try codes from two boards with identical names. The tests check that a personal chat, another board and a draft stay separate. The grid check reads screen captures through the actual photo input at four viewport widths and three pixel ratios. It cannot reproduce glare, movement, lens focus or a physical phone’s camera permissions.
