# Release record

## The Forum 2.22.4 · Private beta · 2026-12-27

### From a card to a conversation

If both of you have saved each other’s cards on the same trusted site, choose **Connect via this site** from the saved contact or the card you just shared. Compare the new code and both approve. No need to send your card again if your friend already has it. If you closed the screen, open **Connect together** in the chat.

The site operator must enable forwarding. The site sees network addresses, timing and traffic volume. Waiting sends no alert. Opening a card sends no request to connect. [Other ways to get started](docs/first-conversation.md#if-you-are-in-different-places) include a nearby direct link and an encrypted message file for someone on another schedule.

In the [first conversation check](browser-tests/first-live.py), the sender wrote a post in a second tab. The other person could see it only after both approved. Both browsers then quit and reopened offline with the original contacts and the message and reply. The check included keyboard operation and a 320-pixel view with text at 200%.

The [mixed-version checks](bench/trials/README.md#can-friends-on-different-versions-talk) paired 2.22.3 with 2.22.4 on loopback. Either version could send the first invitation. When the site refused the first attempt, the contact survived, the file option remained available and the browser waited for a fresh choice. The tests include an additional wait per request and a separate voluntary exercise.

### Helping two friends · Separate experiment

The [volunteer trial](https://github.com/kafka-esq/the-forum/blob/ac08494f7b5e0f3130127df57701bbd25d64d389/research/volunteers.md#start-as-the-helper) uses the 2.22.3 trial branch. A participant can connect directly to a friend nearby and use the new card button to reach a distant friend. Neither connection offers the participant’s device to anyone. To offer a temporary route, choose **+ → Help two people connect**. The two friends still verify each other. Withdrawing an offer during setup stops it. Ending the temporary route leaves both original links available.

The [Linux trial job](https://github.com/kafka-esq/the-forum/actions/runs/52150728744/job/161260795467) checked this path with three browser profiles, plus mixed-browser runs using the saved chat. Its three experimental ZIPs matched a local rebuild. In a separate local run, two versions of the experiment connected through a guest volunteer and kept an unrelated post and a private draft separate. The [return and withdrawal checks](bench/trials/README.md#returning-to-a-conversation-when-a-helper-changes) rejected 2,250 stale choices across 3,000 simulated callers. The regular 2.22.4 downloads do not include volunteer routing.

### Comparing two-volunteer routes · Separate browser trial

In the [updated trial](bench/trials/README.md#what-if-one-person-sees-an-extra-offer), **Find a connection** looks through one-helper offers and two-helper routes together. A friend with extra offers can now look up the same number without guessing which list to open. Checking a route locks the filter so every selection stays visible. The [hosted browser test](https://github.com/kafka-esq/the-forum/actions/runs/52172100184/job/161329355734) checked withdrawal, late arrivals, different names, unsent drafts and a conversation after both friends approved.

When two friends need different volunteers, each sees a local name and a temporary route number. For example, Ash can choose River while Mira chooses Jo. They can compare one number on a private call before deciding which volunteers to ask. Looking through the offers sends no request. Comparing the full connection code and approving it is still required. [Try the four-person exercise](https://github.com/kafka-esq/the-forum/blob/b56cd93cc7467c44c240cd4f19ed6d634fac121b/research/volunteers.md#when-there-is-no-common-helper).

**Review help request** now opens the request itself. Starting a separate offer takes another choice. An expired request cannot leave a stale decline button on screen even when the volunteer has nobody else connected. The [browser checks](https://github.com/kafka-esq/the-forum/blob/b56cd93cc7467c44c240cd4f19ed6d634fac121b/browser-tests/helper-search.py) cover menu changes, expiry, late offers, withdrawals, keyboard focus and eight profiles choosing among several routes.

In one [simulation with 1,500 pairs](bench/trials/README.md#how-can-friends-find-a-route-without-sharing-contact-lists), each pair had one route in common. Choosing up to three offers from each list found it for 873 pairs. Comparing numbers accurately before choosing one found it for all 1,500. These are choices made before connection attempts. A deliberately repeated number also led people to unrelated routes in the simulation. A number alone grants no access.

[Trial source](https://github.com/kafka-esq/the-forum/tree/b56cd93cc7467c44c240cd4f19ed6d634fac121b) · [Hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52155140544) · [Browser client](https://github.com/kafka-esq/the-forum/blob/b56cd93cc7467c44c240cd4f19ed6d634fac121b/Common-Room-Client.html)

In a separate [local browser run](bench/trials/README.md#what-crossed-the-connections), nine profiles started with no common route between the callers. When one became available, the friends chose it by number. The other four volunteers received no connection requests. Stopping the route triggered no further attempts. The [side-by-side screenshots](bench/trials/README.md#how-can-friends-find-a-route-without-sharing-contact-lists) show the choices when two routes are available.

The portable archive, protocol kit and website matched the [Linux job](https://github.com/kafka-esq/the-forum/actions/runs/52155140544/job/161274966402) byte for byte. Rebuilding from the extracted portable archive produced the same three files. The portable archive for `b56cd93` has SHA-256 `197fe05971ee2b5f918186dd55b3b48c076eaa85b872710b8d30081aaca72550`.

This experiment uses the separate 2.22.3 trial branch. The regular beta is unchanged. Use fresh profiles and sample conversations. Each side still needs an existing live connection to its volunteer, and those two volunteers need a connection to each other. Real devices and unaided use need testing.

### Starting with a guest invitation · Separate browser trial

An invitation can arrive before a person has chosen a name or saved a friend. The [experimental client](https://github.com/kafka-esq/the-forum/tree/16f12bde895129f2d3e33908bd5d563dabc6e6b3) now offers the relevant next step. After you choose a name, the app takes you to the card exchange. Saving the card gives you a way to reopen the helper’s invitation. You can still leave an unrelated contact unselected. The app leaves the ticket out of the saved profile. Two people on different sites still need a willing volunteer and trusted sites with forwarding enabled.

For friends using different volunteers, [the same shared routes now appear in a common order](bench/trials/README.md#does-a-common-order-help). Check the number and the person. No choice is automatic.

[First-use exercise](bench/trials/README.md#what-if-the-invitation-arrives-before-the-first-contact) · [Browser and packaging checks](https://github.com/kafka-esq/the-forum/actions/runs/52164734747)

The [guest load check](https://github.com/kafka-esq/the-forum/blob/16f12bde895129f2d3e33908bd5d563dabc6e6b3/research/guest-load.mjs) ran 64 pairs across two local sites. The sites carried 128 test payloads, including 32 large ones. After 56 deliberate stops and eight interrupted routes, both queues were empty. Rebuilding the portable archive, website and protocol kit from the extracted archive reproduced all three locally. The portable trial’s SHA-256 is `67a0770f618b4f70f32549b9674275aefac84c1fec87281f6054a22c46c524a7`.

The [five hosted jobs](https://github.com/kafka-esq/the-forum/actions/runs/52164734747) passed for `16f12bd`. Windows 2025 and macOS 15 and 26 ran the volunteer window. Linux exercised the browser and terminal clients, including a separate Firefox and WebKit job. All three archive checksums matched an independent local rebuild. The [long-history check](bench/trials/README.md#how-long-does-it-take-to-open-a-busy-board) identified a remaining delay opening large boards. These tests cover software on test machines. Real device use, unaided setup, voluntary return and independent review still need evidence.

These changes are confined to the 2.22.3 volunteer trial. The 2.22.4 private beta is unchanged.

### Helping across two sites · Separate browser trial

A volunteer can [use two browser tabs](https://github.com/kafka-esq/the-forum/blob/18c95383efb3b0821a1b35ae4a37da088e04fed9/research/volunteers.md#help-from-two-browser-tabs) instead of installing a separate program. Each tab needs its own approved personal connection to one friend through a trusted trial site. The tabs need a direct connection to each other. The volunteer sees who connects and can stop the offer. The friends compare a fresh code privately before sharing messages. **Continue helper setup** takes a volunteer back from a chat without sending an offer.

The [Linux browser check](https://github.com/kafka-esq/the-forum/actions/runs/52168725844/job/161318524484) covered cancellation, one-sided approval, live replies and all three original conversations after either tab stopped helping. The [setup guide and voluntary exercise](bench/trials/README.md#can-a-volunteer-help-from-a-browser-alone) explain when a shared site is simpler. These controls are confined to the trial branch. The regular 2.22.4 downloads are unchanged.

### Regular beta verification

- [Tested source](https://github.com/kafka-esq/the-forum/tree/8911c95347ce91111a9da34ccf270f2cd4f5a007) · [All seven hosted jobs](https://github.com/kafka-esq/the-forum/actions/runs/52150478434)
- 222 JavaScript tests, 111 Python tests and eight volunteer checks passed. The Linux build passed 34 executable tests. Python and JavaScript verified the same five browser replies in the same order.
- The upgrade test now starts at the [actual 2.22.3 source](https://github.com/kafka-esq/the-forum/tree/6e6173cc2ceb57bbb78c01e1bd5000c1809bbd96). The installed app worked offline through a failed upgrade. Retrying preserved the draft and its reply target. An empty offline profile restored the original identity, contact and four post IDs from an encrypted backup.
- Rebuilding from the extracted portable kit reproduced all three archives. Their hashes, the standalone client and the device worksheet matched GitHub Actions. The Linux archive hash comes from the hosted build.
- These were automated checks with sample data. Physical devices, independent security and privacy review and voluntary use remain open. No public service was deployed.

```text
00fc202f6cfdf6e4a311f77e542d17c8e70bf350c01efc19af0773b0b8e52a87  The-Forum-2.22.4-portable.zip
f18bdf1ab56d39288100adbd7f2cd010b3230ede6c89061dcbdcb5e5abc894ab  The-Forum-2.22.4-protocol-kit.zip
a0dcafd9d59483ee98abeaaf2b7a34a6a534cf9ce59eb2e867c4f260a4cd4f3a  The-Forum-2.22.4-website.zip
e6b5a470bd397781ce658f674314c68a9ef0c469b8a4a59904f47c1bf5d5e7a1  Common-Room-Client.html
64a691baca3557d965dce5de99f8a307e1e64960c906ae8512ae04771840a8b1  docs/device-check.html
2a07dc6cf265b52a94b7a91895e42ce0bb475242f805b9bb94ed9a864a699456  The-Forum-2.22.4-linux-x64.tar.xz
```

## The Forum 2.22.3 · Private beta · 2026-12-27

### A first reply across different schedules

After saving someone’s contact card, return your card and choose **Write a message**. Ask your friend to check your code and save your card. In a disconnected chat, **Send** saves your message here. Choose **More ways → Send just this message** to check the recipient and what’s in the file before passing it privately. [Follow the steps](docs/first-conversation.md#send-a-first-reply-on-your-own-schedule).

The browser refuses to make an empty file and offers to return you to your draft. **Send encrypted file** still includes the whole saved chat and shared board. Anyone who sees either kind of message file can see both public IDs. Drafts stay on your device. Both people can use this method without a live Forum connection if they have a separate way to exchange files.

In the [first-reply test](browser-tests/first-reply.py), two fresh Chromium profiles switched offline. One person saved two posts and left a different draft. Their friend tried the file before saving the sender’s card. The app refused it, then accepted it after verification. Importing twice left exactly one post. The return reply kept its quote. The original draft remained in place.

### Helping two friends connect · Separate browser trial

Any participant with two compatible live private connections can choose to help. In the [volunteer build](https://github.com/kafka-esq/the-forum/blob/ab9532e0c04392bfe62449bf88227d55af0d5f03/research/volunteers.md#start-as-the-helper), open **+ → Help two people connect**. The screen shows who is connected here. You can invite someone nearby, open their card or go straight to a saved chat. Both friends still verify one another and approve their own connection.

Choose an introduction if your friends can connect directly. Otherwise you can carry encrypted traffic for up to five minutes and 4 MiB plus overhead. The helper sees the participants, timing and traffic volume. They can stop at any time. A direct chat can continue after the introduction. A carried chat needs a working route. Ordinary use never offers your bandwidth, and the regular 2.22.3 client has no volunteer controls.

The [automated trial](https://github.com/kafka-esq/the-forum/actions/runs/52135371140) used a 320-pixel-wide Chromium window for the helper. Connecting the second friend preserved the first conversation. Selecting a saved chat initiated no connection. The picker offered both people without volunteering or creating a group. When the last friend disconnected, the open checklist returned to zero.

The [discovery simulation](https://github.com/kafka-esq/the-forum/blob/ab9532e0c04392bfe62449bf88227d55af0d5f03/research/discovery-load.mjs) gave 1,500 pairs the same three offers in reverse order. Both people saw the same first choice in every pair. With a different extra offer on each side, only 896 pairs saw the same first choice. Check the helper and offer number together. The list gives no guarantee that the first person shown can reach both friends. The simulation sent no connection requests.

The trial passed 80 routing checks, 114 Python tests and 222 JavaScript tests on the hosted runner. All three trial ZIPs matched a separate local build. The checksums below are for the regular beta.

### Comparing offers privately · Separate browser trial

When your friend sees a different list of helpers, try a number from the shorter list first. In **Try a helper**, type the six digits under **Find an offer by number**. You can also read the number from a single offer. Check the helper’s contact code and the type of help together. A number can repeat. Both people still choose to connect and compare their own fresh code. See the [two screens and instructions](https://github.com/kafka-esq/the-forum/blob/16569049ad441700e2b235858b49e2e1473e90d3/research/volunteers.md#when-more-than-one-person-can-help).

In the [overlap simulation](https://github.com/kafka-esq/the-forum/blob/16569049ad441700e2b235858b49e2e1473e90d3/research/offer-overlap.mjs), one person saw two offers, the other saw six, and they shared one helper. Reading from the shorter list found a common row on the first try for 737 of 1,500 pairs. Starting with the longer list did so for 257. No request went to any helper during lookup. When the two lists had no common offer, no comparison identified a shared helper. The model assumes accurate reading and identity checks. These counts describe matching offers, ahead of any connection attempt.

The [four-profile check](https://github.com/kafka-esq/the-forum/blob/16569049ad441700e2b235858b49e2e1473e90d3/browser-tests/helper-choice.py) exercised unequal lists on a single computer. A new arrival waited for a refresh. A withdrawn offer could not be used or replaced under the original control. The two friends approved a fresh connection before exchanging messages. At 320 pixels wide and 200% text, the earlier input needed 177 pixels and had only 141. The fix allows **Clear** to wrap. Chromium showed the whole number at 150%, 200% and 240%.

The [hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52137936286) used 82 routing checks, 222 JavaScript tests and 114 Python tests. The three trial ZIPs matched a clean local rebuild. The regular 2.22.3 downloads are unchanged.

Local Chromium checks switched from the regular build to the volunteer build and back in separate runs on disposable test origins. The [profile test](browser-tests/profile-upgrade.py) checked interrupted installs, drafts, contact identities and encrypted restore. In a separate group exercise, we adapted the group case in [the earlier migration test](browser-tests/web-upgrade.py) for identical icons and existing copy reports. Two guests retained their offline edits, reconnected without their organizer and saw each other’s replies. Keep using separate disposable profiles for these experiments.

### A volunteer arrives while you wait · Separate browser trial

If a contact has already connected with you, leave **More ways** open in the chat you want to reconnect. You can [review an offer](https://github.com/kafka-esq/the-forum/blob/5776bb0ceb9d27d7b1ab8815ff03caddbdb0ee90/research/volunteers.md#waiting-for-someone-to-help) there or after a failed attempt. Looking sends no connection request. Your friend may see a different list. A request to work with another volunteer can also appear while the **+** menu or the helper screen is open.

If you received a [guest invitation](https://github.com/kafka-esq/the-forum/blob/5776bb0ceb9d27d7b1ab8815ff03caddbdb0ee90/research/guest.md#use-the-volunteer-window), choose **+ → Use an invitation**. Paste it or open the text file. Choose the saved friend you want to reach. Check the contact code if two people have the same name. The helper sees who connects, timing and volume. Both friends must still verify one another. Use sample posts on private test sites. The standard 2.22.3 client is unchanged.

The [browser checks](https://github.com/kafka-esq/the-forum/actions/runs/52147541955) cover offers arriving during review, loss of a route, keyboard focus, drafts and two-way delivery. The separate [return and withdrawal checks](bench/trials/README.md) cover upgrading after a failed download, offline recovery, two versions in one conversation and 3,000 simulated callers. All 2,250 stale selections were refused. These are automated results. The voluntary exercise still needs participants.

### Help two people without typing commands · Portable trial

In the [experimental portable kit](https://github.com/kafka-esq/the-forum/blob/f54ec30d339d9869e48741d0633855afb299d7be/research/guest.md#use-the-volunteer-window), extract the folder and open **Help-Two-People** on a computer with Node.js 24. Choose the launcher for Windows, macOS or Linux. A terminal window may appear. The volunteer makes every choice in a separate local browser window. No Forum profile or group membership is required. The regular 2.22.3 downloads are unchanged.

The two friends still need verified contact cards, separate trusted HTTPS sites running this trial with relay service, and a private way to exchange invitations. The volunteer must be able to reach both sites. [Each site has its own invitation and reply](https://github.com/kafka-esq/the-forum/blob/f54ec30d339d9869e48741d0633855afb299d7be/docs/images/guest-window.png). A misplaced reply stays local. The volunteer checks a separate code with each person. The friends then check a third code directly before syncing their chat and board. Each site sees network addresses. The volunteer can see timing and traffic volume.

The [hosted run](https://github.com/kafka-esq/the-forum/actions/runs/52145084028) exercised the [three-browser flow](https://github.com/kafka-esq/the-forum/blob/f54ec30d339d9869e48741d0633855afb299d7be/browser-tests/help-window.py) in Chromium on Linux, macOS and Windows runners. The tests started the local service directly and used software to make approval decisions. The extracted Linux launcher passed a [separate check](https://github.com/kafka-esq/the-forum/blob/f54ec30d339d9869e48741d0633855afb299d7be/browser-tests/launch-helper.py) using a substitute browser opener. Finder, Explorer and Linux desktop handling of downloaded scripts still need physical trials. All three trial archives matched local rebuilds.

In a separate local test we used two HTTPS proxies on loopback. An untrusted certificate failed before HTTP. We then trusted the test authority only in the disposable environment and repeated the conversation with the normal HTTPS setting. In another run, pausing the helper page’s timers during an approved connection left both friends disconnected with six posts intact after about 14 seconds. The control process stops after 15 seconds without a status check. Actual detection times depend on the devices and networks.

**Next voluntary exercise.** With three willing people, two prepared private sites and fictional posts, ask “Can you help these two friends agree on a time, then leave them to find that time again?” Explain what each site and person can see, the need to compare codes over a trusted channel and the right to stop. Give no button names. Record only where someone needed assistance, whether both friends found the same plan and whether the volunteer could tell when their computer stopped helping. A later unprompted return is a separate observation.

### A volunteer outside your contacts · Earlier terminal trial

Two friends on different trusted sites can try [guest invitations](https://github.com/kafka-esq/the-forum/blob/167fe75807037eb7753e0c04266d2f4824f5a921/research/guest.md). The friends must already have verified each other’s cards. Each site must offer relay service. A volunteer who can reach both sites starts a terminal program and privately gives each friend a different ticket. Neither friend needs to save the volunteer or share a chat with them.

Each person checks a code with the volunteer. The two friends then compare a separate code with one another before syncing chat or board posts. The volunteer knows who asked and can see timing and traffic volume. Each site sees network addresses. Setup expires after five minutes. Carrying lasts up to five minutes with a 4 MiB forwarding budget plus overhead. Anyone can stop. Ordinary use never advertises a device or consents to forwarding.

The [hosted trial](https://github.com/kafka-esq/the-forum/actions/runs/52142390684) passed 91 routing checks, 222 general JavaScript tests and 114 Python tests. All three trial archives matched a clean local rebuild. The browser checks used two Chromium profiles and a Firefox–WebKit pair with WebRTC disabled. Preparing a reply made no relay request. Going offline retired the pending reply. The [load test](https://github.com/kafka-esq/the-forum/blob/167fe75807037eb7753e0c04266d2f4824f5a921/research/guest-load.mjs) sent 128 synthetic payloads across 64 pairs on two loopback sites. The last eight routes lost a site. Both relay queues cleared after each wave.

We also tried three separate local runs with a delay around each browser’s relay request. Two consecutive chat messages, each sent after the previous one appeared, took 1.83 seconds with no added delay, 5.15 seconds with 125–175 ms added before and after each request, and 8.75 seconds with 275–325 ms added at both points. Those single runs include typing through automation, rendering and delivery. The board reply arrived in all three runs. These are observations on one computer. Latency on real networks remains an open question.

In a separate local Chromium run we killed the volunteer process without sending a stop notice. Both browsers showed the loss within 20.1 seconds. After quitting and reopening offline, then online, both profiles retained six posts and only the original contact. Neither retried the old guest connection. Detection time will vary by connection.

The regular 2.22.3 downloads are unchanged. The terminal version of the experiment needs a private way to exchange invitations, an operator comfortable with a terminal and two reachable services. It has no public directory or automatic route through strangers. Real networks, physical phones, independent review and unaided use still need testing.

### Measuring long boards · Local experiment only

An in-memory rendering experiment used the [practice benchmark](https://github.com/kafka-esq/the-forum/blob/16569049ad441700e2b235858b49e2e1473e90d3/browser-tests/long-history.py) with Chromium 143 at 390 × 844 and 2,000 synthetic posts per room. One page used the trial build unchanged. A second page applied `content-visibility: auto` and `contain-intrinsic-block-size: auto 33rem` to `#messages > .topic`. We alternated which page went first, ran one warm-up and recorded medians across six rounds.

Opening the board took 920 ms through layout on the original page and 171 ms on the experimental page. Appending a board post took 44 ms and 61 ms respectively. The next frame callback after an append came at 194 ms and 75 ms. These measure different stages of rendering. The benchmark bypasses storage, signatures and the network. No change to board rendering shipped in either build. Continuous scrolling, other engines, assistive technology and physical devices still need checks.

### Load and recovery

In a [60-peer run](bench/Live.md) on a single Linux host with Node 24.24.0, 15 peers wrote while offline. After reconnection, all 1,593 expected remote copies of 27 chat and board posts were on disk with zero duplicates. Both private messages had receipts, including the one picked up after a mailbox restart. These were separate peer instances in one process using local sockets.

The [local site relay](bench/relay.mjs) handled 1,000 synthetic pairs in batches of ten. Of these, 200 disconnected, wrote offline and reconnected. All 1,000 pairs ended with matching signed post IDs across 3,200 posts. The service had no pending requests. This used a fixed meeting clock and automated approvals. It measures repeated exchanges with ten pairs at a time.

### Release checks

- [Tested source](https://github.com/kafka-esq/the-forum/tree/6e6173cc2ceb57bbb78c01e1bd5000c1809bbd96) · [All seven hosted jobs](https://github.com/kafka-esq/the-forum/actions/runs/52134562115)
- 222 JavaScript tests, 111 Python tests and eight volunteer checks passed locally. The hosted Linux run passed 34 tests against the packaged executable. The Linux guides now link to the bundled protocol inventory and matching source.
- A failed upgrade from 2.22.2 kept the installed copy usable offline. After retrying, the draft and its reply target survived. Restoring an encrypted backup to an empty offline profile recovered the original identity, contact and four post IDs. The JavaScript and Python readers agreed on five replies signed by hosted browsers.
- A clean extraction of the portable ZIP rebuilt all three ZIPs without a checkout or package installation. Their hashes, the standalone client and the device worksheet matched GitHub Actions. The Linux executable archive hash comes from the hosted build.
- These checks used synthetic profiles and browser automation. Use sample messages. Physical-device trials, independent review and evidence of voluntary use remain open. No public service was deployed.

```text
d67b960129942791db8f064d1ae53a4d571d4db6c076d6465dff87abb9c451c4  The-Forum-2.22.3-portable.zip
37b0ad4ecea8b5eaadb4d2a2138f9047507ee990683d817cdc98652843ea9376  The-Forum-2.22.3-protocol-kit.zip
778616a1ffd88c8f5a5ee0f9f8a23090dd2406baeb83ee57b5dc5511486ffb5e  The-Forum-2.22.3-website.zip
7efab3f1efc50e1885e4710c6bdd70ef31afd93e39041048e60f5b2b0a442ea4  Common-Room-Client.html
ff5fd7c8d0d6476dd58341b0044aaa77b317504d62d5dc094e7a359356f59d0c  docs/device-check.html
8d76e9d37a2d7550b9bdb38d0793f0277d740c7bbe4d458d7961d5a60ae82100  The-Forum-2.22.3-linux-x64.tar.xz
```

## The Forum 2.22.2 · Private beta · 2026-12-27

### A change of plan

When a topic, reply or author update reaches your shared board while you are chatting with that person, **New on your board** opens it. Other boards can show **New** in Conversations. This includes posts that arrived after time offline. Opening a board or restarting clears its marker. The app sends no read receipt.

The browser and Python terminal can now tell one another when a person chooses **Disconnect** or `/quit` after both have approved a live site connection. Each end opts into this extension for that session. A single encrypted notice has up to one second to leave. It contains no reason. Earlier clients, lost connections and closed windows can still wait for a timeout. Cancelling before approval sends no such notice. Confirm important changes with the other person.

The client verifies a saved card and separately checks whether the device can sign for that identity. It preserves the original contact proof across restarts. A local regression refused a wrong signing key, a damaged proof and a mismatched box key. This check is not physical iPhone evidence.

### Could any participant help two people connect?

The [research trials](research/volunteers.md) use three Chromium processes on one computer with supplied contacts and simulated consent. After six setup requests the helper exited and two contacts approved their own direct link, exchanged a signed post and replied. When only a volunteer path was available, the endpoints verified 22 signed posts. Closing a leg ended that path. The helper can see who is connected, timing and sizes. No client volunteers its users or stores offline messages for these experiments.

A [separate local study](https://github.com/kafka-esq/the-forum/blob/2f259f59219527e47acbf1c95f5e4d9783a00ed4/research/volunteers.md) assigned each endpoint a different relay site. A single program reached both. Losing either relay stopped the conversation. The public client has no way to discover a willing volunteer. For live chats across networks, use the same trusted site with forwarding enabled.

### Experiments outside the 2.22.2 downloads

These trials ran on separate branches with fictional profiles. The 2.22.2 downloads are unchanged. Independent review and voluntary trials with real groups remain open.

**When the person helping you leaves.** In the [browser trial](https://github.com/kafka-esq/the-forum/blob/a04d00ae0aa4d7a659caffaf4fe66c968ebbdb2a/research/volunteers.md), someone with existing private connections can offer to help two contacts, or let the first pair who choose each other use a single connection. A helper can see who connects, when and how much data moves. Both people need an open connection to the helper. They also save each other’s contact cards and approve a fresh comparison. Opening the app never volunteers your device.

In the [restart test](https://github.com/kafka-esq/the-forum/blob/a04d00ae0aa4d7a659caffaf4fe66c968ebbdb2a/browser-tests/helper-restart.py), the first volunteer closed their browser, both people quit and the website went down. They each reopened offline, wrote a message and quit again. When local connectivity returned, they reached another volunteer with a cached copy of the app. Both chose to reconnect. After one more offline restart they had the same eight messages with matching IDs, each appearing exactly once. The website stayed down.

A second run discarded outbound traffic while the volunteer stayed open. Both people posted before the app detected the interruption. Each saw **Saved here** until a second device reported a copy through the new connection. All browsers ran on one computer.

[Interoperability tests](https://github.com/kafka-esq/the-forum/actions/runs/52103585368) paired Chromium with Firefox and then with WebKit at phone width. Chromium reached the volunteer directly. Firefox and WebKit used a local relay. Both combinations exchanged chat messages and board replies. A [Python example](https://github.com/kafka-esq/the-forum/blob/a04d00ae0aa4d7a659caffaf4fe66c968ebbdb2a/research/helper-wire.md#independent-client-check) checked the packet format over a pipe with simulated approvals. The regular terminal has no volunteer controls.

**When two people click seconds apart.** A volunteer who picked two contacts by name could lose the connection attempt if one person started just before a five-minute boundary and the other just after it. The [updated trial](https://github.com/kafka-esq/the-forum/blob/d7a8aa59fa46cdf6290edd2a8ec292dea6bfbab1/research/helper-wire.md#named-pairs-across-a-time-boundary) gives both people the same starting period without extending the offer. All three participants need the update for this fix. Older combinations keep the earlier behaviour.

The [repeatable check](https://github.com/kafka-esq/the-forum/actions/runs/52107857104) observed the first request before the boundary and started the second person afterward. Both a direct introduction and a carried conversation worked. A separate test exchanged packets in both modes with all eight combinations of old and new routing code. The runner built the portable, website and protocol archives twice with identical results, verified their contents and ran the JavaScript and Python example from the extracted portable copy. These trial archives were never distributed.

**Finding the same offer.** If two people know several willing volunteers, the [trial chooser](https://github.com/kafka-esq/the-forum/blob/ab505a3fe6cb30b52e5ba3cdaca0efbf4267eb8b/research/volunteers.md#when-more-than-one-person-can-help) shows a temporary offer number beside each name. Each device orders offers locally. Nothing asks a helper who else is online. Both people still select a helper, compare a separate connection code and approve. The chooser requires existing links to willing volunteers. It cannot find a stranger or connect an empty address book.

In the [3,000-caller simulation](https://github.com/kafka-esq/the-forum/blob/ab505a3fe6cb30b52e5ba3cdaca0efbf4267eb8b/research/discovery-load.mjs), all 1,500 pairs saw the same first row when the same three offers arrived in opposite orders. With one extra, different offer on each side, 896 pairs still saw the same first row. All 1,500 pairs kept the same relative order for their shared offers. These counts measure list order only. The [browser checks](https://github.com/kafka-esq/the-forum/actions/runs/52110255321) covered two helpers named River, large text on a narrow screen, withdrawal during selection and explicit approval of another connection.

**When friends have no helper in common.** Ash knows River, and Mira knows Jo. River and Jo already have a private connection. In the [four-person experiment](https://github.com/kafka-esq/the-forum/blob/eb8cd8d17bdc65c075f3c5ea86c89b4a2c5e2687/research/paired-helpers.md), River and Jo each choose whether to help. Ash and Mira have already checked one another’s contact cards. They compare a fresh code before approving the conversation.

```mermaid
sequenceDiagram
    participant A as Ash
    participant R as River
    participant J as Jo
    participant M as Mira
    R->>J: Ask to help together
    J->>R: Accept this request
    R->>J: Confirm
    R->>A: Offer the path
    J->>M: Offer the path
    A->>R: Encrypted request
    M->>J: Encrypted request
    J->>R: Pass the request
    R->>A: Return matching packet
    R->>J: Return matching packet
    J->>M: Pass it to Mira
    Note over A,M: Both friends compare and approve
```

The [test run](https://github.com/kafka-esq/the-forum/actions/runs/52112753635) used four Chromium processes on one computer. Ash and Mira exchanged 22 signed posts including a reply. Jo stopped helping and all three private connections still worked in both directions. Separate tests interrupted 750 simulated paths in batches of 30. Either volunteer could withdraw. Both can observe traffic timing and volume.

The driver provided the three connections and simulated the decisions. People still need a way to find and agree on a path. This experiment has no ordinary client controls, public directory or automatic forwarding.

**When the volunteers don’t know who needs to talk.** In the [next experiment](https://github.com/kafka-esq/the-forum/blob/9e0654145dbde4fc91317d39cf6474dd8e3ae67a/research/paired-helpers.md#finding-a-pair-without-exchanging-the-lists), River and Jo each offer help to up to four people they already know. Their devices compare temporary requests across the two sides. Each volunteer keeps their own contact list. Both know which local contacts asked for help and can infer relationships from timing. A request expires after 20 seconds, even if a withdrawal arrives late.

In the [five-browser check](https://github.com/kafka-esq/the-forum/actions/runs/52115689201), Kiran chose Ash first. Ash and Mira chose each other. Only Ash and Mira reached the identity check. They both approved and exchanged 22 signed posts. Kiran received none. River stopped helping and all four underlying private links still worked in both directions.

Separate simulations used 300 offers with eight callers and two volunteers each. In 100 runs, the intended pair matched and exchanged sample packets. No opening packet was sent in the 100 runs without a match or the 100 interrupted during confirmation. These were scripted tests on one computer. The volunteers were already connected and chose to help together. Finding willing volunteers on different networks and guiding people through the choices in the regular client remain open.

**When the two friends see different offers.** Each person can review up to three temporary offers in the [caller experiment](https://github.com/kafka-esq/the-forum/blob/c333f449f754aa2dae91b110b0c17a21254f4a43/research/path-choice.md). The client tries those paths together. Every chosen volunteer may learn that someone asked for help. Two volunteers on a path must already be working together. The friends’ devices agree on a single connection before showing the comparison. A failed choice ends that attempt. Trying again requires a fresh decision.

The [automated checks](https://github.com/kafka-esq/the-forum/actions/runs/52119065451) covered all 49 pairs of nonempty lists drawn from three paths. The devices agreed on one shared path in all 37 cases with an overlap. In the 12 disjoint cases neither showed a comparison. One test let a path go silent. Others dropped a proposal or its acceptance and checked that neither client switched paths.

In six Chromium processes, each friend saw a different match first. In eight processes each chose two of three offers with just one shared path. Both exercises confirmed the same connection on both ends. The unused volunteers forwarded no further data packets during approval or the exchange of 22 signed posts. After the selected path closed, the six and nine original private links still worked in both directions. These tests used one computer and scripted choices. The regular beta has no such controls.

**Two helpers in the browser trial.** [Ash and Mira](https://github.com/kafka-esq/the-forum/blob/9a7fc2fdad89b3edc2d474a6de7294d5d81c991b/research/volunteers.md#when-there-is-no-common-helper) have each other’s contact cards but no direct route. Ash can reach River and Mira can reach Jo. If River and Jo already have an approved direct connection, each can choose up to four contacts and agree to help. Each friend can ask up to three volunteers. Every selected helper can see the attempt. One route can carry the private chat and board for up to five minutes after the offer begins. Either volunteer can stop. This needs three existing live links. First contact and offline delivery need a separate route.

The [automated interface check](https://github.com/kafka-esq/the-forum/actions/runs/52123720233) used eight synthetic Chromium profiles on one computer. An offer arrived during review. One volunteer withdrew and two available paths remained. The friends selected two different sets of volunteers and reached one shared comparison. Their offline messages and a board topic synced only after both approvals. They exchanged new messages and a reply. The number of saved posts on each volunteer’s device stayed unchanged. After a volunteer stopped, all ten original direct links still carried messages. Separate devices, unrelated networks and willing first-time users remain untested in this flow. It is absent from the regular 2.22.2 download.

**One return, by agreement.** In the [browser trial](https://github.com/kafka-esq/the-forum/blob/d782b09e5636674b88a52e296ab3165524abbfdf/research/volunteers.md#let-the-same-two-people-come-back-once), a volunteer can choose **Allow one return** for two contacts. Both friends must choose **Finish and ask to return** within 20 seconds of each other. They get a fresh offer for that conversation and must compare a new code. Both turns share one five-minute interval, 512 exchanges and 4 MiB of accounted traffic plus overhead. Either friend can disconnect and the volunteer can stop. No permission survives a restart. The regular download still has no volunteer controls.

The [automated checks](https://github.com/kafka-esq/the-forum/actions/runs/52128304441) covered a one-sided request, lost connections, delayed offers after sleep and exhausted budgets. In three Chromium profiles on one computer, the friends returned, received one post written during the break exactly once and kept an unsent draft. Both original links worked after the volunteer stopped. This exercise does not establish usability on separate phones or real-world adoption.

**When one browser loses its connection.** In the [browser experiment](https://github.com/kafka-esq/the-forum/blob/8e03129a0c643be5cad53d75ca47eaa86d5de0ae/research/volunteers.md#after-a-brief-interruption), a brief interruption ends the affected volunteer offer. The original private connection can recover. If only one browser notices, the others may still show the old offer until recovery or expiry. A recovering link can send pending withdrawals. It cannot restart a search or authorize a replacement. Open conversation details now reflect a lost route or a new offer while keeping the contact fingerprint and unrelated controls in place.

The [automated checks](https://github.com/kafka-esq/the-forum/actions/runs/52132363323) simulated a one-sided route loss and advanced one browser clock before timers could run. The clients dropped stale offers, preserved draft text and used the original private links again. The tests used local browser profiles and synthetic network notifications. Measuring how real phones suspend and resume these connections remains open. The changes are confined to the trial branch. A clean extraction of the portable archive reproduced all three ZIPs without a Git checkout or a dependency install. Their SHA-256 digests matched the separate GitHub Actions build.

**iPhone preview.** The [native project](https://github.com/kafka-esq/the-forum/tree/9eff4c7bc9b49a8d10b28728376d461437a02d11/ios) bundles the regular browser client separately from the volunteer trial. On an [iPhone 16 simulator running iOS 18.5](https://github.com/kafka-esq/the-forum/actions/runs/52102462215), a new profile retained the same contact comparison through a full process restart. The test opened the Files picker for a contact card, swiped down to cancel and repeated the export. Each time iOS confirmed cancellation, the temporary folder was gone and the original card returned. Saving to a provider, offline file import on a phone, a signed installation and an upgrade on physical hardware remain open.

### Release checks

- [Tested source](https://github.com/kafka-esq/the-forum/tree/c63f6072e48eb0c074d36f027355988ab9cde961) · [Hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52089928037)
- 222 JavaScript tests, 111 Python tests, 34 checks against the packaged Linux executable and eight volunteer checks passed locally. Clean local builds and the hosted builds matched all six hashes below. An interrupted offline upgrade from 2.22.1 left the prior installation usable. After retrying, the saved profile, draft and its reply target remained. A fresh offline browser restored the contact and four post IDs from an encrypted backup. Five browser and terminal tests reproduced the disconnect delay on the earlier clients and passed against the new ones.
- Emulated phone layouts and local software trials used fictional profiles. No public deployment, independent review, physical-device sign-off or evidence of voluntary return. Cold restarts still require a fresh agreement.
- In [the local rendering benchmark](browser-tests/long-history.py), Chromium 143 at 390 × 844 with 2,000 synthetic posts took a median 535 ms through layout to switch to a board and 326 ms to switch to chat. Appending took 51 ms and 26 ms respectively. Three repetitions on one host. These are neither physical-phone timings nor network latency.

```text
09e1400582f1a0aa5ee54653db1ceb91c5ecf2e3030321c02e6dc76e81dc3af1  The-Forum-2.22.2-portable.zip
9c329158bb13a270a96f94dda4367c1e301cab0ccacc9fce5d00c94d6a4331e4  The-Forum-2.22.2-website.zip
e79e59c1c98223eec8bc04c8cbbaa68d89ff2ca3407529172ef75d2d6dc9a50e  The-Forum-2.22.2-linux-x64.tar.xz
3ec762098d73c088d3ec3a7ef24f212b470cc64f554177f2bf74907d7744b508  The-Forum-2.22.2-protocol-kit.zip
24aa24d812cef011f2b25ab8587bf016e7729f9a82e050e388352ab5f0b4e260  The-Forum-Device-Check-2.22.2.html
6980fe968dc3f6fa6a3ad0ce3a6cbb25d44fe888bb2fc554cb9666e91610833f  The-Forum-2.22.2-client.html
```

## The Forum 2.22.1 · Private beta · 2026-12-27

### Start nearby or far away

Choose **Nearby** for a direct invitation on the same private Wi-Fi. Choose **Far away** to exchange verified contact links or cards. For live chat across different networks, both people need the same trusted site with forwarding enabled. Choose **Connect together → Connect via this site**. Waiting sends no alert. With a standalone download or different schedules, exchange encrypted files privately.

### What changed after a simulated trial

An AI acting as three fictional visitors found a reply banner that still quoted the original meeting time. We reproduced that error. Replies now quote the current plan, including changes that arrive while typing. **Update topic** opens the current text for editing. The original remains available. A long topic stays intact until the author shortens it to fit an update.

**Save in Settings** takes you to the draft choice. Drafts stay temporary by default. Cancelling at the code screen no longer sends the other person straight to Wi-Fi or clock troubleshooting. A cancellation and a lost connection can look the same.

The trial was partly guided. It provides no evidence of human adoption. A changed plan can still be missed while looking at another conversation. A disconnected relay can look active until the outstanding request times out. Cold restarts still require coordination and another approval.

### Can a third peer carry the conversation?

The [volunteer experiment](research/volunteers.md) ran three isolated Chromium processes on one machine. Two signed WebRTC links carried a separate encrypted session. The endpoints verified 22 posts including a reply, with a batch larger than one outer frame. One approval alone withheld posts. Disconnecting a leg stopped both endpoints. The volunteer knew its neighbours and could see sizes and timing. The test supplied contacts and approvals. No client participates automatically. Finding a mutually reachable peer on independent networks remains open.

A [separate follow-up experiment](https://github.com/kafka-esq/the-forum/blob/105b70b6b3d486dea884052e4a980c30e5bc99cb/research/volunteers.md) tried a lighter role. A helper matched six setup requests, then its browser exited before either contact approved the conversation. The contacts exchanged a signed post and reply directly. Three local trials passed. This requires a usable direct route, prior contact cards and two existing links to the helper. The follow-up test lives on the research branch.

### Release checks

- [Tested source](https://github.com/kafka-esq/the-forum/tree/45b728f5c15a0bcbd6c05efdca9412563d0bcd67) · [Hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52087770469)
- 218 Node tests, 34 tests against the packaged Linux executable, and eight research checks passed locally. Fresh builds matched all six files below byte for byte. Browser and terminal checks used fictional data. A local HTTPS relay carried a conversation without a direct route.
- There has been no public deployment. Physical-device trials, voluntary return and independent security and privacy review remain outstanding.

```text
f906f15ec35303f63ed1381fff3a9e40b7b5e4f7dc2bf0dfc3c119a80d95f7ce  The-Forum-2.22.1-portable.zip
a7ca3bc3faa235809f0c0f4ccdc650f86cadc16ffcceee254fd04af32773155d  The-Forum-2.22.1-website.zip
e27923cb8bd6c30a303fcad96b4d0ba3f5dab8052095c3686ef67bf2430df25f  The-Forum-2.22.1-linux-x64.tar.xz
239c902031eebb58c76f017cbeec5b1db8008b0f4d1a8188659b5f1b9cdaf1e4  The-Forum-2.22.1-protocol-kit.zip
5d76e947d52345b5b5bfe8785af17d16b83f8c91dc80da94592ff77a175a3dfa  The-Forum-Device-Check-2.22.1.html
ed4bb1bafde4a3fd3e0bb344658a375cf4b270ca8da187799a3f0f104fd20041  The-Forum-2.22.1-client.html
```

## The Forum 2.22.0 · Private beta · 2026-12-27

### Keep a changing plan easy to find

On a board topic you started, choose **Update topic** next to Reply. Include the whole current plan. People using the main client see the change at the top after it arrives. **Original topic** keeps the old wording available. Other clients can read the signed correction as an ordinary reply. The [board convention](docs/browser-protocol.md#author-updates-on-boards) checks the original signing ID and parent. A wrong device clock can affect ordering.

An AI rehearsal of the previous interface found that a reader could miss a changed time buried under a reply. Another rehearsal missed a menu-only action. In a fresh practice session, the visible action was found and the new time was clear. How much of the text to repeat still caused hesitation. The [new trial](docs/claude-trial.md) separates the first attempt from directed checks. These rehearsals do not measure real adoption.

### Invite two people from a phone

Three browser or terminal profiles can form a chat or board without desktop peers. On a private site relay, both saved contacts can enable pending invitations and decisions at each comparison. Introduction and joining still need separate choices. A personal relay never carries group posts. Use a group connection or an encrypted update for those. Files remain available. A private decline sends no notice. The organizer can stop waiting.

Writing hints now describe Enter in each layout. A group with no live connection distinguishes the audience from delivery. The [iPhone plan](docs/iphone.md) covers the separate work for an installed app. Four or more people, voting and group mailboxes still require desktop peers.

### Evidence

- [Tested source](https://github.com/kafka-esq/the-forum/tree/e1e8168b7f516a9ba497a4bbdbd85b77674a91f3) · [Seven successful jobs](https://github.com/kafka-esq/the-forum/actions/runs/52080287251). The suite includes 218 JavaScript tests and 106 Python tests, a 1,000-group simulation, restart and upgrade trials, and browser checks across Linux, Windows and macOS. The builds below matched local checksums. The portable source reproduced all four archives.
- Three browsers and a separate browser organizer with two terminal guests completed admission through private relays with no membership files. One-sided approval kept invitations out. The guests could exchange the board after the organizer closed the app.
- A [local rendering test](browser-tests/long-history.py) reused time formatters and unchanged messages. With 2,000 synthetic posts per room in Chromium at 390 × 844, median time through layout over three trials fell from 617 to 24 ms for a chat arrival and from 783 to 29 ms on a board. Opening a full board still took about 407 ms. Host load varies. These practice timings exclude verification, storage, networks and physical devices. A separate comparison with full redraws agreed in 210 states each in Chromium and Firefox.

Use fictional messages. Physical devices and independent networks, accessibility testing with people, independent security and privacy review, full interoperability and voluntary return remain open. No store submission or public deployment.

```text
c9afb1e563198466c61ec49714e77bf954c455c4cf9529a827b71da0fc5e64f4  Common-Room-Client.html
248c10c33ccff6ec19c0e581efc9640fa08ff5a1dd2f73955b2e4bdb9cf0366d  docs/device-check.html
1ed1a3b20449b2dca99d4c935d774219cb0c145dbf8be18ba2400cb08a1717a3  The-Forum-2.22.0-linux-x64.tar.xz
7476b18d350e571a1e2b279b7ba265cd8e2dabc1e125f973ff54774d9098ff4d  The-Forum-2.22.0-portable.zip
90be5fa3c959b22ab66522f22c46af4689c4dcdf6e4ec4e73e5381d11b92cfa7  The-Forum-2.22.0-protocol-kit.zip
de38c314d674b59f4e4d9e9ccd5b011be9adbc10aab0e3dc75c4b9e0ecc1ca81  The-Forum-2.22.0-website.zip
```

## The Forum 2.21.2 · Private beta · 2026-12-27

### Keep the right recipient

**Upgrade before continuing trials.** In a three-profile rehearsal on 2.21.1, someone approved a direct invitation, dismissed the waiting screen and began replying in another chat. A late approval changed the recipient while they typed. Text entered after the switch reached the wrong peer when sent. Delayed file imports and desktop space creation could also switch conversations. These were local tests with fictional accounts. We do not know whether anyone else was affected. An upgrade cannot recall a sent post.

Approved work can finish in the background. The client keeps the newer conversation and a pending reply in place. Changing or removing the parent of a nonempty reply now requires a choice. Escape returns to the original message after a live update. Blank names get an explanation beside the field.

Drafts stay in the tab by default. To save unfinished messages, use **Settings → Keep unfinished messages** on a private browser profile. Check for **Draft saved here**. Backups exclude drafts. Keep the same origin or file path and [back up the profile](docs/first-conversation.md#move-your-browser-profile) before moving.

A first [terminal save](interop/live.md) publishes a complete profile directory in a private parent. Interruption before the switch may leave a hidden staging directory and an empty reservation. Keep the key and original backup. See the guide before retrying.

### Evidence

[Source revision](https://github.com/kafka-esq/the-forum/tree/3219818a9cfab4b6dbec559d7c74d3be765a9da9) · [Hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52076632735) · [Simulated trial](docs/claude-trial.md) · [Review scope](docs/review.md)

- Seven jobs passed. The source suites ran 216 JavaScript and 99 Python tests. Targeted and packaged runs overlap. The five desktop jobs exercised keyboard navigation at 320 pixels with enlarged text and dismissal during live sync. WebKit missed Settings twice in a narrow keyboard trial on the previous candidate. Back now explicitly returns focus to the selected conversation. The revised test checks that focus before using Tab to reach Settings. Both the website and Linux client upgraded from 2.21.1. Rebuilding from portable source reproduced all four archives byte for byte.
- [Late completion cases](browser-tests/late-contact.py) checked the intended recipient, original reply, cursor, another open dialog, dismissed file review, private and group imports, and creation of a space during private composition.
- A browser agent rehearsing the first candidate needed a fallback after a direct invitation failed. One fictional organizer and two guests formed a group using nine file transfers. A fresh simulation after those changes confirmed optional resends, temporary drafts clearing on quit, and saved drafts reopening with the right parent. Private chats connected via the site still cannot transfer group invitations. On this host, unmodified Chromium and Firefox produced no UDP host candidates during a separate five-second check. The automated direct tests use a loopback helper. This does not verify LAN behavior on physical devices.
- Local stress runs of the unchanged peer and relay engines recovered all 60 peers after 15 disconnected. All 1,593 expected remote copies arrived without duplicate stores. In a separate test 2,000 relay pairs converged in batches of ten, including 400 reconnections.

Use sample data. One agent rehearsal printed public comparison codes for disposable profiles to a local test log. Keep real profiles out of agent trials. Separate hardware and networks, assistive technology with users, independent security and privacy review, wider interoperability and voluntary return are still open. No public deployment.

```text
a480f77f5d4b13f549b1cc562c3009ab64d7bc2822654c25f17e06295aeae338  Common-Room-Client.html
6f6d95a8aa27967af7ba60b68e66d5e1d992bf0905028a7319828f72a6edd35c  docs/device-check.html
458fd9f4cb479d1853603c480c2e2b10f488e24bd0cdd17c059531466102d266  The-Forum-2.21.2-linux-x64.tar.xz
ebc411d86c2037cf00f4d1f5b7cb38b1e898de78458f96fceb261737be59f837  The-Forum-2.21.2-portable.zip
f2549ea96e0c14b5a683b0195f1a8e4fa654dce44d43425f85f0b7ab5a507643  The-Forum-2.21.2-protocol-kit.zip
e054bba7129fe0ce33c22577ef0e8775a3c919f3570a61771972712abf0beb08  The-Forum-2.21.2-website.zip
```

## The Forum 2.21.1 · Private beta · 2026-12-27

### First use and recovery

The downloaded client now explains blocked storage before asking for a nickname. With storage disabled in Firefox, 2.12.0 and 2.21.0 put the explanation below a 1440 × 768 window. This reproduced one apparent dead button. It cannot identify the cause of every failed signup. [Try again](docs/first-conversation.md#if-setup-stops) preserves a waiting link in the open tab. Slow saves show progress. Leaving practice requires confirmation if a different tab created the profile.

An aborted post keeps its draft. When a chat or group board post commits and the next read fails, the client retries the read once. If that also fails, **Refresh** reads the post again without signing a duplicate. The next draft survives. A failed first offline installation leaves a warning in Install help. A failed update can keep using an existing cached version.

The [terminal](interop/live.md) completes an encrypted first save before publishing it. In an isolated terminal with a 96-byte file limit, failed setup and import left the chosen path available for retry. A forced stop between link creation and cleanup can still leave a second encrypted link that prevents opening. Keep the original backup.

### Evidence

[Source revision](https://github.com/kafka-esq/the-forum/tree/1702d9199a5c7baab2cc8b45bcea83dc1f1a21e7) · [Hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52072630015) · [Agent rehearsal](docs/claude-trial.md) · [Independent review brief](docs/review.md)

- Seven hosted jobs passed. The source suites ran 216 JavaScript and 95 Python tests. Packaged and targeted runs overlap. Chromium and Firefox exchanged posts in both roles across complete restarts and offline changes on loopback. Hosted WebKit, Chromium and Firefox checks are automated.
- Chromium and Firefox upgraded disposable copies of the 2.12.0 download at the same path and restored encrypted backups at another path. Website and Linux trials upgraded from 2.21.0. Rebuilding from the portable source reproduced all four archives byte for byte.
- Abrupt browser exits retained the confirmed messages in local trials. The last room selection could revert to chat. A process exit does not model a power failure.
- In the local desktop benchmark 48 peers recovered after 12 disconnected. All 1,128 expected remote copies arrived with zero duplicate stores. In a separate 16-day simulation, 100 groups of 30 reconverged before expiry (seed 224). The relay trial converged for 1,500 pairs in batches of ten. These checks ran on one host.

Hardware trials, accessible first use with participants, independent review, wider interoperability, separate-network load and voluntary adoption remain open. Use fictional data. No public deployment.

```text
473b0caf65644712f8a18e8cfd1f99ed7d702b53344f0f8861de791256646edc  Common-Room-Client.html
90ee8be4ec17122dce05846b74453ac18a13720fdc08a70f9d25386ffaac7932  docs/device-check.html
8dc24805e104b5ac35cf057cf81bb016b2dff021df2996162f1ae6628a9ca635  The-Forum-2.21.1-linux-x64.tar.xz
a60933ecb82c8abede82243da5a7c1eba9620798b75a1323919b5d2700b4788c  The-Forum-2.21.1-portable.zip
e3fb36d80d1940c611c4e50ecf9cc02e8f47ac3f7da3d03926498f4b333dbab8  The-Forum-2.21.1-protocol-kit.zip
6e907a47a0b2add6e1f1999ab47c33a0098a3873c35f8e0151b0189d0659cc29  The-Forum-2.21.1-website.zip
```

## The Forum 2.21.0 · Private beta · 2026-12-27

### Source and reuse

The rights holder confirmed the [licence split](LICENSE). Apache-2.0 covers the original material in the [46 protocol paths](packaging/protocol-kit.json). AGPL-3.0-only covers the remaining original software and guides. These grants exclude artwork, icons, branding, screenshots, image assets, PDFs and user data. Third-party components keep their terms. [Scope and rebuild instructions](docs/rights.md).

The [browser, desktop](browser-tests/source.py) and [website board](board/README.md) offer the source for this build. The website and Linux downloads include a pristine portable source ZIP. All three ZIPs rebuilt byte for byte from an extracted portable copy without a Git checkout. The notice check rejected a changed source file even after recomputing the outer checksum.

### Frame and controls

On large displays the sidebar painted over both rounded corners on the left. The frame now clips both panes. An initial [hit test](https://github.com/kafka-esq/the-forum/actions/runs/52069258349) disagreed in WebKit. The [final browser check](browser-tests/relay-host.py) compares actual screen pixels at all four corners at 1450 × 840 and checks the square layout one pixel below each threshold. Local light and dark screenshots reproduced the problem in 2.12.0 and verified the correction. The chat menu used a 34 × 44 pixel target. Its hover state appeared oval. Round actions now share a 44 × 44 target. Colour swatches wrap when they run out of space. The [narrow screen test](browser-tests/sharing.py) checks the shape at 100%, 124% and 200% text.

In separate Chromium and Firefox trials on Linux, two disposable profiles per browser used the 2.12.0 standalone file with networking disabled. After both browsers fully quit, replacing the test copy at the same path with 2.21.0 preserved their identities, chat, board and opted-in draft. They exchanged another encrypted update. Browser storage for local files can vary. In both engines, a separate move using a 2.12.0 encrypted backup restored the contact and both posts to an empty 2.21.0 file profile at another path. Drafts stay out of backups. Keep an independent copy of any unfinished text before moving.

### Return after time offline

- Select [No copy reported](docs/first-conversation.md#check-sharing) under a conversation to find your posts that might still need sharing. One other profile can clear the marker, even when a third member is still missing the post. A report cannot establish who read it. Looking at the list sends nothing.
- After a live link drops, the [Python terminal](interop/live.md) can keep writing offline. A failure after a successful save now tells the person to keep the original. Stopping the actual local relay, typing one reply offline and approving a fresh comparison left exactly one reply attached to its topic on both terminals.
- The [first hosted trial](https://github.com/kafka-esq/the-forum/actions/runs/52067611585) timed out waiting for the offline worker to control an invitation tab. The exact timing was not recorded. [Withholding the initial claim](browser-tests/worker-claim.py) reproduced the symptom. An uncontrolled page now asks the ready worker for control without a reload. The original tab kept its unsent name, the second kept the invitation and the approved contact reopened after full browser and server shutdown.

### Verification and limits

The [hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52070220001) used [this code](https://github.com/kafka-esq/the-forum/tree/7e7aae0c6ebb292709620fa5812fd870e9de6e30). Chromium on Linux, macOS and Windows plus Firefox and WebKit on Linux each signed a synthetic reply. [Python and JavaScript](browser-tests/runner-post.py) verified all five, ignored repeats and agreed on order. JavaScript rebuilt one thread when the topic arrived last. This tests signed records across hosts using a fixture roster. It skips live routing between those machines.

A separate loopback trial paired Chromium 143 and Firefox 153 on Linux. Each took a turn as the narrower client. Both browsers restarted with the host stopped, wrote independently and synced upon fresh approval after the host returned.

Source passed 216 Node and 89 Python tests. The protocol kit passed 35 Node and 89 Python tests, the website 48 Node tests and the compiled Linux app 34 tests. Suites overlap. Browser and Linux upgrade trials started at 2.20.0. The compiled app and portable sources also passed local account restoration and pending mail checks. On separate 2.20 and 2.21 sites, a link and plain card established the same contacts and offline encrypted updates crossed both ways.

On Linux with Node 24.24.0, [3,000 simulated peers](bench/propagation.mjs) received 89,970 of 89,970 intended copies with no duplicate stores (seed 223, slow profile). In [100 simulated communities of 30](bench/system.mjs) with the same seed, every replica agreed after the splits healed. [Sixty local peers](bench/live.mjs) using separate directories and loopback sockets received all 1,593 expected remote copies.

[5,000 local relay pairs](bench/relay.mjs) ran ten at a time. All pairs converged over 6,000 sessions including 1,000 reconnects and 16,000 signed posts. A [browser backlog](browser-tests/relay-pages.py) of 261 messages arrived in order, once each. Checking the list before reconnecting showed all 261 previews in 22 batches, and the copy reports cleared the count. A separate [meeting trial](bench/meet.mjs) matched 5,000 pairs in batches of 20. These are single-machine tests.

In the [governance scenario](bench/governance.mjs) with 3,000 eligible keys and seed 223, 10,000 repeat votes added no weight. Controlling 1,500 keys could not replace the leader. Controlling 1,501 could. This cannot prove that keys belong to distinct people.

**Old posts remain a hard case.** In [500 attempts per condition](bench/recall.mjs) with 3,000 peers and seed 223, the bounded lookup found a sole reachable author 500 times on a healthy network. With 20% offline, the author absent and one unrelated holder online, it found 5 of 500. A [private request to a known holder](bench/PrivateRequests.mjs) recovered both originals in a separate 24-peer 2.20/2.21 trial. This still depends on knowing whom to ask and their willingness to help.

[Physical-device and usability trials, independent review, wider interoperability and multi-machine load tests](docs/beta-checklist.md) remain open. Use fictional data. No public service was deployed. All six local hashes matched the hosted builds.

```text
b0cdea9cd7e30ed54717d95ce22282acfdd9ed91bca55ca6c4684448d9209d4c  Common-Room-Client.html
48587685cdc65b4688debc6d9555b90c3c87c8b56212da2693308cc56006bdc0  docs/device-check.html
0317c275bf50ca546ddca3fb521e27c55540ee049a6d6e3b82c9b9937cf08f48  The-Forum-2.21.0-linux-x64.tar.xz
dffb70c80d85e95f1be3ab9af9848e23207c3991a316342268721b5fcf1b5da4  The-Forum-2.21.0-portable.zip
8a629d16f7768aff515df440257cabd66271c6160e0f01401719d3177c79acfe  The-Forum-2.21.0-protocol-kit.zip
061a2531b4cc39f7e66c7567d89849f556ebdfa16112b20d953be246e7bc2460  The-Forum-2.21.0-website.zip
```

## The Forum 2.20.0 · Private beta · 2026-12-27 Winnipeg

### Find a conversation again

On a trusted HTTPS installation, choose **Make a contact link**. Send it privately and compare all five code groups before saving each other. A returning friend can use the same link to reopen their last shared chat or board on that profile. [See both screens](docs/first-conversation.md#share-a-contact-link).

A link shares a site address and the existing signed contact card. Anyone holding it can reuse it. It contains no posts, grants no group membership and cannot restore a lost account. QR and file sharing still work without a site address. Both browser and terminal can check a pasted link locally. Opening a link in a browser can load the site. **Contact saved** leaves the choice to start a connection with the people involved.

### What we checked

- The [HTTPS exercise](browser-tests/contact-link.py) used two Chromium profiles, checked the raw QR and file, inspected an unsent email draft and exchanged encrypted chat and board updates. Both browsers exited and reopened with the site stopped. Each profile could decline or reopen its own last room. [Two same-name contacts](browser-tests/names.py) kept separate drafts and histories. A late contact change blocked opening.
- At 320 pixels and 200% text, a sticky heading could cover the controls. A reduced window could also hide Send. A hosted failure reproduced locally with wider glyphs. The header now gives the audience its own line. The checks require visible targets and keyboard access, and test Send at 500 and 460 pixels tall with three font settings. The [device worksheet](docs/device-check.html) records the return separately.
- One local Linux setup run returned HTTP 400 on the founder’s restart. The original log cannot establish why. Fifteen reruns passed. The [fixture](test/setup.test.mjs) now reserves distinct port blocks, reports safe error categories and deliberately occupies the returning founder’s web port. It requires refusal, unchanged contacts and a successful explicit retry after release. Four workers completed three runs each.
- The [hosted run](https://github.com/kafka-esq/the-forum/actions/runs/52065555042) checked an interrupted upgrade from 2.19.1, terminal interoperability and restarts in Chromium on Linux, macOS and Windows plus Firefox and WebKit on Linux. Source passed 215 Node and 82 Python tests. The protocol kit passed 35 Node and 82 Python tests, the website 47 Node tests and the compiled Linux build 34 tests. Suites overlap.

### Additional local evidence

- Separate 2.19.1 and 2.20.0 sites exchanged a new link and an older card, then sent encrypted updates both ways offline. Two fresh offline profiles also used the standalone HTML client and retained both conversations across a full exit. Chromium 143 on Linux made no HTTP requests in that file trial.
- The extracted portable and compiled Linux builds both passed [desktop](browser-tests/desktop.py) and [recovery](browser-tests/recovery.py) checks. A lost restore response did not require a second restore. Pending private mail arrived once after opening the restored profile.
- On one Linux machine with Node 24.24.0, `node bench/relay.mjs 1000` ran ten simulated pairs at a time. All 1,000 converged over 1,200 sessions including 200 reconnects, with 3,200 signed posts. In `node bench/live.mjs 60`, 60 peer instances used separate storage and loopback sockets. Fifteen wrote offline. All 1,593 expected remote copies arrived without duplicates. These runs do not establish internet capacity.

Use the 2.19.0 build instructions below with [this source](https://github.com/kafka-esq/the-forum/tree/14cd8d979775025a2f87555fcea242e74c1a2225). The three ZIPs rebuilt identically. All six hashes below matched local and hosted builds. [Release limits](docs/beta-checklist.md) and [licensing decisions](docs/rights.md) remain open. No physical-device sign-off, independent review, voluntary adoption results or public deployment.

```text
d95f313a6ecb7c7744d318d384e12d9bf293c3bdf10d91f8f991a7d035d396bc  Common-Room-Client.html
0cd5bb6919e123707e0aa93a6567c0eb158b3f3b75c282233d56ad4cb6870d93  docs/device-check.html
acc2624c35fbf2cc515dbac6d9825d10cf660678532253ed792dc0d353e45956  The-Forum-2.20.0-linux-x64.tar.xz
8a8f7eb447aaf285a797fe9339499bfbea96834f354810904afe3d078b90e2e2  The-Forum-2.20.0-portable.zip
098d5142fa17405aa12537efe03983ea047d14c270579de5c75bd7f836158075  The-Forum-2.20.0-protocol-kit.zip
249f4762fc88ac1a6ab0fff107e3ab224c00846eab53bd866d86e9edc66534d0  The-Forum-2.20.0-website.zip
```

## The Forum 2.19.1 · Private beta · 2026-12-26 Winnipeg

### Pick up an invitation in the second tab

Creating a profile in one tab used to leave the second tab stuck on the nickname screen. Reloading could lose the pending invitation. The second tab now offers **Continue as** with the saved name. Continuing checks the profile again and opens the invitation for review. It never approves a contact. Declining dismisses the invitation and leaves the saved identity alone. The pending link stays in memory and still expires under the existing rules.

In the [terminal group menu](interop/live.md#use-membership-files), entering an invalid number or opening a missing, damaged or wrong-recipient file now lets you try again. A stale profile or failed import still stops the session. Saving a file still needs your confirmation.

### Evidence

The [tested build](https://github.com/kafka-esq/the-forum/commit/96ce145cb72b24a726da3c09aa43f009b391f78d) passed all seven [hosted jobs](https://github.com/kafka-esq/the-forum/actions/runs/52062414210). The same four archives, standalone browser client and device worksheet were built locally with matching SHA-256 digests.

- The [two-tab regression test](browser-tests/welcome-race.py) reproduced the original dead end before the fix. It checked keyboard review with a 320-pixel viewport, no duplicate contact after reload, and declining after a conflicting registration without a cross-tab notification channel.
- The [terminal exercise](browser-tests/consent-session.py) recovered from a typo, a missing file and a file for someone else without another unlock. [Session tests](interop/test_live_group_session.py) covered stale profiles, failed writes and cancellation.
- The upgrade test interrupted installation over 2.19.0 and verified offline restoration and drafts. The restart checks again covered Chromium on hosted Windows, macOS and Ubuntu, plus Firefox and WebKit on Ubuntu. The terminal and invitation regression tests ran on Linux. The browser tests use fictional profiles.
- Additional local Chromium checks covered simultaneous profile restores, stale edits after opting out of draft storage, a group-only outage and a board reply without the organizer. The website board kept nested replies through refresh and required confirmation for a wider audience. A separate reader could reopen offline and stopped requesting a removed board. The [device worksheet](docs/device-check.html) ran offline at 200% text. These were scripted checks using Chromium 143 on Linux.
- Source passed 215 Node and 78 Python checks. The extracted protocol kit passed 35 Node and 78 Python checks. The website passed 47 Node checks and the compiled Linux executable passed 34 checks. These suites overlap.

Use the 2.19.0 build instructions below with this [source revision](https://github.com/kafka-esq/the-forum/tree/96ce145cb72b24a726da3c09aa43f009b391f78d). The same [rights proposal](docs/rights.md) and [release limits](docs/beta-checklist.md) apply. No new licence, independent review, physical-device results, adoption finding or public deployment is claimed.

```text
e44ccfcb4511256327897b884bedede4f5ca954048ad70bcc16ea1aaafcca086  Common-Room-Client.html
c3c189d11147c847ce05f5e1b29fc810643e10cfecc5fc21c01bc8b20dca50fa  docs/device-check.html
4b0e55c5ec41adf01409068147dbc4e5c04d103432325e104b6276f051154cd3  The-Forum-2.19.1-linux-x64.tar.xz
bbd7605a96fa92e3f7fef0bbf7e1f8377181af1d867d4dad1bcb2b838bb33a7d  The-Forum-2.19.1-portable.zip
de09afcf304648e7332ad4a6ce1cd314fedf1aec19e0a1e0c98465a17c2022aa  The-Forum-2.19.1-protocol-kit.zip
6282482d536bf35bef7839f5aab7257879dbcc030fd2cc967fd564c421be6418  The-Forum-2.19.1-website.zip
```

## The Forum 2.19.0 · Private beta · 2026-12-26 Winnipeg

### Come back to a group invitation

[Set up a group](docs/first-conversation.md#invite-people-at-different-times) from the same saved profiles, even if the three of you never open the app at the same time. In the browser, prepare each person's invitation separately. Keep your normal sharing method. Saving a file never sends it. If you close the app, look under **Group invitations** or **Members and updates** in the same browser profile.

Guests still decide twice. First they choose whether to share a name and public keys. Then they see the full list and decide whether to join. If one guest replies before the other receives their list, the organizer can pass on that first join decision in the second list. The last guest still needs to send their own decision back. When that reply already includes all three approvals, the organizer sees one suggested final recipient. With parallel replies both guests can still need the final file. Anyone can ask for another copy. No delivery record is kept for these suggestions.

The [terminal](interop/live.md#use-membership-files) can now manage several steps in one visit. Use `python3 -B interop/live.py groups DIR` with your existing profile directory. Press Enter at the main group menu to finish and close the unlocked profile. Version 2.18 membership files still work. Keep them private. Both public IDs and file sizes can be visible. There is no automatic forwarding or background connection. Posts travel separately.

### Verification

- [Full hosted run](https://github.com/kafka-esq/the-forum/actions/runs/52061172239) from [the tested build source](https://github.com/kafka-esq/the-forum/commit/1b5ae401762320df4cc4ace5e1ef3279a0d042b5). Seven jobs passed. The [browser and desktop pages](https://github.com/kafka-esq/the-forum/actions/runs/52058893460) reproduced across two builds. The upgrade trial interrupted an install over 2.18.0, recovered the old app offline and checked the completed upgrade.
- [Five browser and host combinations](browser-tests/consent-restart.py) closed all three browser processes and stopped the test site after saving a pending offer. From that point only one browser was open at a time. Consent, an unsent join decision and a later board reply survived restarts. The hosted runners used Chromium on Windows Server 2025, macOS 15 Intel and Ubuntu 24.04, plus Firefox and WebKit on Ubuntu.
- [A browser organizer and Python guest](browser-tests/guided-consent.py) completed setup in nine transfers with no live link. The [guided terminal path](browser-tests/consent-session.py) used nine launches and nine transfers. The [earlier terminal exercise](browser-tests/consent-terminal.py) used 25 launches and ten transfers. These are different scripts, including different cancellations and replays. People have yet to try them unaided.
- The [signed consent simulation](bench/group-consent.py) used 1,000 groups with 3,000 profiles. The scenario included 100 refusals at each decision and 100 departures, leaving 700 groups. All finished within the 48-turn limit. The simulation used signed records. It did not measure network or file delivery.
- Source passed 215 Node and 75 Python checks. The extracted protocol kit passed 35 Node and 75 Python checks, the website 47 Node checks and the compiled Linux executable 34 checks. These suites overlap.

### Should the organizer wait?

The [scheduling model](bench/group-schedules.mjs) tested 1,000 synthetic schedules with two visits per person per day over 14 days. It assumed willing participants and reliable delivery, with one inbox check per visit. The ten-file parallel path took a median 59 hours. The nine-file path took 68 or 70 hours depending on who went first. Waiting finished later on 640 or 710 of the same schedules. The guide keeps both options. Saving a file can still cost time.

### Check the packages

The three ZIPs matched on repeated builds. The Linux x64 archive was extracted, checked and exercised. Each package now includes `RIGHTS.txt` and `PROTOCOL-FILES.json` in its checksum list. The [notice checks](packaging/check-notices.mjs) compared the proposed 46 source paths with the extracted protocol kit and checked bundled dependency notices in the other packages. The [licensing proposal](docs/rights.md) awaits rights-holder confirmation. No new licence is granted.

Use the [tested checkout](https://github.com/kafka-esq/the-forum/tree/1b5ae401762320df4cc4ace5e1ef3279a0d042b5) with Node 24. Run `npm ci --ignore-scripts`, `node build.mjs` and `python3 -B packaging/build-portable.py`. For Linux x64 use the official Node 26.15.1 distribution and `sh packaging/build-linux.sh`. These hashes come from the hosted builders. Generated archives are outside the source tree.

```text
83ca59f61d4eee9a92bcb6887112d935747dd1ddadff39fb1dec689898972895  Common-Room-Client.html
c075a9833ef45d37da46146af1d08a310e66329d6e26888d92f3be41540362b9  docs/device-check.html
9fdbea430099fab83679dec2b41f7137d0c90a0c04a84afcdc98fdd1fd073ecf  The-Forum-2.19.0-linux-x64.tar.xz
b8eb2e39f47e2e0fc9f172273543217475187bae742a9b4a38c63a1d0da05e05  The-Forum-2.19.0-portable.zip
67b21168c5692e39a4b1d5a70fea1f986cbd4c433b6eecfdffea119facbab71b  The-Forum-2.19.0-protocol-kit.zip
e29e3389bb56ff52d25d8e0a12dc6c0a298dbe2a0b395755e1ee3c5795262fd0  The-Forum-2.19.0-website.zip
```

Still open are [physical installations and accessibility trials](docs/beta-checklist.md), voluntary return, [independent security and privacy review](docs/review.md) and full interoperability with desktop groups. Real devices can lose local state. New live connections require fresh approval. Use fictional conversations. No public service was deployed.

## The Forum 2.18.0 · Private beta · 2026-12-26 Winnipeg

### Start a group on different schedules

Three people with verified contacts can now [form a group using files](docs/first-conversation.md#invite-people-at-different-times). The [terminal](interop/live.md#use-membership-files) and browser can each organize or join. A guest can agree to share their profile, review everyone later and still decline. Saving the file never supplies either approval. Membership travels separately from posts. Each envelope goes between one saved guest and the organizer. A carrier can see both public IDs and the file size. Use private channels and fictional conversations.

The last guest can see an open group while others are still waiting. Send that decision back. The organizer sends the final agreement to anyone who needs it. A departure prevents replay here, subject to the state of this profile. Earlier backups, other devices and recipients may keep copies. The [new file format](docs/browser-protocol.md#membership-files) does not add a mailbox or a background service. Direct links remain available.

### What we verified

- [Hosted trial](https://github.com/kafka-esq/the-forum/actions/runs/52057241804) against [the build source](https://github.com/kafka-esq/the-forum/commit/585316016866ad8f398a1dbfdc1075396d3329eb). Seven jobs passed. The browser and Python [exchanged offline files](browser-tests/consent-files.py) in both organizer directions with WebRTC and WebSocket creation blocked. Guests exchanged a signed board topic and reply without adding each other as personal contacts while the organizer was away.
- [Storage checks](browser-tests/consent-storage.py) included two tabs processing concurrent decisions, a dismissal between preview and import, a failed database write and retry, same-name contacts and groups, wrong recipients, invitation limits and restoring an older profile. The browser now requires fresh roster review on that older profile even if a peer has a newer join signature.
- A [separate terminal run](browser-tests/consent-terminal.py) took 25 process launches and 10 file transfers including a redundant final agreement. No concurrent terminal was needed. This is a fallback for people who cannot meet live. The number of steps remains a usability concern.
- Browsers restarted without a host on hosted Windows Server 2025, macOS 15 Intel and Ubuntu Chromium, plus Ubuntu Firefox and WebKit. The Ubuntu trial also covered an interrupted upgrade from 2.17.0, offline restoration and the new membership workflows. The source suite passed 215 Node and 72 Python checks. The extracted kit passed 35 Node and 72 Python checks, the website 47 Node checks and the Linux executable 34 checks. These suites overlap.
- All three ZIPs matched on successive builds. The [browser and desktop shells](https://github.com/kafka-esq/the-forum/actions/runs/52056964923) also reproduced. The [protocol kit](packaging/protocol-kit.json) now lists 45 source paths. No licence grant, independent security assessment, physical-device trial, voluntary adoption finding or public service is included in this milestone.

### When would a file help?

Run `node bench/group-schedules.mjs` for the [scheduling model](bench/group-schedules.mjs). It assumes verified contacts, willing participants, reliable file delivery and two one-hour visits per person each day. A live meeting can finish all available steps in one visit. For files, each person checks the inbox once per visit. The example with matching hours finished immediately live and took 60 hours by file. With entirely separate schedules, a live meeting was impossible and files took 32 hours.

With 1,000 synthetic schedules varying by day, 386 groups finished live within 14 days and 1,000 finished by file. These figures measure scheduling assumptions. They do not predict actual completion, effort or adoption. Separately, the [signed consent simulation](bench/group-consent.py) repeated the 2.17 results for 3,000 profiles. It exercises the underlying records without simulating actual file transfers.

### Reproduce the private builds

From the source checkout with Node 24 and npm, run `npm ci --ignore-scripts`, `node build.mjs` and `python3 -B packaging/build-portable.py`. On Linux x64 with the official Node 26.15.1 distribution, use `NODE=/path/to/node-v26.15.1-linux-x64/bin/node sh packaging/build-linux.sh`. The checksums below are from the hosted runners. Generated packages were verified there and kept out of the public repository.

```text
11157ece60ed3980ee5878866bed2664d9b3866cf07b71708bd7b71475f41af2  Common-Room-Client.html
d54aa4aae39dd1222938148bcab710c4c5f454f47ab52fc8ec7a6d93e82d7bf2  docs/device-check.html
4277cbb5a00002334627bd19d17f88321b1e3dca5c9c75396606046577c7e4da  The-Forum-2.18.0-linux-x64.tar.xz
4da9b62b5708bbdca572f0bdbf93c50fdc7bf2915e114dd7b9c509a83a9c90d3  The-Forum-2.18.0-portable.zip
9b89d4055aa9944586be4343fb0348bb273a6a1c2db03d20ddd66e5d7f07725c  The-Forum-2.18.0-protocol-kit.zip
f096dfe64bd36b33040a4c3f6877462b825b4a952cb4d40b75e337a2f3f11be1  The-Forum-2.18.0-website.zip
```

## The Forum 2.17.0 · Private beta · 2026-12-26 Winnipeg

### Choose who gets to meet you

A [terminal user](interop/live.md#start-or-join-a-group) can organize a three-person chat or board with two saved contacts, accept an invitation from a browser, decline after seeing everyone or leave locally. The first decision lets the organizer share your name and public keys with the other guest. The second lets you join once you know who is there. The same person can approve the first step and decline the second.

In the terminal choose **Connect and sync shared groups** for a saved direct contact. Both clients must support the existing [group option](docs/browser-protocol.md#consent-records). The default terminal connection still carries just the pair’s chat and board. An active group can use its own link while the organizer is away. The optional private site can forward an active group’s posts. It cannot deliver membership decisions. Direct terminal sessions still use Chromium for WebRTC.

One terminal can reach one person at a time. Our [sequential trial](browser-tests/live-groups.py) took four approved connections after exchanging cards, two with each guest. An absent guest may still be waiting for the last signature. Reconnect to catch up. During recovery from a snapshot taken before joining, the terminal asks for local approval again and can request a fresh inventory after consent. Departure blocks replays on that profile. Earlier backups and other people’s copies survive. No other device is revoked.

### Evidence

- Tested both organizer directions using the packaged browser and independent Python implementation on local WebRTC with loopback candidates. The guest reopened between consent steps, declined a second same-name offer and reached the other guest without the organizer. Both terminal profiles transferred to a fresh browser with the expected contacts, decisions and histories. [Nine terminal launches](browser-tests/live-group-terminal.py) also exercised creation, early join refusal, approval, offline posting, cancellation, departure and restart.
- In the source checkout run `python3 -B bench/group-consent.py` to repeat the [consent simulation](bench/group-consent.py). Among 1,000 separate groups with 3,000 disposable profiles, 700 stayed together, 100 declined each of the two steps and 100 left after joining as scheduled. It dropped 7,112 records, repeated 16,555, and reopened committed profile data in memory 6,956 times. All repeated records were ignored. No group needed the reliable fallback window after 48 simulated turns. Each turn allowed one record in each direction. This measures consent transitions under a fixed schedule, without a real network, human users or persistent disk.
- The extracted portable distribution passed 215 Node and 67 Python checks. The separate protocol kit passed 35 Node and 67 Python checks. The website passed 47 checks, and the compiled Linux suite passed 34. Upgrades from 2.16.1 passed for the Linux executable and browser profile. The 2.17 terminal also handled membership with the 2.16.1 browser. The earlier terminal retained its pair and active-group workflows with the current browser. A clean rebuild reproduced the executable, archive and three ZIPs byte for byte. The standalone HTML remains unchanged.
- [Hosted checks](https://github.com/kafka-esq/the-forum/actions/runs/52053686976) cover [this build revision](https://github.com/kafka-esq/the-forum/commit/b687fde31943c96d12da902087aedb0cf826189d). Browser restart with the host unavailable ran on hosted Windows Server 2025, macOS 15 Intel and Ubuntu using Chromium, plus Firefox and WebKit on Ubuntu. The cross-client group trial ran on Ubuntu.
- The [protocol kit](packaging/protocol-kit.json) now lists 43 paths. Rights clearance, independent security and privacy review, physical devices, real-network trials, assistive technology and voluntary repeat use remain open. No project licence was granted. Use fictional messages. No public service was deployed.

### Private build checksums (SHA-256)

```text
e1fd2ea9d250ac4325237782658af559e0436855157d1b87a460a16b27f1ed5d  The-Forum-2.17.0-linux-x64.tar.xz
6912c1d2e96fbfbbf80c546d06b7f856a1283b160fc9ac9e99ffd731868a991a  The-Forum-2.17.0-portable.zip
455851b1947c60ec0a1b7b09d03b5bc655f85d63a4774ab533f974ac8cc9f7bc  The-Forum-2.17.0-protocol-kit.zip
28debdb3ea742bdf411f981a4698a9a3a65cbbeb2b6d9f9e004c57b749eb68ff  The-Forum-2.17.0-website.zip
f85a162ccdd7085e99d37484d688671da2dde5e52ceef2c73c3aa621424394ee  The-Forum-Device-Check-2.17.0.html
```

## The Forum 2.16.1 · Private beta · 2026-12-26 Winnipeg

### Meet someone using a different program

A new [Python terminal](interop/live.md) user and a browser user can now exchange signed contact cards, check each other’s codes and hold a conversation through a [trusted private site](docs/meet.md#optional-live-relay). Two terminal users can do the same without installing a browser. The site route needs both clients open and both people to approve each session. Forwarding stays off by default. A declined connection makes no forwarding request. The operator can observe addresses, timing and traffic volume and supplies the browser code. Use fictional messages.

A private link carries the pair’s chat and board. Two members can also choose to synchronize just one existing group while its organizer is away. Creating, joining and leaving groups still require the browser. The terminal requires a POSIX environment and separate dependencies. The standalone browser file and linked desktop lack site forwarding. Keep one active copy of a profile. A restored backup cannot revoke the earlier copy.

### What survived a restart

- [Hosted run](https://github.com/kafka-esq/the-forum/actions/runs/52052556476) on [the tested source](https://github.com/kafka-esq/the-forum/commit/d70027cf81198374289151a443ddfc2c5ec9928c). Two browser profiles lost the host, quit completely, reopened while it was still down and wrote independently. When the host returned, a fresh comparison and both approvals delivered the missing posts. Chromium ran on Windows Server 2025, macOS 15 Intel and Ubuntu. Firefox and WebKit ran on Ubuntu. An [earlier iteration](https://github.com/kafka-esq/the-forum/actions/runs/52050570213) also exercised the restart on hosted macOS 15 Arm.
- Local Linux Chromium recovered the cached app, selected rooms, signed history and an explicitly saved board draft with its reply target. The test also required an uncached request to fail offline. A simulated interrupted upgrade from 2.15 left the old installation usable. A successful upgrade preserved the profile and a separate empty browser restored the backup. Same-profile recovery needs the original site data to survive.
- A fresh browser and terminal met without WebRTC. A longer exchange synchronized 129 earlier posts over two pages, then independent offline changes without duplicates. Selecting one group kept a second group of the same name and private contacts separate. Two terminals exchanged chat and replies over loopback and a local HTTPS proxy. The default trust store rejected the temporary certificate before HTTP. Only the test process received the temporary trust root.
- The extracted portable distribution passed 215 JavaScript and 50 Python tests. The executable suite passed 34 checks. A clean rebuild reproduced all three ZIPs, the Linux executable and archive byte for byte. The standalone HTML is unchanged from 2.16.0.
- [Device worksheet](docs/device-check.html) checks covered keyboard traversal, enlarged text, narrow layout, consent, simulated export and discard offline. These are automated trials. Physical devices, real network transitions, assistive technology, independent groups and repeat use still need evidence. [External security and privacy review](docs/review.md) and [rights clearance](docs/rights.md) remain open. The protocol kit contains the 38 listed paths plus its instructions and checksums. No project licence was granted and no public service was deployed.

### Private build checksums (SHA-256)

```text
adb6a7a900b5b3fe287d88dcc0371d9c28271f87d4cd155024bcd58c572e5115  The-Forum-2.16.1-linux-x64.tar.xz
5f303efe011b110538707679a0fb469aa71503ea99b60bcd7ddf3a46d956cdc5  The-Forum-2.16.1-portable.zip
f27c9f356c718c9b9a4af02a82b89a37dca7fc8aaf2db9f9f9827a53b26f0566  The-Forum-2.16.1-protocol-kit.zip
2aed3cb09ab44d7a12e4874852ebca3523ba2e3c90d7689f5f8b4ab925d367bd  The-Forum-2.16.1-website.zip
a3edf908dcfa78d0cce7a8e86224ea2b724bf37cc38f88decce83ccdd2da5d94  The-Forum-Device-Check-2.16.1.html
```

## The Forum 2.16.0 · Private beta · 2026-12-26 Winnipeg

### When a direct connection fails

Two people can now choose **Connect together → Connect via this site** on a [private installation that offers forwarding](docs/meet.md#optional-live-relay). For a first introduction exchange signed contact cards and check them directly. For a return visit reopen the same profile, compare all five groups of the new code and both approve. Both browsers have to be open. A private connection carries the chat and board. From inside an existing group, two members can forward that group’s posts alone, even while the organizer is away. See [the screens and steps](docs/first-conversation.md#if-you-are-on-different-networks).

Forwarding is off by default. It never starts automatically, including when direct setup fails. The host can associate network addresses, timing and traffic volume. It passes encrypted packets and keeps unmatched requests in memory briefly. It provides no offline inbox. The operator also supplies the client code. The [new session design](docs/browser-protocol.md#optional-live-relay) has not undergone independent security or privacy review. Use fictional conversations only.

The standalone HTML, static website, Python terminal and linked desktop do not offer the relay. Direct links and file transfers retain their existing formats. Closing the browser ends a live link. Reopening restores local history if the profile and site data survive. Returning participants explicitly reconnect.

### Verification on one Linux x64 host

| Check | Result |
| --- | --- |
| [Two browsers](browser-tests/relay.py) | Saved both cards with WebRTC disabled. Cancellation, service refusal and a failed direct attempt triggered no automatic forwarding. One approval exchanged no posts. Live chat, replies, full exits, separate offline edits and a new comparison yielded all eight expected posts once. |
| [Group](browser-tests/group-relay.py) | Two guests reconnected with the organizer closed. Only the chosen board synchronized. Private histories and another board bearing the same title remained separate. Initial direct setup used the loopback candidate fixture. The relay used no WebRTC. The test shortened one failed setup wait. |
| [Backlog](browser-tests/relay-pages.py) | Submitted 260 posts through the offline composer. After reload, all 261 chat messages arrived once in order, followed by a live reverse reply and a separate board topic. |
| [Inventory](test/relay-inventory.test.mjs) | The original relay queue failed on 176 back-to-back full inventory frames. Limited synchronization to one page of at most 128 IDs outstanding per direction. Encrypted test links exchanged 25,000 IDs each in 196 pages each, with simulated acknowledgments. This exercise covered message IDs only. The direct transport still needs equivalent large-history testing. |
| [Load](bench/relay.mjs) | 1,000 simulated pairs in waves of ten with real signed records, encryption and local HTTP. All pairs converged, including 200 reconnects, with 3,200 signed posts, 1,200 sessions and no waiting slots at the end. Fixed hello clock, automated approvals and in-memory journals. No internet throughput claim. |
| Independent client | The extracted Python client exchanged live posts with the 2.14, 2.15 and 2.16 browser builds via direct WebRTC with loopback assistance. Repeated group and owner-file transfers, 37 Python tests, and three Python and JavaScript private mail round trips. |
| Regression and distribution | 215 tests each on Node 24 and 26, 46 browser scripts, 34 executable checks, 215 extracted portable tests, 35 protocol kit tests and 47 website kit tests. Linux and web profile upgrades from 2.15 passed. Clean staged rebuilds matched all three ZIPs, the Linux binary and its archive byte for byte. |
| Rights preparation | The extracted kit contained exactly the proposed 36 paths plus generated instructions and checksums. Checked bundled notices against the QR, TweetNaCl, jsQR and Node distribution inputs. The [proposed licence split](docs/rights.md) awaits authorization. No project licence was granted. |

Additional local checks used the extracted website kit and disposable profiles. A pinned test certificate and loopback HTTPS reverse proxy passed the two-browser trial. Enabling and then disabling forwarding at the same origin updated the cached choice offline while preserving both identities, contacts and saved messages. Terminating the helper during live use cleared connection indicators. Both browsers kept working locally. Restarting the service sent nothing until a new attempt and approvals. At 320 CSS pixels Tab and Enter reached the choice and both approvals, the dialog title received focus and browser accessibility data contained the privacy text.

For a real trial use the [device worksheet](docs/device-check.html) with consent. Separate physical networks, Android, iOS, Linux, macOS, Windows, assistive technology, new users, voluntary return visits, full cross-client compatibility and [independent review](docs/review.md) remain open. No public service was deployed.

### SHA-256

```text
682985eb6d76670ea1434469f7a77f42d63893e6a9b5c395de1f358121a8c541  The-Forum-2.16.0-linux-x64.tar.xz
0a48d9cc5c0ed6e4a1b95666c108934d35fb4d2ce922f343a2713110d753b053  The-Forum-2.16.0-portable.zip
2b625ee5ed7b9ee6038c656b2e2b6cfd01e152f44069f4fda2d2a55fff308983  The-Forum-2.16.0-protocol-kit.zip
a0c00d5cc0c59d478f95e9fe2e4213bbbea0d19639fc697ba59e96ca51a69d55  The-Forum-2.16.0-website.zip
518bd8d577b7fecde43784e81596d2ac927e1401c90f4de5b6838380c4767891  The-Forum-Client-2.16.0.html
bc53af2cb3f4a9a0b39afda47c32d76f308af49c9abcc4c1371bc750ca2aa218  The-Forum-Device-Check-2.16.0.html
```

## The Forum 2.15.0 · Private beta · 2026-12-26 Winnipeg

### One conversation across two programs

A person in the browser can invite someone running the [Python terminal client](interop/live.md), talk live and reply on a shared board. Close both apps, write separately and reconnect from the same conversation. The browser now labels connections that carry only chat and board. In an existing three-person group two members can select each other and sync only that group while the organizer is away. Membership decisions still happen in the browser.

Python verifies and signs invitations and posts, compares the session code, enforces both approvals and reconciles histories. Its blank Chromium page provides WebRTC. It loads no application code from the browser client. Both clients in the trials use the same browser engine. The terminal uses manual codes. It has no scan-free helper, desktop community or website-board membership.

Create a new encrypted profile or import a browser owner backup into a private working folder. Reopen the latest working file in a fresh browser to move back. Guard the key and all copies. Use only one active copy. Terminal scrollback and browser debugging can expose private data. No prior copy is revoked. The terminal rewrites its encrypted file for each change, so use small conversations.

### Verification on one Linux x64 host

| Check | Evidence |
| --- | --- |
| [Browser and Python](browser-tests/live-interop.py) | Packaged Python client against the 2.13, 2.14 and 2.15 web builds. Mismatched comparisons and single approvals left no contact. Verified both approval orders, live posts, separate offline changes, threaded replies, a move back into a fresh browser and group-only catch-up without creating a new contact. |
| [Terminal](browser-tests/live-terminal.py) | Created a private profile, paired via the interactive prompts, exchanged chat and a board reply, reopened twice offline. Simulated input on a POSIX pseudo-terminal. |
| [Storage](interop/test_live_store.py) | Reproduced and fixed stale-profile access during key entry and before contact attachment. Checked simultaneous opening, interrupted saves, rollback to the last successful file, contact changes and group scope. |
| Inventories | Two separately seeded profiles started with 310 different signed chat messages each. After one live connection, reopened the Python file and verified the browser’s exported backup. Each held the exact same 620 distinct post IDs. |
| Regression | 196 tests on each of Node 24 and 26, 37 offline Python tests and 43 browser scripts passed. JavaScript and Python exchanged private mail. Ran admission and deputy simulations. Interrupted and retried a 2.14 → 2.15 browser upgrade, then checked identity, draft, reply target and history. |
| Distribution | Passed 196 tests in the extracted portable build, 35 in the protocol kit, 43 in the website kit and 34 against the Linux executable. No skips. Linux migration from 2.14 preserved identity, trust, posts and pending mail. The extracted protocol kit also passed all 37 Python checks and the private import prompt test. Package manifests and documentation links resolved. A clean rebuild under the same tools matched byte for byte. |

The live tests used Chromium data channels with candidate addresses supplied by a loopback fixture. On this loopback-only host the unmodified terminal launcher started Chromium but obtained no native candidate for the invitation. The attempt added no contacts or posts. This does not verify native wireless routes, physical devices or a different WebRTC engine. The package metadata again reflects the documented Node.js 22.13 floor on 22.x. The release was tested on Node 24 and 26.

Use fictional messages. [Review and trial requirements](docs/review.md), [licensing approval](docs/rights.md), full interchangeability and voluntary adoption remain open. No live public service was deployed.

### SHA-256

```text
ca31f4b48dee4942cce6d7d00b7d7c587d8f287fef13eaf06e8cedbc05c914dd  The-Forum-2.15.0-linux-x64.tar.xz
63c081b0fb4efa14a3c8fe54c69438d9272b18df8d09fe2325cc80ff2ab14405  The-Forum-2.15.0-portable.zip
ca6cd82e061ea67851ed47a66c0923e9bbfff0d61b795e4315d5da28a7bbe9d8  The-Forum-2.15.0-protocol-kit.zip
b99ecf7afc2bfa676402c5b8c49adc1c1531ab6d81dfe7fb297b502d5ce647fe  The-Forum-2.15.0-website.zip
b9e29c492800ef6d741ad59980b3203830b2316875a0d37648a07e6dd8904334  The-Forum-Client-2.15.0.html
238036205719e81c9252c83f171010807b5064220f8b89dd2f22c6f47f8c5441  The-Forum-Device-Check-2.15.0.html
```

## The Forum 2.14.0 · Private beta · 2026-12-26 Winnipeg

### Return to a conversation without scanning

After quitting the browser, two people can open their saved conversation and both choose **Connect together → Connect without scanning** on a [private site offering the option](docs/meet.md). Compare five groups of characters directly and approve on both screens. The same choice works between two members of one active group while the organizer is away. Starting from that group keeps private conversations separate.

[The optional helper](docs/browser-protocol.md#optional-same-site-exchange) passes encrypted connection details for the selected pair. It can associate network addresses, timing, sizes and repeated starts. The other person learns network details before confirmation. The site supplies the app and must be trusted. Recorded connection details lack forward secrecy. No directory, background search or unattended approval. The helper cannot wake a closed browser or provide a missing network route.

Keep using the original site and browser profile. [QR, text and encrypted files](docs/first-conversation.md#come-back-later) remain available without the helper. Scan-free reconnection requires the same participating site and a working direct path. No membership or storage migration is required. Static installations and standalone HTML keep the manual choices.

### Verification on one Linux x64 host

| Check | Evidence |
| --- | --- |
| [Return after quitting](browser-tests/meet.py) | Closed two browser processes, reopened offline, made different board edits, quit and returned. Observed no meeting POST before explicit selection. Three encrypted rounds without cookies, separate histories until both approvals, one copy of each edit afterward. Guests also synced one board with the organizer offline. |
| Interruption | Fixed a pending request that could linger when the browser reported going offline. Cancellation and offline status now end the wait. A simulated 503 led to successful reconnection by QR images. |
| [Local service](test/meet-server.test.mjs) | Tried the extracted website kit behind a disposable local HTTPS proxy pinned for the trial, with HTTPS invitation links. Verified optional mode on and off at the same origin, including offline access to the saved contact, board and manual route. |
| [Load](bench/meet.mjs) | `node bench/meet.mjs 5000` matched 5,000 simulated pairs in waves of 20 with 30,000 successful POSTs, 250 cancellations followed by fresh starts, 250 capacity refusals and zero requests left waiting. Real loopback HTTP and encryption, synthetic descriptions and selections, fixed clock. |
| [Upgrades](browser-tests/profile-upgrade.py) | Interrupted and retried 2.13 → 2.14. Identity, chat, board, pending post and draft target survived. Exchanged single replies between the 2.14 website and Python kit, restored into 2.13 and returned. The Linux executable migrated from 2.13 with membership, trust, board history and queued private mail intact. |
| Regression | 196 tests passed on each of Node 24 and 26. All 41 Chromium scripts passed under the local test configuration. JavaScript and Python exchanged signed private mail. Ran admission and deputy simulations. |
| Distribution | Passed 196 tests in the extracted portable build, 43 in the website kit, 35 in the protocol kit and 34 against the Linux executable. No skips. Repeated builds with the same tools matched byte for byte. Verified package manifests and local documentation links. |

WebRTC tests used real Chromium data channels with loopback candidates supplied by the test harness. In a separate run without that fixture, the first invitation could not get a local candidate on this loopback-only machine. Native Wi-Fi and physical devices remain unverified.

Use fictional messages. [Physical trials and independent review](docs/review.md), [licensing approval](docs/rights.md), complete cross-client operation and voluntary adoption remain open. No live public service was deployed.

### SHA-256

```text
036c832c4103512ba387b8f545639a0b58c2fe9f96d947fc55772b67ff55f3ff  The-Forum-2.14.0-linux-x64.tar.xz
d6176b189416175c7c8016d1ae9563b0b8ad3ee1f03248742c7fab4ba141cccb  The-Forum-2.14.0-portable.zip
624509f585af59c32510b99c2da0fb2c5fc46e71ec2ecae524361030a4c2a423  The-Forum-2.14.0-protocol-kit.zip
45891a4c3819616429eb44bb328f2759684e936213e4e8150eba74982f4e2d43  The-Forum-2.14.0-website.zip
9fdb907a1c64d0f1d653ed645ce0ffa4e564f303bc2d53fa72ea4f3d94ae1b90  The-Forum-Client-2.14.0.html
c2864d65c00d7d1ea94674d7d5d44aa9df6affae25ece2cd38fb2f1e7b748300  The-Forum-Device-Check-2.14.0.html
```

## The Forum 2.13.0 · Private beta · 2026-12-26 Winnipeg

### Send an encrypted copy of one message

If someone missed a change of plan, open **Message options → Send one encrypted message** in a standalone chat or board. In a group choose the member who needs a copy. Check the message and name before sharing. The [illustrated steps](docs/first-conversation.md#send-one-message-offline) show who can read the post. A group message can still sync to all three members. Anyone with the file can see the sender and recipient IDs.

A single-message update opens the exact signed post, even on repeat delivery. A reply can arrive before its parent. The two rejoin when the original arrives. This uses the existing [encrypted file formats](docs/browser-protocol.md#file-exchange) and needs no database migration.

### Continue a group in another client

An independent [Python client](interop/pocket.md#continue-a-group) can now verify three-person browser groups, reply to an existing conversation, receive encrypted updates and carry the same identity and history back to a fresh browser. It preserves pending invitations and local departures. It cannot join, leave or connect live. Do that in the browser. Website boards and desktop memberships remain separate.

Keep the backup and recovery key private and separate. Use one active copy. Each edited owner backup uses the original key and a fresh nonce. Anyone holding the key and a backup can act as its owner. A previous copy cannot be revoked. Neither the backup nor the key goes to another member.

### Verification on one Linux x64 host

| Check | Evidence |
| --- | --- |
| [Group transfer](browser-tests/group-travel.py) | With the organizer offline, guests exchanged signed replies without a new private contact. Preserved two boards with identical names, one pending invitation, one departed group, one private contact and seven posts. Tested the extracted 2.13 website and Python kit, restoring into 2.12 and sending a reply back to 2.13. |
| [One-message updates](browser-tests/one-post.py) | Replay refocused the intended message. A delayed parent restored the thread. Closing a preview during preparation or leaving a group in another tab retired its controls. A third profile could not open a pair update. |
| [Large board](browser-tests/group-interop.py) | Imported a 2,000-event update with one duplicate into a three-post board. The resulting 2,002 posts exceeded the whole-file limit. Python verified the one selected earlier reply, original author and parent ID. |
| [Upgrades](browser-tests/profile-upgrade.py) | Tested interruption and retry from 2.10, 2.11 and 2.12. A saved 2.12 draft retained its reply target through both attempts and stayed out of the restored profile. The 2.12 Linux executable migrated to 2.13 with queued mail and group history. |
| Regression | 183 tests passed on each of Node 24 and 26. Passed 40 Chromium scripts, JavaScript and Python mail exchanges, admission and deputy simulations. The network fixtures used loopback assistance. No physical-device or participant trials. |
| Distribution | Passed 183 tests in the extracted portable application, 35 in the protocol kit, 36 in the website kit and 34 against the Linux executable. No skips. Repeated builds under the same toolchain matched byte for byte. Checked manifests and local documentation links. |

Use sample data. [Independent review and physical trials](docs/review.md), [rights clearance](docs/rights.md), full cross-client operation and voluntary use remain open. No live public service was deployed.

### SHA-256

```text
ebdb8b09ecf7924bcba03a96ca83511943ac512ec567029f1ca5ad97a6b5cdd1  The-Forum-2.13.0-linux-x64.tar.xz
99734bf9520ef0d617fb371bbee209272e723f9115e2703fbd18819dca63f9e4  The-Forum-2.13.0-portable.zip
c5266a5a568b796639a149ac4e96b3320795b23c8c7a2530d0733c68037ec8f4  The-Forum-2.13.0-protocol-kit.zip
4f25b0cb5b5431167eefc4ef17f1fac9ad44a6cee65377767ab0e393eace6782  The-Forum-2.13.0-website.zip
5194b3393e69ded0f303b8dc8d614d80a42049058866d8b42b75c711496e329f  The-Forum-Client-2.13.0.html
26133edeab241317f91fff42067323c877045680c90203a4121edeb50bf7aa18  The-Forum-Device-Check-2.13.0.html
```

## The Forum 2.12.0 · Private beta · 2026-12-26 Winnipeg

### Keep your place after closing the app

Reopen the same installation and choose your saved conversation. To keep a half-written message on this device, enable **Settings → Keep unfinished messages** and wait for **Draft saved here**. Drafts are off by default. The app seals them under the local profile key, checks the room and previous revision and clears a matching draft with the local post. Someone controlling this browser profile can still read them. Peer exchanges, signed exports and profile backups exclude them.

A closed browser ends the live connection. Both people still approve a new connection to exchange offline edits. The release does not add a central directory or a background service. If recovery saved your account but a subsequent read failed, the app now offers to reopen that profile.

### Read different communities together

Operators of **new public boards** can explicitly enable an [anonymous public feed](docs/board-protocol.md#public-following). Publication requires both board options. Never enable public access on private history without consent. Each public site gets a turn in [Website boards](docs/website-boards.md). The app saves verified posts locally and checks the sites only when you choose Preview or Refresh. A separate site can remain available while another fails. **Reply on board** opens the original site, verifies the selected parent and waits for you to post.

The [independent Python reader](docs/reader.md) also supports multiple public boards. The [protocol kit manifest](packaging/protocol-kit.json) identifies the subset that runs outside the application. It contains codecs, specifications, examples and tests. Membership and identity are still separate across standalone private profiles, desktop groups and hosted boards. Each site can see requests for its own public feed.

### Verification on one Linux x64 host

| Check | Result |
| --- | --- |
| [Cold start](browser-tests/cold-start.py) | Two persistent Chromium processes exited. With the web host stopped, both reopened from disk for three offline cycles. Contact identities, selections, histories and one opted-in nested draft survived. Fresh comparison and approval synchronized both directions. Sending removed the saved draft. The native network attempt could not produce an invitation here. The passing trial used loopback candidate assistance. |
| [Drafts](browser-tests/web-drafts.py) and [owner recovery](browser-tests/travel-storage.py) | Covered contact and room separation, rollback, stale-tab edits, opt-out, group departure, racing installs and delayed or failed reads after a successful write. |
| [Public reading](browser-tests/follow.py) and [publishing](browser-tests/board.py) | No reader credentials or private invitation data. Checked a replaced room, changed byline, offline removal, stale tabs, interrupted audience changes and reply links to folded comments. |
| [Independent programs](test/board.test.mjs) | JavaScript and Python agreed on 112 signed posts across three loopback sites. A separate [ordering fixture](test/follow.test.mjs) interleaved 40,000 synthetic topics. This measured local ordering only. |
| [Device worksheet](docs/device-check.html) | Browser checks covered keyboard use, 320 CSS pixels, 200% text, offline consent, local export, malformed data and all five instruction sets. No hardware or participant evidence was collected. |
| Distribution | 183 tests passed on each of Node 24 and 26, 183 in the extracted portable distribution, 34 against the Linux executable, 35 in the protocol kit and 36 in the website kit, with no skips. Ran 38 Chromium scripts plus browser and Linux upgrades. Checked manifests, documentation links and byte-identical repeat builds of both HTML files and all four packages using the same toolchain. |
| Upgrades | Interrupting the 2.11 web upgrade kept the old version available offline. Retrying retained the profile and pending work. Tested the extracted website kit and 2.11 standalone clients in both directions. The Linux migration retained group history, trust, saved posts and pending mail, and delivered the queued message once. |

Use sample data only. The [licensing proposal](docs/rights.md) awaits rights confirmation. The [independent review brief and field trial plan](docs/review.md) describe work still required before release to the public. No external reviewer, physical-device trial or live deployment has been arranged.

### SHA-256

```text
f7dc20456687a06f06ef9a9fc6ac6e029dd220ac76e71499efd9bf6af3cbad59  The-Forum-2.12.0-linux-x64.tar.xz
35e89a14a8031be97b659cc04d26f116f035b0fc0a19698453dfafd646b1834f  The-Forum-2.12.0-portable.zip
89ab8b26a36f28812c2d1eb1205c3b2470c7adea0db22d9442abaaf56ef73522  The-Forum-2.12.0-protocol-kit.zip
40e4d878833eb9cd17ff51923b3a7ff39b062695ef7d0de3fd5332ff4aedbccf  The-Forum-2.12.0-website.zip
645ee57b949861dffafccd9de08b14e3a71ed2e944aa4dd6a679068bb7333be9  The-Forum-Client-2.12.0.html
197676152bb17c153038df42fd287b7bd9bc9206e7ac0696df4330993b7930c0  The-Forum-Device-Check-2.12.0.html
```

## The Forum 2.11.0 · Private beta · 2026-12-27 UTC

### Keep your identity when changing browsers

In a standalone browser profile choose **Settings → Back up this profile**. Save the recovery key separately from the encrypted file and check the backup before moving. Close the original. On a fresh installation, choose **Restore a profile** before creating a new one. Verify the name, fingerprint and date. [See the steps](docs/first-conversation.md#move-your-browser-profile).

Treat the two pieces together like the original device. Anyone holding both can read saved conversations and sign as you. There is no remote reset, revocation or automatic synchronization between copies. Keep only one active. New messages and departures after the backup will be missing. Drafts, copy reports, appearance and live connections stay behind. The browser refuses files over 16 MiB, 500 contacts, 500 group records or 20,000 posts.

### Take a conversation to another client

The [owner format](docs/browser-protocol.md#owner-backup) preserves signed contacts and posts, group consent, pending invitations and local departures. The independent [Python client](interop/pocket.md#continue-your-own-browser-conversations) can read pair-only profiles, reply offline, write a new encrypted profile under the same recovery key and optionally produce one ordinary encrypted update for the contact. It refuses profiles with any group records. Never send a profile or key to the other person.

**Upgrade from 2.10.** Keep the same browser origin and storage. Complete the update online before checking your conversations offline. For a separate downloaded file, keep the old file and browser data until the new installation shows your original identity. The existing desktop backup, website board, peer messages and post formats are unchanged. Restoring a browser profile cannot join a desktop group.

### Checks on one Linux x64 host

| Check | Result |
| --- | --- |
| [Client switch](browser-tests/travel.py) | Chromium → Python → a separately cached Chromium profile at 320 CSS pixels. The signed contact card matched. An offline nested reply was accepted once, then the conversation continued after a reload. |
| [Storage](browser-tests/travel-storage.py) | Rejected damaged and inconsistent records. Cancellation and abort during journal writes left all three stores empty. A retry succeeded. Two tabs competing to restore different identities committed one complete profile. |
| [Group consent](browser-tests/group-sync.py) | Twelve moves during setup, use and departure preserved the applicable approvals and private organizer lists. Replayed invitations did not revive dismissed or departed groups. A retained thread accepted a new reply. |
| Browser history | One disposable pair wrote 3,000 signed posts through the browser store. Every third post was chat, with the others forming 200 board threads of ten posts each. After backup, restore into an empty store and reload, the owner, ordered IDs and parent links matched. |
| [Propagation](bench/propagation.mjs) | `node bench/propagation.mjs 3000 211 slow` simulated 3,000 peers, 6,375 disconnections and returns and a partition. All 89,970 expected deliveries arrived with no duplicate stores. The 95th percentile was 17.4 seconds in virtual time. |
| [Web upgrade](browser-tests/profile-upgrade.py) | An interrupted installation retained offline 2.10. Retry kept identity, pair history and copy reports. A new backup restored offline into an empty installation without old report flags. The 2.10 and 2.11 standalone files exchanged messages in both directions. |
| Packages | 168 tests passed on Node 24.24.0 and 26.15.1 and in the extracted portable kit. The Linux executable passed 34 and the website kit passed 21. Checked 34 Chromium scripts plus the web and desktop upgrades. All four downloads rebuilt byte for byte with the same toolchain. Checked manifests and documentation links. |

This is a sample-data build. Browser windows and simulated links cannot establish physical device reliability, usability, security or voluntary adoption. The next checks include file and key handling on real phones, keyboard and screen-reader use, independent review and recovery after loss of a device. No service was deployed.

### SHA-256

```text
f0c6fb397d57e1f7ec837f33879b4871ada2cf7651a6adfc45944afd673b1396  The-Forum-2.11.0-linux-x64.tar.xz
eab8f65da45b268d4826bc839e9369e455fb1b39d56ed0232238c8886d4c7c81  The-Forum-2.11.0-portable.zip
95d65aa95e12d3d6b5c76dd336d723c78381f190239f990bf818515005f7614c  The-Forum-2.11.0-website.zip
86d1b6dfbc7fe80d65199cefd8944475a0ee138d26b47afd4f16fcfbbc8d88f5  The-Forum-Client-2.11.0.html
```

## The Forum 2.10.0 · Private beta · 2026-12-27 UTC

### Catch up after a short interruption

Keep writing while a live browser connection says **Reconnecting…**. On return the app checks what is missing on the original, mutually approved link. A group-only link still carries just that group. Closing the link ends recovery. After a reload, a terminal failure or a long interruption, use **Connect together** or a private encrypted file. There is no background directory or signaling service.

**Saved here** means this browser has a post. **Another copy reported** means an approved peer announced the post ID or sent back the signed post in a file you imported. Reports may be missing, outdated or false. They cannot tell you who read a post or how many copies remain. See [privacy](docs/privacy.md#what-changed-in-210) and the [optional recovery exchange](docs/browser-protocol.md#resuming-a-live-connection).

### Build a threaded discussion

The [protocol](PROTOCOL.md#building-a-threaded-discussion) keeps each signed reply connected to its immediate parent. A late parent reunites a branch. In The Forum, choose **Reply** under a comment and select the quoted line to jump back to it. The [website kit](board/README.md) can use a community’s own name. Its [Python reader](docs/reader.md) can display the same branches with `--threads`. The three-arch icon belongs to The Forum. The protocol and other clients can be named independently.

The hosted board is one operator-readable discussion. A multi-community site still needs discovery, subscriptions, abuse handling and a ranking policy. Standalone browser peers, desktop groups and hosted boards share signed posts but have separate membership and transport rules.

**Upgrading from 2.9.** Keep your existing browser profile and origin. Complete the update online and verify your existing conversations offline. Keep the old standalone file until you have checked your data. Existing posts initially show **Saved here** until a peer reports them. Back up a stopped desktop peer before upgrading in place.

### Checks on one Linux x64 host

| Check | Result |
| --- | --- |
| Source and packages | 168 tests passed on Node 24.24.0 and 26.15.1 and in the extracted portable kit. The Linux executable passed 34 and the website kit passed 21. No tests skipped. |
| [Live recovery](browser-tests/resume.py) and [groups](browser-tests/group-return.py) | Two Chromium profiles kept the original approval through simulated connection changes. A missed announcement, unanswered request and group reply recovered without a second negotiation. Mismatched requests were ignored and a deliberate disconnect stayed closed. |
| [Storage](browser-tests/copies.py) | Aborted writes produced no premature confirmation. A 40-post transfer resumed without a second inventory. A tab that missed a group departure refused to serve the old group and kept its private link. |
| [Replies](test/threads.test.mjs) and [independent client](test/board.test.mjs) | All 720 replay orders of one six-post example agreed. A synthetic 40,000-post chain traversed without recursion. Python and JavaScript agreed on 109 signed posts across two HTTP pages. |
| [Propagation](bench/propagation.mjs) | `node bench/propagation.mjs 3000 210 slow` used real signed posts and virtual connections. In one run, 3,000 simulated peers experienced 6,402 disconnections and returns plus a network split. All 89,970 expected deliveries of 30 posts arrived, with zero duplicate stores. The 95th percentile was 16.4 seconds of simulated time. This is a routing exercise, separate from the browser tests. |
| [Installation](browser-tests/web-upgrade.py) and [desktop](browser-tests/upgrade.py) | An interrupted install kept 2.9 offline. On retry the new icons, existing pair and group data, subsequent sync and offline reopening were checked. Mixed standalone versions exchanged posts. Desktop profiles, saved posts, mail and a pending mailbox survived upgrade. |
| Distribution | 32 Chromium scripts plus web and Linux upgrades. Checked extracted manifests, documentation links and a clean repeat build of all four downloads with the same toolchain. |

Physical phone sleep, real Wi-Fi roaming, camera use, background behavior across operating systems and independent security review are outstanding. This build is for sample data on a trusted network. No service was deployed.

### SHA-256

```text
c50dc7eaa9d7d4b6b049a8f3d086ff5a8587449a2ca5ca1106452f15c8e5bfd6  The-Forum-2.10.0-linux-x64.tar.xz
5c9c266bfdfa4f6a73fd698ef62c57e226a49b1ce04aa3b8de7f6179724da60e  The-Forum-2.10.0-portable.zip
e507365d2b4c13519ac7e5f0e5f36d499913a8be7993e30634aae79d0a2a83c2  The-Forum-2.10.0-website.zip
c6d912773010954727d474e6bf1709f6727a170e41ccbcacb2b91e93ad267d80  The-Forum-Client-2.10.0.html
```

## The Forum 2.9.0 · Private beta · 2026-12-27 UTC

### Meet again in one group

Two members can [return to their shared board or chat](docs/first-conversation.md#come-back-without-the-organizer) without the organizer or a personal contact. On the same private Wi-Fi, open the group on both devices, choose **Connect together** and select each other. Scan the codes or paste them as text. Compare the group name and all five blocks before confirming on each device. The app stays in the group with your unfinished reply intact.

Only that group’s posts travel over the new connection. The third member can catch up later through either person. The count above the posts shows directly connected members in this tab. Select it to see the connections or disconnect. Another tab or separately approved private chat may still carry posts. The count cannot confirm that a message reached anyone. [Read the privacy limits](docs/privacy.md#what-changed-in-29).

The [wire format](docs/browser-protocol.md#connect-inside-a-group) checks both the approved membership and the selected group. No group ID or title appears in the shared code. Codes still reveal a public profile and connection details. Keep them private. The separate group channel cannot add a personal contact, accept a new membership or carry an unrelated conversation.

**Upgrading from 2.8.** Keep the same browser profile and site. Complete the app update online and check your board after reopening offline. Keep your original downloaded file until you can see your existing identity and messages. To use the new group connection, both people need 2.9. People on 2.8 can still exchange group files and use previously approved personal connections. Stop and [back up](docs/backup.md) desktop peers before upgrading in place.

### A tour of the working client

The [illustrated guide](docs/visual-guide.md) now follows an editorial team preparing an issue for print. Screenshots of the running client replace the opening concept illustration. The desktop, phone-sized, group, recovery and moderation examples use fictional accounts and sample material.

### Evidence from one Linux x64 host

| Check | Result |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, portable kit on Node 24.24.0 | 161 tests passed in each run. The Linux executable passed 34 and the website kit passed 15. None skipped. |
| [Return to one group](browser-tests/group-return.py) | Three Chromium profiles shared two boards with identical names. The wrong board refused a code. After the organizer went away, two guests used QR images to reconnect without saving a personal contact. A new reply arrived. Their other board and private messages stayed separate. A draft retained its reply target. The test also exercised text codes and disconnect. |
| [Direct descriptions](browser-tests/direct.py) and [group delivery](browser-tests/group-sync.py) | Checked the group and personal formats separately over WebRTC. With deterministic frame delivery and browser storage, two groups and a pair could run concurrently. After interruption 151 posts synchronized without a new contact. Leaving in a second tab stopped just the affected group. |
| [Web upgrade](browser-tests/web-upgrade.py) and mixed versions | Interrupted installs kept 2.8 working offline. An existing pair and an existing group upgraded to 2.9. With the organizer closed, the guests exchanged edits and reopened their board offline. In a mixed group a 2.8 topic received a live 2.9 reply and both versions exchanged encrypted group files. Both standalone versions initiated a two-way chat. |
| Packaging and wider checks | 30 Chromium scripts plus the web and [Linux](browser-tests/upgrade.py) upgrades. Verified extracted file manifests and local documentation links. A clean build with the same dependencies and toolchain reproduced all four downloads byte for byte. |

A parallel test run hit a local port conflict when one of six desktop peers started. The extracted portable kit completed all 161 checks. We also ran the source tests serially so two suites would not compete for the same loopback port.

### Remaining limits

Browser groups still have three fixed members. Starting one requires live introductions through the organizer. Returning requires both people to start a fresh exchange or pass a file. A personal connection still synchronizes the pair’s conversations and shared groups. The standalone browser profile remains separate from desktop communities and website boards.

These scripted checks used local browser profiles, loopback WebRTC and QR screen captures. Physical cameras, real networks, accessibility with assistive technology and voluntary use remain unverified. The [field trial](docs/adoption.md) should ask people which conversations will travel before they connect. Independent security and privacy review, licensing and full cross-client work remain open. Use sample data only.

### SHA-256

```text
217c00daa57efbc4650722b6170f6ea79c0c05d1f0e9ed4a96267f40f85d1213  The-Forum-2.9.0-linux-x64.tar.xz
55c1d6171cdb9bbaf19e4b17368f508c35bbd738137c986107aafaa31c8489be  The-Forum-2.9.0-portable.zip
8f97db493f7cc9e3dbbe3bf9fb9524d10557a0a7b62cf7a21393f3744bf15a30  The-Forum-2.9.0-website.zip
2e93d09fd329d36810ae57d269adb4c53fdbed0709456e4b8457f40a9daab071  The-Forum-Client-2.9.0.html
```

## The Forum 2.8.0 · Private beta · 2026-12-27

### Bring one more friend

Open **Conversation details → Start a group** in the browser. The app helps you meet one more person if you only have one contact. Choose a new chat or board for the three of you. [Follow the illustrated steps](docs/first-conversation.md#bring-one-more-person).

Both guests see the title. Leave their names out. Each chooses whether to share a nickname and public keys with the other. After introductions, each sees the complete list and chooses whether to join. Earlier personal chats, boards and drafts stay separate. The organizer can meet each guest at a different time. Keep reconnecting until everyone has the approvals.

Once the conversation opens, any two members can [exchange group updates](docs/browser-protocol.md#group-delivery-and-departure) through a separately approved connection or a file encrypted for one member. The other guest never becomes a personal contact automatically. A file includes all locally available posts in this group and exposes both public IDs. Pass it privately.

**Upgrade from 2.7.** All three need 2.8 for a group. Existing pairs can keep talking across versions. Retain your browser profile and origin. Keep an old downloaded file until you can see your contacts and history in the new copy. Finish installing an update online before trying an offline reload. Stop and [back up](docs/backup.md) a desktop peer before reopening the same data directory. Refresh linked screens.

### Evidence from one Linux x64 host

| Check | Result |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, extracted portable kit on Node 24.24.0 | 161 passed in each run, including [six checks of the group records](test/group-wire.test.mjs). The compiled Linux peer passed 34 checks and the website kit passed 15. None skipped. |
| [Browser board](browser-tests/groups.py) and [chat](browser-tests/group-chat.py) | In isolated Chromium profiles, a topic and reply crossed two real WebRTC links using loopback candidates. With the organizer closed, the guests exchanged encrypted files. In another run they connected directly for the first time, merged separate edits and exchanged a reply. Also checked duplicate names, decline, local departure from another tab, draft isolation and replay. |
| [One link at a time](browser-tests/group-sync.py) | Real browser storage and simulated frame delivery. Guests joined at different times. After the organizer closed, two members synchronized 151 posts. An unrelated contact and an older link received no group frames. A later personal name mismatch left the old group readable without sending it over that link. |
| [Independent Python participants](browser-tests/group-interop.py) | Two disposable guests verified a browser roster and signed their introductions and joins over a simulated transport. Four encrypted files carried a topic and two replies between Python and the browser. Repeated imports added no copies. This test fixture adds no group interface to the Python pair client. |
| Upgrades and wider checks | 29 Chromium scripts plus the [web](browser-tests/web-upgrade.py) and [Linux](browser-tests/upgrade.py) upgrades. An incomplete installation kept 2.7 usable offline. Both profiles upgraded and exchanged pending edits exactly once. Each standalone version initiated a conversation with the other. The Linux migration preserved the identity, board, trust, private mail and pending delivery. |
| Packaging | Rebuilt all four downloads byte for byte from clean staged sources with matching dependencies and toolchain. Verified archive and extracted file checksums, documentation links and the browser bundle in the website kit. |

### Limits and next questions

The pilot deliberately fixes the three members and format. It has no election or membership changes. Leaving removes local posts and prevents the same invitation from reopening here. It sends no notice and cannot withdraw signatures or revoke anyone’s access to existing copies. A change of audience needs a new group. Public keys can link a person across conversations. [Read the privacy limits](docs/privacy.md#what-changed-in-28).

A browser group is separate from desktop communities, linked screens and website boards. A guest may need several meetings to finish joining. Group setup still needs live links. The [voluntary trial](docs/adoption.md) should check whether people understand the two decisions and can return to finish a real plan without guidance. No participants or physical devices were tested in these checks. Independent security and privacy review, licensing, real network trials, assistive technology trials and broader interoperability remain open. Use sample data only.

### SHA-256

```text
17581fc4ae0edf5eef63d2633526724d5d035390989d8ebe94af7943a433c161  The-Forum-2.8.0-linux-x64.tar.xz
26e5ee7262e2b2ad92b320e7b7a4ad91bfef755658698388696b70e4d923ea94  The-Forum-2.8.0-portable.zip
727ba37a445fd9a263a3f0c6eac0f3c3718f67242b869c6872e1c8abc11b7438  The-Forum-2.8.0-website.zip
95307e01d70a82b3f5d2491c97375929d39e460ebd16697c3c4b99ec5e07c5d2  The-Forum-Client-2.8.0.html
```

## The Forum 2.7.0 · Private beta · 2026-12-26

### Returning to the same people

Both people open their saved chat or board and choose **Connect together**. One screen shows the first QR code. The other scans it and shows a reply. Use text instead if needed. Compare the five groups and approve on each device. Missing posts in both rooms can now arrive. See the [illustrated walkthrough](docs/first-conversation.md).

Both browsers select a saved contact. The [ordering of the two public IDs](docs/browser-protocol.md#returning-to-a-saved-contact) decides who goes first. It grants no authority. Both clients check the exact saved profile before acting on an incoming code and again when attaching. This flow cannot enroll a new contact. It introduces no discovery server or background search. Keep codes private. They include names and local connection details.

The browser remembers the last room for each contact. A tab without its own connection warns that another tab can still sync posts. A file with new posts in just one room opens that room. Posts survive a reload, but unfinished browser drafts can still be lost. Read the [privacy notes](docs/privacy.md).

**Upgrade from 2.6.** Preserve the browser profile, site and storage. Keep the old downloaded client until you can see your history. To connect with an older version, choose **More ways → Send an invitation**. Back up a stopped desktop peer before upgrading, keep the data directory and refresh linked screens. The charter, signed descriptions, post format, mail and backup formats are unchanged.

### Evidence from one Linux x64 host

| Check | Result |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, final portable kit on Node 24.24.0 | 155 checks passed each. The Linux executable passed 34 checks and the website kit passed 15. None skipped. |
| [Returning together](browser-tests/together.py) | Two fresh profiles made separate board edits offline. No exchange after just one approval. Both edits arrived once after the second approval. Canceled attempts, wrong keys with the right nickname, a stale reply, a competing link and crossed invitations were exercised. Four additional complete runs passed. |
| [Returning in a new tab](browser-tests/last-room.py) | Reopened the correct board with two same-named contacts. A post in the original tab reached its recipient through another tab. Missing, blocked and malformed local navigation hints were exercised. |
| [QR rendering](browser-tests/qr-grid.py) | Initial screen captures failed to decode in 5 of 12 width and pixel ratio combinations. With whole-pixel scaling the photo decoder read all 12. The tests use screenshots and a simulated camera stream. |
| [Web upgrade](browser-tests/web-upgrade.py) | Twice withheld a required icon during a 2.6 to 2.7 update. The old app remained usable offline. Both profiles then upgraded, reopened offline and exchanged their pending edits once. Run the script with the extracted 2.6 and 2.7 website `web/` directories in that order. |
| Compatibility and packaging | 25 Chromium scripts plus web and Linux upgrade trials. The 2.6 and 2.7 standalone files each initiated a two-way chat with the other version. Browser and Python exchanged offline files. Node and Python exchanged six signed mail envelopes and receipts. Extracted Linux builds preserved identity, board history, pending mail, trust and saved posts through upgrade. |
| Rebuild | A clean checkout with the same toolchain and dependencies reproduced all four downloads byte for byte. Checked archive digests, extracted file manifests and documentation links. |

### What remains uncertain

The live tests used real WebRTC data channels with a loopback address supplied by the test harness. Without it, this host’s Chromium returned zero local candidates during the gathering window and could not produce an offer. With the unmodified browser, two profiles used the contact card fallback and exchanged encrypted updates in both directions offline. Both reopened the board with two posts. Test native networking with `NATIVE_LAN=1 CHROMIUM=/path/to/chromium python3 -B browser-tests/together.py` on a supported network.

Real phones, cameras, install behaviour, accessibility and independently operated groups still need trials. [Voluntary return](docs/adoption.md) remains unmeasured. A browser pair still has no simple way to invite a third friend into a group. Independent security and privacy reviews and project licensing remain open. Use sample messages. No public deployment or outside recruitment.

### SHA-256 of release downloads

```text
3ed55511b4e4efec4c32f7ed9c697fddbb33362b5f3b612e010cab68d44e58ae  The-Forum-2.7.0-linux-x64.tar.xz
bb601c3ccd4d648fd34c815f16900b269bc17d70f0633a0853fb4b75b62b0c7d  The-Forum-2.7.0-portable.zip
ab8313bccbc6327e2b2fe4dae3b67481d04932afa0e3f9be517c328409e9e894  The-Forum-2.7.0-website.zip
9037841d38d529b0691ebc61f29b7a37c31ff0f221972be560ca0512ecab0c01  The-Forum-Client-2.7.0.html
```

## The Forum 2.6.0 · Private beta · 2026-12-26

[Make a plan with a friend](docs/first-conversation.md) · [Ask one person for a post](docs/find-post.md) · [Adoption trial plan](docs/adoption.md) · [Remaining work](docs/beta-checklist.md)

The first invitation shows the name the sender chose. You can decline before creating a browser profile. To reconnect, send a fresh invitation, open the reply and compare codes again. Returning to the same contact from a board keeps that board open on each side. Messages written apart can sync once both people approve. Keep the same site and browser profile.

Desktop group members and approved linked screens can select **Saved posts → Missing posts → Ask one person privately**. Pick one person and review the exact message before sending. This sends an ordinary private question about one post. Other clients can read it, including 2.5. The recipient can look in their own visible history without sending a reply or disclosing whether a copy exists. A private request can wait offline. Repeated confirmations cannot queue the same pending request twice through this control.

The person with a copy still has to choose to pass it back. Use **Message options → Keep a signed copy**. Download it or use the device’s sharing menu where supported. A signed file is readable. Check the recipient. Private mail can retain the question after delivery. **Restore and share with group** puts the original back into group history.

**Upgrade from 2.5.** Back up the stopped peer, reuse its data directory and refresh linked and installed screens. No change to the charter, peer frames, keys, stored posts, mailboxes or backup formats. The [local API](PROTOCOL.md) adds a confirmed private request. Use sample data.

### Verification on one Linux x64 host

| Exercise | Observed |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, extracted portable kit on Node 24.24.0 | 155 checks passed per run. The Linux executable passed 34 checks and the extracted website kit passed 15. None skipped. |
| 22 Chromium scripts, with an extra 2.5 holder run | Passed using independent browser profiles, phone-sized views and local test peers. Native file sharing was simulated. The Node and Python mail clients also exchanged six signed envelopes and receipts. |
| [First visit and return](browser-tests/return.py) | Decline and broken link left no identity. Both users approved, chatted, posted a topic, reloaded offline, made separate changes and returned to the same board with one copy of each change. Repeated on the extracted site. |
| Two standalone downloads | Tested 2.5 inviting 2.6 and 2.6 inviting 2.5. Each browser reopened with the two messages and one contact. The browser trials used real WebRTC data channels with loopback address fixtures. A separate offline contact card check covered a 32-character name, large text and a 320-pixel viewport. |
| [Asking a member](browser-tests/ask-member.py) | Cancel, mute during review, paused delivery, a hidden original, separate unsent drafts and a full-length post. A 2.5 holder could return the same signed file. The handoff between devices used a test file. |
| [24 mixed peers](bench/PrivateRequests.md) | A request reached a non-neighbour directly. A second reached the holder through a restarted mailbox while the reader was away. Only two client views contained the text. Both restored posts survived restart without duplicates. |
| Extracted executables | Checked linked access and revocation, backup recovery, personal controls, file review, post and reply recovery, private requests including a 2.5 holder and [upgrade from 2.5](browser-tests/upgrade.py). |
| Rebuild | A clean checkout with the same dependencies reproduced all four downloads byte for byte. Verified archive checksums and local documentation links in each kit. |

### What still makes a return difficult

Both people must exchange a fresh invitation to reconnect their browsers live. The pair cannot add a third person to form a desktop group. A private request needs someone the reader thinks might help and an independent way to return a file. These are candidates for [unaided trials](docs/adoption.md). No outside participants were recruited. A scripted second visit supplies no evidence of voluntary adoption.

The [direct volunteer experiment](research/volunteer-contact.md) ran 3,000 simulated peers. With compatible reachable volunteers it recovered 1,487 of 1,500 records. Blocking every direct path for a quarter of readers reduced that to 1,115. The model assumes known assignments and direct exchanges. It measures a proposed strategy separately from the private message feature. No volunteer discovery or routing changes shipped.

Physical devices, human accessibility trials and independent security and privacy review remain open. No public deployment.

### SHA-256 of release downloads

```text
2c4f57f8a85ca0e60a8458a3b2eea32bf9959c226a5e586f73a622b8023947bf  The-Forum-2.6.0-linux-x64.tar.xz
54ca13d04b6a5225d1e7d9a5edc0bcd82836f8d862e2462bd9527b1c7cf3a52d  The-Forum-2.6.0-portable.zip
9a85ac08406c94fe2343edd338167d4ec92f3cb6e2a194c07b7baf18532743ae  The-Forum-2.6.0-website.zip
f336363ed0dc47d9d40bc1f6d185a0ef2365f921cc8db32ae11407aa4e6a19bf  The-Forum-Client-2.6.0.html
```

## The Forum 2.5.0 · Private beta · 2026-12-26

[Find a missing post](docs/find-post.md) · [Volunteer lookup trial](research/volunteer-routes.md) · [Remaining work](docs/beta-checklist.md)

If a post or reply expires on this computer, open **Saved posts → Missing posts** on the desktop or an approved linked screen. Search by author, space or post ID. Ask connected peers for the thread, or choose a signed copy from someone who kept it. The original author can be offline.

- A group request can reveal which posts you want to other peers. A signed file contains readable text. To check a file privately, use **Settings → Check a signed post**. Choosing **Restore and share with group** instead returns the original to group history. Other members can receive it when you reconnect.
- A file can fill a gap only if this profile previously received the exact group post. A reply keeps its original author, time and place in the discussion. Normal expiry still applies. Desktop groups, pair conversations, private mail and hosted website discussions have separate histories.
- **Upgrade from 2.4.** Stop the peer, back up your data, start 2.5 with the same data root and refresh linked screens. Group messages, peer lookup, storage and backup formats are unchanged. The [local client interface](PROTOCOL.md) adds optional recovery controls. The portable kit now includes the research notes and experiments.

### Verification on one Linux x64 host

| Exercise | Observed |
| --- | --- |
| Node 24.24.0 and 26.15.1 on source, Node 24.24.0 on extracted portable kit | 152 checks passed on each run with zero skipped. The extracted Linux executable passed 33 checks and the website kit passed 15. |
| 20 Chromium scripts, plus Python mail exchange | Desktop, linked, standalone, board and offline checks passed. Python and Node exchanged six envelopes and six receipts. Phone sizes and camera input used emulation or fixtures. |
| [Group recovery](browser-tests/find-post.py) | Three local peers. A missing topic and one reply returned from separate files. A request reached another holder while the author was away. All three originals survived restart once each. Cancelled, altered and unrelated files made no changes. |
| [Linked recovery](browser-tests/linked-find.py) | A linked browser restored a post with the author offline. Revocation closed a second review before submission. Both drafts stayed unsent. |
| [Runtime](test/runtime.test.mjs) and [record](test/record.test.mjs) | Rejected a valid signed post the profile had never received. Checked hidden and muted content, concurrent requests, expiry and authorization during review. |
| Extracted Linux executable | Repeated linked access, backup recovery, personal controls, advanced controls, file inspection and both missing-post flows. The [2.4 upgrade](browser-tests/upgrade.py) preserved identity, trust, posts, saves, inbox and pending delivery. |
| Packaging | Verified internal checksums and local documentation links. All four downloads matched byte for byte after a fresh checkout on the same host with the same dependencies. |

### What the trial established

With 3,000 simulated peers, a common volunteer roster found 1,461 of 1,500 requested records. With half the relays still using the existing author hint, just 652 were found. The author hint alone found 32. The trial assumes voluntary placements and compares different numbers of possible routes. The new lookup strategy remains experimental. No live volunteer directory or automatic enrolment was added.

**Use sample data.** There is no guarantee a copy will survive or that a willing holder can be reached. The standalone browser can inspect a signed file. Restoring one requires a running desktop group peer. Private appeals, independent device support, trials on physical devices and independent security and privacy review remain open. The charter is unchanged. No public deployment.

### SHA-256 of release downloads

```text
0a8c9cfabeac60bdec3da301be4ba79e7142d2c0ea598c53e9afffcd47948f84  The-Forum-2.5.0-linux-x64.tar.xz
bb847b4d50dcf891b5f5af6a132cf04142e222d5605ed6352bcc8fa2584ad31c  The-Forum-2.5.0-portable.zip
447e4901502f801a39156e180eb543e539d271651f56d8d332aa81feddb3d80a  The-Forum-2.5.0-website.zip
8693d47dc5286fd73ac48cc0e38ed4456825cb6642cc679951cbcc8c5acb7bad  The-Forum-Client-2.5.0.html
```

## The Forum 2.4.0 · Private beta · 2026-12-26

[Personal controls with a screenshot](docs/personal-controls.md) · [60-peer trial](bench/Review-24.md) · [Remaining work](docs/beta-checklist.md)

From a group post, choose **Message options → Mute** to hide one author in that space. In a private conversation, **Conversation details → Pause incoming mail** keeps the existing history and stops accepting new messages from that person. Pending mail may arrive when you resume. Undo either choice in **Settings → Muted and paused** on the desktop or an approved linked screen.

- If a reply loses its original post while you type, your draft stays attached. Restore the original or explicitly cancel the reply before sending the text as a new post. This also applies to a mute on another linked screen.
- **Keep a signed copy** saves one desktop group post as a readable file. Check it in Settings or in the standalone browser client before creating an account. The signature identifies the signing key. It cannot establish the human author, the context, delivery or the time. Anyone with the file can read it. No case is filed.
- **Upgrade from 2.3.** Stop the peer, back up the data and reuse the same data root. Refresh the linked screens. Existing network, storage and backup formats are unchanged. The separate signed post file is optional. Other clients can [implement the reader](docs/personal-controls.md#for-other-clients).

### Verification on one Linux x64 host

| Exercise | Observed |
| --- | --- |
| Node 24.24.0 and 26.15.1 on source, Node 24.24.0 on the extracted portable kit | 149 checks passed in each run, zero skipped. |
| Linux executable test run and extracted website kit | 32 and 14 checks passed respectively. All package checksums verified. |
| 18 Chromium scripts | Passed with desktop, linked and standalone clients, including offline use, backup and recovery, narrow screens, board discussions and Python exchange. Device sizes and camera input used emulation or fixtures. |
| [Personal](browser-tests/protection.py), [advanced](browser-tests/advanced-protection.py) and [linked](browser-tests/linked.py) checks | Repeated with the extracted executable. Mutes cleared cached previews and protected unfinished replies. Mail from another sender still arrived, and a paused delivery arrived once after resuming. |
| [Signed post file](browser-tests/record.py) | Checked independently in Python and offline before signup. The browser rejected altered or ambiguous files. File review made no network requests or browser storage changes in the exercise. |
| [Upgrade](browser-tests/upgrade.py) and [recovery](browser-tests/recovery.py) | The 2.3 to 2.4 executable upgrade preserved identity, posts, relationships, saved items, inbox history and delayed delivery. A restored account stayed offline until opened. |
| [60 running peers](bench/Review-24.md) | 31 personal mutes hid a member’s post in 31 feeds. All 60 kept the post and voting rights. The member won a separate leadership vote. After 15 peers returned, all 1,593 expected remote post copies arrived without duplicates. |

**Use sample data.** A mute can hide a post while your peer still stores or relays it. A pause can be inferred from a missing receipt. Personal preferences grant no group power. Private reports, appeals, independent device support, trials on physical devices and independent security and privacy review remain open. No public deployment.

### SHA-256 of release downloads

```text
e653a8d2da6955abff36959478116337c9c1e289ab7c2abd944f45c05306d5ba  The-Forum-2.4.0-linux-x64.tar.xz
9c09e19bae77bb25149191e03ba60111700e9618c1bae399e5c13e848332d1ba  The-Forum-2.4.0-portable.zip
638c9a4e4ad4c81b19d4ab98d3093b3b753d3991da75b734ffd34b0e7f9f9525  The-Forum-2.4.0-website.zip
118653267ffd8900100b535df44a920daf0c88bc5b70f3f6e567eaada2a8f7ac  The-Forum-Client-2.4.0.html
```

## The Forum 2.3.0 · Private beta · 2026-12-26

[Move an account with pictures](docs/backup.md) · [Exercise the clients](BETA.md) · [What still needs work](docs/beta-checklist.md)

The desktop app now lets you save a group profile, check the downloaded file while the original still works, and move it to a fresh computer. Choose **Settings → Back up or move → Quit for backup**, then launch normally. This opens local setup while the peer is stopped. A linked browser cannot export the profile. Keep the setup link private.

The replacement shows the name, member count and public identity key before installation. It accepts only the reviewed file, requires confirmation, and refuses to replace an existing device folder. The desktop launcher stays offline until you open the group. Leave the original stopped. Running two copies of one identity can create conflicting decisions and duplicate deliveries.

- **Interrupted writes.** A missing final line break no longer joins two valid posts or governance records together on the next append. Backup verification rejects partial JSON, bad receipt times, incompatible memory and unreadable mail queues. It leaves the original logs and pending deliveries alone.
- **Interrupted restore.** Setup checks the disk state if a successful installation loses its reply. An error cleaning up an empty staging directory no longer reports a failed move. After a forced shutdown, protect any leftover temporary files.
- **Upgrade from 2.2.** Stop the older peer first, back up its data and reuse its data root. The wire and encrypted backup formats are unchanged. Browser drafts, independent pair profiles and website boards have separate stores.

### Verification on one Linux x64 host

| Exercise | Observed |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, portable kit on Node 24.24.0 | 144 checks passed in each run with zero skipped. |
| Extracted Linux build and website kit | 31 checks in the executable test run and 11 in the website kit. All packaged checksums verified. |
| 15 Chromium scripts | Browser pairs, contact codes, offline use, private drafts, Python exchange, device linking, boards, updates and recovery passed. Device widths and camera input used emulation or fixtures. |
| [Recovery exercise](browser-tests/recovery.py) | Verified with the extracted executable. Mismatched passphrases, a wrong passphrase, cancellation and a dropped success reply left the expected profile intact. The restored account stayed offline through a relaunch and delivered pending mail once after opening. |
| [Upgrade exercise](browser-tests/upgrade.py) | The extracted 2.2 and 2.3 executables preserved identity, board posts, trust, saves, inbox history and delayed delivery. A separate two-member CLI backup made a round trip from 2.2 through 2.3 to 2.2 with the four original identity and membership files unchanged. |
| [60 live peers](bench/live.mjs) | With 15 disconnected and a mailbox restarted, all 1,593 expected remote copies of 27 posts arrived after reconnection, with no duplicates. Both private messages had receipts. All 60 peers agreed on the leadership decision. |
| [Lookup simulation](bench/recall.mjs) | With 3,000 peers, seed 121 and 500 trials per condition, a healthy network found the online author’s only copy 500 times. With the author away and 20% offline, lookup succeeded in 3 of 500 trials with one surviving online copy, 126 with 30 copies, and 468 with 300 copies. |
| [Admission](bench/admission.mjs) | All 10,000 unlisted identities were rejected both directly and through a member. A single admitted automated member could still post 100 messages. |

[What deserves to survive?](research/collective-memory.md) separates ordinary fading from the loss of a record the group promised to keep. A follow-up in a disposable test environment compared the present lookup with perfect knowledge of the last surviving copy. A [volunteer incentive trial](research/incentives.md) then tested selective refusal by a coordinated minority. Neither experiment changed live retention, routing or consent rules.

**Use sample data.** A passphrase protects the backup file. It cannot revoke a lost key or prove that a snapshot contains every message. Physical device trials, usability and accessibility testing, reliable retrieval for records a group depends on, independent security and privacy review, licensing and other [release gates](docs/beta-checklist.md) remain open.

### SHA-256 of release downloads

```text
d110927fa8e0851bd0122886fe8407ef7daeff3ded1d7e6af087a0ef9913037e  The-Forum-2.3.0-linux-x64.tar.xz
50b35340c63256b3da01dae76df752cc5d98238e40d713b2fd19534af3a4b5db  The-Forum-2.3.0-portable.zip
5dcbdc2a45d31d07966fd6db415bec831d8ac0941f44b948e3119a89e1388659  The-Forum-2.3.0-website.zip
443d887f99b52435646dc4476ee4bd68db859a7b4396c7b07c59af8fe55f43bd  The-Forum-Client-2.3.0.html
```

## The Forum 2.2.0 · Private beta · 2026-12-26

[Take the illustrated tour](docs/visual-guide.md) · [Read the stress-test results](bench/Review-22.md) · [Check remaining work](docs/beta-checklist.md)

Upgrade group members together. Stop the peer and [back up its data](docs/backup.md) first. Keep the same profile, browser origin and desktop data directory. A different standalone file can have separate browser storage.

- **A second screen.** [Link a browser](docs/linked-devices.md) through a one-time QR code, a six-digit comparison and the original computer’s approval. Both screens share the account, rooms, private mail and vote. The peer must stay reachable. Setup still requires private HTTPS. An optional local limit counts sessions, including the original peer. The group does not enforce a physical device cap.
- **Interoperability.** A separate [Python client](interop/pocket.md) exchanges encrypted one-to-one browser updates. Full compatibility between independently running group clients and website boards remains open.
- **Drafts and delivery.** An interruption pauses a private conversation. Sending a shared draft clears matching copies in other tabs. Returning senders can collect delayed receipts. Changes to a mailbox’s policy trigger a storage recheck. An unavailable optional linking address no longer prevents local startup.
- **Boards.** A website reply keeps its text on refresh. A change from invitation-only to public requires confirmation before publishing an existing draft. Operators still have access to submitted text and can expose existing history. The website journal allows one writer per directory.
- **Decisions.** Muted replies no longer lift topics in the personal feed. Reaffirming current leadership preserves an approved notice’s protection. Older clients can interpret this last case differently. New desktop rosters check names for additional ambiguities.

### Checks on Linux x64

| Exercise | Observed |
| --- | --- |
| Source on Node 24.24.0 and 26.15.1, extracted portable kit on 24.24.0 | 133 passed in each run, zero skipped. |
| Linux executable and extracted website kit | 22 and 11 checks passed respectively. All archive checksums verified. |
| 14 Chromium scripts | Profiles, signed invitations, browser pairing, offline files, Python exchange, device linking, drafts, private and shared conversations, website embeds, updates and the simulation passed. Phone and camera input used emulation or fixtures. |
| Upgrade from the extracted 2.1.0 executable | Identity, posts, saves, trust, private mail, delayed delivery and cleanup survived. The group created a new charter. |
| Admission | 10,000 unlisted authors were rejected directly and through a member. An admitted automated key posted all 100 messages. Admission alone cannot establish human authorship. |
| Delivery and recovery | All 1,593 expected remote copies arrived on 60 local peers. In a separate 3,000-peer simulation only 3 of 500 searches succeeded when the author was offline and one unrelated online copy remained. Volunteer preservation is a research model only. |

**Use sample conversations.** Real phone and cross-platform trials, independent review, account recovery, community admission and stronger recovery for rare posts are still open. No public service has been deployed.

### SHA-256 of release downloads

```text
a6849f2178b4ce9d564678e019b863cb64864525d55938724bef8b6bbb3005d6  The-Forum-2.2.0-linux-x64.tar.xz
1716ee86cea110b60b15a7958e82a34e87c9eb8f6ac038c7ebd24c62395fbce1  The-Forum-2.2.0-portable.zip
24e5b248ee4b80934db1eaf2239c6c49ee198c550ec76ff19e776ece9921556f  The-Forum-2.2.0-website.zip
c82724ab05ff2f97b8a9eb687400d799867c4288695e48846b8a51c45284e210  The-Forum-Client-2.2.0.html
```

## The Forum 2.1.0 · Private beta · 2026-12-26

Common Room is now **The Forum** in the client. Keep the original application origin, browser profile and desktop data directory. The desktop executable, launch scripts, internal filenames, protocol identifiers and database keys keep their old names. Back up a stopped desktop peer before upgrading. A new standalone HTML file can have separate browser storage.

- [Check the audience](docs/privacy.md) before writing. The main conversation view and website composer explain who can read the text. Mailbox relays still see delivery metadata. Group posts and hosted boards have no end-to-end group encryption.
- Separate same-name browser contacts by a short visible label. Confirm the full code with the person. A stale tab refuses a journal write if the profile or relevant contact has changed.
- The [component map](docs/components.md) connects 26 parts of the implementation to reference projects, local checks and limitations. [Independent mail checks](interop/README.md) exercise six signed envelopes and six receipts using JavaScript and Python.

### Checks

| Exercise | Observed on Linux x64 |
| --- | --- |
| Extracted portable build on Node 24.24.0 and source on Node 26.15.1 | 111 tests passed on each. |
| Packaged executable and website kit | 19 integration tests passed on the Linux executable and eight Node tests passed on the extracted website kit. |
| Upgrade from 2.0.0 using both extracted executables | Identity, saved board post, trust and private history survived. Queued mail reached its recipient and the relay cleared the copy. |
| 11 Chromium scripts | Passed for browser profiles, chat, board, file exchange, contact names, setup, UI, offline use and updates. Camera and mobile layouts used fixtures. |
| 60 local peers from the portable build | After 15 peers disconnected and rejoined, 1,593 of 1,593 expected remote copies arrived with zero duplicate stores. Both direct and relayed private messages received receipts. |

These checks use disposable identities and a single Linux host. Physical phone, macOS and Windows trials and independent security review remain open. Use sample messages.

### SHA-256 of release downloads

```text
f9c95c559741a6fef2950e330d5ec83e9cd6ff456e4442717bc5844b9e97cec9  The-Forum-2.1.0-linux-x64.tar.xz
2eec39ff790155945748d65f70406ce2de7375cbfb103314998a6d63660468da  The-Forum-2.1.0-portable.zip
ba08b034038eb2ae9cc1aead6fa041c9ae0a415b0f89d2f9aa487967a174d6c1  The-Forum-2.1.0-website.zip
e5ec795bfa86e6f03b9a776dd6a2bcd31c9cf9803c56c66f97f6bbb23109038b  The-Forum-Client-2.1.0.html
```

## 2.0.0 · Private beta · 2026-12-26

Start with [one friend](BETA.md). The browser app offers a practice conversation, signed pairing over local Wi-Fi, separate chat and board views, encrypted offline transfers, theme and type options, and a readable export of your own posts. The desktop app opens in the conversation view with the previous controls under Advanced view. Its groups still work when a founder goes offline.

Use **Show QR code** and **Scan QR code** in Common Room for invitations, replies and cards. You can also choose an image, copy text, use a file, share through the operating system where supported or create a mail draft. Long invitations use a manual attachment. Keep names and network details private. Always compare the code with the intended people.

The [website kit](board/README.md) has an installable browser app and an optional, separately hosted forum. A [Python reader](docs/reader.md) independently verifies the website posts. Browser pairs, desktop groups and website boards share signed post conventions and keep separate membership and identities. The website operator can read that discussion.

### Downloads and reproduction

The standalone client is the repository's `Common-Room-Client.html` with the release number added to the filename. Serve only the website kit's `web/` directory on a dedicated HTTPS origin for installation. The Linux x64 executable includes its runtime. The portable desktop kit requires Node.js 24+ or 22.13+ in the 22.x line. See [build steps](README.md#develop-and-test) and [licences and development history](docs/precedents.md). This release record lives outside the archives.

```text
52d02c703c504d8b9c0acb84bb19db053894e75e13a865431c3adbbeeeda774c  Common-Room-2.0.0-linux-x64.tar.xz
61f6d5a867eadea32dab106efe5647a2cfc48342360e8d3844b28810d82ff13b  Common-Room-2.0.0-portable.zip
263217a1fda0e67cdd246eabdc07e11ebd9ae88067c9bc0bb68f4a77b90cda6a  Common-Room-2.0.0-website.zip
7bd0961e41dea2bceb930f7c64ed2c816e3aa43626a858c20a2cfeab25c6a720  Common-Room-Client-2.0.0.html
```

### Checks on the release

| Test | Result |
| --- | --- |
| Linux source on Node.js 26.15.1 and clean portable extraction on 24.24.0 | 109 of 109 tests passed on each, including dropped confirmations on a live connection. |
| Extracted Linux x64 application | 19 integration checks passed plus restart, migration from 1.0, invitation, group, offline and private cache trials. |
| Browser tests on Linux Chromium | Ten scripts passed, including signed QR exchange, camera simulation, mail draft inspection, 310-post backlog, startup after storage interruption and two failed service worker updates followed by recovery. |
| Extracted website kit | Eight Node tests passed. Cross-origin embedding, two authors, restart and modified byline rejection passed. |
| [Live trial](bench/Live.md) from the portable ZIP | 60 stores on one machine, 15 disconnected writers, 1,593 of 1,593 expected remote copies, no duplicate stores. All 60 accepted a 31-vote decision after an election with the founder offline. Direct mail and relayed mail both received receipts. |
| [Slow-link handoff](docs/carriers.md) | One sealed message took ten numbered parts. Missing, duplicated, damaged and reordered parts were handled before importing a single copy. |

Use sample conversations. The browser tests used disposable profiles, local WebRTC sockets with a loopback adapter fixture, generated images and a canvas video stream. The tests inspected draft links without sending mail. Mobile layouts were exercised on Linux. Physical cameras, phone operating systems, macOS, Windows, Bluetooth and modem links need separate trials. There is no independent security audit or automatic proof of unique humans. Keep a protected backup before upgrading desktop peers. Clearing browser storage can erase a browser identity.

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

- [0.7.0](https://github.com/kafka-esq/the-forum/commit/86b8ee67bcf73a498089105ff2ff415169680a3c) added offline startup, encrypted backups, profile locking, local mute and inbox pause, conservative mailbox reconciliation and bounded post recall.
- [0.6.0](https://github.com/kafka-esq/the-forum/commit/f0dc935598c113aa20b64b54b4b4fac10ca8d977) added signed group invitations, pinned encrypted peer links and a vote for every pinned member in new charters.
