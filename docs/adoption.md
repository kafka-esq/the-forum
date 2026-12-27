# Would people choose The Forum again?

**Field trial plan · No participant results yet.** Start with a small group that already makes decisions together. Choose a recurring task they actually care about. A chat can settle a quick question. A board can preserve a decision and the replies that explain it. The two people who try it first should get something useful even before a larger group joins.

Run the browser trial first with two friends. If everyone wants to, try starting a separate conversation with a third friend. Record this step and the desktop community trial separately.

## What would change our minds?

| Question | Observe with consent | If it fails |
| --- | --- | --- |
| Can a friend join unaided? | Of all pairs that start, count how many exchange a first message in each direction without a facilitator. Keep failed starts in the denominator. Record whether the problem was the invitation, reply, comparison or connection. | Fix the earliest common obstacle. Preserve both approvals and the independent comparison. |
| Does the board help? | Can the second person find the plan and reply underneath it after unrelated chat? Can both tell who can read the reply? | Improve wayfinding and the audience label. Treat a mistaken disclosure as a reason to stop the trial. |
| Does a brief drop require help? | Have each person post once during a short Wi-Fi interruption. Count how often both posts arrive exactly once without another comparison. Record closed links separately. Ask which device has each post and whether anyone read it. | If people think a report proves readership or a backup, revise the wording. Record every manual recovery. |
| Can someone find an earlier post? | With the link closed, leave one plan on the first device. Bring in newer messages from the other. After a restart ask which plan might still be missing. Let them find it unaided. Ask again after one group member reports a copy. | Count unnecessary reposts, confusion about readership or the third person and every hint needed. Don’t collect message text. |
| What if a direct link fails? | Only with consent on a private site, try separate networks. Can both people choose a route, explain what the operator learns, decline it and still pass an encrypted file? Record the outcome separately for each route. | Stop on an unexpected audience or an unclear disclosure. Keep a manual route available. |
| Does it survive a break? | Close both apps. Later, with one device disconnected, invite each person to edit a different part of the plan. Can they explain which changes have reached the other person and reconcile them unaided? | Test local profiles, offline writing, reconnecting and arrival separately. A scheduled return tests usability only. |
| Can someone change devices safely? | With disposable profiles only, ask a person to save a backup, stop the original, restore offline and send a reply. Ask which file they would send to their friend. Never request the file or key. Pause observation during key entry. | Stop before any disclosure. Record inaccessible controls, missing files, confusion between a backup and an update, and any help needed. |
| Would they use it again? | At a separate, agreed check-in after the next natural occasion, ask whether both chose it for a second plan without prompting. Record pairs who had no second occasion or did not reply separately. | Ask what they used instead and why, including whether the person who initiated had to chase the other. Count an unprompted return only when both confirm it. |
| Can friends bring in a third person safely? | Before each choice, ask what the other guest will learn and who can see earlier messages. After joining, can the guests update the plan while the organizer is away? | Stop on unexpected sharing. Separate confusion about introductions, joining, the audience and how to send updates. Record a voluntary decline as a choice. |
| Can a desktop community carry on? | Separately, let a small test group set up desktop peers, disconnect the organizer and use a post, a private message and a decision without them. | Identify every step that still requires one particular person, machine or specialist. |

## How to run it

Use willing testers, test material and a trusted private network. Explain the current limits and let people stop or decline without explanation. Ask “Could you make a plan together and keep it somewhere you can both find next time?” Give no button names. Observe where each person hesitates. Offer the [short guide](first-conversation.md) only after recording that help was needed. Distinguish an inaccessible control from a misunderstanding or a network failure.

For the optional step, ask “Can you bring a third person into the planning while keeping your earlier exchange private?” Ask all three for consent before connecting. Explain that others can recognize the same public keys later. Give the guests room to decline privately. At the agreed check-in, ask each person separately about the next occasion. Count a voluntary return by all three only if each confirms choosing it again without a reminder.

Include a keyboard user, a screen reader user, people who use larger text and people who have never installed a web app. Capture the platform and browser family, build, path, completion without help, type of help, approximate time and reason for stopping. Keep aggregate notes locally. Avoid names, messages, membership lists, images of screens, IP addresses, contact codes, invitations, keys and device identifiers. Do not ask people to pass real reports or sensitive files. No background tracking or unsolicited follow-up.

## Return with a contact link

With consent, start two friends in fresh browser profiles on a trusted private HTTPS site. Ask “Can you send each other a link you can keep, check who it belongs to and make a sample plan together?” Give no button names. After both browsers close, ask them to find the plan again using the same links while offline.

Can they tell who can read a link and whether opening it shares messages? Record only where help was needed and whether each person found the right conversation. Never collect the links or codes. This prompted return tests usability. Count voluntary reuse separately.

## Test different schedules

In a separate trial with consent, let the organizer and both guests choose when to open the app. Give them the same private way to exchange files. Use disposable profiles they have already paired, an empty board and fictional text. Keep all three people free to stop, especially after seeing the roster.

Ask the organizer to include two people who cannot be online together. Let each person choose their next step without hints. Watch for the first point at which someone believes a saved file was delivered or that their group being open means everyone is ready. Ask what each guest believes the others can see before introduction and again before joining. If they need help, record where and mark that attempt as assisted. Stop the trial if anyone is about to send a profile, key or private conversation instead of membership.

With permission, try a second run with a different schedule. One group can reply in parallel, another one at a time. See whether the organizer can match the right person to each file, and whether the last guest remembers to send their decision after a break. Record extra files, requests for help and time spent waiting separately. Saving one transfer may cost an extra wait. Let the group choose the order.

For the return check, let the guests decide whether to use the board for a second small task after the organizer closes the app. Record whether the choice and any later transfer were voluntary, delayed, assisted or unobserved. Never request the files or inspect the task itself. A completed setup alone cannot establish adoption.

## Rehearse with a browser agent

[The simulated user brief](claude-trial.md) gives a browser agent fictional tasks. Give it a private disposable environment with the test build and no access to real accounts. For the bundled exercise, put the extracted website kit in a folder named `site` beside the brief. Require the agent to stop if it cannot operate a browser. Label these reports as simulations. A report can suggest a test for a person. Never add it to a participant count.

## First-use recovery

With consent, offer a separate troubleshooting exercise after the unaided session. Use a disposable browser profile with storage restricted. Ask whether the participant can tell what happened, what was saved, and how to continue. Stop before changing anyone’s everyday browser settings. Record only whether they found the explanation and how much help they needed. Keep this exercise separate from a decision to return.

## A late arrival

After the unaided trial, ask for consent to try a deliberate interruption with fictional profiles and harmless text. Use the [recipient exercise](../BETA.md#keep-the-right-recipient). Ask who they expect to see the next message. Record hesitation or a wrong prediction separately from actual delivery. Stop if the audience changes unexpectedly. This directed task cannot show that somebody chose to come back.

## Current evidence

In 2.19, [one terminal trial](../browser-tests/consent-session.py) used nine launches and nine transfers. The [earlier route](../browser-tests/consent-terminal.py) used 25 launches and ten transfers including separate visits for individual actions. These are scripted examples with different interruption and replay checks. They measure neither time saved nor the number of steps a person will need. The [scheduling model](../bench/group-schedules.mjs) compares the same groups both ways. With two inbox checks a day and reliable file delivery, sending both lists at once gave a median of 59 hours. Waiting for one decision took 68 or 70 hours depending on who went first. A smaller file count can mean more waiting. Offer both paths.

The [browser restart exercise](../browser-tests/consent-restart.py) also closed the site, then completed a board and exchanged a reply with only one browser open at a time. Whether a new group can do this without help is an open question.

For 2.14, separately ask willing pairs returning to a saved conversation whether to let their private site pass encrypted connection details. Explain the address and timing exposure before the trial. Declining is a valid result. Keep the QR and text route available. Observe whether they choose the same conversation, recognize who will see posts, compare the final code and notice a missed change without prompting. Record a stopped attempt separately from a successful return. Never collect connection details or codes.

In 2.13 the scripted trial switched between two programs with the organizer offline. Two members exchanged individual replies. The owner retained one private contact, two identically named boards, one pending invitation and a local departure. A second trial delivered a reply before its parent. These checks establish behavior on a single test host. In a voluntary field session, ask which file someone would give a friend who missed a post, and who else could eventually read it. Stop if someone tries to share a backup or mistake a group reply for a private message. Keep test material fictional.

In 2.12 a pair of persistent Chromium profiles reopened three times after both processes exited and their web host stopped. The optional nested draft kept its reply target. The other profile retained no unsent text by default. The test used a loopback aid to connect. A [device worksheet](device-check.html) now distinguishes physical and simulated sessions and treats voluntary return as a separate question. No participant reports are recorded here.

In 2.11 an automated Chromium profile moved to an independent Python client, replied offline and returned to a fresh browser. Twelve browser transfers during group setup, activity and departure checked that consent and histories survived. A 320-pixel browser window is a layout check. We still need voluntary trials on real devices, especially for saving a key separately and choosing the right file.

Two scripted browsers could cross invitations and leave both people holding replies for abandoned connections. Another tab could report itself offline while posts were reaching the other person. A browser could also reopen in the chat after both people had been working on the board.

The 2.7 checks exercise both people starting together, the older send-and-reply route, two contacts sharing a name, separate edits after an offline reload and delivery through a second tab. The app shows one person the first code and guides the other to scan. Both people still handle a new offer and reply and approve a fresh comparison. Screen captures exercise QR decoding. Camera handling, step count in actual use and comfort with the comparison remain open questions.

In a consented trial, observe whether two people can resume from their own saved conversations without being told who goes first. Separately ask whether each would expect a message to leave a tab when a second tab is connected. Stop and document confusion about the audience or delivery before asking for another post.

The 2.8 scripted browser checks cover creating a new three-person chat or board, allowing an introduction before deciding to join, keeping earlier messages separate and exchanging group files with the organizer offline. Whether people understand these choices and would repeat the exchange unaided remains open.

The 2.9 browser check gave the same people two boards with the same title. The guests could reconnect in one board, leaving the other board and a personal chat separate. In a voluntary trial, ask “Can the two of you finish the plan while the organizer is away?” Before the exchange, ask which messages each expects to travel and whether this will make them private contacts. Afterward, check that their expectations matched. A prompted exercise answers a usability question. Only a later, voluntary return provides evidence of adoption.

In 2.10 two Chromium profiles kept their approved connection through simulated route changes on a real loopback channel. Missing announcements and requests were deliberately withheld. The browsers caught up automatically. This does not predict how often phones keep that channel alive in the background. Measure real Wi-Fi changes and screen locks separately from a full browser restart.

No public rollout, outreach or participant observation has taken place as part of this plan.
