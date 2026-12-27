# Who can read what in The Forum?

**2.22.2 private beta. Use test messages with people you know on a trusted network.** Nobody has independently audited the complete system. The result depends on which kind of conversation you open, which keys you approve and who controls each device.

| Where you write | Who can read the content | What other parties can see |
| --- | --- | --- |
| Desktop private message | You and the intended recipient. The message body is encrypted to the pinned recipient key before it leaves the sender, even when another member stores a copy. | Mailboxes see public identities, timestamps, message sizes and delivery records. Extra copies improve availability and expose metadata to more peers. |
| [Linked phone or browser](linked-devices.md) | It can see your group and inbox, including private messages decrypted by your peer. The peer sends the screen data over HTTPS. | An approved session can act as you. End it on the computer. Previously seen information and optional offline copies can survive revocation. |
| Live browser pair, chat or board | The two approved clients. Use direct WebRTC or the optional private relay described below. Signed posts are readable inside each client. | Each side learns connection details. Someone who sees an invitation can see its name, keys and temporary connection information. |
| Three-person browser chat or board | Each member can read and forward every group post. The app keeps the earlier pair conversations separate. Live links use direct WebRTC or a separately approved group relay. Group files are encrypted to the selected member. | Both invitees see the title. After mutual introductions each learns the other's name and public keys. Members can infer group relationships. Group files expose sender and recipient IDs and size. |
| Three-person membership file | The organizer and one saved guest. This file carries one invitation or signed consent state. It contains no posts. After both introductions it can identify all three participants to the recipient. | Both public IDs, size and transfer timing may be visible. An introduction can disclose your name and keys before you join. Files can be kept indefinitely. Declining or leaving cannot withdraw them. |
| Browser update file, including numbered parts | The two approved profiles. The sender encrypts and signs the update. Pass the complete file privately. | The file exposes both public IDs and its size. Splitting the file only adapts it to a smaller carrier. |
| Desktop group chat or board | Every member of the desktop group can read forwarded posts. TLS protects each link, and signed records preserve authorship across hops. | Each participating relay in the group can read what it forwards. There is no separate end-to-end group encryption layer. |
| Website board | Readers with access and the site operator. Signed posts stay readable to the service. | A board code restricts entry. It does not hide the posts from the host. Use HTTPS on any non-loopback host. |

In an end-to-end encrypted conversation the intended participants still see the text. A recipient, their other software or an approved agent can copy what they see. The protocol offers neither anonymity from traffic observers nor proof of human authorship.

[Follow a message through a volunteer mailbox](visual-guide.md#when-jules-is-offline) to see who holds the envelope and when it gets removed.

## Check the recipient before you send

In local tests on 2.21.1, an invitation completing in the background, an approved file finishing its import or a delayed desktop space creation could switch the conversation while you typed. Text entered after the switch could go to the newly selected conversation on Send. This happened with fictional accounts. We do not know whether it happened to anyone else.

Use version 2.22.0 or later for further trials. Closing an already approved direct invitation leaves the approval in effect. The new conversation can appear in the list without taking over the writing box. Confirm the name and any quoted post before you send. If you suspect a past mistake, check the other conversation privately. Peers may keep copies. An upgrade cannot recall a post.

## Before sharing anything personal

1. Compare all five groups of the connection or contact code with the intended person in person or on a separate trusted call. A name can be reused. If a code differs, cancel. A new identity needs a fresh check.
2. Check the audience above the composer. Open conversation details to see how files, relays and group members are involved. Keep local control links, invitations and profile folders private.
3. Use a trusted device and a dedicated origin for the browser app. A full profile contains keys alongside encrypted records. Anyone controlling it or the code running on that origin may read messages or impersonate you. Desktop group history and optional browser copies of group posts and drafts can be readable on disk. An export of your posts is readable JSON.
4. Keep [encrypted desktop backups](backup.md) separate from their passphrases. A browser identity has no recovery service. Replacing a device or restoring a snapshot cannot revoke an older copy of its keys.

## Contact links in 2.20

A [contact link](first-conversation.md#share-a-contact-link) is a reusable signed card with the address of an HTTPS installation. It reveals a stable public identity. Anyone who receives it can forward it. The card does not vouch for the site or prove who sent the link. Compare codes directly. Saving a contact grants no group membership.

Opening a link can contact the host. The card sits after `#join=` and the app clears it from the address bar. The site's code, browser history or extensions, clipboard, preview tools and delivery service may still see the link. Pasting into your chosen client checks the card locally without visiting the pasted address. Sharing a plain card by QR or file omits the address. Reopening a matching card offers a choice to view the last shared conversation locally. It starts no new live link. Other tabs may already be connected.

## Optional live forwarding in 2.16

**Connect via this site** lets an operator forward encrypted conversation traffic between two open clients. The operator can see both network addresses, approximate packet sizes, direction, intervals and when you stop. Repeated initial requests can be linked within a five-minute window. The first choice sends a request even if the other person never joins. The app will never switch to this route on its own. Both people must check the new code and approve before posts are exchanged.

A personal relay covers that pair’s chat and board. If both saved contacts explicitly opt in during comparison, the link can also carry pending group invitations and signed decisions between organizer and guest. This applies to all eligible pending invitations within the session limits. Each guest still chooses whether to share a name and public keys and, later, whether to join. The title is visible before introduction. Declining sends no notice. A personal relay does not carry group posts.

A board update is a new signed reply. The old text stays readable. Any recipient can keep and forward a copy of either version.

Connecting inside one group covers posts in that group alone. Other authorized members can still receive copies later. Other open tabs can hold separate connections. Disconnect each one to stop sending. The helper has no offline inbox. An operator can retain traffic, deny service or replace the served app. Use fictional messages until the [experimental design](browser-protocol.md#optional-live-relay) and deployment have been independently assessed. To avoid forwarding, use a direct connection or pass encrypted files.

The independent [Python terminal](../interop/live.md#connect-through-a-private-site) asks for a trusted origin each time. Check it before typing `connect`. The terminal makes no request merely to preview a card or display the address. It posts encrypted rounds to that site directly, without executing website code. No intermediary can be assumed to delete traffic. Group membership and local history remain sensitive even when passwords are absent.

## Using another client in 2.15

[The terminal client](https://github.com/kafka-esq/the-forum/blob/main/interop/live.md) can hold the same identity as the browser. Keep one active copy. Its default personal connection syncs your chat and board. On a direct link to a saved contact, **Connect and sync shared groups** also exchanges invitations, membership decisions and posts in groups you share. The organizer’s title is visible even if you decline. Introducing yourself authorizes sharing your name and public keys with the other guest before you know their identity. You decide whether to join after seeing everyone. A group-only link shares just that group. Both users must approve a new session. Invitation details travel before approval.

The working profile is encrypted with the recovery key. A new profile displays that key once. Protect the terminal, screen, scrollback, backups, browser runtime and all earlier copies. For a direct link a blank Chromium page handles WebRTC and can see its data. The client gives it no recovery key or private signing material. Keep tracing disabled. Use fictional messages until independent review.

## What changed in 2.13

**One-message updates.** A copy contains the selected signed post, its original author and room, and the parent ID for a reply. Other messages and drafts stay out. Only the selected recipient can open the file with their profile. A group reply can later reach all members. People outside the conversation who hold the encrypted file can see the sender and recipient IDs and the file size. A file cannot prove delivery. Leaving a room cannot recall a downloaded copy.

**Other clients.** A [Python owner transfer](https://github.com/kafka-esq/the-forum/blob/main/interop/pocket.md#continue-a-group) now includes group approvals, pending invitations and departures. It places the full identity in the other program’s care. Keep terminal output private. Updated backups use the same recovery key as their input. Keep every backup private and use only one active copy. Move through a trusted client on a trusted device.

## What changed in 2.12

**Unfinished messages.** The standalone browser can remember drafts on this device after you opt in under Settings. It seals each draft with the local profile key and stores it separately from posted messages. The key is available to the same browser profile. No draft enters profile backups, file exchanges or peer sync. An interrupted write can lose the latest typing. A saved draft is cleared with a matching successful local post, on leaving the room, or when you turn the setting off. Text may remain visible in an open tab.

**Public websites.** [Website boards](website-boards.md) keeps a separate readable subscription list and public posts on the device, including before registration. Opening a saved list and searching it work offline. Preview and Refresh make direct site requests. The sites may see an IP address, the app origin, timing and a cursor. Choosing Reply opens the original website, where its own storage and posting rules apply. Removing a board cannot undo past network requests or recall downloaded copies.

## What changed in 2.11

The [browser backup](first-conversation.md#move-your-browser-profile) contains private signing and decryption keys, contact identities, group membership and available posts. Its file type and size are visible. Protect your downloads, synced folders, password manager and screen. Keep the file and key separate. Use a trusted installation on a private device. A site serving modified code could collect both.

Recovery makes an independent copy. An old device or anyone with both pieces can continue to act as you, including after a move. Newer messages and later departures may be absent. No peer or service can replace a lost recovery key. The Python client can print conversations into terminal history and scrollback. Never include a profile, key or terminal transcript in a bug report.

## What changed in 2.10

After a brief interruption or when you return to a tab, an approved, open connection may exchange inventories again. That can tell the other device when your app is active and which posts it has. An individual group connection stays within that group. Closing the connection stops its recovery. Other approved links and tabs can still work.

**Another copy reported** means another approved profile announced the ID of your post or returned your verified post in a file you imported. A peer can claim an ID without retaining the post. This is no guarantee of delivery, readership or a lasting backup. **Saved here** can also mean a report was lost. Older versions may report only when you next sync.

The browser builds **Check sharing** from your own saved posts and their local flags. Opening it sends no request. It shows excerpts on this screen. Importing your own backup can bring back the markers because the backup leaves out copy reports. Reconnecting can refresh them.

The client keeps one local flag per reported post you wrote. It keeps no reporter list, report time or read history for this feature. Room and post IDs are visible in browser storage. Leaving a group removes its local flags in this version. Reports never affect trust or voting. Desktop private mail has separate delivery receipts.

## What changed in 2.9

**Where you start matters.** From an active browser group, [Connect together](first-conversation.md#come-back-without-the-organizer) shares that group's posts with one other member. Both people must approve. The app creates no private contact. All three members can still read the posts and pass them along. A connection started in a private chat syncs that pair's chat, board, shared group invitations and shared group posts.

The connection count shows other members directly linked to this group in this tab. It cannot tell you whether a post arrived or who is reading it. Disconnecting a group link leaves separately approved connections and other tabs alone. A code contains the sender's public profile and local connection information. It omits the group name and ID. Someone who knows the group ID can check whether the code belongs to it. Keep codes private.

## What changed in 2.8

A [group of three](first-conversation.md#bring-one-more-person) starts empty. Avoid identifying the other guest in the title. Ask who else will be invited before agreeing to an introduction. The app holds back each guest’s profile until both agree. The organizer already knows both people and could share that information independently. Public keys can identify you across conversations, even under a pseudonym. Compare keys independently if you need to verify the other guest.

You can decline to join after an introduction. **Leave group** removes this browser’s copy of the posts and saves a marker against replay. It cannot withdraw a signature, notify others, revoke a member’s keys or erase exported files. Anyone who has received a copy can keep it. Start a new group to change the audience. A full group update includes the history available to the sender. A single-post file can carry just the chosen post. Only send them to the intended person.

## Optional connection without scanning in 2.14

[The hosting site](meet.md) can associate two addresses with a meeting, see timing and message sizes and link repeated attempts during a five-minute window. A proxy or access log can keep that information. Choose QR or text to avoid asking the site to pass the codes. Opening the website itself still contacts its operator. Reopening a conversation sends no meeting request.

On the optional route, the app encrypts connection details to a saved peer. The helper has no post or profile directory. Compromise of a long-lived key can expose recorded exchanges, and a hostile site could change the app itself. The other person can see local network information **before** final confirmation. Check the five groups of characters independently. Both must approve before this connection can carry posts. No independent review has established the safety of this design.

## What changed in 2.7

[Connect together](first-conversation.md) requires a saved contact on both sides. Both people explicitly start the exchange. Scanning a valid code for that contact can start a direct connection and reveal local network details. The offer itself is readable. Show it only to the intended person. Both people must compare and approve before this link exchanges chat and board posts. The manual route uses no public directory, background discovery or service for passing codes.

The browser saves the last selected room ID and remembers a board preference under that board’s ID. Someone with local access may infer which rooms were used. These hints contain no drafts or message text. Closing a tab can lose an unfinished browser draft. **Other tabs may sync** means that posting here can send a message immediately through another tab in the same browser profile. Disconnect or close every live tab for that contact if you want to work offline.

## What changed in 2.6

[Ask one person privately](find-post.md) sends an ordinary private message to the member you choose. It identifies the author, space, time and exact post. Both private histories can retain it after delivery. Your approved mailbox sees the usual envelope metadata when used. The recipient can search their own visible history without disclosing a match. Passing back a signed file is a separate act. Other apps and recipients can keep readable copies.

[Opening a pair invitation](first-conversation.md) can display a self-chosen name before creating a local browser identity. Declining at that point adds no contact or identity. Entering a name and choosing Review creates the local profile. Cancelling a later connection leaves that profile in place. Always compare codes independently.

## What changed in 2.5

[Missing posts](find-post.md) uses your computer’s existing index. Browsing the list does not query other group members. A linked screen reads the list from your computer. Confirming a group request can reveal missing post IDs to neighbours and relays. Confirming a file restore makes the original available to your group. Earlier posts may be requested to give a restored reply context. A copy you restore can also enter the optional offline cache. **Check a signed post** only inspects the file and sends no group request.

## What changed in 2.4

[Personal controls](personal-controls.md) let you mute someone in a space or pause their incoming mail. Copies can still exist on your device and elsewhere. A downloaded signed post is readable. The public key in it can link posts across contexts. Treat these files as sensitive. The browser checks a selected file locally. It sends no report or vote. A single signed statement does not establish the surrounding circumstances.

## What changed in 2.3

Desktop setup can [save, verify and restore](backup.md) a private copy of a group account. Only the original computer can request backup setup from the running app. After shutdown, keep the new local setup link private. It can export the account with a new passphrase. Never share it with someone helping you through setup.

The passphrase goes from the browser to the local setup process. The app does not write it to browser storage. An extension, password manager or shared computer can still expose it. Verification temporarily extracts sensitive files under the data root. A forced shutdown can leave a private temporary directory behind. The encrypted file includes keys and may hold outgoing messages and other members’ sealed mail.

## What changed in 2.2

A second screen can use the same group membership. Its session expires or can be revoked. Check all six digits on your own two screens. A group code, an invitation to a person and a device link are different. Never send someone else a device link. It grants access to your own account after approval.

## What changed in 2.1

The client identifies the audience as you switch between a direct contact, a group and a hosted board. When two contacts share a name, the browser shows a warning during review and adds part of each code to its conversation and transfer labels. These short labels help navigation only. Compare the full displayed code. The name comparison normalizes spacing, Unicode compatibility forms and case. Different-looking strings can still look alike on screen.

If a browser tab remains open across a local storage change, its old in-memory keys may no longer match the stored profile. During journal writes, the same IndexedDB transaction checks both the device and the recipient record before committing. Export and reattachment also check stored identities. On a mismatch, stop and review the profile. These checks detect stale state in a running tab. They cannot protect against an attacker who controls the browser, replace a compromised key or detect every rollback after a restart.

## Reproduce the checks

Run the following from a full checkout with locked dependencies installed. The [component map](components.md) links the integration and release tests. The [mail interoperability guide](../interop/README.md) explains the optional Python dependencies.

```sh
node --test test/private.test.mjs test/private-runtime.test.mjs test/mailbox.test.mjs test/transport.test.mjs test/link-security.test.mjs
python3 -B interop/mail.py
npm run build:web
python3 -B browser-tests/client.py
python3 -B browser-tests/names.py
python3 -B browser-tests/recovery.py
python3 -B browser-tests/protection.py
python3 -B browser-tests/advanced-protection.py
python3 -B browser-tests/record.py
python3 -B browser-tests/find-post.py
python3 -B browser-tests/linked-find.py
python3 -B browser-tests/pocket.py
python3 -B browser-tests/board.py
python3 -B browser-tests/desktop.py
```

The JavaScript and Python programs exchange disposable public identities, six signed encrypted messages and six receipts through local pipes. Python uses [libsodium](https://doc.libsodium.org/public-key_cryptography/authenticated_encryption) and cryptography independently of TweetNaCl.js. This tests the message format. Live relay, restart and browser tests cover different boundaries. No test here certifies the whole system.

## Next security decisions

- **Protect past messages.** A fresh sender key on each desktop message still relies on the recipient’s long-lived key. Recorded envelopes could become readable if that key is later exposed. Browser transfer files also lack forward secrecy. Evaluate maintained implementations against the [Signal Double Ratchet](https://signal.org/docs/specifications/doubleratchet/) for one-to-one messaging. [libsignal](https://github.com/signalapp/libsignal) is AGPL-3.0 and its authors do not support use outside Signal. Check integration support and licence fit before adopting any dependency.
- **Separate private groups from public boards.** Evaluate [Messaging Layer Security, RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html) with a candidate such as [OpenMLS](https://github.com/openmls/openmls) (MIT). Demonstrate joining, removal, offline catch-up, conflicting membership changes, durable state and recovery after a network split. A removed member must lose access to future messages after the change takes effect. Existing copies cannot be recalled.
- **Keep upgrades explicit.** Before enabling a new encrypted mode, test two independent implementations, state recovery after a crash, version negotiation and refusal to silently downgrade. Document the provider and dependencies, and obtain independent review before recommending sensitive use. No new cryptographic protocol or library is enabled by this release.

See [desktop links](transport.md), [browser pairing and file formats](browser-protocol.md), [website access](board-protocol.md), [WebRTC data channels](https://www.rfc-editor.org/rfc/rfc8831.html) and [protocol details](../PROTOCOL.md).
