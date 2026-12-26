# Release record

## The Forum 2.2.0 · Private beta · 2026-12-26

[Walk through repair night](docs/visual-guide.md) · [Read the stress-test results](bench/Review-22.md) · [Check remaining work](docs/beta-checklist.md)

Upgrade group members together. Stop the peer and [back up its data](docs/backup.md) first. Keep the same profile, browser origin and desktop data directory. A different standalone file can have separate browser storage.

- **A second screen.** [Link a browser](docs/linked-devices.md) through a one-time QR code, a six-digit comparison and the original computer’s approval. Both screens share the account, rooms, private mail and vote. The peer must stay reachable. Setup still requires private HTTPS. An optional local limit counts sessions, including the original peer. The group does not enforce a physical device cap.
- **Interoperability.** A separate [Python client](interop/pocket.md) exchanges encrypted one-to-one browser updates. Full compatibility between independently running group clients and website boards remains open.
- **Drafts and delivery.** An interruption pauses a private conversation. Sending a shared draft clears matching copies in other tabs. Returning senders can collect delayed receipts. Changes to a mailbox’s policy trigger a storage recheck. An unavailable optional linking address no longer prevents local startup.
- **Boards.** A website reply keeps its text on refresh. A change from invitation-only to public requires confirmation before publishing an existing draft. Operators still have access to submitted text and can expose existing history. The website journal allows one writer per directory.
- **Decisions.** Muted replies no longer lift topics in the personal feed. Reaffirming current leadership preserves an approved notice’s protection. Older clients can interpret this last case differently. New desktop rosters check names for additional ambiguities.

### Checks on Linux x64

| Exercise | Observed |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, extracted portable kit on 24.24.0 | 133 passed in each run, zero skipped. |
| Linux executable and extracted website kit | 22 and 11 checks passed respectively. All archive checksums verified. |
| 14 Chromium scripts | Profiles, signed invitations, browser pairing, offline files, Python exchange, device linking, drafts, private and shared conversations, website embeds, updates and the simulation passed. Phone and camera input used emulation or fixtures. |
| Upgrade from the extracted 2.1.0 executable | Identity, posts, saves, trust, private mail, delayed delivery and cleanup survived. The group created a new charter. |
| Admission | 10,000 unlisted authors were rejected directly and through a member. An admitted automated key posted all 100 messages. Admission alone cannot establish human authorship. |
| Delivery and recovery | All 1,593 expected remote copies arrived on 60 local peers. In a separate 3,000-peer simulation only 3 of 500 searches succeeded when the author was offline and one unrelated online copy remained. Volunteer preservation is a research model only. |

**Use sample conversations.** Real phone and cross-platform trials, independent review, account recovery, community admission and stronger recovery for rare posts are still open. No public service has been deployed.

### SHA-256 of release downloads

```text
a6849f2178b4ce9d564678e019b863cb64864525d55938724bef8b6bbb3005d6  The-Forum-2.2.0-linux-x64.tar.xz
1716ee86cea110b60b15a7958e82a34e87c9eb8f6ac038c7ebd24c62395fbce1  The-Forum-2.2.0-portable.zip
24e5b248ee4b80934db1eaf2239c6c49ee198c550ec76ff19e776ece9921556f  The-Forum-2.2.0-website.zip
c82724ab05ff2f97b8a9eb687400d799867c4288695e48846b8a51c45284e210  The-Forum-Client-2.2.0.html
```

## The Forum 2.1.0 · Private beta · 2026-12-26

Common Room is now **The Forum** in the client. Keep the original application origin, browser profile and desktop data directory. The desktop executable, launch scripts, internal filenames, protocol identifiers and database keys keep their old names. Back up a stopped desktop peer before upgrading. A new standalone HTML file can have separate browser storage.

- [Check the audience](docs/privacy.md) before writing. The main conversation view and website composer explain who can read the text. Mailbox relays still see delivery metadata. Group posts and hosted boards have no end-to-end group encryption.
- Separate same-name browser contacts by a short visible label. Confirm the full code with the person. A stale tab refuses a journal write if the profile or relevant contact has changed.
- The [component map](docs/components.md) connects 26 parts of the implementation to reference projects, local checks and limitations. [Independent mail checks](interop/README.md) exercise six signed envelopes and six receipts using JavaScript and Python.

### Checks

| Exercise | Observed on Linux x64 |
| --- | --- |
| Extracted portable build on Node 24.24.0 and source on Node 26.15.1 | 111 tests passed on each. |
| Packaged executable and website kit | 19 integration tests passed on the Linux executable and eight Node tests passed on the extracted website kit. |
| Upgrade from 2.0.0 using both extracted executables | Identity, saved board post, trust and private history survived. Queued mail reached its recipient and the relay cleared the copy. |
| 11 Chromium scripts | Passed for browser profiles, chat, board, file exchange, contact names, setup, UI, offline use and updates. Camera and mobile layouts used fixtures. |
| 60 local peers from the portable build | After 15 peers disconnected and rejoined, 1,593 of 1,593 expected remote copies arrived with zero duplicate stores. Both direct and relayed private messages received receipts. |

These checks use disposable identities and a single Linux host. Physical phone, macOS and Windows trials and independent security review remain open. Use sample messages.

### SHA-256 of release downloads

```text
f9c95c559741a6fef2950e330d5ec83e9cd6ff456e4442717bc5844b9e97cec9  The-Forum-2.1.0-linux-x64.tar.xz
2eec39ff790155945748d65f70406ce2de7375cbfb103314998a6d63660468da  The-Forum-2.1.0-portable.zip
ba08b034038eb2ae9cc1aead6fa041c9ae0a415b0f89d2f9aa487967a174d6c1  The-Forum-2.1.0-website.zip
e5ec795bfa86e6f03b9a776dd6a2bcd31c9cf9803c56c66f97f6bbb23109038b  The-Forum-Client-2.1.0.html
```

## 2.0.0 · Private beta · 2026-12-26

Start with [one friend](BETA.md). The browser app offers a practice conversation, signed pairing over local Wi-Fi, separate chat and board views, encrypted offline transfers, theme and type options, and a readable export of your own posts. The desktop app opens in the conversation view with the previous controls under Advanced view. Its groups still work when a founder goes offline.

Use **Show QR code** and **Scan QR code** in Common Room for invitations, replies and cards. You can also choose an image, copy text, use a file, share through the operating system where supported or create a mail draft. Long invitations use a manual attachment. Keep names and network details private. Always compare the code with the intended people.

The [website kit](board/README.md) has an installable browser app and an optional, separately hosted forum. A [Python reader](docs/reader.md) independently verifies the website posts. Browser pairs, desktop groups and website boards share signed post conventions and keep separate membership and identities. The website operator can read that discussion.

### Downloads and reproduction

The standalone client is the repository's `Common-Room-Client.html` with the release number added to the filename. Serve only the website kit's `web/` directory on a dedicated HTTPS origin for installation. The Linux x64 executable includes its runtime. The portable desktop kit requires Node.js 24+ or 22.13+ in the 22.x line. See [build steps](README.md#develop-and-test) and [licences and development history](docs/precedents.md). This release record lives outside the archives.

```text
52d02c703c504d8b9c0acb84bb19db053894e75e13a865431c3adbbeeeda774c  Common-Room-2.0.0-linux-x64.tar.xz
61f6d5a867eadea32dab106efe5647a2cfc48342360e8d3844b28810d82ff13b  Common-Room-2.0.0-portable.zip
263217a1fda0e67cdd246eabdc07e11ebd9ae88067c9bc0bb68f4a77b90cda6a  Common-Room-2.0.0-website.zip
7bd0961e41dea2bceb930f7c64ed2c816e3aa43626a858c20a2cfeab25c6a720  Common-Room-Client-2.0.0.html
```

### Checks on the release

| Test | Result |
| --- | --- |
| Linux source on Node.js 26.15.1 and clean portable extraction on 24.24.0 | 109 of 109 tests passed on each, including dropped confirmations on a live connection. |
| Extracted Linux x64 application | 19 integration checks passed plus restart, migration from 1.0, invitation, group, offline and private cache trials. |
| Browser tests on Linux Chromium | Ten scripts passed, including signed QR exchange, camera simulation, mail draft inspection, 310-post backlog, startup after storage interruption and two failed service worker updates followed by recovery. |
| Extracted website kit | Eight Node tests passed. Cross-origin embedding, two authors, restart and modified byline rejection passed. |
| [Live trial](bench/Live.md) from the portable ZIP | 60 stores on one machine, 15 disconnected writers, 1,593 of 1,593 expected remote copies, no duplicate stores. All 60 accepted a 31-vote decision after an election with the founder offline. Direct mail and relayed mail both received receipts. |
| [Slow-link handoff](docs/carriers.md) | One sealed message took ten numbered parts. Missing, duplicated, damaged and reordered parts were handled before importing a single copy. |

Use sample conversations. The browser tests used disposable profiles, local WebRTC sockets with a loopback adapter fixture, generated images and a canvas video stream. The tests inspected draft links without sending mail. Mobile layouts were exercised on Linux. Physical cameras, phone operating systems, macOS, Windows, Bluetooth and modem links need separate trials. There is no independent security audit or automatic proof of unique humans. Keep a protected backup before upgrading desktop peers. Clearing browser storage can erase a browser identity.

## 1.0.0 · Private external beta · 2026-12-26

Start with the [three-person field trial](BETA.md). Use a private LAN or VPN and test messages. Keep a pristine archive for distribution. An extracted portable folder may contain private data once used.

The Linux x64 archive includes Node.js 26.15.1. The portable ZIP includes the source, client, simulations and TweetNaCl. It needs your own Node.js runtime. Each archive contains a SHA256SUMS file for the extracted files. These are the SHA-256 digests of the tested downloads.

```text
0e9fb0266ebd83bcf976e9b1406378382456f9e20f7184420292294eb6c5c937  Common-Room-1.0.0-linux-x64.tar.xz
55e74301c773f17270f8e37d1a24b2bc7bf2bc022e278b54b597e15d5e364baf  Common-Room-1.0.0-portable.zip
```

The digests identify the original downloads. Rebuilding with another toolchain can produce different bytes. For the portable ZIP, run `npm ci --ignore-scripts`, `npm run build` and `python3 packaging/build-portable.py` in the Git checkout. See the [Linux build instructions](README.md#develop-and-test) to build the executable. This release record is kept outside both archives.

### Checks on the release

| Exercise | Observation |
| --- | --- |
| Node.js 24.24.0 and 26.15.1 on Linux x64 | 95 of 95 source tests passed on each runtime |
| Fresh portable extraction with no dependency download | 95 of 95 tests passed on Node.js 24.24.0 |
| Extracted Linux executable | 17 of 17 integration tests passed, plus a restart and relay smoke test |
| Chromium against both downloads | No reported installability errors. Browser-only drafts and the opt-in public snapshot survived shutdown. Tested private text, private drafts, settings and the access token stayed out of persistent public storage. |
| Three live browser sessions | Verified invitation, wrong organizer rejection, newer signed card, direct delivery, mute, pause and election with the founder stopped |
| Linux demo upgrade from 0.5.0 | Same identities, board history, saves, trust and private history. A pending mailbox message arrived and the relay cleared it. |
| Portable 60-peer trial | 15 offline writers. All 1,593 expected remote post copies reached disk, zero duplicates. A restarted relay handed off mail. All 60 peers agreed after 31 votes changed the leader. |

The [live workload](bench/Live.md) runs independent stores and TLS sockets inside a single process. A separate [combined workload](bench/System.md) simulated 100 groups of 30 users across 16 days. Neither measures reliability across physical devices. Run the beta on separate machines before drawing conclusions about real network performance. The [3,000-voter trial](bench/Governance.md) counts keys. A majority of colluding eligible keys can still take control. No independent security audit has been performed.

### Upgrade notes

1.0 adds browser review of signed address updates and a portable archive. The built-in chat and board in independent groups appear as General and Bulletin board. Their wire IDs and old posts carry over. Review the [upgrade notes](CLI.md#data-privacy-and-upgrades) before changing versions. Stop all peers, protect their profiles and upgrade together.

- [0.7.0](https://github.com/kafka-esq/the-forum/commit/86b8ee67bcf73a498089105ff2ff415169680a3c) added offline startup, encrypted backups, profile locking, local mute and inbox pause, conservative mailbox reconciliation and bounded post recall.
- [0.6.0](https://github.com/kafka-esq/the-forum/commit/f0dc935598c113aa20b64b54b4b4fac10ca8d977) added signed group invitations, pinned encrypted peer links and a vote for every pinned member in new charters.
