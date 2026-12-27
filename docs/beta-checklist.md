# What can a new member actually do?

**The Forum 2.22.1 · Private testing with sample data.** The aim is for an ordinary person to join a conversation, keep it going and leave safely. Count success when the person completes the task without a developer standing beside them. A scripted test gives us a reason to try a real-world trial. Human testing is still needed.

| Task | Available in this build | What still needs work |
| --- | --- | --- |
| [Exchange contact links](first-conversation.md#share-a-contact-link) | On HTTPS, share a reusable card and choose whether to reopen a matching chat or board. Pasting a link also works offline in the terminal. | [Try returning unaided](adoption.md#return-with-a-contact-link). Can people tell saving a contact from starting a live connection? |
| Start a [browser conversation for three](first-conversation.md#bring-one-more-person) | Fixed chat or board, introduction then separate approval to join, encrypted [membership files](first-conversation.md#invite-people-at-different-times) and separate post updates | Understandable consent and catch-up without help, membership changes and revocation. Leaving affects only the local browser |
| [Return to one group](first-conversation.md#come-back-without-the-organizer) | Two active members can exchange posts without the organizer or a new personal connection | Test choosing the same group, network permissions and recognizing when another tab is connected |
| [Use another client live](../interop/live.md) | Python terminal and browser can meet, chat, reply, reconnect and exchange posts inside one active group | Direct links use Chromium WebRTC. The POSIX terminal can instead use contact cards and an optional private relay. Both clients can organize a three-person group over a direct link, over a personal relay with mutual opt-in, or using encrypted files. Desktop peers and website accounts remain separate |
| Start or join a desktop community | Signed invitations, private LAN setup, explicit roster approval | Easier setup across networks, public discovery by community choice and safe membership changes |
| [Connect through a trusted private site](meet.md#optional-live-relay) | Optional encrypted live forwarding between two approved contacts or two active members of one group, in the browser or Python terminal, with explicit approval on every connection | Real separate networks and proxies, phone suspension, independent review, accessible disclosure and more independent client implementations |
| Return to a browser conversation | Automatic catch-up on surviving links, saved room per contact, [optional same-site exchange](meet.md), QR or text and renewed approval after closure | Physical cameras, independent review, private network access and easier catch-up across networks |
| Know where a post went | [Find your posts without a copy report](first-conversation.md#check-sharing) from the conversation list, even offline. [No read tracking](privacy.md#what-changed-in-210) | Check whether people mistake one report for everyone receiving or keeping a post |
| Use a second screen | [Approved QR link](linked-devices.md) to a running peer, same group, inbox and vote | Remove manual certificate setup, support independent offline devices and safe revocation across replicas |
| Choose a name | Pseudonyms and same-name warnings for pair contacts | Separate community identities, [discreet introductions](introductions.md), consent before linking profiles |
| Find conversations | Local text search, personal feed, saved posts, relationship-based trust and local mutes | Unread navigation for all rooms, private notification preferences, accessibility trials |
| Chat and post | Text chat, boards, topic replies and private mail | Attachments, media controls, edit and removal policies that explain what peers can retain |
| Handle an outage | Local text, drafts, [recovery from peers or signed files](find-post.md), opt-in offline copies, queued mail and encrypted pair updates | Longer interruptions, storage pressure, selective repair and disconnected groups |
| Resolve abuse | [Reversible mutes, paused mail and locally checked signed post files](personal-controls.md) | [Provisional deputies](../bench/Deputies.md) remain experimental. Confidential evidence review, appeals, independent review and limits on provisional measures |
| Make decisions | Signed proposals, leadership replacement, one vote per eligible key | Unique participation without universal IDs, private ballots, community device rules and disclosed automation |
| Move a browser identity | [Check a backup and restore offline](first-conversation.md#move-your-browser-profile) into an empty profile | Physical device file handling, recovery-key usability, independent review and revocation of compromised copies |
| Recover | [Save, check and restore](backup.md) an encrypted desktop backup from setup | Audited replacement procedure for lost keys, independent factors and optional trusted peers |
| Choose another client | [Independent Python file client](../interop/pocket.md) for pairs and active groups, mail checks, website reader | Larger groups, further independent implementations, desktop and website integration |

[Try the first conversation](first-conversation.md) · [Measure a voluntary return separately from a scheduled test](adoption.md) · [24-peer mixed-version trial](../bench/PrivateRequests.md)

Use the [offline device worksheet](device-check.html) for paired trials. Keep physical results, simulated checks, voluntary returns and an [independent assessment](review.md) separate.

## Before inviting people outside the test group

1. Reproduce the [private beta exercises](../BETA.md) on actual Android, iOS, Linux, macOS and Windows devices. Include a keyboard user, a screen reader, large text and a test with limited connectivity.
2. Have independent reviewers assess the [privacy boundaries](privacy.md), device approval, storage and recovery. Design for future key exposure and removal of members before recommending sensitive use.
3. Repeat the routing, interruption, governance and mailbox trials under churn on multiple machines. Record who saw which messages and who missed them, including a participant returning after a long absence.
4. Resolve release-blocking failures, document remaining limitations in the release record and confirm that a new operator can deploy and restore a group from the instructions. Check that [source, notices and exclusions](rights.md) match what is distributed. Clear or replace excluded assets before wider redistribution.

The [component map](components.md) links each part to its reference technology and tests. The [constitution](../CONSTITUTION.md) rules out extra voting weight for popularity, infrastructure or storage. A linked screen shares one vote with its computer. A person can still control multiple separately admitted keys.
