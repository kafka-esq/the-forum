# Release record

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
