# Help two friends on different sites

Ash and Mira have checked each other’s Forum cards. They can reach different private Forum sites. River can reach both. River can carry one conversation without becoming a saved contact, joining a group or opening a chat with either person.

**Private experiment on the trial/peer-help branch.** Use fictional names, private test sites and sample messages. Keep these profiles separate from real conversations. This option needs the experimental browser build, two reachable sites with relay support enabled, and a volunteer running Node 24. It has no public directory. Ordinary clients do not volunteer automatically.

## Decide if you need this

- On the same private network, try a nearby invitation first.
- On the same trusted site with a relay, try **Connect together → Connect via this site**.
- With two existing connections to one volunteer, try [the browser helper](volunteers.md).
- With no live route, pass an encrypted message file privately. If no communication channel exists, keep writing offline until one returns.

## Try it with a volunteer

1. **Ash and Mira** open their verified chat with one another. Each privately tells River the address of their own trusted test site. River must decide independently whether to use those sites. Never enter a site address just because a stranger supplied it.
2. **River** uses the trial checkout with its locked dependencies. Run `node research/guest-host.mjs ORIGIN_A ORIGIN_B` with the two exact, trusted HTTPS origins. Omit paths and trailing slashes. Only local testing allows HTTP on loopback. Keep the terminal open. Send each person only the invitation beginning with `FG1.` from their own line. The two tickets are different. They expire after five minutes.
3. **Each friend** chooses **More ways → Use a guest invitation** in the disconnected chat. Paste the ticket. Choose **Prepare reply**. Check the friend’s name and site. Nothing has contacted a relay yet. Send the reply beginning with `FGR1.` privately to River. Agree when to choose **Connect to helper**.
4. **River** enters each matching reply, starting with the person’s number and a space, e.g. `1 FGR1.…`. The first comparison is between River and each friend separately. Read every group over a trusted call. Either friend can cancel. River types `carry` only if both codes match, or `stop` to end the attempt.
5. **Ash and Mira** check that the six-digit offer number agrees. The number identifies this offer only. Both choose **Connect together** at about the same time. Compare the new five groups directly with one another. **This is the check that opens the conversation.** Both must approve before their private chat and board sync, including posts written offline. Drafts stay local.
6. **River** types `stop` at any time. Either friend can disconnect. The connection can last up to five minutes after setup. Previously delivered posts stay on the friends’ devices. Another connection needs fresh invitations.

If the wrong reply went to a seat, a code differs, or someone goes offline, stop and start fresh. If the volunteer disappears without a closing notice the other devices may need time to detect the interruption. No client silently switches sites.

## What each participant can learn

River knows who asked for help and can observe timing, traffic volume and whether both sides are active. Each site sees the network addresses reaching it. Sites serving the browser application must be trusted with the software they deliver. Cooperating observers may infer relationships. The setup tickets share a random session label. A clipboard, terminal history or a separate messaging service could retain them. This experiment makes no anonymity guarantee.

The forwarding program never opens the friends’ journals or receives their personal keys. It uses separate, temporary keys for its two private links. Their outer approval uses a dedicated message bound to that live link. A personal chat approval cannot activate it. The friends use the same independently verified inner connection as in the [original forwarding trial](helper-wire.md). A volunteer can interrupt or decline the connection. Forwarding grants no vote, delivery guarantee or access to the group roster.

The [guest adapter](guest-link.mjs) accepts one reply per seat and one offer. It uses the invitation time for the initial meeting window and checks both elapsed and wall time for expiry. The volunteer assigns each arm a distinct direction for matching. Temporary keys can sort differently from the friends’ real identities. Only the outer bookkeeping changes.

The [forwarding budget](volunteer.mjs) allows up to 512 requests and 4 MiB of row accounting, including reserved return traffic. This is not a limit on a device’s total bandwidth. Each outer link separately counts incoming and outgoing encoded payload characters, including padding and receipts. Limits are 128 exchanges and 192 KiB during setup, then 4,096 exchanges and 6 MiB total per link. Headers and network overhead are additional. No ticket contains a network address or tells the helper where to send traffic.

## Repeat the local checks

From this trial checkout with Node 24, Python 3 and the browser test dependencies installed, run the following commands.

~~~sh
npm ci --ignore-scripts
npm run build:web
node --test research/guest-check.mjs
node research/guest-load.mjs
python3 -Bu browser-tests/guest.py
python3 -Bu browser-tests/guest.py --mixed
~~~

The [load check](guest-load.mjs) runs eight pairs at a time on two local relay servers for eight waves. Software makes the approval decisions. The 64 pairs send two payloads each, with 32 payloads large enough to need multiple forwarding frames. The first 56 routes close at the request of a participant. The last eight lose a site while connected. All participants must stop and both sites must clear their pending slots before the next wave.

The [browser check](../browser-tests/guest.py) starts two separate relay sites on loopback and a fresh [volunteer process](guest-host.mjs). It uses disposable profiles with WebRTC disabled. The default uses Chromium, including a narrow view at 200% text. The mixed run uses Firefox and WebKit. These exercises cover software on one machine. They do not establish physical phone behavior, public internet reliability, independent security review or voluntary adoption.
