# Reconnect without scanning

Two people who already know each other can reopen their conversation, choose **Connect together → Connect without scanning**, compare one code and both approve. They can also select one another inside a shared group to sync just that group. The organizer can be offline. First introductions still use the ordinary invitation or contact card.

<img src="images/meet.png" width="320" alt="A saved contact can use the site, switch to QR or text, or cancel.">

## Decide whether to use the site

For **Connect without scanning** both people need the same trusted installation and a working direct network route. If that route fails, see [Optional live relay](#optional-live-relay). The Connect without scanning option passes encrypted details for a fresh connection. It sees network addresses, who connects at the same time, sizes and timing. First requests for the same pair and conversation can be linked within five minutes. The other person learns local network details before approval. Compare the five groups of characters directly with them and cancel if any differ.

Use **Use QR or text** to avoid this exchange. If the other device has no such choice, use the manual route on both. If the network prevents direct connections or you are never online together, [pass an encrypted file](first-conversation.md#other-ways-to-catch-up). Keep the original installation and browser profile. Moving to a new address can make your conversations appear missing.

## Try privately on one computer

Use fictional messages only. This is an unaudited private beta. From the website kit root with Node.js 24 or later, run the following command.

```sh
node src/meet-server.mjs
```

From a source checkout run `npm ci` first. From the checkout or portable kit run `node packaging/build-web.mjs` before starting the helper. It uses the generated `dist/web/` there and the bundled `web/` in the website kit. No external runtime packages are needed by the helper.

Open the printed loopback address using two separate browser profiles. Follow the [first conversation guide](first-conversation.md) to save a contact, quit both browsers, reopen the same address, then test reconnection. A browser may prevent direct links between profiles on one computer. The command never listens on the LAN. Use Ctrl+C to stop. Reopening the cached app may still show the choice after shutdown. Choose the manual route. Never clear site data as a way to switch modes.

## Private operator setup

Use a dedicated private HTTPS origin, restricted to consenting testers, with a browser-trusted certificate. Keep the same origin for upgrades. Review the supplied code and the existing site before switching. Anybody who can change the client or worker can access sensitive page data. Keep boards, accounts, third-party scripts and other applications on separate origins.

1. On the reverse proxy machine start a single helper process. Replace the example with your exact existing private origin, including any nondefault port and no trailing slash.

   ```sh
   FORUM_ORIGIN=https://forum.example.test PORT=8092 node src/meet-server.mjs
   ```

2. Forward the site root to `http://127.0.0.1:8092`. Preserve the external Host and Origin. Keep isolation at the network boundary. The helper rejects cookies and authorization headers on meeting requests. Do not expose the archive, source, logs or any other paths. Serve the shell and its service worker together through the helper.
3. Allow same-origin JSON POSTs to `/meet` only. Disable proxy caching, retry, recording of bodies and access logs for this private service. Set bounded connections, body limits and rate limits at the edge. Allow replies to wait more than 20 seconds. The helper limits an unmatched request to 20 seconds, 256 total unmatched and 64 per socket address. A single proxy shares the 64-request limit. Forwarded addresses are ignored. There is no shared store across processes.
4. With both users’ permission, check that opening the conversation makes no meeting request. Cancel a waiting request, confirm neither device received posts, then try together and compare the code. Verify the other device sees a new reply once. Repeat inside a group. Stop the helper and verify the cached client can use QR or text.
5. To remove the option, serve the original static web build at the same origin. Reopen the app online to receive the changed worker. Verify local history and offline use before discarding any previous installation.

The /meet endpoint exchanges connection details only. It holds pending requests in memory. A proxy or modified operator can still retain traffic. Recorded signaling lacks forward secrecy if a long-term box key is lost. It cannot wake a closed browser, traverse arbitrary networks or replace a lost profile. Read the [exchange specification](browser-protocol.md#optional-same-site-exchange) before making a compatible client.

## Optional live relay

**Off by default.** If a direct route is unavailable, a community operator can offer forwarding between two open clients. It uses the same trusted private site and does not require WebRTC. There is no directory, offline inbox, notification or background connection. A saved contact on another origin cannot use this relay. Keep the original profile and origin. The [Python terminal](https://github.com/kafka-esq/the-forum/blob/main/interop/live.md#connect-through-a-private-site) can choose this site explicitly. Its HTTPS client relies on machine trust and does not run the website. The linked desktop and static browser file do not offer this option.

For a local trial stop the helper, then run the following from the website kit.

```sh
FORUM_RELAY=1 node src/meet-server.mjs
```

For a private proxy as described above, use your own existing private origin.

```sh
FORUM_RELAY=1 FORUM_ORIGIN=https://forum.example.test PORT=8092 node src/meet-server.mjs
```

In step 3 also allow same-origin JSON POSTs to `/relay` of up to 90,000 bytes. Preserve disconnects and allow the 20-second wait. Never retry or cache POSTs. Both endpoints share the same waiting limits. Each live pair normally leaves two reads waiting. Headroom is also needed for setup, simultaneous sends and /meet. A proxy can hit the shared per-address cap, and connection limits can affect multiple active tabs. Expect more bandwidth than for direct setup. No shared service is required. To disable forwarding, remove the variable and the proxy route and restart at the same origin. Reopen online to refresh the cached choice. Disabling the service terminates active links.

1. Start with a saved contact. On HTTPS, new contacts can [exchange links](first-conversation.md#share-a-contact-link). For plain cards on any relay site, choose **+ → Exchange contact cards → Share my card**. Verify both cards independently. Use [the first conversation guide](first-conversation.md#if-you-are-on-different-networks).
2. Both choose **Connect together → Connect via this site**. The first selection starts an encrypted request. No automatic fallback occurs. Compare all five groups of characters directly and approve only if they match. In a chat, check for **Via this site** and send sample posts in both directions. To sync one existing group alone, start inside the group and choose the same member on the other side.
3. Disconnect on one side. The other side may still show connected until the next timeout. Quit, reopen offline, post separately, reopen online and reconnect. Check for one copy of each change. Try declining, canceling or switching to a file. Stop if any unexpected posts, groups or contacts appear.

### Try a three-person invitation

Use three disposable profiles and a neutral group title. The organizer saves each guest as a contact and each guest saves the organizer. Guests need no personal contact with each other. This trial uses the same encrypted `/relay` path. There is no additional operator setting.

1. Start a group with the two guests. Open the organizer’s private chat with one guest. Both choose **Connect together → Connect via this site**. For the first check, leave **Exchange pending group invitations and decisions** unchecked on one side. Compare codes and approve. The pair’s chat and board should work and the invitation should stay with the organizer.
2. Reconnect. This time both check the option while comparing the new code. A [terminal user](https://github.com/kafka-esq/the-forum/blob/main/interop/live.md#start-or-join-a-group) chooses **Connect via this site with group invitations** before connecting and uses `/groups` after approval. In the browser, verify **Via this site · Chat, board and invitations**. This permission covers the pending steps between this pair for this connection only.
3. Check that the first guest sees the title and organizer. Approve introduction to share a name and public keys with the other guest. Repeat with the second guest. Each guest must then review all three profiles and choose whether to join. If you connect one at a time, return to anyone still waiting. Previously saved decisions can travel on a fresh, mutually approved connection.
4. After all three agree, try a sample group post. Check that it stays out of the personal relay. Open the group on two devices and approve a separate connection inside it to exchange group posts.

A personal relay handles up to eight distinct groups per organizer in one session. Each recipient can also keep up to eight unanswered invitations from an organizer. Resolve outstanding offers before trying more. If either client lacks the option or the relay stops, use [membership files](browser-protocol.md#membership-files) or a direct connection with group support. A relay cannot grant membership. The clients apply the [signature and consent rules](browser-protocol.md#pending-invitations-over-a-relay).

### Relay privacy

The host matches simultaneous requests in memory. It forwards encrypted packets, including conversation traffic. Even without logs it can observe network addresses, timing, approximate sizes and repeated attempts. A proxy could record them. A compromised client or operator serving modified code could expose content. Session keys and the [relay protocol](browser-protocol.md#optional-live-relay) need independent review. This beta is for fictional data. Leave forwarding off unless the operator and both participants accept the trade-off.
