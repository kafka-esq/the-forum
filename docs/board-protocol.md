# Website board API

A client can read and write a website board without running the desktop app. The [board service](../board/server.mjs) stores one forum. It accepts the same signed text event as the [peer protocol](../PROTOCOL.md#public-room-posts) and adds a signed display name. A board has its own room ID, membership controls and storage. Publishing to it does not send a post to a private group.

For installation and embedding, see the [board guide](../board/README.md). For an independent client, start with the following HTTP contract.

## Connect

Use the board’s origin. The server checks the Host header and any supplied Origin header against the configured origin. Browser code making direct API requests must run on that origin. A site allowed to embed the board can display its iframe. Only [public following](#public-following) allows cross-origin reads when both publication options are enabled. Treat scripts served on the board’s own origin as trusted.

Private boards require `Authorization: Bearer <board code>` on **both** operations. Keep this shared code out of URLs, page markup and logs. Open boards omit that requirement. A separate writer allowlist, if configured, applies to either mode.

Anyone who can read a board can see names, signing public keys, message text, reply relationships and times. The operator can read stored posts and can omit or reorder them. A valid signature authenticates a particular record. It cannot establish completeness of the forum, identity of a human or exclusive ownership of a display name.

## Read topics and replies

Use `GET /posts?after=0` for the first page. A successful response contains these fields.

| Field | Meaning |
| --- | --- |
| `room` | Board ID. Bind local state to the origin and this ID. |
| `title` | Current board title for display as text |
| `publicAccess` | True if reading requires no board code |
| `restricted` | True if writing requires an approved author key |
| `posts` | Up to 100 rows, in insertion order |
| `next` | Count of rows consumed through this page |
| `total` | Count available when the response was built |

Use the returned `next` as the next `after`. Advance after verifying and processing a page. When `next === total`, check that cursor later for new posts. The cursor counts rows, so timestamps do not determine page order. An invalid cursor is rejected. If the operator restores a snapshot or changes the board, fetch from zero and recheck the room before reusing drafts or cached records.

## Public following

A site must explicitly set both `BOARD_OPEN=yes` and `BOARD_FOLLOW=yes`. Existing sites default to no feed. On a successful ordinary `GET /posts`, an enabled site returns `X-Forum-Follow: yes` without changing the body expected by older readers. Board embedding permissions are independent.

A reader makes an anonymous `GET /feed?after=0` on the exact HTTPS origin provided by the user, with HTTP allowed only for loopback development. The response uses the same fields and paging rules as `GET /posts` plus `follow: true`. Require both this flag and `publicAccess: true`. Only successful feed reads carry `Access-Control-Allow-Origin: *`. The service rejects credentials on that route. Never forward credentials, use cookies, follow redirects or send private conversation state. Preview each subscription before saving. Do not enumerate servers.

Pin the origin and room together. Verify each event, byline and parent in order, including on offline reload. Save a complete verified update atomically. The reference reader restarts at `max(0, count - 1)`, checks the overlapping row and stops at the first page's total even if more appear later. A reset, missing boundary, new room or failed page leaves the prior local view intact. An unchanged boundary cannot prove that the server retained earlier rows. Responses are bounded to 2 MiB per page and 128 pages per refresh of each board. See [device limits](website-boards.md#privacy-and-limits).

For each board order topics by latest arrival in the journal, then take one topic from each board in turn. Ordering boards is a local choice. To reply, open the exact site in a new tab without an opener or referrer. Use the fragment `/#reply=<room>.<event-id>` with the selected post's own ID. Strip the fragment after opening. Recheck publication, room and the exact target before showing the composer. Require an explicit post on that site. A link never conveys a credential, draft or approval to send.

## Write a post

Send `POST /posts` with the exact media type `Content-Type: application/json` and the board’s exact `Origin`. Browsers set Origin automatically for same-origin POST requests. Native clients supply it explicitly. A request carries a single JSON row of at most 16,384 bytes.

Set `X-Forum-Audience` to `invited` or `public` based on the last audience the writer saw. The server checks this before appending. For earlier clients it treats a supplied board credential as an expectation of invitation-only access. Open-board clients should omit the code. If access widens while a draft is open, keep the text local and request explicit confirmation before submitting it publicly. This check prevents accidental publication on a cooperating server. The operator receives the request and can still read a rejected submission. Changing a board to public exposes its existing history.

Each row has three fields.

- `event` has exactly the seven fields `id`, `room`, `author`, `time`, `parent`, `content` and `signature`. Use the board’s room ID and the author’s Ed25519 public key. For a topic, `parent` is `null`. For a reply, use a previously accepted event ID in this board. The bundled client groups replies under their root topic.
- `name` holds 1–32 Unicode code points, starting with a letter or number. Subsequent characters may be letters, marks, numbers, spaces, underscores, periods or hyphens.
- `proof` is the author’s Ed25519 signature over the byline bytes below. It binds the display name to this particular event.

The event text must contain a non-whitespace character and fit within 2,000 UTF-16 code units. The time is a nonnegative integer in Unix milliseconds. The server rejects new posts dated more than five minutes ahead of its clock.

For clients in other languages, use unpadded base64url for all binary fields. Encode the arrays below as UTF-8 bytes of compact JavaScript `JSON.stringify` output in exactly this order. Hash the post bytes with SHA-256 to produce `id`. Sign the same post bytes with Ed25519 to produce `signature`. Sign the byline bytes with the same key to produce `proof`.

```js
['relay.post.v1', room, author, time, parent, content]
['common-room.byline.v1', room, id, name]
```

Successful writes return HTTP 200 and `{"id":"…"}`. To retry an uncertain delivery, resubmit the **same signed row**, including the original timestamp. A repeated accepted ID yields the same ID without another append. The first stored byline remains. Re-signing the post at a different time creates a separate event.

## Build an alternative client

The board serves the shared [codec](../src/core.mjs) at `/core.mjs`. The following functions work in an ES module on the board origin. A Node.js client can import from the source checkout instead. It needs a runtime with Web Crypto Ed25519 support.

```js
import { newIdentity, signPost, verifyPost, relayDecode, relayEncode } from '/core.mjs';

function byline(event, name) {
  const fields = ['common-room.byline.v1', event.room, event.id, name];
  return new TextEncoder().encode(JSON.stringify(fields));
}

async function prepare(identity, room, name, content, parent = null) {
  const event = await signPost(identity, room, content, parent);
  const key = await crypto.subtle.importKey(
    'pkcs8', relayDecode(identity.secret), 'Ed25519', false, ['sign']
  );
  const proof = relayEncode(await crypto.subtle.sign('Ed25519', key, byline(event, name)));
  return {event, name, proof};
}

async function check(row, expectedRoom) {
  const event = await verifyPost(row.event);
  if (event.room !== expectedRoom) throw Error('Wrong board');
  const validName = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{0,31}$/u;
  if (typeof row.name !== 'string' || !validName.test(row.name)) throw Error('Invalid name');
  const key = await crypto.subtle.importKey(
    'raw', relayDecode(event.author, 32), 'Ed25519', false, ['verify']
  );
  const valid = await crypto.subtle.verify(
    'Ed25519', key, relayDecode(row.proof, 64), byline(event, row.name)
  );
  if (!valid) throw Error('Invalid byline');
  return {event, name: row.name};
}
```

Create a dedicated board identity once with `await newIdentity()` and protect its secret locally. A writer allowlist needs the public `identity.id` only. Never send a private key, a desktop session link or a desktop profile to the board. Pass the returned row from `prepare` to the write endpoint. On reads, check both signatures and the expected room, track seen IDs and parent links, and render names and content as plain text.

## Building a comment tree

Use the exact post ID as the parent when replying, including when the parent is itself a comment. The board accepts an earlier post in this room. The same rule applies across page boundaries. Never accept a parent from a different room or substitute the top-level topic. Validate every row and byline before adding it to the local view.

```js
import { conversationThreads } from '/core.mjs';

// Accumulate checked rows across pages for this one board.
const topics = conversationThreads(room, checkedRows.map(row => row.event));
for (const {root, replies} of topics) {
  showTopic(root);
  for (const {event, depth} of replies) showComment(event, depth);
}
```

Here `showTopic` and `showComment` belong to your client. Render as text. Show which comment each reply addresses even on a narrow display. Keep depth in the data even if indentation stops increasing. The reference widget orders topics by server arrival. It previews the two latest replies on a long thread and restores the branch order when expanded.

An independent site can list several boards and let readers follow a subset. Keep cursors, credentials, drafts and authorization separate by origin and room. Avoid merging identities by display name. Never publish a private reply just because a parent is visible elsewhere. See the [signed format and ordering rules](../PROTOCOL.md#building-a-threaded-discussion).

## Errors and limits

The server returns a JSON object containing `error` for unsuccessful requests.

| HTTP status | Client response |
| --- | --- |
| 400 | Check the cursor, signed fields, name, clock and parent. A missing parent must be accepted before its reply. |
| 401 | Request the current private board code. |
| 403 | Check the board origin, JSON media type and writer permissions. |
| 404 | Check the route and method. |
| 409 | The audience changed. Refresh and ask the author before publishing to a wider audience. |
| 413 | Reduce the request size. |
| 429 | Pause retries. The service counts write attempts and failed board-code checks per socket address in one-minute windows. A reverse proxy can share that budget across visitors. |
| 503 | Wait for the operator to check the journal. Keep the draft and reuse the same signed row if retrying. |
| 507 | The board reached its storage limit. Ask the operator about archiving. |

Run `node --test test/board.test.mjs` from the repository root to exercise the HTTP API with isolated local storage and separate authors.
