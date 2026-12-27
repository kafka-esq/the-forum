# Independent review and field trials

**Status for 2.22.1** · Internal engineering checks only. No external assessment, certification, physical-device sign-off or voluntary adoption claim. Publication of a repository is separate from operating a live service.

## Review materials

Review the exact release commit and compare artifact hashes against [the release record](https://github.com/kafka-esq/the-forum/blob/main/RELEASES.md). Use the source checkout for the whole system. The portable kit includes the locked JavaScript dependencies, tests, browser fixtures and operator documentation. The protocol kit is a smaller, independently runnable subset. The compiled Linux build uses Node 26.15.1. Record runtime, test omissions, revision and build differences. Repeat review if the candidate changes materially.

Use disposable identities and fictional conversations, isolated loopback servers or an authorized private test network. The scope excludes live third-party systems, real credentials, public deployment, outreach and paid services. Do not include private keys, snapshots, codes, addresses, session URLs, screenshots of private screens or message text in reports. Agree a confidential reporting channel with the maintainer before disclosing sensitive findings. This document does not authorize a test against someone else's installation.

## What to verify

**Recipient continuity.** Run the three-profile [late completion test](../browser-tests/late-contact.py) and repeat the [manual check](../BETA.md#keep-the-right-recipient) on distinct devices. Delay both approval orders and try closing the app mid-import. Verify the intended peer sees the marker once and no other chat or board contains it. Stop on an unexpected audience. Check keyboard focus after incoming edits and after dismissing a menu. For terminal setup, interrupt the process just before and after first publication in a private disposable folder. Follow [recovery guidance](../interop/live.md) and check the original identity.

An independent reviewer should be able to read and run the code, choose additional checks and report directly to the maintainer. Record any involvement in implementation and other conflicts. Review both decisions and behavior. The [component map](components.md), [privacy boundaries](privacy.md), [browser protocol](browser-protocol.md) and [peer transport](transport.md) are starting points.

| Area | Required evidence | Example checks in the source distribution |
| --- | --- | --- |
| Identity and recovery | Verify ownership and contact pins, explicit approval, fresh destination, interrupted writes, duplicate attempts, backup scope, post-commit recovery, cloned-key risk and inability to revoke old copies | `browser-tests/travel-storage.py`, `browser-tests/travel.py`, `test/backup.test.mjs` |
| [Author updates](browser-protocol.md#author-updates-on-boards) | Check same-room signer attribution, clock skew, a missing parent, and retention of the earlier claim. Compare with clients that only render the reply. | [Signed updates](../test/threads.test.mjs) and [restart](../browser-tests/topic-update.py) |
| [Invitation exchange](browser-protocol.md#pending-invitations-over-a-relay) | Verify separate consent on each new connection and each introduction, recovery after a missing final decision and separation from group post routes. Check what a private decline reveals. | [Three browsers](../browser-tests/relay-invitations.py) and [two terminals](../browser-tests/relay-membership-interop.py) |
| [Live forwarding](browser-protocol.md#optional-live-relay) | Independently assess the complete session design, key lifetime and confirmation, traffic analysis, loss of scope, operator trust, resource limits, long-poll timeouts, inventory credits, interruption and the separate direct route. Verify the actual proxy policy and retained data. | `test/site-link.test.mjs`, `test/relay-inventory.test.mjs`, `browser-tests/relay.py`, `browser-tests/group-relay.py`, `browser-tests/relay-pages.py`, `bench/relay.mjs` |
| Optional [reconnection](meet.md) | Review origin isolation, address and timing disclosure, long-term box key use, fresh attempts, direction and group separation, bounded request lifetimes and the two approvals. Verify the proxy and cached shell independently. | `test/meet.test.mjs`, `test/meet-server.test.mjs`, `browser-tests/meet.py`, `bench/meet.mjs` |
| Contact links | Check what reaches the site, email draft, QR and file. Try matching names, changed saved keys, cancellation, offline restart and a different browser profile. Check that the confirmation remains reachable by keyboard at 200% text. Verify that reopening a link cannot approve a peer or start a live session. | `browser-tests/contact-link.py`, `browser-tests/names.py`, `browser-tests/relay-cards.py` |
| First use | Block storage, interrupt a save and separately interrupt the read after a successful save. Confirm the page keeps the name or asks to reopen the same profile as appropriate. Check practice mode while someone registers in another tab. Make the first offline install lose an asset. | `browser-tests/setup-firefox.py`, `browser-tests/setup-storage.py`, `browser-tests/worker-install.py` |
| Reopening and consent | Check that restarting restores only the right local context. Verify no posting without user action, stale-tab behavior and opt-out. Separate intentional disconnection from a short outage. | `browser-tests/cold-start.py`, `browser-tests/web-drafts.py`, `browser-tests/resume.py` |
| Independent live client | Compare role, contact, reply and room binding. Check premature frames, duplicate inventories, declined approval, changed profile during unlock, simultaneous use, interrupted replacement and terminal exposure. Confirm the browser transport receives no private key. | `interop/test_live.py`, `interop/test_live_store.py`, `interop/test_direct_wire.py`, `interop/test_live_sync.py`, `browser-tests/live-interop.py`, `browser-tests/live-terminal.py` |
| Invitation and membership decisions | Check that private links stay private by default. Observe the title before introduction, the full roster before joining, and no group posts before all three agree. Interrupt each step, try a stale profile, dismiss and reconnect. | `interop/test_live_groups.py`, `interop/test_live_membership.py`, `browser-tests/live-groups.py`, `browser-tests/live-group-terminal.py` |
| Saving during an interruption | Abort before commit. Interrupt the first read after commit. Verify that a second draft survives and Refresh cannot duplicate the original post. Restrict disk space during terminal setup and check for a complete file or a clean retry. | `browser-tests/send-storage.py`, `interop/test_live_store.py` |
| Return after disconnection | Check the difference between a failed save and a failed transmission. Stop a relay while both terminals are open. Verify the offline edit survives a restart, reaches the other profile once and stays attached to the original topic. On a phone, verify a group report says nothing about the third member or who read a post. | `browser-tests/relay-terminal.py`, `interop/test_live.py`, `browser-tests/sharing.py`, `browser-tests/group-return.py` |
| Resuming a group | Stop the host and restart one browser at a time during the two approvals and before sending the last signature. Verify that an organizer offers both final copies for simultaneous replies. Only a complete incoming agreement can narrow the immediate suggestion. Reopen Members to check that either copy remains available. | `browser-tests/consent-restart.py`, `browser-tests/guided-consent.py`, `browser-tests/consent-session.py` |
| [Offline membership](browser-protocol.md#membership-files) | Ensure a guest can share only with the organizer. Reject cross-recipient files. Recheck after a preview, dismissal, interrupted write and profile restore. Repeat with each client as organizer and the other guests offline. Confirm group posts always require a separate transfer. | `browser-tests/consent-files.py`, `browser-tests/consent-terminal.py`, `browser-tests/consent-storage.py`, `interop/test_live_group_files.py`, `interop/test_live_group_session.py` |
| Moving an existing group | Verify all three consent records, membership pins, pending decisions and local departures. Check that opening a single signed reply cannot silently send history or create a new contact. Review terminal handling of keys and interrupted output saves. | `browser-tests/group-travel.py`, `browser-tests/one-post.py`, `browser-tests/group-interop.py` |
| Group and linked access | Review introduction, membership, leader replacement, local departure, link approval, revocation, offline caches and gaps in appeal or removal procedures. | `browser-tests/group-sync.py`, `browser-tests/linked.py`, `test/governance.test.mjs` |
| Mail and custody | Establish who can read content and metadata, how queued delivery survives interruption and which old keys can still read stored messages. Inspect relay and retention permissions. | `test/private-runtime.test.mjs`, `test/mailbox.test.mjs`, `interop/mail.py` |
| Website publication | Confirm publication requires both operator choices. Validate credential isolation, origin and room pinning, audience changes, signed parents, cached copies and removal across tabs. | `test/board.test.mjs`, `test/follow.test.mjs`, `browser-tests/board.py`, `browser-tests/follow.py` |
| Supply chain and updates | Compare two clean builds, manifests, runtime and dependency notices, local host policies, rollback and retention on upgrade. Assess operator defaults. | `browser-tests/update.py`, `browser-tests/profile-upgrade.py`, `browser-tests/upgrade.py` |

Map applicable web requirements to [OWASP ASVS 5.0](https://asvs.owasp.org/), mobile storage and platform checks to [OWASP MASVS](https://mas.owasp.org/MASVS/) and release practices to [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final). Record which controls apply and justify exclusions. These references do not certify a build.

## Reproduce the local checks

Use the portable directory, or install the locked dependencies in a clean checkout. The browser checks need Python, Playwright, Chromium, Firefox, cryptography, aiohttp and libsodium. For HTTPS checks also install OpenSSL. Use `CHROMIUM` for a specific executable. Run in a fresh private workspace.

```sh
node --test
npm run build:web
python3 -B interop/mail.py
python3 -B -m unittest discover -s interop -p 'test_*.py'
python3 -Bu browser-tests/relay-https.py . .
python3 -Bu browser-tests/relay-host.py chromium firefox
python3 -Bu browser-tests/relay-host.py firefox chromium
for check in topic-update relay-invitations relay-membership-interop source setup-firefox setup-storage send-storage worker-install worker-claim names contact-link sharing copies group-return welcome-race consent-storage consent-terminal consent-files consent-session guided-consent consent-restart live-interop live-terminal live-groups live-group-terminal relay-terminal relay-interop relay-cards relay-host cold-start web-drafts travel-storage travel resume group-sync group-travel one-post group-interop linked board follow device-check
do
  python3 -B "browser-tests/$check.py" || exit 1
done
```

On the trial branch, each of the five hosted browsers signs a synthetic reply to one test topic using `src/core.mjs`. The [handoff test](../browser-tests/runner-post.py) passes only those public records to the Linux job. Python and JavaScript verify the replies in opposite orders with repeats before receiving the topic. Check the same ordered IDs, five authors and one reconstructed thread. This exercises the shared post format across hosts. It skips live routing, discovery and admission. Hosted tests cannot replace the device worksheet.

For upgrades pass the previous and current extracted website `web/` directories to `browser-tests/profile-upgrade.py`. Pass the previous and current Linux executable paths to `browser-tests/upgrade.py`. Chromium tests can supply loopback addresses when there is no local network. Record that condition separately. The cold start test supports `NATIVE_LAN=1` to suppress loopback assistance. For a separate restart check run `python3 -B browser-tests/relay-host.py` with one of `chromium`, `firefox` or `webkit`. Add a second engine name to use that browser on the narrow screen. The test closes the host process, exits both browsers, starts them from disk with the server still absent and checks both offline edits after the same origin returns. Verify the HTTPS and client tests separately. Browser engines on hosted runners cannot establish whether Safari, physical cameras or hardware background policies work.

## Physical trials still required

Open [the two-device worksheet](device-check.html) locally. Test at least these pairings on real devices with consent. Use a new disposable profile for each trial. Disable observation while a participant records a key or handles a private file. Keep the original data until the restored profile is verified. Results stay on the device unless the participant explicitly exports and shares a report.

| Pair | Extra observation | Current physical evidence |
| --- | --- | --- |
| Android and iOS | Camera permissions, QR scan both ways, app installation, termination, reconnect and switching Wi-Fi | Pending |
| iOS and macOS | Installed app versus browser storage, file handoff, backgrounding and VoiceOver | Pending |
| Android and Windows | Screen reader, file picker, interrupted install, upgrade and large text | Pending |
| Linux and Windows | Keyboard-only setup, desktop peer and browser launch, profile recovery and queued mail | Pending |
| macOS and Linux | Independent setup, cross-browser reconnection, restart, offline posting and recovery | Pending |

Use TalkBack, VoiceOver, Narrator or Orca where appropriate. Record blocked or skipped cases explicitly. Verify offline use after stopping the original host. For interrupted sync verify exact message counts and parents. A test result file is a participant's report, not device attestation. Keep [voluntary return](adoption.md) separate from the scheduled exercise.

## Release decision

For each finding record affected revision, expected and observed behavior, reproducible steps with synthetic data, impact, severity, remediation owner, fixed revision and independent retest. A correction needs a regression test and review of affected releases. Hold public release for unresolved material security or privacy findings, incomplete independent review, missing rights clearance, missing hardware checks, inability to recover approved data or evidence of unintended disclosure. A reviewer must identify unexamined surfaces. Preserve an explicit record of any remaining risks and who accepted them. Deployment requires a separate decision.
