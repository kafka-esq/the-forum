# Add a discussion board to your website

Choose a title with `BOARD_TITLE`. The embedded discussion can carry the name of your site or community. This service implements the [website board API](../docs/board-protocol.md) with the shared signed post format.

The board lets visitors start topics and reply without an account. It runs as a separate website service, with its own identities and storage. The browser signs each post. The server and every reader check the signatures before displaying the discussion.

**The operator can read and retain every post.** Choose this board for a conversation shared with your site or invited group. Keep private messages in your independent Forum peer. There is no automatic link to a desktop group, mailbox, voting roster or contact list.

## Try it locally

From the repository or portable ZIP root, use Node.js 24 or later. This service uses built-in modules and the shared event codec.

```sh
node board/server.mjs
```

1. Open [the sample journal](http://127.0.0.1:8090/example). The server prints the exact address and the invitation code in your terminal. Keep the code private. Enter it in the board itself.
2. Write a message, enter a display name and select **Post**. Try **Reply** in a separate browser profile. Select the refresh icon to check for new messages.
3. Select a name on a post to see its public key. A familiar name alone cannot establish identity. Compare the full keys separately if that matters.
4. Open **Embed this board on your site** below the example. Pick a theme and accent. **Apply** reloads the frame, which clears the code and unsent drafts. Copy the resulting HTML for your page.

The example uses the same board as [the standalone view](http://127.0.0.1:8090/). Test posts are saved. Use a separate data directory for a real installation. Press Ctrl+C to stop the server.

## Embed on a site you control

The service always listens on IPv4 loopback. For a website, route a dedicated HTTPS origin such as `https://discussion.example.org` to the service through a reverse proxy on the same machine. Use the entire origin, with the board at its root. Forward the original Host, Origin, Authorization and content type headers. Keep request bodies and credentials out of logs. Disable caching on the proxy. Allow the discussion origin in the embedding site's `frame-src` policy.

Example settings in a POSIX shell follow. Substitute your actual origins and choose a private writable directory outside the web root.

```sh
BOARD_DATA="$HOME/common-room-board" \
BOARD_ORIGIN="https://discussion.example.org" \
BOARD_SITE="https://www.example.org" \
BOARD_TITLE="Community discussion" \
node board/server.mjs
```

Add the iframe to the parent page.

```html
<iframe src="https://discussion.example.org/?theme=auto&amp;accent=15604e"
        title="Community discussion" width="100%" height="600"
        referrerpolicy="no-referrer"></iframe>
```

No credentials belong in the URL, page source or iframe attributes. The board accepts a visitor's invitation code through its form and keeps the code only in page memory. The example on the same origin is for testing. Using separate origins isolates the board from scripts on the embedding website. Only allow a site you trust to frame it.

| Option | Default and effect |
| --- | --- |
| `PORT` | Local TCP port 8090 |
| `BOARD_DATA` | `.board-data` in the working directory. Use a different directory for each board. |
| `BOARD_TITLE` | Community board. Visitors cannot change the title with query parameters. |
| `BOARD_ORIGIN` | Local address. With a proxy, set the exact external HTTPS origin, including nonstandard port if used, without a path or trailing slash. |
| `BOARD_SITE` | Only the board itself may embed it. Set one additional exact HTTPS origin to allow your site. Local HTTP tests can use localhost or 127.0.0.1. |
| `BOARD_OPEN` | By default, a shared code is required to read or post. Setting `yes` opens the entire existing history to everyone who can reach the service. |
| `BOARD_FOLLOW` | Only `yes` together with `BOARD_OPEN=yes` publishes [an anonymous feed](../docs/board-protocol.md#public-following). Readers can save all public posts. The site's own posting permissions still apply. |
| `BOARD_KEYS` | Empty allows all admitted visitors to post. Set comma-separated full public signing keys to restrict authors. Reading still follows the code setting. |
| `theme` | Iframe URL option. `auto` follows system appearance. Also accepts `light` or `dark`. |
| `accent` | Iframe URL option. Six hex digits, such as `15604e`. The client chooses contrasting button text. |

To approve a writer, have them choose **Your name**, save a name, then select their name in the header to copy their public key. Verify the person through another channel before adding the key. Restart the server with the revised list. Removing a writer from an existing list prevents future posts from that key. Clearing the whole list reopens writing to every admitted visitor. Previously accepted posts remain.

[Try following two boards locally](../docs/website-boards.md#try-two-independent-boards-locally) with **new sample data directories**. A board that needs a code never publishes a feed. Public reading and writer approval are separate decisions. Turning off a feed cannot retrieve copies that readers already saved.

## What stays where

- **Browser.** The first saved name or post creates a separate Ed25519 identity for this board. This browser stores the name and private key locally when allowed. Anyone controlling that browser profile or the code served from this origin can use the key. Different browser profiles and embedded storage partitions can issue different keys for the same person. If storage is blocked the client displays **This tab only**. Use the standalone view if you need a persistent identity. Clearing site data loses that identity.
- **Unsent text.** Switching between replies retains drafts only in the open frame. Leaving, reloading or changing the example appearance clears them. A refresh keeps your reply in place. If the board becomes public, a draft started behind a code needs a separate **Post publicly** confirmation. Previously submitted posts can become visible when the operator opens the board. The client and server cannot prevent the operator from copying text. Leaving the board retains the local signing profile.
- **Server.** Protect `board.json`, which contains the board identifier and invitation code, and `topics.jsonl`, which contains signed posts, names and replies in plain text. Use local storage. The server takes an exclusive lock on the board directory while running. Stop the server before copying the directory. On a journal error preserve both files, check disk space and restore a known good backup in a fresh directory. The server refuses incomplete records and never removes them automatically. Restore both files together. Losing the configuration prevents the journal from reopening under the original identity. Never share the data directory.
- **Capacity.** This implementation loads the journal in memory, reads pages of 100 posts and accepts up to 10,000 posts by default. A page refreshes every 15 seconds when visible and outside a reply. A single network address shares the request budget for posting and failed code checks. With a reverse proxy that may mean everyone shares one budget. Test with a small group first. This service has no full moderation console, automatic backups or independent security audit.

## Source code and licences

The **Source code and licences** link below the board works before and after entry, including inside an iframe. It opens the source for this version on GitHub in a new tab. The link includes no board address, invitation code or user data. GitHub receives a normal web request when you open it.

The original board application uses AGPL-3.0-only. The original protocol files listed in `packaging/protocol-kit.json` in the source tree use Apache-2.0. These grants exclude artwork, third-party material and user data.

If you modify the board, update the link in `board/index.html` and its check in `test/board.test.mjs` to point to the complete corresponding source for the version you run. Keep it available to every visitor without a login or charge. Publish from a clean source tree. Keep invitation codes, keys, profiles and the board data directory private.

## Build another reader

Use `GET /posts?after=0` and follow the numeric `next` cursor until it equals `total`. On restricted boards use the HTTP header `Authorization: Bearer <code>`. Each returned row has `event`, `name` and `proof`. Verify the event with [the shared post codec](../src/core.mjs), check the expected board ID and require each non-null parent ID to refer to a previously verified post. Verify the name proof using the author’s public key over the UTF-8 bytes of the following JavaScript expression.

```js
JSON.stringify(['common-room.byline.v1', event.room, event.id, name])
```

The proof is an Ed25519 signature in unpadded base64url. To write, use the shared `signPost` function and submit the row as JSON with `POST /posts` from the board origin. Retry the identical signed event if the acknowledgement is lost. The server deduplicates by event ID. Public signatures bind content, parent and name to a key. They cannot establish a person's identity or prevent the host from omitting posts.

To run the tests, use `node --test test/board.test.mjs` and `python browser-tests/board.py`. The latter needs Python Playwright with Chromium. Set `CHROMIUM` to an installed Chromium executable if needed.
