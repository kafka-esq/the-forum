# Building a commons

A neighbour with a spare computer can keep the room available. A neighbour with a borrowed phone can have an equal say. A third can build a better reader. If any of them leaves, the others can carry on with what they still hold.

These are design tests for the [constitution](../CONSTITUTION.md).

- **Share according to capacity.** A person can decline mailbox work, mute a contact or keep a useful thread. Running more machines, storing more bytes and attracting more readers earn no votes. In a desktop group a vote belongs to an eligible key. Checking one key per person is still a human responsibility.
- **Keep power local and reversible.** A desktop group can replace its founding leader. Trust affects the reader who chose it. There is no network-wide popularity score or administrator. A hosted board has a different bargain. Its operator can see, omit and retain posts and can shut it down.
- **Keep an exit open.** In browser and desktop settings, **Take my posts** downloads your available signed posts as readable JSON. Keep the file private. It may reveal names, relationships or text you quoted. It excludes secret keys and desktop private mail. It cannot restore a profile, recover lost posts or erase anyone else's copy. Use the separate [desktop backup](backup.md) for recovery.
- **Leave room for another implementation.** Specify the bytes, acceptance rules and limits. Exercise a second implementation. The [Python board reader](reader.md) is the first example. Nobody needs the reference interface to read that board.

[Meeting someone in a private group](introductions.md) explores names, discretion and staying connected after leaving. It is a proposal for the next client.

## How we choose what to build

Start with the [component map](components.md) to find the implementation, reference, test and remaining gap for each part of the protocol and clients. Run `node --test test/components.test.mjs` after adding a module.

For each new function, describe the human need, identify a working open-source analogue and a failure worth preventing, check the exact dependency and its licence, and write a small test for the boundary we own. Prefer the existing implementation when its scope fits. Wrap it when only the interface differs. Keep changes isolated and offer generally useful fixes upstream. If a new component is warranted, record why. For work affecting identity, privacy, durability or governance, also test rejection, interruption and recovery.

The following are design comparisons. Only the dependencies listed below were incorporated. A problem in the third column is a risk for Common Room or an observed local result, not a claim that the reference project has that defect.

| Function | Reference | Decision and check |
| --- | --- | --- |
| First use and appearance | [Mastodon preferences](https://docs.joinmastodon.org/user/preferences/) and [Apple onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding) | A sample conversation is optional. Appearance stays on the device. Test a small viewport, larger type, dark mode and reload in `browser-tests/client.py`. |
| Pairing | [Syncthing](https://docs.syncthing.net/intro/getting-started.html) and [Signal](https://support.signal.org/hc/en-us/articles/360007060632-What-is-a-safety-number-and-why-do-I-see-that-it-changed) | A display name is easy to copy. Both people compare a code and approve. Exercise a wrong reply and an expired invitation in `browser-tests/direct.py`. |
| Signed records and alternative clients | [Nostr NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md) | Define one serialization. Check Unicode, authors and reply references in `test/board.test.mjs` and the Python reader. Common Room has its own wire format. |
| Browser synchronization | [webrtc-rs flow control](https://github.com/webrtc-rs/webrtc/blob/master/examples/data-channels-flow-control/data-channels-flow-control.rs) | A sender can outrun a receiver writing to disk. Limit outstanding posts to 16. Replay a 310-post backlog and then exchange live messages in `browser-tests/pocket.py`. |
| Intermittent links | [Briar](https://briarproject.org/manual/) and [Zephyr mesh segmentation](https://docs.zephyrproject.org/latest/services/connectivity/bluetooth/api/mesh/sar_cfg.html) | Separate a signed update from its carrier. Reorder, duplicate and damage parts before recovery in `test/courier.test.mjs`. |
| Group routing | [libp2p GossipSub](https://github.com/libp2p/specs/blob/master/pubsub/gossipsub/gossipsub-v1.1.md) | Use a few neighbours and repair gaps. Compare delivered copies with expected recipients in `bench/live.mjs`. No GossipSub wire compatibility. |
| Memory | [IPFS pinning](https://docs.ipfs.tech/concepts/persistence/) | A popular cache can still forget the only copy of a quiet thread. Keep explicit saves separate from ranking. Check retention, hiding and recall in `test/memory.test.mjs` and `test/recall.test.mjs`. |
| Private mail | [TweetNaCl.js](https://github.com/dchest/tweetnacl-js) and [Briar Mailbox](https://briarproject.org/manual/) | Use the library for encryption. Check wrong recipients, relay storage, receipts and expiry with the private and mailbox suites. Allow for visible traffic metadata. |
| Local state and restoration | [SQLite locking](https://sqlite.org/lockingv3.html) and [Borg key management](https://borgbackup.readthedocs.io/en/stable/usage/key.html) | Prevent simultaneous profile writers. Prove restoration in a fresh directory with `test/device-lock.test.mjs` and `test/backup.test.mjs`. |
| Offline UI | [MDN's offline game](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/js13kGames/Offline_Service_workers) | Cache an explicit list of static files. Check private drafts and tokens stay out of the public cache in `browser-tests/offline.py`. |
| Member decisions | [Decidim](https://docs.decidim.org/en/develop/features/general-description) | Keep participation and a binding decision distinct. Test succession without the founder and conflicting votes in `test/governance.test.mjs`. |
| Website embeds | [giscus embedding report](https://github.com/giscus/giscus/issues/1560) | Site isolation policies can prevent framing. Test a real second origin in `browser-tests/board.py` and offer the standalone board link if framing is blocked. |

## Software reused in this release

| Component | Use and distribution |
| --- | --- |
| [TweetNaCl.js 1.0.3](https://github.com/dchest/tweetnacl-js) | Pinned runtime dependency, Unlicense. The standalone HTML includes its notice. The portable archive carries the package licence and the Linux archive carries TWEETNACL-LICENSE.txt. |
| [Node.js](https://github.com/nodejs/node/blob/v26.15.1/LICENSE) | The Linux executable includes Node.js 26.15.1 and its bundled components. See NODE-LICENSE.txt in that archive. Other builds use the operator’s runtime. |
| [Python cryptography](https://cryptography.io/en/latest/) | Optional reader dependency installed separately, Apache-2.0 or BSD-3-Clause. Browser APIs are provided by the device. Playwright and Chromium are test tools and are not shipped. |

### Licence decision pending

There is no project-wide open-source licence grant in this release. Third-party terms remain in effect. Access to the repository by itself does not give a blanket right to redistribute the original code. See [GitHub’s explanation](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository).

A proposal for the rights holder is [AGPL-3.0-only](https://spdx.org/licenses/AGPL-3.0-only.html) for the shared service and reference application, with a separate [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) implementation kit. Section 13 of the AGPL gives people interacting over a network with modified versions a route to the corresponding source. A permissive kit would help independent clients implement the protocol. Before adoption, check contributor rights, mark the boundary of the kit file by file and include the applicable notices. This proposal makes no grant and sets no terms on anyone’s conversations.

## What repository history changed in 2.0

When proposing a feature, include the upstream issue, the implementation or discussion that addressed it, and a local test with an explicit failure condition. Keep reports and confirmed fixes distinct. Check whether an older workaround still applies. Describe what can go wrong if we import it. Link an upstream test when available, and record negative findings too.

| Evidence from development history | Local result and response |
| --- | --- |
| [Element #14633](https://github.com/element-hq/element-web/issues/14633) describes people mistaking an accidental ignore for a connection problem. [Mastodon #7813](https://github.com/mastodon/mastodon/issues/7813) describes muted posts resurfacing through a different view. | Confirm the person and scope, list active choices together and test for stale quotes in two views. `browser-tests/protection.py` also checks the draft after a reload. Independently quoted text can still be visible. |
| [Dexie #613](https://github.com/dexie/Dexie.js/issues/613) and [merged change #1398](https://github.com/dexie/Dexie.js/pull/1398) narrow retry to failure at transaction creation and guard against loops. | A real Chromium database handle closed just before a journal write produced the same InvalidStateError here. Reopen once, verify the original profile and archive key, then start the transaction. Never replay an operation that started. `browser-tests/pocket.py` checks the successful write, a mid-transaction abort, a deliberate close and changed identity. |
| [Workbox #1316](https://github.com/GoogleChrome/workbox/issues/1316), [PR #1342 with upgrade tests](https://github.com/GoogleChrome/workbox/pull/1342) and [later tradeoffs in #1793](https://github.com/GoogleChrome/workbox/issues/1793) show why interrupted cache replacement needs a full lifecycle test. | Generate separate cache IDs for each shell from its worker and assets. `browser-tests/update.py` forces a failed download, verifies the previous version offline and retries. Check activation, client control, the new offline shell and unrelated data independently. |
| [Meshtastic #919](https://github.com/meshtastic/firmware/issues/919) reports how dropping a duplicate too early prevents a fresh acknowledgement. | We injected one missing application frame with the connection still open. Direct mail already recovered. Three relay cases stalled. The same approved relay can now retry deposits and receipts on the existing link. `test/mailbox.test.mjs` checks all four cases, single display and cleanup. A paused inbox can still see encrypted retries at the network layer. |
| [Unity WebRTC #994](https://github.com/Unity-Technologies/com.unity.webrtc/issues/994) describes missing data under load. Compare [Pion's sender](https://github.com/pion/webrtc/blob/main/examples/data-channels-flow-control/main.go) with [Web Platform Tests](https://github.com/web-platform-tests/wpt/blob/master/webrtc/RTCDataChannel-bufferedAmount.html). These are separate projects. | A burst can require many writes after a single low-buffer event. Queue a bounded amount and drain in order. If a connection stalls, end it so a fresh inventory can recover. `browser-tests/direct.py` checks a real burst, a forced drain, queue caps and a fresh pairing. |
| [jsQR #101](https://github.com/cozmo/jsQR/issues/101) reports sensitivity to high-resolution images. [The encoder's byte-mode discussion](https://github.com/kazuhikoarase/qrcode-generator/issues/73) highlights the need for an explicit encoding. | Bound decoder dimensions. Encode Unicode as UTF-8 with base64url for multi-part scans. `browser-tests/handoff.py` uses a canvas video stream and exercises reversed, duplicate and mixed images. Physical camera quality remains a separate field check. |

The QR implementation bundles [qrcode-generator 2.0.4](https://github.com/kazuhikoarase/qrcode-generator) under MIT and [jsQR 1.4.0](https://github.com/cozmo/jsQR) under Apache-2.0. It uses no remote QR service. See [notices](qr-notices.md).
