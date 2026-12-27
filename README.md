# The Forum

**No influencers, no masters.**

**The Forum is a client for peer-to-peer conversations.** Start a chat, make a plan on a board and pick it up with another member when the organizer is away. Each person chooses whom to trust. Members share the work of keeping a conversation available.

The [protocol](PROTOCOL.md) describes how different programs exchange and verify posts. A website, app or community can choose its own name and appearance. No site called The Forum has to be running for two compatible peers to talk. This project was previously called Common Room.

**Can another peer help us connect?** [Try the volunteer experiment](research/volunteers.md). It examines whether two people can talk through someone they both reach. The beta still uses direct connections, optional site forwarding or encrypted files. Opening the app never volunteers your device.

**Private beta.** Use sample conversations. [Who can read what](docs/privacy.md) · [Technology choices and checks](docs/components.md) · [Independent mail exchange](interop/README.md)

![The Forum desktop client showing a group bulletin board, threaded replies and a private inbox](docs/images/desktop-board.png)

[iPhone release plan](docs/iphone.md) · [Tour the working client](docs/visual-guide.md) · [See the phone screens](docs/visual-guide.md#on-a-phone) · [See how delivery works](docs/visual-guide.md#when-jules-is-offline)

## Start with The Forum 2.22.4

**Upgrade before testing with more than one conversation.** In 2.21.1 a late connection, file import or space creation could switch where you were typing. New text could reach the wrong person if you pressed Send. Keep your original profile and [make a backup](docs/first-conversation.md) before changing downloads. The fix cannot recall a message already sent.

**[Start a chat and make a plan with a friend](docs/first-conversation.md)** · [How we’ll test whether people come back](docs/adoption.md)

**In different places?** Send a [contact link](docs/first-conversation.md#if-you-are-in-different-places) privately. Check and save each other’s cards once. On the same trusted site with forwarding, both choose **Connect via this site** from the card screens and compare a fresh code. If you’re online at different times, you can [exchange one encrypted message](docs/first-conversation.md#send-a-first-reply-on-your-own-schedule) instead.

[If setup stops or your profile won’t open](docs/first-conversation.md#if-setup-stops)

Keep the same browser origin and profile or desktop data directory to keep your identity. Existing file names, CLI commands, wire identifiers and storage keys retain the Common Room spelling for compatibility. A new host or a separate download can have different browser storage.

**Can we start a group on our phones?** Yes. Three people can start a chat or board in their browsers. Once everyone joins, any two can keep talking while the organizer is away. No desktop app is needed.

For **four or more people**, or for community voting and offline mailboxes, each member currently needs a desktop peer. A phone can control that member’s running peer. The standalone browser and terminal use a [membership agreement](docs/browser-protocol.md#consent-records) for exactly three people. The shared post format works across programs, but those clients cannot yet join a larger desktop community independently.

| I want to… | Start here | Where it lives |
| --- | --- | --- |
| Talk with one person nearby or [far away](docs/first-conversation.md#if-you-are-in-different-places) | Open `Common-Room-Client.html` or install the [browser client](CLI.md#install-the-web-client) from a trusted HTTPS site | Each browser keeps its own identity, chat and board |
| Help a friend find our chat again | [Make a contact link](docs/first-conversation.md#share-a-contact-link) on your trusted HTTPS site | A match opens a choice to return to the last shared chat or board on that device |
| Start a group of three on phones or computers | In a private chat, open **Conversation details → [Start a group](docs/first-conversation.md#bring-one-more-person)** and choose two contacts | Each person can use a browser. Earlier private messages stay separate |
| Start a community for four or more, or use voting and mailboxes | Run a [desktop peer](CLI.md#separate-computers-on-a-trusted-private-lan) for each member | Members share signed posts over a private network. The organizer can go offline |
| Use my desktop community on a phone | [Link the phone](docs/linked-devices.md) with a one-time QR code | My own desktop peer stays online and signs for me |
| Check a post after time offline | [Select **No copy reported**](docs/first-conversation.md#check-sharing) beneath the conversation | A local list of your posts. Selecting one takes you back to it without sending anything |
| Pass along one message offline | [Message options → Send one encrypted message](docs/first-conversation.md#send-one-message-offline) | Only a profile already in that conversation can be chosen |
| Move my browser profile | [Save a private file and a separate key](docs/first-conversation.md#move-your-browser-profile) before changing devices | Restore into an empty profile. Keep only one copy in use |
| Move a desktop account | [Save and check a backup](docs/backup.md) in desktop Settings, then restore it on a fresh computer | One active profile at a time. Keep the old computer stopped |
| Find a missing group post or reply | [Ask one person privately, ask the group or restore a signed file](docs/find-post.md) | Saved posts → Missing posts on desktop and linked screens |
| Take a break from someone | [Mute in one space, pause incoming mail or keep a signed post](docs/personal-controls.md) | Personal choices shared with your linked screens |
| Follow public websites | [Website boards → Follow a board](docs/website-boards.md) | Read several sites together offline. Open the original site to reply |
| Add discussion to my website | Run the [website board kit](board/README.md) | A separate operator hosts the readable discussion |
| Explore the ideas on my own | Open `Common-Room.html` | A local simulation with three sample identities |

**Did the plan change?** On your own board topic, choose **Update topic** beside **Reply**. Post the whole new plan. People who receive the update in the main client see it at the top and can open **Original topic**. Other clients can show it as an ordinary reply.

**Building a different client?** A discussion site can group signed posts into topics and nested replies, choose how to sort them and give each community its own style. The [website kit](board/README.md) has one readable board per service. Readers can follow public sites individually and read their topics together. Shared discovery, content voting and server-to-server federation remain open. Community elections are separate from ranking posts.

**Can’t get everyone online at once?** The organizer and each guest can [exchange membership files](docs/first-conversation.md#invite-people-at-different-times) using the browser or [Python terminal](interop/live.md#use-membership-files). Guests first decide whether to share their name and public keys. They see the full roster before deciding whether to join. Anyone holding a file can see the two public IDs. Send it privately. If someone steps away, the rest can finish later. Reopen **Group invitations** or **Members and updates**.

**Use different programs together.** The [Python terminal client](interop/live.md) can meet someone using the browser, post, reply, close, work offline and reconnect. In an existing group, two guests can sync only that group while the organizer is away. Python implements the protocol separately. A direct WebRTC link uses Chromium. Two terminals or a terminal and browser can also [exchange contact cards and use the private relay](interop/live.md#connect-through-a-private-site). On this route Python needs no browser. On a direct connection or a personal relay where both people enable invitations, either program can [organize a group or review an invitation](interop/live.md#start-or-join-a-group). Each guest can say yes to an introduction and still decline membership. [Offline transfer](interop/pocket.md#continue-your-own-browser-conversations) remains available.

[Try it with someone](BETA.md) · [Two-device worksheet](docs/device-check.html) · [External review plan](docs/review.md) · [Founding constitution](CONSTITUTION.md) · [Open charter questions](research/charter-review.md) · [Protocol specification](PROTOCOL.md) · [Browser peers](docs/browser-protocol.md) · [Website boards](docs/board-protocol.md)

**Use your desktop account on another screen.** A linked browser opens the same rooms, mailbox, private conversations and votes as the original computer. The computer must be running and reachable over private HTTPS. A second screen gives you no extra vote.

The standalone app can also create an independent profile for pairs and groups of three without running a desktop peer. Choose **Link to my computer** to use your existing desktop account instead. Pairing with another person never grants access to their account. Website boards still use separate identities. Full interoperability between all modes remains unfinished.

[What if a majority mutes one member?](bench/Review-24.md) · [Earlier stress tests](bench/Review-22.md) · [What works and what needs testing](docs/beta-checklist.md) · [Exchange updates with a Python client](interop/pocket.md)

### A commons in practice

Extra storage earns no extra votes. Members can replace their leader. **Take my posts** lets you keep a readable file of your own available signed posts. Protect it like a conversation. It cannot restore your identity.

[Design decisions and reuse](docs/precedents.md) · [Slow links and offline handoff](docs/carriers.md) · [Independent Python reader](docs/reader.md)

The protocol is the agreement between implementations. A network exists when compatible peers exchange records. If everyone logs off, their stored copies can survive until they reconnect. A post lost from every device cannot be recovered from the rules alone.

### Source code and licences

Build independent clients with the [Apache-2.0 protocol kit](packaging/protocol-kit.json). The rest of the original software and guides use AGPL-3.0-only. If you modify the application for a network, offer the matching source to its users. These grants exclude artwork, branding, images, PDFs and user data. Third-party works retain their own terms.

[Licence scope](LICENSE) · [Source and notices](docs/rights.md) · [Contributing](CONTRIBUTING.md)

### Build a discussion site

Use the [website board kit](board/README.md) to host one discussion under your own title. A topic is a signed post. A comment names that topic, and a reply to a comment names the comment. [Build a tree from those records](docs/board-protocol.md#building-a-comment-tree) or read them with an [independent Python client](docs/reader.md).

This is enough for a threaded discussion. A site with many communities would still need to manage discovery, subscriptions, abuse reports, moderation and its own ranking policy. Each hosted board has one operator who can read and retain its posts. Private peer groups use a different membership model.

### Start a conversation in a browser

Choose a name. For a friend in another city, start with **Far away**. Exchange contact links or cards and verify one another. A private site with forwarding supports live chat across networks. The downloaded client can exchange encrypted files without a live connection.

**Nearby** uses the same private Wi-Fi. One person selects **Invite someone**, the other **Use an invitation**. Exchange the invitation and reply within 15 minutes. Compare the safety code in person or on a trusted call. Both approve only if it matches. You get a chat for quick messages and a board for topics and replies.

**In person**, choose **Show QR code**. On the receiving device, choose **Scan QR code** inside The Forum. You can use a camera or choose a saved image. If there are several squares, advance with **Next**. Keep them private. Compare the safety code before accepting.

**Without a camera**, copy and paste, save a file or choose **Email** to prepare a draft. Long invitations need a manual attachment. Check the recipient. The invitation can reveal names and local addresses to anyone with the email.

**Brief interruption?** Keep writing. If the same connection returns, both browsers can catch up automatically. **Saved here** means the post is on this device. **Another copy reported** means one other profile has reported it at least once. It may have been deleted since. [How it works](docs/browser-protocol.md#resuming-a-live-connection).

**Coming back after closing the app?** Open your saved chat or board on both devices. Both choose **Connect together**. For different networks, select **Connect via this site** on a site with forwarding. If you both see **Connect without scanning**, you can choose it to skip exchanging QR codes. [The optional site](docs/meet.md) sees both network addresses and timing. You can always use QR or text instead. Compare all five groups of the new code together before approving. There’s no directory or automatic search for people nearby.

**Meeting from different places?** On a trusted HTTPS site, choose [Make a contact link](docs/first-conversation.md#share-a-contact-link) or **Other ways to connect → Share my card**. Exchange cards privately and compare both codes on a trusted call. A saved link can help you find your last conversation again.

**Can’t connect directly?** On a [private site offering forwarding](docs/meet.md#optional-live-relay), both choose **Connect together → Connect via this site** and compare the new code. The site can observe addresses, timing and traffic volume. A personal connection carries your encrypted chat and board. You can both opt in to exchanging pending group invitations and decisions for this session. To share group posts, connect inside that group. The option is off by default and requires two open clients.

If you’re online at different times, choose **More ways → Send encrypted file**. Your contact can open the file and send one back. In the downloaded browser app, start with **Far away → Exchange contact cards → Share my card** and verify each other’s codes. Keep the same browser profile and site. Clearing site data can erase your identity and history.

In **Appearance**, match your device or choose Light or Dark. Pick Forest, Lake, Iris, Clay or Slate, adjust text size and spacing, and turn illustrations on or off. These choices stay with your browser.

### Invite one more friend

Open **Conversation details → Start a group**. Choose a new chat or board and two contacts. Each guest decides whether to share their profile with the other guest. After seeing the three names, each decides whether to join. Everyone needs browser version 2.8 or later. The organizer can meet the guests one at a time. To change membership, start a fresh conversation.

**Coming back without the organizer?** Open the same group on both devices. Choose **Connect together**, select each other by name and follow the prompts. From 2.9 onward, [this connection syncs just that group](docs/first-conversation.md#come-back-without-the-organizer). Neither guest needs to add the other as a private contact. Use **Members and updates** to exchange encrypted files instead.

### Start a private desktop group

Launch `common-room` on Linux x64, or extract the portable ZIP and open the **Start-Common-Room** launcher for your operating system with Node.js installed. The app opens a local browser on first use and returns to your group on subsequent launches.

1. Choose your name. One person selects **Start a group**. Everyone else selects **Join a group** and shares a signed card privately.
2. The organizer pastes or imports the cards and shares one invitation with the entire group.
3. Compare every name and all five blocks of the group code together in person or on a trusted call. Stop if anything differs. Everyone, including the organizer, selects **Join this group**.

Each participant runs one peer on a trusted LAN or private VPN. For delayed private mail, the recipient first approves a volunteer who enables mailbox storage. Delivery can work even if sender and recipient are never online together, provided each reaches that mailbox in time. Pending deliveries expire after seven days. A group can continue after the founder disconnects.

<a id="advanced"></a>

## Advanced view

Select **Advanced view** in the desktop conversation list for the feed, votes, mailboxes, network and sync log. It opens `advanced.html` on your local peer. The following walkthroughs use this view. The command line remains available for setup, recovery, offline startup and automation.

[First setup and upgrade notes](CLI.md#separate-computers-on-a-trusted-private-lan) · [Invitation format](docs/invites.md) · [Encrypted links](docs/transport.md)

## Keep control of your copy

- **Away from your usual network?** Use `./common-room start --offline`. Read, sign and queue from the same device. Switch online when you are ready.
- **Missing a post?** Choose **My feed → Expired → Request copy**. A live peer looks for the signed original along a single bounded path if immediate neighbours cannot help. A post can still be lost. [Measurements from 3,000 peers](docs/recall.md)
- **Need a break?** Open the check mark on a post to mute its author in that space. Undo via **My feed → Muted**. Open a private conversation to pause incoming private mail. Pausing preserves the history and pending messages may arrive after resuming.
- **Changing computers?** Stop the independent peer first. [Make an encrypted backup](docs/backup.md) and restore into a fresh data directory. Only run one copy of your keys. The [profile lock](docs/device-lock.md) protects a single local data folder.

[What if volunteers can help locate old decisions?](research/volunteer-routes.md) compares shared assignments, older clients, withdrawal and refusal. The beta uses the existing lookup protocol. It publishes no list of personal saves.

## Explore the desktop network

**Try a change of leadership.** Start the three-peer demo or open the downloaded `Common-Room.html`. In Sam’s view go to **Governance → Create community** and choose **Representative democracy**. Wait until Alice and Bob both see the community. Switch Sam offline. Alice can propose a change of leadership and Bob can vote yes. When Sam reconnects, his device verifies the result. Each community gets a home chat or board.

The founder chooses the first government. A majority of eligible members can replace it. The same rule applies to representative, direct, council and founder-led communities. Trust and server capacity never give extra votes. [How decisions work](GOVERNANCE.md) · [Article XI](CONSTITUTION.md#xi-consent-of-the-governed)

**Test the limits.** The [3,000-voter trial](bench/Governance.md) measures the effect of collusion, repeated votes, conflicting ballots, offline voters and a restricted founding roster. The [combined trials](bench/System.md) exercise 100 communities per run through 16 simulated days of messaging, voting, outages and memory loss. Open `Governance-Lab.html` from the downloaded source to explore how the voting threshold works.

The [live trial](bench/Live.md) runs 60 separately stored peers over real encrypted loopback sockets on a single machine. The browser checks in [browser-tests](browser-tests) use Python with Playwright and Chromium. Run `python browser-tests/invitation.py` and `python browser-tests/offline.py` from the project root. Set `CHROMIUM` to your browser executable.

**Follow a conversation across a network.** Open [Memory-Lab.html](Memory-Lab.html) from a downloaded copy of this repository. Press Play, follow the river trail map, then select a device. Save a thread, take its author offline, add a peer or reply to a fading conversation. This 42-day illustration uses the live memory engine. Its changing membership and simplified links are simulated.

**Try the desktop offline copy.** The local peer serves an installable browser interface. Use your browser’s install command where available. Under **About**, turn on **Keep public rooms offline** to keep recent public posts and drafts in this browser. If the peer process stops, you can keep writing. When it returns, unlock the peer and send your draft yourself. [Installation and storage details](CLI.md#install-the-web-client).

**Compare two feeds.** Post as Alice in gear. In Sam’s tab choose **My feed**, then **Trust here**. Check the same post as Bob. Each reader makes that decision independently for each space. Opening a thread can extend its life. Seeing it in a feed has no effect. Saving it keeps the available conversation on that device, and hiding it takes it out of that reader’s feed.

[Three 3,000-user memory trials](bench/Memory.md) · [Governance and evidence](GOVERNANCE.md) · [Feed and retention rules](PROTOCOL.md#local-memory-and-feed)

## Run the desktop app

**Linux x64 executable.** Extract the build, open a terminal in the extracted folder and run `./common-room`. The executable includes its runtime and dependencies.

**Portable ZIP.** Use Node.js 24+ or 22.13+ on the 22.x line. Run `node peer.mjs app` after extraction or use the launcher. Keep the extracted folder private once used.

**From source.** Use Node.js 22.13+ on the 22.x line, or Node.js 24+ and npm. Run these commands in the project directory.

```sh
npm ci --ignore-scripts
node peer.mjs app
```

**Three local demo peers.** Run `node peer.mjs demo` or `./common-room demo`. Open the **three full links** from the terminal in separate browser tabs. Keep these links private. Each unlocks a different device for the life of the process. A bare address shows an unlock prompt. Stop with Ctrl+C. On restart, open the new links to resume your conversations.

**Browser simulation.** To see the public handoff without installing anything, download the source ZIP, extract it, open `Common-Room.html` in a recent browser and select **Run handoff**. Try **My feed → +7 days** to see temporary copies expire. The simulation uses local Web Crypto and three in-page identities. Creating a governed community works in the simulation. Private messaging, mailbox settings and standalone space creation require live peers.

## See selective routing in action

Stop the three-peer demo and run `./common-room mesh` or `npm run mesh`. Twelve live peers start with separate local histories. Open Sam’s link and the link of someone outside his neighbour list. Post in **runs**. The other device can verify Sam’s signature and see which neighbour delivered the post.

Each peer calls the next member on a stable ring and on a second ring that reshuffles every two minutes. Incoming links supply the other neighbours. When a call stalls, a peer can try a backup without waiting for the original timeout. Signed room posts travel through neighbours. Private delivery opens direct links as needed. Groups of up to five keep a direct connection per pair.

Read the [3,000-peer propagation results](bench/README.md) for delivery measurements during outages, reconnects and a network split. The [routing rules](PROTOCOL.md#selective-routing) explain how peers choose contacts and recover.

## Try an offline private message

Use the three-peer demo for this walkthrough.

1. In Alice’s tab, open **Mailbox**. In the demo, Bob is already approved and has volunteered storage. Close the settings and switch Alice offline.
2. In Sam’s tab, select **Alice** under **Private messages**. Send a sample message. Wait for **Stored in 1 encrypted mailbox**. Bob’s counter increases while his inbox stays empty.
3. Switch Sam offline and reconnect Alice. Open her private conversation with Sam. Look for **Via Bob**. Bob removes his copy after receiving Alice’s signed receipt.
4. Reconnect Sam. **Delivered** means that Alice’s device accepted the message. It says nothing about when she read it.

With both endpoints connected, delivery goes directly to the recipient. Otherwise, each eligible mailbox can hold a complete encrypted envelope. The recipient sets a target of three copies by default. The demo has just one possible intermediary for each pair. On a private LAN, both hosting and approval start off. See [setup and upgrade notes](CLI.md).

## Give each conversation its own rhythm

Select **+ Create space**. Every member gets the format the creator signed into the space.

- **Chat** works for quick updates. In the desktop advanced view, press Enter to send or Shift+Enter for a new line.
- **Message board** keeps replies under a topic and brings active topics to the top. Enter adds a line. Select **Post topic** or use Ctrl/⌘ + Enter to publish.

Private groups start with **General** and **Bulletin board**. In the demos these are **runs** and **gear**. Each space shares the group's pinned roster. The creator can leave once another peer has a copy.

## Desktop boundaries

- Governance operates within an existing pinned group. All new communities include every pinned member as a voter. Check the invitation before joining. Existing restricted v0.5 charters need a saved copy on each device before upgrading. Votes are signed and public within the group. A key is not proof of a unique person.
- Reconciliation can reverse a close result. Leadership controls routine notices. There is no automatic expulsion, identity removal, public admission service or irreversible enforcement. Upgrade the whole group together.

- This is an experimental private beta. Use sample text on a trusted network. Keep it off the public internet. Private messages use end-to-end encryption. Peer links use TLS 1.3. Group posts are signed and readable to group members.
- Mailbox hosts can see who is exchanging messages, when and how much. An offline relay can delay cleanup. Expiry takes effect after seven days on cooperating peers. Endpoints keep their histories.
- Protect the device directory. The local archive key is stored there alongside the encrypted archive. The design has no forward secrecy against compromise of the recipient’s long-term key and has had no independent security audit.
- There is no hardcoded member count. Each device pins its roster at first setup. It holds a growing index of known posts, protected history and a temporary cache of other signed bodies. The large tests used simulated links. Dynamic membership, public discovery, proof of humanity, moderation, Bluetooth and SMS remain future work.

## Develop and test

After installing dependencies, `npm run build` rebuilds the web client, browser simulation and shared Network Lab engine. `npm test` exercises event validation, signed space declarations, private delivery, expiry, storage limits, duplicate suppression, restart recovery, local ranking, thread recall, governance, independent invitation setup, a six-process handoff and a sixteen-peer TCP routing test on loopback. Tests use temporary data folders.

To build the standalone Linux x64 archive, extract the [official Node.js v26.15.1 distribution](https://nodejs.org/dist/v26.15.1/) with its license. With GNU tar, xz and sha256sum installed, run

```sh
NODE=/absolute/path/to/node-v26.15.1-linux-x64/bin/node sh packaging/build-linux.sh
```

To produce the portable and website ZIPs from a Git checkout after installing the dependency, run `npm run build` and `python3 packaging/build-portable.py`. The portable build packages the tracked source and selected dependency files. The website kit separates the installable browser assets in `web/` from the embeddable service in `board/`. Never host the whole kit as static files. The tests in `browser-tests` also include `simulation.py` for the browser-only demo and `upgrade.py OLD_EXECUTABLE NEW_EXECUTABLE` for data migration between two Linux builds.

The Linux build script runs the source tests, packages the application and tests the extracted executable with three demo peers and independent peer processes. It writes the archive and checksum to `dist/`.

| File | Purpose |
| --- | --- |
| src/governance.mjs | Signed founding rules, fixed electorates, decisions, conflicting votes and succession |
| src/memory.mjs | Per-reader feed, trust, retention, hidden topics and recall |
| app.webmanifest, sw.js | Web app installation and static offline cache |
| src/core.mjs, src/spaces.mjs | Signed public posts, room declarations and synchronization |
| src/private.mjs, src/mailbox.mjs | Card verification, authenticated encryption, storage, relay policies and receipts |
| src/routing.mjs | Shared neighbour selection, failure recovery and rotating shortcuts |
| bench/ | Virtual network, raw measurements and stress test report |
| src/transport.mjs, src/runtime.mjs | Peer sessions, local API and browser access |
| peer.mjs, src/invitations.mjs | Identity management, signed cards and startup |
| src/setup.html, src/setup.mjs | One-time local setup and invitation review |
| src/simulator.js | Public-only in-browser transport |
| src/client.js, src/client.html, src/client.css | Conversation list, messages and appearance |
| src/group-wire.js, src/group-room.js, src/group-view.js | Three-person invitations, group history, transfers and conversation controls |
| src/pocket.js, src/direct.js | Browser storage, two-person exchanges and nearby connections |
| src/ui.js, src/shell.html, src/styles.css | Desktop advanced view and classic simulation |
| board/ | Separate signed website discussion service and embeddable interface |
