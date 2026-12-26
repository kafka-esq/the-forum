# Run Common Room 1.0 with live peers

**Linux x64 package** — use `./common-room` in place of `node peer.mjs` in every command below. No separate runtime is needed.

**Portable ZIP** — use the Node.js commands directly. The dependency is included. Keep the extracted directory private because your profile lives inside it by default.

**Source checkout** — install Node.js 22.13+ on the 22.x line or Node.js 24+ and npm, then run `npm ci --ignore-scripts` from the project folder. The generated interface is checked in. Rebuild it with `npm run build` after editing the front end.

Keep this beta on a trusted network and use sample text. Protect each device's private directory and its full terminal link. Never post a full link or a screenshot of the terminal.

## Three peers on one computer

```sh
node peer.mjs demo
```

Open each **full** address printed by the process in a separate tab. The fragment beginning with `#key=` grants the tab access to that device. The page removes the fragment and uses tab session storage when available. A bare address shows an unlock prompt. The local API withholds even group posts and names until the link is supplied. After restarting, use the newly printed links.

| Peer | Browser port on 127.0.0.1 | Peer TCP port |
| --- | --- | --- |
| Sam | 4101 | 4201 |
| Alice | 4102 | 4202 |
| Bob | 4103 | 4203 |

Each peer has its own signing and encryption keys, TCP listener and message stores. The demo uses one process and one operating system account. Anyone who controls that account may be able to access all three identities.

To test an offline delivery, switch Alice offline. In Sam’s tab, click Alice under **Private messages** and send sample text. Wait for the mailbox confirmation. Switch Sam offline and Alice online. Open Sam’s conversation as Alice to see **Via Bob**. Bob’s mailbox counter returns to zero. Reconnect Sam to see **Delivered**.

Choose **+ Create space** to start a chat or message board. The creator's choice stays with the space. Other devices can exchange posts without the creator once they have received its declaration.

Closing a browser tab leaves the peer running. Press Ctrl+C to stop. Restart to reload the saved conversations.

## Try governance

1. In Sam’s tab choose **Governance → Create community**. All three people get a vote. Choose a name and home format. Existing spaces remain independent.
2. Use **Propose change** to issue a notice as the leader. Alice and Bob can each vote no. A rejected notice disappears.
3. Disconnect Sam. Have Alice propose Bob as leader. Alice’s proposal counts as one yes. Bob’s yes supplies the required second vote.
4. Reconnect Sam. Verify the new leader and the voting record. Sam remains a member and retains his messages.
5. Try a direct democracy. One person can propose a new rule. A majority must approve it.

The group shares a public `governance.jsonl` log on each device. Keep it with the rest of the peer data. The browser’s opt-in offline public snapshot omits the decision log. A peer can sign votes while disconnected from other peers, provided its local process is running. Browser simulation votes stay within that simulation.

## Start away from your network

Run `node peer.mjs start --offline` on an initialized, joined device to skip peer connections. If a normal launch cannot bind the saved private address, the local browser still opens in offline mode. A port conflict still reports an error. Check the banner, rejoin your network and use the switch beside your name to connect. If the address changed permanently, update your signed card first.

A running local peer can sign room posts, write votes and queue private messages for delivery. An offline browser without its local process can only prepare public drafts and read an optional local copy.

## Control what reaches you

- Select the verification icon on someone else’s post, then **Mute**. Their posts in that space disappear from your view. Group voting and relaying still work. Use **My feed → Muted** to undo. Saves and trust choices survive.
- Select a private conversation, then **Pause mail**. Your peer stops accepting private messages from that sender without broadcasting the preference. Their device can notice the absence of receipts. Resume to accept unexpired pending copies. Hosting and incoming approval lists are separate controls.
- Select **My feed → Expired → Request copy** to look beyond the immediate neighbours for a signed original. Peers along the route can see the requested ID. The [recall test](docs/recall.md) shows why saving your own copy is important.

## Install the web client

The browser is the first client. The local peer handles signing, verified storage, private mail and network connections. After the first load, use your browser’s **Install** or **Add to Home Screen** option if available. Service workers need a secure context such as HTTPS or loopback. See [MDN on installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable). The installed shortcut opens the bare address. Choose **Unlock** and paste the full current terminal link for this peer to enable posting and private features. A token remains scoped to its session.

- **No internet or peer links.** With the local process running, create signed posts as usual. Reconnect to exchange them.
- **No local peer process.** The service worker keeps the static interface, icons, manifest and Network Lab. It never caches API responses. In **About**, enable **Keep public rooms offline** before going offline to store the most recent 200 public posts, names, room information and public drafts in this browser. These copies are readable by others using the same browser profile. They can be stale. Drafts require manual sending after reconnection and authorization. Switch the setting off to clear that browser copy. Browsers may evict local data.
- **Try it on a phone without a peer.** Run `npm run build:web` and serve the contents of `dist/web/` on a dedicated HTTPS origin. This installable simulation has three local test identities, feeds, a time control and the Network Lab. It stores simulation keys, exchanges and preferences in that browser. It has no live transport or private mail. A standalone HTML file also works for the simulation without installation.

The live peer API listens only on loopback. Do not expose it to the internet. A phone with just the simulation cannot talk to a desktop peer. A browser-native network transport remains future work.

## Twelve peers on one computer

Run `node peer.mjs mesh` from source or `./common-room mesh` in the Linux package. Stop the three-peer demo first. The mesh uses twelve consecutive browser and peer ports, starting at 4101 and 4201 by default. Its data lives in a separate `mesh/` folder. Hosting and approvals begin disabled, as on a LAN.

Open Sam’s full link and look under **Peer network**. Only some of the other eleven devices will be immediate neighbours. Open a second link for someone outside Sam’s neighbour list. Post in **runs** as Sam and inspect the delivery path on the other device. Switch a neighbour offline in its own tab to watch the group find a detour. A lack of direct connection tells you nothing about that person's availability elsewhere in the group.

For a private handoff between two non-neighbours, open a private conversation while both devices are online. The sender can call the recipient without waiting for a shared neighbour. The temporary connection closes once both ends no longer need it.

## Separate computers on a trusted private LAN

Use this for people you already know. Each person runs their own local peer. The devices need a private IPv4 route to each other, for example a shared LAN or an existing private VPN. Only allow the peer port between those devices. Do not forward ports to the internet. The local browser port stays on loopback.

**1. Create your card.** Everyone runs `node peer.mjs setup` or `./common-room setup` on their own machine. Open the full private setup URL printed in the terminal. Choose a name and reachable local address. A loopback address works only on this computer. If your operating system hides its network interfaces, use the [command line instructions](docs/invites.md). Reloading the page removes access to setup. Reopen the original terminal link.

**2. Exchange a single invitation.** Each participant saves their signed address card and shares it privately with one organizer. On the organizer’s screen choose **I’m organizing a group**, then select all other cards together. Review every name, key and address. Save and privately distribute the invitation. Supply the organizer’s full public key by a separate channel. These files include private network addresses. Never distribute an access link, data directory or key file.

**3. Join on every device.** The other members load the invitation under **I received an invitation**. Check the full list through an independent channel, one key per person. Reject any unexplained name or duplicate person. Each member can read the group history available from other peers and vote on community rules. Everyone, including the organizer, confirms the group and selects **Open Common Room**. Keep the terminal running. On later visits use `node peer.mjs start` or `./common-room start` and the fresh link it prints. If an address changes, use the signed update procedure in [Invitations](docs/invites.md).

**4. Opt into mailboxes.** On Bob’s device, open **Mailbox**, enable **Hold encrypted copies for others**, set a storage budget and save. On Alice’s device, open **Mailbox**, approve Bob to hold incoming mail, and save. Let those settings reach the other devices before going offline. Both permissions are required. Direct delivery also works without any mailboxes.

The recipient can choose any positive target copy count, initially three. Each eligible peer can hold one copy per message. The sender and recipient do not count. Set a host budget up to 10,240 KiB of pending envelopes. Disabling hosting or reducing the limit may remove pending copies. Policy updates reach disconnected peers on reconnection.

## Data, privacy and upgrades

[Back up a stopped peer and restore it to a new computer](docs/backup.md). The passphrase-protected snapshot includes identity keys and private messages. It excludes browser data, demos and mesh fixtures. The combined limit is 64 MiB. Keep your old device offline after restoring. The [local writer lock](docs/device-lock.md) prevents a second process using the same profile in a single data root.

Upgrade the whole group together. Version 1.0 uses TLS 1.3 between pinned peers. Every member can still read group posts. A directly connected peer sees routing information. A network observer can see endpoints and traffic patterns. See [Peer links](docs/transport.md).

Before upgrading from 0.5, bring all members together online to receive any older charter that excluded voters. Check community lists on each device. A previously stored restricted charter still works, but a device that missed it cannot accept that restricted roster after upgrading. New charters give every group member a vote. The group must explicitly agree on who is included in the invitation.

- Source runs use `.relay` beside `peer.mjs`. The packaged executable uses `$XDG_DATA_HOME/common-room/v0.2` if that variable is absolute, otherwise `~/.local/share/common-room/v0.2`. Override either root with `RELAY_HOME`.
- Under that root, `demo/`, `mesh/` and `device/` are separate. Never share these folders. Protect `identity.json` and `private-keys.json`, which include the signing key, encryption key and local archive key. Keep any backups private.
- Room history lives in plaintext in `events.jsonl`. New public copies can expire. Older journal records without receipt dates remain protected. Local preferences and the known-event index live in `memory.enc`. Private history, mailbox settings, outgoing envelopes, relay deposits and receipts live in `mail.enc`. Anyone who obtains the entire folder may read the archive. Losing the keys can make the archive unrecoverable.
- Version 1.0 deliberately reuses the v0.2 data directory. Back up the directory before upgrading and never run both versions against it simultaneously. To reuse v0.1 data, stop every process, back up the old directory securely and point `RELAY_HOME` at the old data root. For LAN mode, rerun `init` on every machine with the original name. Exchange the new cards and supply all contacts on the first v1.0 start. Do not mix versions. Existing runs and gear posts appear in General and Bulletin board respectively.
- If a port is busy, stop other instances or set `RELAY_WEB_PORT` and `RELAY_PEER_PORT`. Demo mode needs three consecutive ports per range. LAN cards record the peer port at initialization.
- **Queued** means the sender is still trying. **Stored** means a host confirmed a copy. **Delivered** means a signed receipt arrived from the recipient's device. **Expired** means no delivery was confirmed before the seven-day retry period ended. Endpoint history remains available. Keep clocks reasonably synchronized.
