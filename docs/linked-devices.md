# Use the same account on another screen

In The Forum 2.2 an account in a group consists of a signing identity, encryption keys and a place on the roster. One peer keeps those keys. A second browser can use the same peer with your approval. Other members see the same author. Two screens can cast only one vote together.

**Only link devices you control.** The linked screen has access to the account, including the private inbox, posting, votes, mailbox policy, availability and personal feed. Use a group invitation for another person. If a friend sends you a device QR code, decline it. Use sample messages throughout the beta.

![Maya’s linked phone and computer share one membership. Ravi and Jules have their own peers and votes.](images/screens-and-peers.svg)

[See both screens in the illustrated tour](visual-guide.md#at-the-workshop)

## Link a phone

1. Keep your computer running. Connect both devices to the same trusted private network. If **Linked devices** says setup is required, see the operator instructions below.
2. On the computer, open **Settings → Linked devices → Link a device**. A code appears for two minutes. Keep it private.
3. Use the phone camera or open the standalone client and choose **Link to my computer → Scan device code**. You can also paste the private link. Check the exact address against the computer. Stop if the browser shows a certificate warning.
4. Tap **Request access**. Check all six digits on the two screens. Approve on the computer only if they match and you initiated the request. Decline an unexpected request. A new link cancels the previous pending request.
5. Open the same chat, board, private conversation or advanced view on either screen. Keep both devices on the network. The linked tab needs the original computer to send or fetch messages.

To close access, use **End link** on the computer or **End this link** on the other screen. A session lasts at most 12 hours. Restarting the peer invalidates all links. Closing a tab can leave its session occupying a slot until you revoke it or it expires.

**Disconnect from group** pauses exchanges with other peers. Your linked screens can still talk to this computer. To turn off the listener, stop the process and remove the link settings or start with `--offline`.

## Set up private HTTPS

Linking is off by default. This part currently needs someone who can configure TLS. Use a private IPv4 address assigned to your computer and a certificate trusted on both devices that includes that exact IP address as a subject alternative name. Keep the corresponding PEM key outside the repository and web root, readable only by the peer account. Keep the listener on a private LAN or VPN, restrict access at your firewall and never forward the port to the internet. An address check alone cannot enforce network isolation.

For a configured group on Linux or macOS the following example starts the peer. Substitute the actual address, certificate chain and key paths.

```sh
export FORUM_LINK_ADDRESS=192.168.1.40:8443
export FORUM_LINK_CERT="$HOME/forum-tls/chain.pem"
export FORUM_LINK_KEY="$HOME/forum-tls/key.pem"
export FORUM_DEVICE_LIMIT=3
node peer.mjs start
```

In the Linux package, substitute `./common-room start`. These settings also apply to the application launcher when starting a real group. Setup and the local owner browser stay on loopback. Demos ignore them. The optional TLS 1.3 listener accepts an explicit port and one private, shared VPN or loopback address. It rejects a wildcard or public address, a partial configuration, an expired or mismatched certificate and an invalid session count. If the configured address disappears while travelling, the next launch leaves device linking off and keeps the local owner interface available. Rejoin the private network and restart the peer. Port conflicts and configuration errors still stop startup. The test uses a disposable loopback certificate. Never use test trust overrides on a personal device.

The limit in this example is one original peer plus two remote sessions. Omit the limit for no operator cap, or set it to 1 to prevent remote sessions. Existing sessions are counted until revoked or expired. A copied bearer token can be reused from another browser. This counts authorized sessions on this peer, not physical devices or people. A community vote does not yet set or enforce this policy.

## What stays private

The host decrypts private mail for its linked browsers. The two screens share one endpoint in the group protocol. The computer sends readable messages over HTTPS to the authorized browser. The link does not transmit the long-term signing or box secret. The temporary credential can still act on your behalf.

A short interruption hides the live conversation and retries with the same credential. The tab can retain an unsent draft in memory. **Keep shared rooms offline** deliberately saves readable group posts and group drafts on that browser. It excludes private mail. Revoking a link rejects subsequent requests. It cannot undo a vote, erase a copy or cancel work already accepted. Avoid shared browsers. A compromised endpoint or malicious script running on that origin can still expose the account.

A scan and comparison establish that the original screen approved a session. Neither proves a unique human or verifies an independent second factor. Peer-assisted recovery, passkeys, independent phone keys and community device policy still need design, testing and review.

## Implement another client

Use a dedicated origin and the exact Host header. Requests that change state use JSON POST with a matching Origin and no redirects. Private responses use `Cache-Control: no-store`. Only the shell may be cached. Do not log links, credentials or bodies.

| Step | Request | Result |
| --- | --- | --- |
| Start on loopback | Owner bearer, `/api/devices`, action `invite` | A URL with a private fragment `#link=` and expiry. Strip the fragment immediately on the receiving screen. |
| Ask on HTTPS | `/api/link`, action `request` with `ticket` from the fragment | A waiting credential called `proof`, six comparison digits called `code` and the original expiry. The ticket is spent. |
| Compare on loopback | Owner bearer, `/api/devices`, action `list` | A pending request, optionally an approved but unclaimed grant, and active sessions. Each has an independent ID, code and expiry. |
| Decide on loopback | Owner bearer, action `approve` or `deny` with the pending `id` | Pending proof becomes claimable once or invalid. Action `cancel` drops an outstanding request. |
| Finish on HTTPS | `/api/link`, action `claim` with `proof` | Waiting flag or a fresh bearer token and session expiry. Stop on an error. Never resubmit a consumed ticket. |
| Use the group | HTTPS bearer, GET `/api/state` and the same group POST routes as the owner | Same identity, rooms, mailbox, governance and private mail. Device administration and process shutdown remain on the original machine. |
| End | Owner action `revoke` with approved or active `id`, or linked bearer POST `/api/unlink` with an empty object | New requests lose authorization. The client discards its credential when the peer reports a locked state. |

Use cryptographically random, independent 32-byte credentials encoded as unpadded base64url. The peer retains their digests in memory. Times are milliseconds since the Unix epoch. The comparison code never authorizes an action. The client stores its session token in tab-scoped session storage. Browser session restoration or tab duplication can copy that credential.

## Evidence and precedents

The approval flow draws on [Signal linked devices](https://support.signal.org/hc/en-us/articles/360007320551-Linked-Devices) and the separation of device and user codes in [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html). This is a local session API, without an OAuth provider or a copied account key. It uses [Node HTTPS](https://nodejs.org/api/https.html), built-in random generation and the existing [MIT QR encoder](qr-notices.md). No Signal code or new runtime dependencies are included.

Run the following from the full checkout with locked dependencies, OpenSSL, Python Playwright and Chromium. The browser check compares the decoded QR with its link, reads it in the standalone client, uses two live peers and a phone-sized browser, and checks reconnection and revocation.

```sh
node packaging/build-web.mjs
node --test test/linked.test.mjs test/link-runtime.test.mjs
python3 -B browser-tests/linked.py
```
