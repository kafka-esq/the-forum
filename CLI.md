# Run The Forum 2.22.2

**Linux x64 package** — use `./common-room` in place of `node peer.mjs` in every command below. No separate runtime is needed.

**Portable ZIP** — use the Node.js commands directly. The dependency is included. Keep the extracted directory private because your profile lives inside it by default.

**Source checkout** — install Node.js 22.13+ on the 22.x line or Node.js 24+ and npm, then run `npm ci --ignore-scripts` from the project folder. The generated interface is checked in. Rebuild it with `npm run build` after editing the front end.

Keep this beta on a trusted network and use sample text. Protect each device's private directory and its full terminal link. Never post a full link or a screenshot of the terminal.

## Launch the desktop app

With the Linux bundle, open `common-room` or run `./common-room`. With the portable ZIP and Node.js installed, use **Start-Common-Room.cmd** on Windows, **Start-Common-Room.command** on macOS or **Start-Common-Room.sh** on Linux. If the operating system cannot launch the script directly, open a terminal in the extracted folder and run `node peer.mjs app`.

The first launch opens setup. Later launches open your saved group in the default browser. Launching again while it runs asks the original process to reopen its tab. Leave the app running while you chat. Closing a tab leaves the peer running. Choose **Quit** or press Ctrl+C in the terminal to stop it.

| Command | Use |
| --- | --- |
| `node peer.mjs app --setup` | Review a saved profile or update an address |
| `node peer.mjs app --offline` | Open without connecting to other peers |
| `node peer.mjs app --no-browser` | Print a private link if the browser fails to open |
| `node peer.mjs setup` | Use the original manual setup link |
| `node peer.mjs start` | Print a live link for a previously joined group |

Stop the original process before changing modes. The compiled executable also accepts `app` followed by these flags.

<a id="advanced"></a>

## Advanced view

Choose **Advanced view** in the desktop conversation list to open `advanced.html` in the same tab. It uses the same local profile. This view has the member feed, mailboxes, governance, connection diagram and sync log. Use it for the detailed controls in the following desktop walkthroughs.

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

Run `node peer.mjs start --offline` on an initialized, joined device to skip peer connections. If a normal launch cannot bind the saved peer address, the local browser still opens in offline mode. If only the [linked screen](docs/linked-devices.md) address is unavailable, that listener stays off. Rejoin the original private network and restart to link another screen. Invalid certificates or port conflicts still stop startup. Check the banner, rejoin your network and use the switch beside your name to connect. If the address changed permanently, update your signed card first.

A running local peer can sign room posts, write votes and queue private messages for delivery. An offline browser without its local process can only prepare public drafts and read an optional local copy.

## Control what reaches you

- Select the verification icon on someone else’s post, then **Mute**. Their posts in that space disappear from your view. Group voting and relaying still work. Use **My feed → Muted** to undo. Saves and trust choices survive.
- Select a private conversation, then **Pause mail**. Your peer stops accepting private messages from that sender without broadcasting the preference. Their device can notice the absence of receipts. Resume to accept unexpired pending copies. Hosting and incoming approval lists are separate controls.
- Select **My feed → Expired → Request copy** to look beyond the immediate neighbours for a signed original. Peers along the route can see the requested ID. The [recall test](docs/recall.md) shows why saving your own copy is important.

## Install the web client

To start with one friend, open `Common-Room-Client.html` in a recent browser with Web Crypto and IndexedDB. File handling and local storage vary by browser. For installation, serve the generated web bundle on a dedicated, trusted HTTPS origin. From a prepared checkout run `npm run build:web` and use the contents of `dist/web/`. Use the browser’s **Install** or **Add to Home Screen** option where available. Finish loading once while online. A browser app needs no Node.js installation on the device.

1. Choose a name on each device. Keep using that same browser profile and origin. A different browser, a different origin or a separate home-screen storage partition can have a different identity. Clearing storage can remove your keys and history.
2. For **Far away**, [exchange contact links or cards](docs/first-conversation.md#if-you-are-in-different-places). To chat live, both choose **Connect together → Connect via this site** on the same trusted site with forwarding enabled. For **Nearby**, use the same private Wi-Fi. One person chooses **Invite someone**, shares the invitation privately and keeps the page open. The other chooses **Use an invitation** and sends back the reply. Return it to the first device within 15 minutes.
3. Compare the complete safety code together in person or by a trusted call. Both people approve only after it matches. Keep the pages open. Each pair has a chat and a board. For a return visit, open the saved conversation and select **Connect together** on both screens. Follow the prompts to send and return codes, then compare both screens again. Older versions can still exchange invitations.
4. If local networking is blocked or you cannot be online together, choose **Far away** and exchange contact cards. Verify the contact independently, then exchange encrypted updates manually. Each person must send their own updates. [Browser exchange format](docs/browser-protocol.md)

For a [three-person conversation](docs/first-conversation.md#bring-one-more-person), open **Conversation details → Start a group**. Choose two saved contacts. Each guest must receive the invitation over an approved live link with the organizer. Reconnect until both introductions and all three approvals have arrived. Existing pair files contain no group history. Once the group opens, two members on 2.9 can choose **Connect together** inside the group to [sync only that conversation](docs/first-conversation.md#come-back-without-the-organizer). The organizer can be offline. **Members and updates** also lets you pass an encrypted copy of the group posts to one member.

For just one signed chat message, topic or reply use [Send one encrypted message](docs/first-conversation.md#send-one-message-offline). To continue in another program, the [Python client](interop/pocket.md#continue-a-group) can reply to an existing group or pair, accept encrypted updates offline, then write a new private backup for a fresh browser.

In **Appearance**, select Match device, Light or Dark, choose one of five accent colours, adjust text size and spacing, or hide the illustrations. Browser contacts are separate from the desktop roster and mailboxes. The classic `Common-Room.html` is an isolated simulation.

To add comments to a website instead, follow the [operator instructions](board/README.md). This separate service stores readable signed posts. [Website board protocol](docs/board-protocol.md)

## Desktop browser and offline copies

The local desktop peer handles signing, verified storage, private mail and network connections. After the first load, use your browser’s **Install** or **Add to Home Screen** option if available. Service workers need a secure context such as HTTPS or loopback. See [MDN on installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable). An installed shortcut can open a locked address. Reopen the app or use the current private terminal link to enable posting and private features. A token remains scoped to its session.

- **No internet or peer links.** With the local process running, create signed posts as usual. Reconnect to exchange them.
- **No local peer process.** The service worker keeps the static interface, icons, manifest and Network Lab. It never caches API responses. In **About**, enable **Keep public rooms offline** before going offline to store the most recent 200 public posts, names, room information and public drafts in this browser. These copies are readable by others using the same browser profile. They can be stale. Drafts require manual sending after reconnection and authorization. Switch the setting off to clear that browser copy. Browsers may evict local data.

The owner API listens only on loopback. For a second screen, [enable private HTTPS and approve a one-time QR link](docs/linked-devices.md). Keep both services off the public internet. The standalone browser’s one-to-one contact cards cannot authorize a group session.

## Twelve peers on one computer

Run `node peer.mjs mesh` from source or `./common-room mesh` in the Linux package. Stop the three-peer demo first. The mesh uses twelve consecutive browser and peer ports, starting at 4101 and 4201 by default. Its data lives in a separate `mesh/` folder. Hosting and approvals begin disabled, as on a LAN.

Open Sam’s full link and look under **Peer network**. Only some of the other eleven devices will be immediate neighbours. Open a second link for someone outside Sam’s neighbour list. Post in **runs** as Sam and inspect the delivery path on the other device. Switch a neighbour offline in its own tab to watch the group find a detour. A lack of direct connection tells you nothing about that person's availability elsewhere in the group.

For a private handoff between two non-neighbours, open a private conversation while both devices are online. The sender can call the recipient without waiting for a shared neighbour. The temporary connection closes once both ends no longer need it.

## Separate computers on a trusted private LAN

Use this for people you already know. Each person runs their own local peer. The devices need a private IPv4 route to each other, for example a shared LAN or an existing private VPN. Only allow the peer port between those devices. Do not forward ports to the internet. The local browser port stays on loopback.

**1. Choose a name.** Launch the desktop app on each computer. Choose the private network you share under **Network options** if more than one is available. Loopback works on one computer only. If your operating system hides its network interfaces, use the [command line instructions](docs/invites.md).

**2. Exchange one invitation.** The organizer chooses **Start a group**. Each other participant chooses **Join a group** and sends their signed address card privately. The organizer pastes or loads all cards, checks the names and shares the same invitation with everyone. Cards and invitations contain private network addresses. Do not share the terminal link, private profile or keys.

**3. Compare and join.** Paste or open the invitation and review the complete list. Check every name and all five blocks of the group code with everyone in person or by a trusted call. Stop if the list, count or any block differs. **Check full keys and addresses** offers an extra check. The browser can compare the full organizer key if supplied. The command-line `join` still requires that key. Every member, including the organizer, confirms and chooses **Join this group**, then **Open The Forum**. The roster is fixed. Each member may read group posts and vote. Use **Advanced view** for the following mailbox settings.

**4. Opt into mailboxes.** On Bob’s device, open **Mailbox**, enable **Hold encrypted copies for others**, set a storage budget and save. On Alice’s device, open **Mailbox**, approve Bob to hold incoming mail, and save. Let those settings reach the other devices before going offline. Both permissions are required. Direct delivery also works without any mailboxes.

The recipient can choose any positive target copy count, initially three. Each eligible peer can hold one copy per message. The sender and recipient do not count. Set a host budget up to 10,240 KiB of pending envelopes. Disabling hosting or reducing the limit may remove pending copies. Policy updates reach disconnected peers on reconnection.

## Data, privacy and upgrades

From 2.11, update at the same browser origin and keep your browser data. [Test a full restart](docs/first-conversation.md#come-back-later) after the app has opened online. Settings now lets you save unfinished messages on this device. Website operators must explicitly enable [public following](docs/website-boards.md) on a public site. Existing sites keep their previous access settings.

From 2.10, keep the browser profile and origin. Update online, then reopen offline and check your profile and conversations. Use **Settings → Back up this profile** in 2.11 before switching browser, host or downloaded file. [Check your file and move the profile](docs/first-conversation.md#move-your-browser-profile) from the original installation. Preserve the old browser data until you have confirmed the move.

From 2.9, keep the browser profile and origin. Install 2.10 online, then reopen offline and check the same conversations. Keep the original standalone file until you confirm your identity and posts. Earlier browser posts begin with **Saved here** until a peer reports a copy. Open links retry catch-up after a temporary interruption. After closing both apps, use **Connect together**. On desktop, stop and back up the peer before starting 2.10 with the same data directory. Refresh linked screens. No key conversion is needed.

From 2.8, keep your existing browser profile and origin. Complete the app update online. Check your group and earlier posts after reopening offline. Preserve the original standalone file until you can see your existing identity. Both participants need 2.9 for a live connection limited to one group. A person using 2.8 can still use a personal connection or a group update file. The data format stays the same. Stop and back up your desktop peer before reopening the same data directory with 2.9.

From 2.7, keep the same browser origin and profile. Let an installed app finish the update online, then reopen it and check your existing chat and board offline. Keep the original downloaded file until you have checked the new copy. Each browser needs 2.8 or later to participate in a three-person conversation. Older contacts can continue using the pair chat and board. On desktop, stop and back up the peer, start 2.8 with the same data directory and refresh linked screens. No conversion is required.

From 2.6, back up the stopped desktop peer, reopen the same data directory with 2.7 and refresh installed and linked clients. Browser pairs keep the same origin and browser profile. Keep the original standalone file until you can see your contacts and history. A different file path can open a separate storage area. For installed web clients, complete the new installation and reopen the app online before testing it offline. No key or post conversion is required.

From 2.5, stop and back up the desktop peer. Reopen 2.6 with the same data directory and refresh your linked screens. [Private requests](docs/find-post.md) are ordinary mail. A 2.5 recipient can read the instructions and return a signed file. Browser contacts stay with the original browser profile and origin. [Reconnect](docs/first-conversation.md) with a fresh invitation.

From 2.4, stop the older app and keep the same data root. Refresh installed and linked clients. The [post finder](docs/find-post.md) accepts previously downloaded single-post files and preserves the signed event. The network protocol, archive formats and peer identity stay the same.

From 2.3, keep the same data directory. Personal mutes and pauses use the existing profile stores. Update the whole group and refresh installed clients before testing the new [personal controls](docs/personal-controls.md). An older offline copy may still show a post you muted elsewhere. Keep signed post files separate from encrypted profile backups.

From the desktop app, choose **Settings → Back up or move → Quit for backup** and launch the app again. The next window can save a backup or check one. On an unused desktop profile choose **Restore a backup** before creating a name. The terminal commands use the same file format.

[Back up a stopped peer and restore it to a new computer](docs/backup.md). The passphrase-protected snapshot includes identity keys and private messages. It excludes browser data, demos and mesh fixtures. The combined limit is 64 MiB. Keep your old device offline after restoring. The [local writer lock](docs/device-lock.md) prevents a second process using the same profile in a single data root.

When upgrading from 2.2, stop the peer and keep the same data root. The desktop wire and backup formats are unchanged. A portable ZIP extracted into a new folder starts with an unused data root by default. Keep your original folder private and use `RELAY_HOME` or restore a checked backup. A standalone browser pair has its own storage and cannot be moved with a desktop backup.

When upgrading from 1.0, keep your original data root. If a portable build is extracted to a new folder, set `RELAY_HOME` to your existing private data root before launching or restore a stopped backup into a fresh home. Upgrade the whole group together. Version 2.0 uses TLS 1.3 between pinned peers. Every member can still read group posts. A directly connected peer sees routing information. A network observer can see endpoints and traffic patterns. See [Peer links](docs/transport.md).

Before upgrading from 0.5, bring all members together online to receive any older charter that excluded voters. Check community lists on each device. A previously stored restricted charter still works, but a device that missed it cannot accept that restricted roster after upgrading. New charters give every group member a vote. The group must explicitly agree on who is included in the invitation.

- Source runs use `.relay` beside `peer.mjs`. The packaged executable uses `$XDG_DATA_HOME/common-room/v0.2` if that variable is absolute, otherwise `~/.local/share/common-room/v0.2`. Override either root with `RELAY_HOME`.
- Under that root, `demo/`, `mesh/` and `device/` are separate. Never share these folders. Protect `identity.json` and `private-keys.json`, which include the signing key, encryption key and local archive key. Keep any backups private.
- Room history lives in plaintext in `events.jsonl`. New public copies can expire. Older journal records without receipt dates remain protected. Local preferences and the known-event index live in `memory.enc`. Private history, mailbox settings, outgoing envelopes, relay deposits and receipts live in `mail.enc`. Anyone who obtains the entire folder may read the archive. Losing the keys can make the archive unrecoverable.
- Version 2.0 deliberately reuses the v0.2 data directory. Back up the directory before upgrading and never run both versions against it simultaneously. To reuse v0.1 data, stop every process, back up the old directory securely and point `RELAY_HOME` at the old data root. For LAN mode, rerun `init` on every machine with the original name. Exchange the new cards and supply all contacts on the first v2.0 start. Do not mix versions. Existing runs and gear posts appear in General and Bulletin board respectively.
- If a port is busy, stop other instances or set `RELAY_WEB_PORT` and `RELAY_PEER_PORT`. Demo mode needs three consecutive ports per range. LAN cards record the peer port at initialization.
- **Queued** means the sender is still trying. **Stored** means a host confirmed a copy. **Delivered** means a signed receipt arrived from the recipient's device. **Expired** means no delivery was confirmed before the seven-day retry period ended. Endpoint history remains available. Keep clocks reasonably synchronized.
