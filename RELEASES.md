# Release record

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

- [0.7.0](https://github.com/kafka-esq/common-room/commit/86b8ee67bcf73a498089105ff2ff415169680a3c) added offline startup, encrypted backups, profile locking, local mute and inbox pause, conservative mailbox reconciliation and bounded post recall.
- [0.6.0](https://github.com/kafka-esq/common-room/commit/f0dc935598c113aa20b64b54b4b4fac10ca8d977) added signed group invitations, pinned encrypted peer links and a vote for every pinned member in new charters.
