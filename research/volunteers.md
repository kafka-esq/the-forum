# Help two people connect

Ash can reach River on a local network. Mira can reach River through a site. Ash and Mira cannot reach one another directly. River can offer to carry their conversation.

**Browser experiment on the trial/peer-help branch.** This is a private test using fictional names and sample messages. The regular downloads, the desktop peer and the Python terminal do not provide this option. Use a separate browser profile for each test person. Keep this version away from real conversations.

**If neither person has a connection to the volunteer**, try [guest invitations between two private sites](guest.md). Each person stays on their own trusted site. The volunteer opens the separate **Help-Two-People** window in the trial portable kit on a computer with Node.js 24. The browser-only steps below use existing conversations.

## Start as the helper

Open **+ → Help two people connect**. The first screen counts the private connections you can use in this tab. A saved card lets you open the right chat. Connecting takes an additional choice and approval by both people.

- For someone nearby, choose **Invite someone nearby** or **Open an invitation or card**. Leave the tab open after checking your codes.
- If you just exchanged and checked cards on the same trusted site with forwarding enabled, both choose **Connect via this site** on **Contact saved** or below your return card. Compare the new code and both approve. The site can see your network addresses, timing and traffic volume.
- For a saved contact, open their chat from the list. Both choose **Connect together**. You can still choose **Connect via this site** there.
- When you start a chat or invitation from this checklist, **Continue helper setup** above the chat takes you back. The count follows the connections in this tab. Hiding the shortcut leaves both conversations alone. It clears when you start helping or leave the page. You can always return through **+ → Help two people connect**.
- A reconnecting chat, a group link, an incompatible client or another volunteer’s temporary route cannot count toward the two.

Your friends still need to exchange and verify each other’s cards. You decide whether to offer help. Looking at the list or opening a chat makes no offer.

## Try it

Use the [standalone client](../Common-Room-Client.html) from this branch in three separate local browser profiles that support WebRTC. Or build this checkout with Node 24 and the locked dependencies and serve it locally.

~~~sh
npm ci --ignore-scripts
npm run build:web
python3 -m http.server --directory dist/web --bind 127.0.0.1 8080
~~~

Open the local address printed by the server in each test profile. A static installation has no forwarding service. For a test with different transports on each side, use the automated mixed connection check below.

1. **River** opens **+ → Nearby** to connect separately with Ash and Mira. Each pair exchanges an invitation and reply, compares the five code groups and approves. Leave both private conversations connected.
2. **Ash and Mira** use **+ → Far away** to exchange contact cards privately. Each opens the other’s card, checks the code with its owner and saves it. They open their chat with each other. Existing saved contacts can skip this step.
3. **River** asks both, then chooses **+ → Help two people connect**. Check the two names. Choose **Introduce only** if both people can talk directly on the same Wi-Fi. Otherwise choose **Carry messages**. Keep the app open.
4. **Ash and Mira** each choose **Find a connection** in their conversation with each other. Check with River that this offer is for them. It can appear in any disconnected personal chat because it contains no other contact’s name. Choose **Connect via River** within a few seconds of each other. Compare all five groups of the fresh code directly over a trusted call or in person. Both must approve before chat or board posts sync. If a code differs, cancel.
5. **River** can choose **Helping · Manage → Stop helping**. If the introduction already finished the new direct link can stay up. A carried conversation needs River to stay connected. Either endpoint can also disconnect. The saved posts stay on their devices. A new offer needs a new decision.

| What River chooses | What Ash sees |
| --- | --- |
| <img src="../docs/images/helper.png" width="292" alt="Two checked friends and separate buttons for introducing them or carrying messages"> | <img src="../docs/images/helper-use.png" width="281" alt="Ash reviews River’s offer for the chat with Mira and can connect or cancel"> |

River knows the selected pair and observes timing and traffic volume. A site carrying either link can see that link’s network metadata. A direct connection can reveal local network details to the other endpoint. A volunteer can drop, delay or record traffic. The volunteer receives encrypted packets and no chat keys, moderation authority or vote. Do not assume anonymity. A compromised client or device can disclose its own data.

## Let the same two people come back once

If all three browsers support it, the volunteer can choose **Allow one return** for two selected contacts. Review their names, then choose **Help for five minutes**. Ordinary **Carry messages** remains a single offer.

1. Both friends choose the offer, compare their code and approve. They can exchange messages as usual.
2. To save a second turn for later, both open the current conversation’s details and choose **Finish and ask to return** within 20 seconds of each other. The volunteer sees these requests. A single request ends the connection after 20 seconds without another offer. Ordinary **Disconnect**, **Stop helping**, loss of a parent link or leaving the page ends the permission.
3. After both requests, the first connection closes. Use **Find a connection** in that same conversation when ready. Compare the new code and approve again. Until then messages stay local.

The two turns share **five minutes from the original offer**, 512 exchanges and 4 MiB of accounted traffic plus overhead. There is no second five-minute period. The first offer can use the entire allowance. The volunteer can stop either turn through **Helping · Manage**. Nothing is saved for a future browser session.

## After a brief interruption

A private connection can recover on the same channel. Its temporary offer ends when that link is interrupted. If only one device notices, the others may still show the offer until that channel recovers or the offer expires. When it recovers the app withdraws the old offer. A new offer needs a new decision.

Keep writing in the saved conversation. The connection status and available choices in conversation details update while the panel is open. **Find a connection** opens a review if someone has volunteered. Neither action by itself sends a request. Compare a fresh code before sharing.

### Waiting for someone to help

If you already have a live connection to another contact, open **More ways** in the chat you want to reconnect. You can leave this open while a mutual contact volunteers. An offer also appears on the screen after an unsuccessful connection. Choose the button showing how many offers of help you can review. If the offer ends, the app keeps your saved posts and unsent draft in place.

This count comes from offers already received on this device. Looking sends no request and tells you nothing about whether your friend is online. You may see different offers, including ones meant for a different pair. Check with the volunteer before connecting. You still choose who can see the attempt and both friends compare a fresh code.

If another volunteer asks you to work together, the **+** menu and **Help two people connect** screen can show the request while open. You have a minute to review it. Your checked names stay as you left them until you choose to open the request. Nothing accepts on your behalf.

The [wake and interruption exercise](../browser-tests/helper-wake.py) changes a single browser’s reported connection state and advances the page clock while the test uses real ordered channels. It checks expired offers, a return that only one person requested, drafts, keyboard focus and use of the original connections. This cannot establish what happens after a phone suspends or kills the app.

## Offer help without picking the pair

Suppose River is also connected privately to Kiran. River has time to help one pair, but doesn't know who needs it. The other three can ask independently without handing River their address books.

1. **River** chooses **+ → Help two people connect** and selects three to eight contacts. Each needs a live, approved personal connection to River. Leave out anyone marked **Pair only**. Check the names under **Review offer** and choose **Offer help for five minutes**.
2. **Ash** opens the saved chat with Mira and chooses **Find a connection → Connect via River**. **Mira** does the same in the chat with Ash. They have about 20 seconds to choose the same helper. An offer in a chat says only that River volunteered. It gives no indication that the other person is available.
3. If **Kiran** asked for Ash first, Kiran still waits until someone chooses Kiran back. The first mutual request gets the only route. Everyone else loses that offer. Ash and Mira compare and approve the fresh code as before. Their time and traffic allowance comes from River’s original offer.
4. Anyone can stop. Before a match, cancelling or timing out uses up just that person’s chance. If two or more people remain, they can still match. After a match, closing either link to River ends the route. A new pair needs a new offer.

| River reviews the names | Ash chooses River in Mira’s chat |
| --- | --- |
| <img src="../docs/images/match-confirm.png" width="278" alt="River can confirm or cancel an offer to Ash, Mira and Kiran"> | <img src="../docs/images/match-ask.png" width="278" alt="Ash learns about the wait and what River will see before requesting a connection to Mira"> |

Each contact sees River’s offer without a list of recipients. River can tell who asks, when and which pair matches. The request leaves out the target’s name. People may still infer relationships from timing or a small circle. A match consumes the offer even if the pair then cancels. Use this with people you trust.

## Finding the same connection on different lists

You can both start with **Find a connection** in your chat, even when your screens show different helpers. If **More ways** is open, **Review offers of help** takes you to the same choices. A number only helps you find a row on your device. It does not mean your friend is online.

Say the word beside the six digits as well as the digits. Start with the shorter list.

| What one person reads | What to check on the other screen |
| --- | --- |
| **Offer** and six digits | One volunteer. Check the same volunteer’s contact code and type of help. Open that row to review before connecting. |
| **Route** and six digits | Two volunteer profiles. You can see different names. Check the matching route, then both choose **Try selected helpers**. |

For example, Ash sees a separate offer from Pat and a route through River. Mira sees only a route through Jo. Mira can read out **Route 123 456**. Ash enters **123456** on the same screen. If the route matches, Ash can choose River while Mira chooses Jo. There is no need to tell Mira about Pat. If the digits appear twice or anything is uncertain, ask for a fresh offer. A volunteer can see an attempt once you request help. Compare all five groups of the separate connection code with your friend before approving.

The filter stays local. Enter never sends a request. To prevent a hidden selection, checking a route locks the search and pauses the one-helper buttons until you uncheck all routes. An offer that arrives while you are deciding cannot replace a row. Follow the notice to refresh or reopen the list. If a checked route ends, review the remaining choices again.

The [browser exercise](../browser-tests/helper-search.py) opens a shared route, adds a separate offer visible to only one friend, reviews it and withdraws it again. The test counts connection requests and checks both unsent drafts and saved posts.

## When more than one person can help

You and your friend may see different offers. On your existing call, one person can read the six digits beside a helper they are comfortable using. If one person has a shorter list, try their number first. Each person can keep the rest of their list to themselves. For example, if Ash sees River and Jo but Mira sees only River, Mira can read River’s offer number to Ash.

1. Open **Find a connection** in your chat with each other. If you see several offers, type the six digits into **Find an offer by number**. The space in the middle is optional. Only the rows on this device change. Nothing is submitted when you press Enter.
2. If the number is missing, choose **Clear** and try another. If you see **Show new offers**, use it to refresh. On a screen with routes, cancel and reopen to include new offers. A replacement cannot take over an earlier choice.
3. Open the row and compare the helper’s contact code and type of help with your friend. The same display name can refer to different people. Only continue if the helper intended to help both of you. Choose **Connect via** that person when you’re ready for the helper to see your request.

| Before looking up the number | After entering 052 000 |
| --- | --- |
| <img src="../docs/images/offer-list.png" width="275" alt="Ash sees River and Jo, two possible helpers. The orange outline shows keyboard focus on the dialog heading."> | <img src="../docs/images/offer-lookup.png" width="275" alt="The digits 052 000 leave River’s offer visible. Clear returns to the list. No offer has been accepted."> |

*Two screenshots from the browser trial with fictional contacts. The example number belonged to a temporary offer and has expired.*

If there is no common offer, ask a mutual contact to volunteer or use another way to exchange posts. There is no automatic handoff to a different helper.

The app puts common offers in the same relative order on both devices. It does this locally, even when offers arrive in a different order. The first row has no special standing. Browsing sends no requests for a connection. The app cannot tell who else saw the offer or whether a friend is online.

An offer number can repeat. It only helps you find the same row. If two offers share a number, check the helper’s contact card or ask for a fresh offer. After connecting, compare all five groups of the **separate connection code** with your friend before approving.

## What we tested in the interface

Run with Python, Playwright, Chromium, Firefox and WebKit after building the web client above. Set CHROMIUM to the executable path when needed.

~~~sh
node --test research/helper-check.mjs research/volunteer-check.mjs research/match-check.mjs research/discovery-check.mjs
node research/helper-load.mjs
node research/match-load.mjs
node research/discovery-load.mjs
node research/offer-overlap.mjs
node research/team-overlap.mjs
# Both checks need the Python dependencies in interop/live.md.
node research/match-client.mjs
node research/match-client.mjs --named
python3 -Bu browser-tests/helper-setup.py
python3 -Bu browser-tests/peer-help.py
python3 -Bu browser-tests/helper-return.py
python3 -Bu browser-tests/helper-wake.py
python3 -Bu browser-tests/helper-match.py
python3 -Bu browser-tests/helper-choice.py
python3 -Bu browser-tests/helper-choice.py --same-name
python3 -Bu browser-tests/helper-choice.py --unequal
python3 -Bu browser-tests/helper-restart.py
python3 -Bu browser-tests/helper-restart.py --silent
python3 -Bu browser-tests/bridge.py
python3 -Bu browser-tests/bridge.py --mixed
python3 -Bu browser-tests/bridge.py --mixed webkit
~~~

For the compatibility check, put the `research/` directory from [the previous trial](https://github.com/kafka-esq/the-forum/tree/a04d00ae0aa4d7a659caffaf4fe66c968ebbdb2a/research) under `.previous-helper/research/` and run `FORUM_TEST_OLD_HELPER=1 node --test research/helper-check.mjs`. This tries every combination of updated and older routing code for the volunteer and the two callers. All three need the update to share a time period on a named offer. Older combinations can still miss each other around a five-minute boundary.

- [Three profiles](../browser-tests/peer-help.py) uses two real WebRTC channels with loopback candidates. For both a direct introduction and a carried chat it starts the first caller just before a five-minute boundary and the second just after it. It checks withdrawal before use, the point at which offline posts sync, unsent drafts, traffic observed by River and a direct chat after River closes the browser context. Looking for sample text is a regression check. Independent security review is still needed.
- [Four profiles](../browser-tests/helper-match.py) uses three approved WebRTC links on one machine. An earlier unmatched request does not capture the route. Two people with clocks just either side of a five-minute boundary connect, compare, approve and exchange posts. The test also checks withdrawal and that the original links still work.
- [Competing requests](match-load.mjs) simulates 600 independent offers to four contacts each, 3,000 peers in all. Forty offers run at a time using ordered in-memory links. In 150 circles nobody chose each other and no connection formed. In each of the other 450 offers a single pair connected despite other requests, competition between two pairs, or withdrawals and lost links. The pairs received 900 exact test payloads.
- [Two helpers](../browser-tests/helper-choice.py) lets River and Jo offer separate routes to Ash and Mira. River withdraws while Ash reviews and Mira chooses. Ash sees the offer end. Mira’s list marks River’s offer as ended and moves focus to Cancel if River’s offer had focus. Both must choose Jo themselves and compare a fresh code. A second run uses two volunteers named River and checks the offer numbers at 320 pixels with enlarged text.
- The [unequal lists test](../browser-tests/helper-choice.py) gives Ash one extra offer. It checks private lookup, a new arrival while reviewing, withdrawal, replacement and two-way delivery after comparison. The [local checks](discovery-check.mjs) also force repeated numbers and leading zeroes.
- The [local ordering experiment](discovery-load.mjs) gives 1,500 pairs three common offers and one extra each. In 896 pairs the first rows agreed. When one person read a number from their list and both checked the helper identity, 1,114 pairs found a common row on the first try and 386 on the second. The model guarantees at most one extra per side and assumes a correct comparison. Disjoint lists yielded no shared helper. These are simulated choices. No calls were made.
- [Return after losing a helper](../browser-tests/helper-restart.py) closes River’s browser during a conversation. Both people quit. The static website stops and stays down. Ash and Mira reopen offline, each adds a message and both quit again. On the local network, they each establish a new direct connection to Jo, who also has a cached copy of the app. The check requires fresh consent and compares all eight post IDs after another offline restart. Closing a browser can send a departure notice. This scenario does not simulate a power failure or a carrier outage.
- **Silent interruption** repeats the restart test with the volunteer still open. The fixture discards all outbound data on the volunteer’s WebRTC channels. Each person posts while the app still shows a connection. The test requires a timeout and **Saved here** on each post. Only after both people approve the replacement route should **Another copy reported** appear. This checks stalled forwarding on one machine. It does not measure how quickly a suspended phone can detect an outage.
- [Mixed connections](../browser-tests/bridge.py) uses a static installation for Ash and disables WebRTC for Mira. River has a direct link to Ash and an opted-in site link to Mira. The test checks cancellation while one person is waiting, then a fresh offer, two-way chat, a board topic and a reply. Ending the temporary link leaves the two original conversations available. The mixed runs add Kiran on a third link. Ash uses Chromium on a static site. Mira uses Firefox or a 375-pixel-wide WebKit window with direct connections disabled. Desktop WebKit cannot verify Safari on a physical iPhone. Kiran asks first, but Ash and Mira choose each other. The test checks that neither the volunteer nor Kiran saved the conversation and that all three original links survived.
- [Concurrent routes](helper-load.mjs) simulates 3,000 peers in 1,000 isolated trios in a single Node process. The outer links are ordered in-memory queues and start already approved. The two endpoints use the actual encrypted exchange with fresh disposable keys and a fixed clock for the first time window. A quarter of the trios lose one leg after a request arrives but before its match. The other 750 trios exchange one test payload each way, including some large enough to require two fragments. The run checks 1,500 exact deliveries, 250 explicit withdrawals and 500 dropped links after connection. Every stopped route must refuse new sends. This measures isolation and cleanup under the scripted schedule. It does not measure network throughput or the likelihood of connecting in the wild.
- [Two implementations](match-client.mjs) connects the browser’s JavaScript transport to a [small Python peer](../browser-tests/match-peer.py) using the [terminal exchange](../interop/live_relay.py). The programs use a local pipe and simulated approvals. They check that a third search stays out, both ends see the same session, and each receives a 39,000-byte test payload in a split packet. This is a check of the wire format. A person using the ordinary terminal cannot yet offer or select a volunteer.
- These tests run on one computer. Separate origins and browser contexts do not establish reach across real carriers, background reliability, battery cost or independent security. [Wire format and limits](helper-wire.md) describes the trial for other implementers.

## Which friend should read a number first?

The [overlap simulation](offer-overlap.mjs) reuses the client’s offer ordering and local lookup. For each case, 1,500 pairs compared the same lists twice, changing who read first. The model assumes correct reading and a check of the helper’s identity and offer type. It counts a common row on the first try, before any requests or approvals.

| Offers on each side | Shared | Left reads first | Right reads first |
| --- | ---: | ---: | ---: |
| 2 and 6 | 2 | 1,500 | 515 |
| 2 and 6 | 1 | 737 | 257 |
| 4 and 4 | 1 | 359 | 368 |
| 2 and 6 | 0 | 0 | 0 |

Reading from the shorter list gives fewer unrelated offers to try. The first two cases share one or both of the shorter list’s entries. No software learns which list is shorter. No lookup sent a request. Taking the only common helper off the listener’s live list left zero usable matches, even when the speaker still saw the old number. People choosing to reveal a number may disclose part of their activity to the listener. No one has to share the rest of their list.

## Help from two browser tabs

Suppose Ash and Mira use different trusted Forum sites. Neither can make a direct call. You can reach both sites and already know each person. You can help using an ordinary browser on a computer. Tell both friends that you run both tabs and can see who connects, when and how much data passes. Ask their permission first.

For this private exercise use fictional profiles, sample messages and two trusted sites running this trial with forwarding enabled. The sites see network addresses, timing and traffic volume. Keep a separate private call open to compare codes. Stop if a code differs. If the friends can both use one trusted site, **Connect via this site** is simpler.

Open **+ → Help two people connect → Helping across two sites?** for a short version of this guide. Opening the guide does not contact either site or offer help.

1. Open one site in each tab. Use separate test profiles. In this example you’re River on Ash’s site and Jo on Mira’s site. The two profiles stay separate. You don’t need the desktop helper or Node.js on your computer.
2. Connect your two tabs directly. In River’s tab choose **+ → Nearby**. Copy just the invitation text. In Jo’s tab open the invitation on Jo’s site and copy the reply back to River. Compare the codes in both tabs and approve on each. Keep both open.
3. River and Ash exchange contact cards on their own site if needed. Verify the cards, choose **Connect via this site** together and compare and approve the new code. Repeat with Jo and Mira on the second site. These are regular personal connections. Use fresh test profiles to keep other chats separate.
4. Ash and Mira exchange and verify each other’s cards privately. Follow the steps below, taking River’s actions in the first tab and Jo’s in the second. Only the two friends compare the final chat code with each other.

If a tab cannot make the direct connection, the site connections alone cannot bridge the gap. Try the [guest invitation window](guest.md) on a trusted computer or exchange encrypted files. Closing a tab may take time to register elsewhere. Choose **Stop helping** before leaving. Either friend can disconnect.

The [automated exercise](../browser-tests/team-sites.py) runs two local relay servers on one computer. Run `python3 -Bu browser-tests/team-sites.py` after building the trial website to use loopback candidates. Run `NATIVE_LAN=1 python3 -Bu browser-tests/team-sites.py` to let Chromium discover its own candidates without the loopback fixture. Both runs deliberately disable direct connections for the two friends. A successful run cannot tell us whether a phone will keep both tabs awake or whether someone can do this without guidance.

## When there is no common helper

Ash knows River. Mira knows Jo. River and Jo have a direct connection. The two friends have already checked and saved each other’s contact cards. In the **browser trial**, each friend can reach their own helper directly or via their site. The two helpers need a direct connection to each other. All three links need approval. A conversation already carried by a helper cannot serve as another link.

1. River opens **+ → Help two people connect → Work with another helper**, chooses Jo, selects Ash and chooses **Ask to help together**.
2. Jo opens **+ → Review help request**, chooses River, selects Mira and chooses **Agree to help**. Requests expire in one minute. If Jo is already choosing whom to help, **Review help requests** appears without changing those choices. Each volunteer can choose up to four contacts. Neither sends their contact list.
3. Ash and Mira each open their saved chat and choose **Find a connection**. Ash sees River. Mira sees Jo. Both see the same six digits for that route. Compare the numbers on your existing private call. With several options, try a number from the shorter list first.
4. If you both trust your local helper, select the row with that number and choose **Try selected helpers** at the same time. You have about 20 seconds to find one another. Looking at the numbers sends no request. Each volunteer you select can see your attempt, so start with one if you can. You can choose up to three.
5. Compare the new five groups of characters privately. Both friends must approve before the chat and board sync. If the codes differ, cancel. Groups and invitations stay separate.
6. Either helper can open **+ → Manage help → Stop helping**. They can carry one conversation for up to five minutes. They see their own contacts, timing and traffic volume. Comparing observations can reveal relationships. Stopping preserves the original links and saved conversations.

When you open a list, routes shared with this friend appear in the same relative order on both devices. Extra offers can put a different volunteer at the top of each list. Check the actual number. The order is calculated on each device using your two contact IDs and the temporary numbers. It stays fixed while the list is open. It says nothing about which volunteers are trustworthy.

**Route numbers can repeat.** They come from the temporary offer and do not identify anyone. If two rows show the same digits or no number matches, ask for another offer or use an encrypted file. You never need to read out your list of contacts. A number by itself cannot open the conversation.

This trial permits one two-helper offer per eligible link, including a declined or unused offer. Reconnect that link to try again. Losing a selected option closes the review. An unselected option that ends is disabled in place. A dropped route requires a fresh decision. The [paired helpers](paired-helpers.md) and [path selection](path-choice.md) notes describe the limits. There is no global search, automatic forwarding or offline mailbox in this flow.

## Three different jobs

| Job | What a peer could do | What it needs |
| --- | --- | --- |
| Help two people meet | Match their temporary requests | Both people need a way to reach the same helper |
| Carry a live conversation | Pass opaque packets between two existing links | Both links must be open, and the helper must agree |
| Hold something for later | Keep an encrypted copy until the recipient returns | Separate permission for storage and a retrieval path. This experiment holds no offline mail |

[BitTorrent’s distributed directory](https://www.bittorrent.org/beps/bep_0005.html) separates finding a peer from obtaining the file. For a private conversation, publishing who is looking for whom would defeat part of the purpose. Here a volunteer announces availability to selected contacts. People who have no connection in common still need a way to meet.

## Earlier experiments below the interface

Run from a checkout with the locked dependencies installed.

```sh
node research/reachability.mjs
node --test research/volunteer-check.mjs
python3 -Bu browser-tests/volunteer.py
```

The first program exhausts small sets of possible conditions. With three known helpers there are eight ways they can be online or offline. If all three can introduce the pair, seven states have a possible introduction. If only one can forward and direct traffic is blocked, only four states have a live route. These are counts of synthetic states. They say nothing about the likelihood of a given state. If the two people are never online together, there is no live path.

The second program passes real encrypted Forum traffic over two in-memory links. It uses the existing site-link exchange at the endpoints. The volunteer matches opaque slots for one approved pair. It cannot request a new destination. A large packet fits in two ordered pieces. The tests exercise reordering, loss of a connection, repeated pieces, cancellation, expiry and capacity limits.

The third check needs Playwright and Chromium. Set CHROMIUM to the executable path if needed. It opens three independent Chromium processes and connects each endpoint to the volunteer over a real, signed WebRTC connection restricted to loopback. Linux runners can add `--same-host` when Chromium chooses a private adapter. In that mode each signed description must use only loopback or exact private IPv4 addresses the kernel lists as local and routes over loopback. The test supplies contact pins and simulates approval. It runs two separate trials.

1. **Introduce and leave.** The helper matches six encrypted requests from the existing meeting exchange. The two people check the signed offer and answer against the contacts they already know. The helper’s browser exits. Only after both links to it close do the two people approve their new direct link and exchange a signed post and reply. This needs an independent direct route. The temporary offer allows six requests, one waiting row, one minute and 180,000 budgeted bytes. A lost round can require a fresh offer. This small budget bounds the work, but cannot tell the helper what is inside encrypted rows.
2. **Stay and carry.** No direct channel joins the endpoints. The helper carries a separate encrypted session. The test verifies 22 signed posts, including a reply and a batch that needs both pieces. Dropping one leg stops delivery.

Both trials block posts after only one person approves. These earlier checks use injected approvals. The interface tests above exercise each choice. No volunteer is selected automatically. An invitation can tell people where to start, but they still need to reach the helper.

A helper sees its two neighbours, sizes and timing. It can obstruct delivery or retain traffic. Endpoint approval and identity checks remain necessary. The tests do not establish anonymity or resistance to colluding observers.

## Limits of an offer

- The experiment uses distinct authenticated, private links from a trusted adapter. Only two links carry traffic for the pair. It requires a local decision to create a lease. An incoming message cannot name the destination.
- A carry offer lasts up to five minutes. It admits up to four unmatched requests, a twenty-second wait, 512 requests and a 4 MiB budget counting each serialized row twice. Framing and network overhead are extra. All are experimental limits on one offer.
- Closing a link or withdrawing the offer clears unmatched traffic. Timeouts and retries need to stay visible. No automatic fallback should contact a different person.
- Before wider testing, decide how to handle mobile suspension, the cost of repeated offers and a device budget across tabs. Test sleep, metered connections, power use and abuse on separate networks. Review the design independently before any wider use.

A working helper cannot solve first contact from an empty address book. A private invitation can supply a starting point. Communities should be free to maintain more than one route, including direct and offline alternatives.
