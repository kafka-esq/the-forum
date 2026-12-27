# Help two friends on different sites

Ash and Mira have checked each other’s Forum cards. They can reach different private Forum sites. River can reach both. River can carry one conversation without becoming a saved contact, joining a group or opening a chat with either person.

**Private experiment on the trial/peer-help branch.** Use fictional names, private test sites and sample messages. Keep these profiles separate from real conversations. This option needs the experimental browser build, two reachable sites with relay support enabled, and a volunteer with Node.js 24 on a computer. It has no public directory. Ordinary clients do not volunteer automatically.

## Decide if you need this

- On the same private network, try a nearby invitation first.
- On the same trusted site with a relay, check each other’s cards and both choose **Connect via this site**. You can do this while the card is open or later from **Connect together** in your chat.
- With two existing connections to one volunteer, try [the browser helper](volunteers.md).
- If each of you can connect to a volunteer on your own site, try [two browser tabs](volunteers.md#help-from-two-browser-tabs). That volunteer needs a profile and an approved contact on each site. No separate program is required on the volunteer’s computer.
- With no live route, pass an encrypted message file privately. If no communication channel exists, keep writing offline until one returns.

## If the invitation arrives first

Open the invitation on the private site you agreed to use. Choose **I have an invitation** on the welcome screen or **+ → Use an invitation** after setup.

- **New here?** Choose a name, then **Continue to cards**. You can use a nickname. If you started with a friend’s card instead, review it before opening the helper’s invitation.
- **No saved friends yet?** Choose **Share my card**. Send it privately to your friend. The helper never needs your cards. Open your friend’s card and compare both codes together on a trusted call before saving.
- **Someone else is listed?** Choose **Friend missing? Exchange cards**. You can cancel without selecting anyone.

After you both save the cards, choose **Open helper invitation**. Paste or open the invitation your helper sent you earlier. The invitation stays separate from your profile. If it expires during setup, ask for a new one. Choose your friend by name and contact code. Preparing a reply still leaves you disconnected until you choose to connect.

## Use the volunteer window

The experimental portable kit has a separate launcher. You can help without opening your own Forum account or typing a command. Extract the entire kit first. Use a computer with Node.js 24 installed. If a terminal window appears, leave it open.

| System | Open this file |
| --- | --- |
| Windows | `Help-Two-People.cmd` |
| macOS | `Help-Two-People.command` |
| Linux | `Help-Two-People.sh` |

1. **River** enters the two trusted HTTPS site addresses. Use only sites you know. Check which one belongs to each friend. Choose **Make invitations**. No request goes to either site yet.
2. Under each site choose **Copy invitation** and send it privately to that person. If copying is blocked, choose **Show invitation text**. A ticket goes to one person only. The two tickets expire after five minutes.
3. **Ash and Mira** each choose **+ → Use an invitation** on their own trial site. Paste the invitation or open the plain text file. Choose the friend you want to reach, even if there is only one name. Check the contact code if names look alike. Choose **Prepare reply**. Check the friend and site, then privately send the reply to River.
4. **River** pastes each reply under the matching site. Each friend chooses **Connect to helper** when River chooses **Connect** for them. River compares all five groups privately with each friend over a trusted call. **Stop** if anything differs. Check the two boxes and choose **Carry messages** only after both people agree.
5. **Ash and Mira** confirm that they see the same offer number, choose **Connect together** and compare their new code directly with each other. Both must approve before the chat and board sync.
6. **River** can press **Stop** at any point. Closing the volunteer window ends the offer too. Keep it open and awake while helping. If it stops responding to local checks for 15 seconds, the process shuts down. Start again with new invitations if you need another connection.

![Two invitation panels, each with the person’s site, a copy button, a reply field and a Connect button](../docs/images/guest-window.png)

The page runs on this computer alone. One window can claim the launch link. It never opens a Forum profile, and it cannot change the two destinations once the invitations are made. Avoid giving anyone the private local link. The clipboard and operating system may retain information. A suspended computer can take longer to close a connection. The website client can join as a guest. Running this volunteer window on a phone is outside this trial.

## Use the terminal instead

1. **Ash and Mira** open their verified chat with one another. Each privately tells River the address of their own trusted test site. River must decide independently whether to use those sites. Never enter a site address just because a stranger supplied it.
2. **River** uses the trial checkout with its locked dependencies. Run `node research/guest-host.mjs ORIGIN_A ORIGIN_B` with the two exact, trusted HTTPS origins. Omit paths and trailing slashes. Only local testing allows HTTP on loopback. Keep the terminal open. Send each person only the invitation beginning with `FG1.` from their own line. The two tickets are different. They expire after five minutes.
3. **Each friend** can also start in the disconnected chat with **More ways → Use a guest invitation**. Paste the ticket. Choose **Prepare reply**. Check the friend’s name and site. Nothing has contacted a relay yet. Send the reply beginning with `FGR1.` privately to River. Agree when to choose **Connect to helper**.
4. **River** enters each matching reply, starting with the person’s number and a space, e.g. `1 FGR1.…`. The first comparison is between River and each friend separately. Read every group over a trusted call. Either friend can cancel. River types `carry` only if both codes match, or `stop` to end the attempt.
5. **Ash and Mira** check that the six-digit offer number agrees. The number identifies this offer only. Both choose **Connect together** at about the same time. Compare the new five groups directly with one another. **This is the check that opens the conversation.** Both must approve before their private chat and board sync, including posts written offline. Drafts stay local.
6. **River** types `stop` at any time. Either friend can disconnect. The connection can last up to five minutes after setup. Previously delivered posts stay on the friends’ devices. Another connection needs fresh invitations.

If the wrong reply went to a seat, a code differs, or someone goes offline, stop and start fresh. If the volunteer disappears without a closing notice the other devices may need time to detect the interruption. No client silently switches sites.

## What each participant can learn

A guest invitation starts with `FG1.` and has no friend’s name or site address. Use the trusted site you arranged with the volunteer. The general invitation screen checks the ticket locally and shows only saved contacts without a current connection. Opening the file, choosing a chat and preparing a reply send no connection request. A reply starts with `FGR1.` and goes back to the volunteer. Cancelling clears the guest screen. A copied invitation or reply may still be in the clipboard or a file.

River knows who asked for help and can observe timing, traffic volume and whether both sides are active. Each site sees the network addresses reaching it. Sites serving the browser application must be trusted with the software they deliver. Cooperating observers may infer relationships. The setup tickets share a random session label. A clipboard, terminal history or a separate messaging service could retain them. This experiment makes no anonymity guarantee.

The forwarding program never opens the friends’ journals or receives their personal keys. It uses separate, temporary keys for its two private links. Their outer approval uses a dedicated message bound to that live link. A personal chat approval cannot activate it. The friends use the same independently verified inner connection as in the [original forwarding trial](helper-wire.md). A volunteer can interrupt or decline the connection. Forwarding grants no vote, delivery guarantee or access to the group roster.

The [guest adapter](guest-link.mjs) accepts one reply per seat and one offer. It uses the invitation time for the initial meeting window and checks both elapsed and wall time for expiry. The volunteer assigns each arm a distinct direction for matching. Temporary keys can sort differently from the friends’ real identities. Only the outer bookkeeping changes.

The [forwarding budget](volunteer.mjs) allows up to 512 requests and 4 MiB of row accounting, including reserved return traffic. This is not a limit on a device’s total bandwidth. Each outer link separately counts incoming and outgoing encoded payload characters, including padding and receipts. Limits are 128 exchanges and 192 KiB during setup, then 4,096 exchanges and 6 MiB total per link. Headers and network overhead are additional. No ticket contains a network address or tells the helper where to send traffic.

## Repeat the local checks

From this trial checkout with Node 24, Python 3 and the browser test dependencies installed, run the following commands.

~~~sh
npm ci --ignore-scripts
npm run build:web
node --test research/guest-check.mjs research/help-window-check.mjs
python3 -Bu browser-tests/help-window.py
node research/guest-load.mjs
python3 -Bu browser-tests/guest.py
python3 -Bu browser-tests/guest.py --mixed
~~~

The [volunteer window check](../browser-tests/help-window.py) uses a third Chromium profile at 320 pixels and 200% text. It checks a reply pasted into the wrong field, keyboard focus, separate approval by both friends, storage isolation and shutdown. The [launcher check](../browser-tests/launch-helper.py) runs in an extracted Linux portable kit with a substitute for the operating system’s browser opener.

The [load check](guest-load.mjs) runs eight pairs at a time on two local relay servers for eight waves. Software makes the approval decisions. The 64 pairs send two payloads each, with 32 payloads large enough to need multiple forwarding frames. The first 56 routes close at the request of a participant. The last eight lose a site while connected. All participants must stop and both sites must clear their pending slots before the next wave.

The [browser check](../browser-tests/guest.py) starts two separate relay sites on loopback and a fresh [volunteer process](guest-host.mjs). It opens invitations before either profile is saved. It checks both card exchanges, leaving the picker without choosing a contact, and cancelling a second offer. The original invitations then carry the first conversation. It uses disposable profiles with WebRTC disabled. The default uses Chromium, including a narrow view at 200% text. The mixed run uses Firefox and WebKit. These exercises cover software on one machine. They do not establish physical phone behavior, public internet reliability, independent security review or voluntary adoption.
