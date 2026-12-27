# Join a browser conversation from Python

Two people can use different programs. Meet directly over private Wi-Fi, or exchange contact cards and choose a trusted private site that offers forwarding. One can use the browser app. The other can use this terminal client to meet them for the first time, continue a chat or board, work offline and return. Either program can organize a three-person group and review invitations. Two members can also connect just that group while the organizer is away.

This is a developer preview for fictional conversations. Use a trusted computer and a private terminal. The ordinary [browser guide](../docs/first-conversation.md) is the easier place to start with friends.

## If setup is interrupted

**Keep your recovery key and any original backup.** Write down the key before confirming a new identity. Starting again with `init` creates a different identity and key.

First make sure the installer has stopped. Check the folder you chose.

- If it contains `profile.crb`, use `python3 -B interop/live.py open "$HOME/forum-trial"` with your own folder and saved key. Check your name and history, even if you never saw a success message.
- If the folder is missing or empty, look for a hidden `.forum-init-…` folder beside it. A forced exit can leave an incomplete file or a complete private profile there. If you recognize the folder from this attempt, try opening it directly with the same command and key. A verified, complete profile can be used there. Keep only one copy active.
- If you cannot verify the profile, leave the files private and untouched. Import the original backup into another unused folder if you have one. The terminal will never reuse an existing folder, even an empty one.

An interrupted 2.21.1 installation may have left an extra hard link to the profile. The terminal still refuses files with extra links. Restore from the original backup if available.

## What crosses the connection

| Choice | What the other person can receive |
| --- | --- |
| Meet a new person | A name and public keys, local connection details, then a new chat and board once both approve |
| Exchange contact cards | A nickname, public keys and proof, shared by you outside the app. Saving the card makes no connection. |
| Connect together or Connect via this site with a saved contact | Missing posts in your private chat and board together, including offline changes |
| Connect via this site with group invitations | The same chat and board, plus pending invitations and decisions if both people opt in. Group posts stay separate. |
| Connect and sync shared groups | The pair’s chat and board, plus invitations, decisions and posts from groups shared with that saved contact. Direct connections only. |
| Open an active group | Posts from that group only. Every member can read and forward them. This never creates a private contact. |
| Work offline | No active connection. Your messages can travel when you connect later. |

Each direct invitation and reply contains readable local connection information. Share them privately. The comparison step protects against approving a different connection by mistake. It cannot establish that a person is human or owns a particular name. Check the other person directly.

## Set up

Choose an unused destination inside a private local folder you control. Other people and sync tools must not be able to move or replace its contents during setup. The terminal writes and syncs the encrypted profile in a private temporary folder, reserves the destination and moves the whole folder into place in one operation.

Use a POSIX computer with Python 3.10+, a local filesystem with advisory locks, atomic directory rename and directory sync, the libsodium shared library and Python cryptography with the raw key APIs (40+). The site route also requires aiohttp. For direct WebRTC only, install Playwright and Chromium or set `CHROMIUM` to a trusted compatible browser executable. Keep its sandbox enabled. Do not run as root. These packages are separate from the kit.

From a source checkout, portable directory or protocol kit, the following example uses a new virtual environment. It downloads dependencies. Install libsodium using your system package manager if needed.

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install 'cryptography>=40' 'aiohttp>=3.12,<4'
# Also run these two commands if you want direct WebRTC.
# python3 -m pip install playwright
# python3 -m playwright install chromium
python3 -B -m unittest discover -s interop -p 'test_*.py'
```

Python implements the invitation format, signature and membership checks, approvals, history, storage and inventory exchange. A fresh blank Chromium page supplies the WebRTC data channel. It processes connection descriptions and readable frames. It never needs the signing secret, box secret or recovery key. The client loads no Forum website or JavaScript from the reference app. The site route runs in Python without a browser. It uses the same signing keys and rooms as the direct route.

## Choose one way to start

**New identity.** Choose an unused private folder outside the repository. Enter a nickname. Write the displayed random recovery key down separately and enter it again at the hidden prompt. The terminal will display this key once. Clear scrollback and keep it out of logs.

```sh
python3 -B interop/live.py init "$HOME/forum-trial"
```

**Continue an existing identity.** Create an encrypted owner backup in the browser. Close the original client on every device. Import into a new directory using the key from that backup. A message file cannot do this. The original backup stays unchanged.

```sh
python3 -B interop/live.py import "$HOME/forum-trial" "/path/to/your-backup.crb"
```

Use one active copy. An older profile can still act as you and can diverge. No device can revoke another copy of this key. The working file is `profile.crb` in the chosen directory. Losing the file or key can mean losing access. Do not put either in a shared, synced or web-served folder.

## Connect through a private site

Use the same trusted private HTTPS site as the other person. The operator must enable forwarding in advance. For setup see [the operator guide](../docs/meet.md#optional-live-relay). A browser contact should keep the original site and browser profile.

```sh
python3 -B interop/live.py open "$HOME/forum-trial"
```

Card exchange works offline. The terminal checks the signed `CRC2.` card inside an HTTPS [contact link](../docs/browser-protocol.md#contact-links) without visiting the site. The signature covers the card only. Choose a trusted site separately if you want to connect.

1. In the terminal, choose **Exchange contact cards**. Send only the `CRC2.` line privately. Never send your profile or recovery key. After choosing a nickname on HTTPS, the browser user can select **Make a contact link** to include the site address or **Other ways to connect → Share my card** for a plain card.
2. Paste their card or link. For a new contact, check the name and enter all five groups they read to you in person or on a trusted call. Each person saves the other’s card. For an exact match with a saved contact, type `open` to see your options. Press Enter to cancel. Neither action starts a connection or joins a group.
3. Choose **Connect via this site** for your chat and board or for one current group and member. For [group setup](#start-or-join-a-group), open the saved contact and choose **Connect via this site with group invitations** instead. In the browser start from **Connect together** in that conversation. In the terminal type only the private site origin, for example `https://forum.example.test`. HTTP is limited to local testing on one computer. Do not paste a link from an invitation.
4. Check the site. It sees both network addresses, timing and traffic volume. It can retain packets and serve modified browser code. Type `connect` only if you accept that. This starts a request even if the other person never turns up. Prefer direct or offline exchange if you do not want forwarding.
5. Compare the **new session code** on both screens, independently of the site. Enter all five groups read by the other person. If anything differs, cancel. To exchange pending decisions, the browser user checks **Exchange pending group invitations and decisions** before choosing **The codes match**. Both people must approve before posts can sync. Keep both programs open.

Use the same commands below for either route. If an established link ends, you can keep writing in the open conversation. When the terminal says **Saved on this device**, leave that post in place. The other profile may already have a copy. Type `/quit`, reopen the same profile and reconnect with a new comparison. Group management also requires reopening. If the program stops with a storage error, open the profile offline and check its history before trying the post again. The site holds no offline mail for this conversation. A copy report, a sent request and text in a local terminal are different from a message being read. The client never reconnects on its own.

## Talk directly over Wi-Fi

```sh
python3 -B interop/live.py open "$HOME/forum-trial"
```

1. Enter the recovery key at its hidden prompt. Choose **Meet a new person** or the saved conversation by name and key label. In a group, select one other active member.
2. For a first meeting, one person sends an invitation and the other returns a reply. In the browser choose **Invite someone** to start. To receive, choose **I have an invitation** before setting a nickname or **Use an invitation** afterwards. For a return, both choose **Connect together**. In the browser choose **Use QR or text** if offered, then **Use text instead**. Follow the prompts for who goes first.
3. Paste only the requested code or HTTPS invitation link. The terminal reads the link fragment locally. For a long code, type `file` at the paste prompt and give the local path to the connection file. Check the name and key label before typing `connect`. Keep the original connection open.
4. Compare all five groups of characters in person or on a trusted call. Enter the groups your contact reads back, with spaces. The browser user chooses **The codes match**. Cancel on any difference. Each new connection needs fresh approval.
5. Send a message using the command for that room. The number beside a post is local to this conversation. A reply keeps the signed parent reference even if the number changes in another client.

| Example input | Result |
| --- | --- |
| `/chat Can we meet on Friday?` | Send a chat message |
| `/post Friday agenda` | Start a board topic |
| `/reply 3 I can bring the notes.` | Reply under post 3 in its original room |
| `/groups` | Review group invitations and decisions on a direct or site connection where both people enabled them |
| `/history` | Show the selected conversation again |
| `/quit` | Close this session and keep local changes. On a compatible live site link the terminal briefly tries to tell the other device the connection ended. A closed window or lost connection may take longer to notice. |

Use short, single-line messages. Terminal line limits vary. A local save cannot establish delivery. If the link drops, reopen and reconnect to reconcile missing posts. For offline writing select an existing conversation and **Work offline**. Use Ctrl+C to cancel a pending connection.

## Start or join a group

The organizer needs two saved contacts. Guests only need the organizer. You can use a browser at either end or run three terminals. Choose how to pass invitations and decisions between the organizer and each guest.

- **Through a private site.** In the terminal choose **Connect via this site with group invitations**. In the browser choose **Connect together → Connect via this site** and check **Exchange pending group invitations and decisions** while comparing codes. When both people opt in, the connection carries pending steps with this contact, including previously saved decisions. The pair’s own chat and board sync too. Group posts stay separate.
- **Directly.** With Chromium installed, choose **Connect and sync shared groups**. Another terminal chooses the same option. A browser uses **Connect together** with QR or text. This also syncs posts in shared active groups.
- **At different times.** [Exchange membership files](#use-membership-files). This also works when a client lacks the site option or you want to send just one group’s decision.

If only one person enables invitations on the site, the chat and board still work. To change the choice, reconnect and compare a fresh code. The terminal needs no browser for site or file exchanges.

1. **Organize.** Open your profile. Choose **Manage groups → Start a group**, pick two different people and choose chat or board for everyone. Both guests see the title before they agree. Leave sensitive details out of it. Check the names and codes, then type `create`.
2. **Exchange invitations.** Open the saved conversation with the organizer or guest. Choose one of the live options above, compare codes and keep both clients open. At the terminal, type `/groups` and choose the invitation. On the site link this menu shows only pending steps with this contact.
3. **Decide who can see you.** A guest can type `introduce` to let the organizer share their name and public keys with the other guest. That person is still unnamed. Press Enter to defer. Once both guests agree, review all three names and codes. Only type `join` if you want to share posts with everyone.
4. **Catch up.** A terminal can connect to one guest at a time. For example, collect the first guest’s introduction, then connect to the second guest for their introduction and roster review. Return to the first guest for their review. Reconnect with anyone still waiting for the final agreement. A guest who has yet to receive the final agreement still sees **Waiting**. An interruption keeps decisions already saved. Reopen the same profile and repeat step 2. A restored guest may need to review the roster again.
5. **Talk.** After everyone agrees, close the session with `/quit`. Open the profile again and select **Group only**. Write offline or connect to a member, even if the organizer is away. This leaves your private chat separate and never adds a personal contact.

**Decide later or leave.** From the opening menu choose **Manage groups**. You can introduce yourself or join offline and send your decision by file or at the next shared connection. Type `dismiss` on a proposal or `leave` on an active group to remove it and its posts from this profile. Replayed offers for that same group stay dismissed here. Other people keep their copies. Earlier backups can predate the dismissal. To change who belongs, start a new group.

## Use membership files

Once the organizer and both guests have verified their contact cards, use the group menu to keep working offline.

```sh
python3 -B interop/live.py groups "$HOME/forum-trial"
```

This keeps one profile unlocked for the session. You can retry a mistyped number or choose a different file from the menu. If a profile check or save fails, the session stops. Reopen the original profile and check its state before trying again. Press Enter at the main group menu to finish before stepping away. Reopen the same directory next time. The original `open` command still offers **Manage groups** for a single visit.

Choose the group, type `send` and choose the recipient if asked. Check their identity and type `confirm` to write a new file. Use neutral filenames, keep them separate and send each file privately. The two public IDs are visible to anyone holding that file.

To receive, select **Manage groups → Open membership file**. Give the path, check the person and group, then type `save`. A duplicate does nothing. Saving a file never supplies your introduction or join signature. The `groups` session offers the next review immediately. Press Enter to defer. With `open`, return to **Manage groups** to decide.

1. The organizer creates a chat or board and sends a separate invitation to each guest.
2. Each guest decides whether to type `introduce`. This allows sharing their name and public keys with the other guest. Send that decision back to the organizer.
3. The organizer opens both replies and sends each guest the full list. If one guest is ready first, open their join decision before preparing the second list. This lets the second guest see all three decisions as soon as they join. Each guest checks all three identities before typing `join`.
4. Both guests send their decisions back, even if their screen already shows an active group. The organizer returns the final agreement to anyone still waiting.
5. Connect inside the group or [exchange encrypted posts](pocket.md#continue-a-group) separately. Membership files never carry posts. A local dismissal cannot retrieve earlier copies or notify anyone.

The same files work with browsers running 2.18 or later. Use **Use an invitation → Choose a file** there. Never share the owner profile or its recovery key. If someone is still waiting, verify which approval they lack and resend the latest applicable file. The group stays closed on any device without all three decisions.

## Move back to the browser

Quit the terminal program first. Keep the working directory intact. In an empty browser profile choose **Restore a profile** and select the latest `profile.crb` with its key. Review the identity and counts, then confirm. Check the restored conversations before continuing. Never send the file or its key to a contact. Unsent browser drafts and copy reports stay on the original device.

## Limits and review

- Direct links use manual codes. The site route supports encrypted forwarding for saved peers only. Neither route wakes a closed program, performs background sync, joins a desktop community or grants a website-board account.
- Groups have three fixed members. A terminal can keep up to eight unanswered invitations per organizer. The terminal’s default connection with a saved contact exchanges only private chat and board posts.
- An opted-in site connection handles up to eight distinct groups per organizer, including replies for the same groups. It skips completed groups at startup. If another invitation is missing, resolve pending offers and reconnect, or use a membership file. Guests exchange decisions with the organizer only. The [protocol](../docs/browser-protocol.md#pending-invitations-over-a-relay) defines when a member can return a missing final agreement.
- One working profile per directory and one live connection per session. Every change replaces the encrypted file after writing a fresh encrypted copy. This favors small conversations. Full history rewrites cost more as the file grows. Browser backup limits apply, including 16 MiB and 20,000 posts. Keep space for two copies.
- The key, messages and codes may appear on screen. Terminal capture, browser debugging, tracing, extensions and device access can disclose sensitive information. Do not record sessions. The client has not been independently audited.

For the wire format read [browser protocol](../docs/browser-protocol.md). For file-only exchange see [Python offline client](pocket.md). The full repository includes [live protocol checks](../browser-tests/live-interop.py) and [interactive terminal checks](../browser-tests/live-terminal.py). They use disposable identities, simulated input and local WebRTC. Tests can supply loopback addresses on hosts with no network adapter. No test addresses are embedded in the client. Separate checks cover new [cards](../browser-tests/relay-cards.py), [browser and Python](../browser-tests/relay-interop.py), [group invitations with two terminal guests](../browser-tests/relay-membership-interop.py), [two terminals](../browser-tests/relay-terminal.py) and a [local HTTPS proxy](../browser-tests/relay-https.py).
