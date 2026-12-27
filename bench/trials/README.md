# First contact and returning to a conversation

## Can friends on different versions talk?

Two Chromium profiles open the same private HTTPS site. One runs 2.22.3 and the other runs 2.22.4. The person with the older version starts from **Connect together** in the saved chat. The person with the newer version can go straight from the verified card to **Connect via this site**. Both compare a new code and approve.

Run [the check](card-versions.py) from the current main checkout with Node.js 24, Python 3.12, OpenSSL and Playwright with Chromium installed. Use empty sibling directories for the two versions. You can also pass the two extracted website kits’ `web` directories directly.

~~~sh
git worktree add --detach ../forum-223 6e6173cc2ceb57bbb78c01e1bd5000c1809bbd96
git worktree add --detach ../forum-224 8911c95347ce91111a9da34ccf270f2cd4f5a007
(cd ../forum-223 && npm ci --ignore-scripts && npm run build:web)
(cd ../forum-224 && npm ci --ignore-scripts && npm run build:web)
python3 -Bu bench/trials/card-versions.py ../forum-223/dist/web ../forum-224/dist/web
python3 -Bu bench/trials/card-versions.py ../forum-223/dist/web ../forum-224/dist/web 450
~~~

The test changes the site files served at page load. It checks the version each person actually has open. Both versions send the first invitation in separate runs. A third run returns HTTP 503 when the newer client first tries to connect. The app must keep the contact, offer an encrypted file and wait for a fresh choice. The browser profiles have no direct WebRTC path.

The optional number adds a fixed wait before forwarding each relay request. In one local run per condition, all six exchanges succeeded. Times include keyboard automation and rendering. The first interval starts when the pair begin connecting and ends after both approvals. The second covers typing the first post, waiting for it to appear, typing the reply and checking both screens. A failed request and manual retry are outside the timed intervals.

| First invitation | Extra wait per request | Connect | Message and reply |
| --- | ---: | ---: | ---: |
| 2.22.4 | 0 ms | 0.77 s | 0.90 s |
| 2.22.3 | 0 ms | 1.08 s | 1.14 s |
| 2.22.4 after retry | 0 ms | 0.79 s | 0.84 s |
| 2.22.4 | 450 ms | 2.64 s | 4.77 s |
| 2.22.3 | 450 ms | 2.69 s | 4.71 s |
| 2.22.4 after retry | 450 ms | 2.45 s | 4.63 s |

These measurements show how repeated waits accumulate on this machine. Real networks introduce other delays, variable bandwidth and loss. Test those separately before drawing conclusions about service between cities.

### Try it with people

With permission, invite two friends who already have a way to call each other. Use a trusted private test site with forwarding enabled and clean browser profiles. Give each person a fictional name. Ask them to agree on a time for a fictional screening in The Forum. One knows the cinema opens at six. The other knows the last bus leaves at nine. Let them decide how to get started.

Watch for a person waiting for a notification, sending the same card twice, or mistaking a saved contact for a delivered message. Stop if they are unsure about the site or a code. Ask what they expected to happen next. Count help from the facilitator separately. Record no identities, links, codes, conversation content or screenshots. A scripted exercise cannot establish that people will return by choice.

## Can an approved conversation use fewer requests?

The regular beta announces each new post. The other device asks for it if needed. That lets each device decide what it has room to receive. With a slow connection, the extra wait is noticeable even for a short reply.

[This experiment](live-delay.py) asks what happens if both devices agree in advance to receive exactly one new chat post of up to 2,048 encoded bytes from the other person. The test supplies that agreement after normal verification, approval and initial history exchange. It makes temporary copies of the browser files and changes only the experimental copies on loopback. It uses fresh Chromium profiles for each pair. No downloaded client or protocol rule changes.

From the 2.22.4 main checkout with the same tools as the card exercise, run the following.

~~~sh
npm ci --ignore-scripts
npm run build:web
python3 -Bu bench/trials/live-delay.py 450
python3 -Bu bench/trials/live-delay.py 0
~~~

The timer starts at the first post after the initial exchange has settled. The second person waits to see the post before replying. Timing ends when the first person sees the reply. The two screens must each show a copy report for their own message and have two saved posts. The request count includes reporting copies. In the experimental cases an extra untimed post must use the ordinary announcement again. The check verifies that all three posts arrive.

Each row is a single observation, in test order. The delay is added before forwarding each relay request. The measurements include typing and rendering but exclude connection setup and any cost of negotiating permission.

| Extra wait | Method | Requests per browser | Message and reply |
| --- | --- | ---: | ---: |
| 450 ms | Regular | 8 | 3.70 s |
| 450 ms | One post agreed in advance | 4 | 2.46 s |
| 450 ms | One post agreed in advance | 4 | 2.37 s |
| 450 ms | Regular | 8 | 4.18 s |
| 0 ms | Regular | 8 | 0.69 s |
| 0 ms | One post agreed in advance | 4 | 1.31 s |
| 0 ms | One post agreed in advance | 4 | 0.61 s |
| 0 ms | Regular | 8 | 0.74 s |

The experimental path halved the request count each time. It was quicker in both delayed runs. With no added delay it was slower in one run and quicker in the other. Two observations per condition cannot establish typical performance.

Keep the regular exchange in the beta. This experiment assumes the very thing a real protocol must establish. Each receiver would need to grant, limit and withdraw permission on one approved connection. It must be able to decline when busy or short on storage. A reconnect, a change of contact or a different room must never inherit that permission. Older clients must continue to work unchanged.

## Can a volunteer help from a browser alone?

Ash and Mira can each reach a different private Forum site. River has both sites open. Each tab can make a normal personal connection to one friend, and the two tabs can connect directly to each other. River needs no extra software on that computer. Both sites still need forwarding enabled, and both friends need to verify each other’s cards and approve the final connection.

Choose the shortest route everyone already trusts.

| Circumstances | Try first | Who needs to stay online |
| --- | --- | --- |
| Both friends use the same trusted site with forwarding | **Connect via this site** in the regular beta | Both friends and the site |
| A volunteer already has both friends connected in the same trial tab | **Help two people connect → Carry messages** | Both friends, the volunteer and any sites in use |
| Each friend knows a volunteer profile on their own trial site | [Two tabs on one computer](https://github.com/kafka-esq/the-forum/blob/18c95383efb3b0821a1b35ae4a37da088e04fed9/research/volunteers.md#help-from-two-browser-tabs) or two helpers with a direct connection | Both friends, both volunteer profiles and both sites |
| Neither friend wants to add the volunteer as a contact | [Guest invitations](https://github.com/kafka-esq/the-forum/blob/18c95383efb3b0821a1b35ae4a37da088e04fed9/research/guest.md) | Both friends, two sites and a volunteer running the separate Node.js 24 window |
| The friends cannot be online together | Exchange encrypted files over a private channel | Each person can take a turn |

The volunteer can see both relationships if they run both tabs. Tell the friends before they decide. A regular link to a volunteer syncs the chat and board with that volunteer, including earlier posts for that relationship. Keep real conversations out of the experiment. The sites can see network addresses, timing and traffic sizes.

### What the browser test establishes

The [two-site test](https://github.com/kafka-esq/the-forum/blob/18c95383efb3b0821a1b35ae4a37da088e04fed9/browser-tests/team-sites.py) uses separate local forwarding servers, two tabs in one Chromium profile and a separate profile for each friend at 320 and 390 pixels. The friends have direct connections disabled. Both write a post and leave an unsent draft. The test checks that opening the guide contacts neither relay.

- **Withdraw during setup.** Only Ash chooses the route. River stops helping in the first tab. Neither post crosses, and both drafts remain local.
- **Finish a conversation.** One approval still holds both posts back. After both approvals, the friends see each other’s posts and exchange live replies. The route cannot become a new forwarding link. River stops in the second tab.
- **Check the original chats.** After each scenario, all three original links carry a new message. Each browser sends its forwarding requests only to its own site. The volunteer journals contain no posts from the friends’ conversation.

The [hosted Linux run](https://github.com/kafka-esq/the-forum/actions/runs/52168725844/job/161318524484) passed both scenarios twice. The first run supplied loopback addresses to the two tabs. The second used Chromium’s own WebRTC discovery. All four profiles ran on one test machine. The [separate simulation](https://github.com/kafka-esq/the-forum/blob/18c95383efb3b0821a1b35ae4a37da088e04fed9/research/window-check.mjs) varied the types of connections available to 3,000 fictional participants. Of 300 offers, 100 matched one pair, 100 had no mutual request and 100 lost the link between helpers during confirmation. Only the matching pairs exchanged payloads. These tests do not establish internet reachability, mobile reliability or voluntary adoption.

The same Linux job rebuilt all three trial archives twice and checked the extracted files. SHA-256 values for this revision follow.

~~~text
3d0aeca3fec15cd25d5b5ec72bcd88050b997cc5c553fbefb854a1518a85cab6  The-Forum-2.22.3-portable.zip
33b171663a10457c2ccb08e2317a4a7ad6c57f723b52fe9439d8bac64cfd65e7  The-Forum-2.22.3-protocol-kit.zip
cd35cd221ffcb6142a111ea4ca948135bd29814dd241b0a807ef092125f146ec  The-Forum-2.22.3-website.zip
~~~

Run from a clean checkout with Node.js 24, Python 3.12, Playwright and its Chromium browser installed. These commands serve only local test sites. The second browser run requires usable local network interfaces.

~~~sh
git worktree add --detach ../forum-two-tabs 18c95383efb3b0821a1b35ae4a37da088e04fed9
cd ../forum-two-tabs
npm ci --ignore-scripts
npm run build:web
node --test research/paired-check.mjs research/window-check.mjs
python3 -Bu browser-tests/helper-setup.py
python3 -Bu browser-tests/team-sites.py
NATIVE_LAN=1 python3 -Bu browser-tests/team-sites.py
~~~

### Try it with three people who agree to take part

Arrange two trusted private test sites with fictional profiles. Start with the friends’ cards already verified. Give the volunteer a profile on each site and a verified contact for the friend on that site. Leave all three links disconnected. Tell everyone that the volunteer runs both profiles, can observe timing and traffic volume, and can stop at any point. Use a separate trusted call to check codes. Stop if any code differs.

Ask the friends to agree on a meeting time and then change it. Ask the volunteer to help them across sites using only the app and stop once both friends know the change. Leave the written guide closed. Afterward ask each person privately which conversations they thought would still work. Check the answer by sending a fictional follow-up in an original chat. A person can opt out of any step.

Record only the step where help was needed, any mistaken expectations and whether the three people could explain what stopping did. Do not record identities, site names, codes, message text, network traces or screenshots. This exercise measures setup after card exchange. It cannot establish unaided onboarding from scratch or [voluntary return](../../docs/adoption.md).

## What if the invitation arrives before the first contact?

A guest invitation gives a friend a way to reach a volunteer. A contact card identifies the friend you want to reach. The helper does not need a copy of either friend’s card. This [browser trial](https://github.com/kafka-esq/the-forum/blob/16f12bde895129f2d3e33908bd5d563dabc6e6b3/research/guest.md#if-the-invitation-arrives-first) lets someone start with either item. The regular 2.22.4 downloads do not include these controls.

The screenshots below use disposable profiles in Chromium, 390 pixels wide. They show the steps after opening the invitation, choosing a name and saving the other person’s card. The invitation itself stays out of the saved contact.

| Before setup | After choosing a name | After saving the card |
| --- | --- | --- |
| <img src="guest-new.png" width="238" alt="Start with your name and keep the invitation."> | <img src="guest-cards.png" width="238" alt="Share my card or open my friend’s card."> | <img src="guest-saved.png" width="238" alt="Contact saved. Reopen the invitation from your helper."> |

### Start with the invitation

Use three consenting participants, two separate trusted private test sites with forwarding enabled, a private call and sample material. The volunteer uses the [local helper window](https://github.com/kafka-esq/the-forum/blob/16f12bde895129f2d3e33908bd5d563dabc6e6b3/research/guest.md#use-the-volunteer-window) on a computer with Node.js 24. Each friend uses a fresh browser profile on their own site. They begin without a Forum profile or saved contacts.

Explain that the volunteer knows who is asking, sees timing and traffic sizes and can end the offer. Each site sees network addresses. The participants must trust the sites that serve their software. Anyone can stop. Agree on a separate way to compare codes before starting. Stop if a person or a site is unfamiliar, a code differs or someone is uncomfortable.

Give the volunteer the two agreed site addresses. Ask the volunteer to help the friends make a plan. Give the friends only this task.

> You each have an invitation from someone who offered to help. Can you agree on a time to meet, then change the time and check you both see the update?

Leave the step-by-step guide closed during the first attempt. If a ticket expires, let the group decide whether to try again. Record an expired invitation separately from trouble understanding a screen. Ask privately who needed the contact cards, whether anyone was connected just by opening an invitation, and what happened when the volunteer stopped.

Keep only the point of difficulty, whether outside help was needed and whether both people found the final decision. Never record names, addresses, invitations, codes, conversation contents or screenshots. A prompted second attempt counts as practice. Use the [voluntary return plan](../../docs/adoption.md) for a separate follow-up with fresh consent.

### Reproduce the scripted exercise

Use a separate checkout with Node.js 24, Python 3.12 and Playwright. The scripts bring up their own local sites and disposable browser profiles. No public service or real accounts are needed.

~~~sh
git fetch origin trial/peer-help
git worktree add --detach ../forum-guest-first 16f12bde895129f2d3e33908bd5d563dabc6e6b3
cd ../forum-guest-first
npm ci --ignore-scripts
npm run build:web
python3 -m playwright install chromium firefox webkit
python3 -Bu browser-tests/help-window.py
python3 -Bu browser-tests/guest.py
python3 -Bu browser-tests/guest.py --mixed
node --test research/discovery-check.mjs
node research/team-overlap.mjs
~~~

The [scripted check](https://github.com/kafka-esq/the-forum/blob/16f12bde895129f2d3e33908bd5d563dabc6e6b3/browser-tests/guest.py) opens both invitations while the display names are still unsaved. It checks that reviewing a ticket retains the typed name, creates no profile and sends no relay request. After registration, both people share and verify cards. They can back out of the picker even with only one saved contact. A second volunteer stops a separate offer. The friends then use the original tickets. They check two connections with the helper, compare a separate code with each other, exchange offline posts, and reply in a chat and on a board. The volunteer stops the route. This scripted run fits within the five minutes allowed for setup. Real people may need more time.

In the [Linux browser run](https://github.com/kafka-esq/the-forum/actions/runs/52164734747/job/161305655155), Firefox and WebKit used the original invitations on separate sites. Chromium also reached each engine across a combination of direct and site connections. The [Windows](https://github.com/kafka-esq/the-forum/actions/runs/52164734747/job/161305655730) and [macOS 26](https://github.com/kafka-esq/the-forum/actions/runs/52164734747/job/161305655486) checks used Chromium and the local volunteer window. These are scripted tests on hosted machines. Physical phones, assistive technology and unaided use still need separate checks.

### What survives an update?

The [return exercise](volunteer-return.py) also passed locally with the previous volunteer trial and this build. Use the main checkout with the two trial checkouts next to it. The updated checkout above already has its browser build.

~~~sh
git worktree add --detach ../forum-guest-previous b56cd93cc7467c44c240cd4f19ed6d634fac121b
(cd ../forum-guest-previous && npm ci --ignore-scripts && npm run build:web)
python3 -Bu bench/trials/volunteer-return.py ../forum-guest-previous ../forum-guest-first
~~~

The previous app and private draft stayed available when a required icon failed to load. Both profiles updated after a retry and reopened offline with one copy of the post each. A separate test connected the two versions while keeping an unrelated conversation with a namesake apart.

## How can friends find a route without sharing contact lists?

Two friends may see the same route under different names. Suppose Ash can reach River and Pat. Mira can reach Jo and Tao. River and Jo have already agreed to help friends on their respective sides. So have Pat and Tao. Each route has a temporary six-digit number. In this example, Ash and Mira compare one number on their existing private call.

```mermaid
flowchart LR
    A[Ash] --- R[River]
    R ---|"Route 372 160"| J[Jo]
    J --- M[Mira]
    A --- P[Pat]
    P ---|"Route 113 743"| T[Tao]
    T --- M
```

Ash can ask, “Do you see 372 160?” If Mira does, they can choose River and Jo respectively. Neither has to read out the names in their list. Each person still decides whether to use their local volunteer. The two friends compare a fresh connection code before either approves the conversation.

These screenshots show fictional profiles in an earlier trial, before the number field appeared above the routes. Both lists start with nothing selected. The numbers have expired.

| Ash’s screen | Mira’s screen |
| --- | --- |
| <img src="route-ash.png" width="310" alt="Ash sees 372 160 beside River and 113 743 beside Pat."> | <img src="route-mira.png" width="310" alt="Mira sees 372 160 beside Jo and 113 743 beside Tao."> |

If the same number appears twice on one device, skip it. Numbers can repeat across unrelated routes too. A match never proves identity or tells you whether the other person is online. No route is selected automatically. A volunteer can see attempts on their own connection. A request for a specific route may disclose a relationship if volunteers compare notes.

### What if one person sees an extra offer?

In the [updated browser trial](https://github.com/kafka-esq/the-forum/blob/c8a7e3b08c30da14053ccedfec5ac0802185ca7c/research/volunteers.md#finding-the-same-connection-on-different-lists), both friends start with **Find a connection**. The app used to ask only the friend with both kinds of help which list to search. Their search could report a missing number while the matching route was in the other list. Now the same search checks both kinds.

| What Ash sees | What Mira sees | What they can do |
| --- | --- | --- |
| Offer 015 820 from Pat | No matching offer | Leave Pat out. No request has gone to Pat. |
| Route 372 160 through River | Route 372 160 through Jo | Compare the word and digits on a private call. Each person checks their own helper before asking. |

These are illustrative numbers. An **Offer** uses one helper. A **Route** uses two helper profiles, which one person can run. If a number is repeated or differs, ask for a new offer. Searching stays on the device. Checking a route locks the filter so a hidden choice cannot become part of a request. Uncheck all routes to change the search. To share posts, compare the separate connection code and both approve.

The [eight-profile browser exercise](https://github.com/kafka-esq/the-forum/blob/c8a7e3b08c30da14053ccedfec5ac0802185ca7c/browser-tests/helper-search.py) used different lists in browser windows 320 and 900 pixels wide. An extra single offer arrived while both friends reviewed a route. It stayed out of the open list until Ash reopened it. Ash could then find either kind by number, review Pat’s offer and return to the shared route. After Pat withdrew, the typed digits stayed in the field and no route was selected. Neither friend had asked a volunteer to connect. Both drafts and saved posts stayed separate.

The [hosted Linux job](https://github.com/kafka-esq/the-forum/actions/runs/52172100184/job/161329355734) also exercised several routes, a withdrawal during review, mutual approval, live replies and all ten original links. The [local lookup tests](https://github.com/kafka-esq/the-forum/blob/c8a7e3b08c30da14053ccedfec5ac0802185ca7c/research/discovery-check.mjs) force equal numbers for both kinds and check that a replacement cannot take the place of an expired offer. We still need to see whether people can find a common route unaided.

To repeat the checks, use a new checkout with Node.js 24, Python 3.12, Playwright and Chromium installed.

~~~sh
git fetch origin trial/peer-help
git worktree add --detach ../forum-mixed c8a7e3b08c30da14053ccedfec5ac0802185ca7c
cd ../forum-mixed
npm ci --ignore-scripts
npm run build:web
node --test research/discovery-check.mjs
python3 -Bu browser-tests/helper-search.py
python3 -Bu browser-tests/helper-choice.py --unequal
~~~

The same job built the following experimental archives twice with identical SHA-256 values.

~~~text
6a98e209c050a434457e033da44a9ae2b186943ecc20d74f4a8695b10a5f25b8  The-Forum-2.22.3-portable.zip
33b171663a10457c2ccb08e2317a4a7ad6c57f723b52fe9439d8bac64cfd65e7  The-Forum-2.22.3-protocol-kit.zip
b581082a48544bf498214ad68a9a02666f4300bea27f76747d1213c988e03eb9  The-Forum-2.22.3-website.zip
~~~

### What the simulation measures

[Run the seeded comparison](https://github.com/kafka-esq/the-forum/blob/b56cd93cc7467c44c240cd4f19ed6d634fac121b/research/team-overlap.mjs) in a separate checkout with Node.js 24.

~~~sh
git fetch origin trial/peer-help
git worktree add --detach ../forum-routes b56cd93cc7467c44c240cd4f19ed6d634fac121b
(cd ../forum-routes && npm ci --ignore-scripts && node research/team-overlap.mjs)
~~~

Each case uses 1,500 pairs of fictional callers. Each caller sees two to six offers in a shuffled order. The test gives each strategy the same lists. Success here means both callers selected at least one shared live route. All the measurements stop before sending a request.

| Scenario | First row each | First three if available | Compare then choose one |
| --- | ---: | ---: | ---: |
| No shared route | 0 | 0 | 0 |
| One shared route | 118 | 873 | 1,500 |
| Two shared routes | 247 | 1,230 | 1,500 |
| Shared route withdrawn before sending | 0 | 0 | 0 |
| Duplicate label on the shorter list | 118 | 873 | 0 |
| Same label on unrelated routes | 0 | 0 | 0 |

With one shared route, choosing up to three would expose 8,404 local requests to volunteers. Comparing first reduced the count to 3,000. That required reading 3,218 numbers aloud across the 1,500 pairs. The simulation assumes both friends can talk privately at the same time and compare numbers correctly. It gives that strategy more information than the others.

The two final cases deliberately create ambiguity. In one, skipping duplicate labels misses an available route. In the other, the friends would make 3,000 requests to unrelated routes with no possible match. These cases test the consequence of a repeated number. They do not estimate how frequently this happens.

### Does a common order help?

[Run the updated comparison](https://github.com/kafka-esq/the-forum/blob/16f12bde895129f2d3e33908bd5d563dabc6e6b3/research/team-overlap.mjs) with the commands in the invitation exercise above. The trial orders each list locally, using the two friends’ public identifiers and the temporary numbers. No one uploads a contact list. Shared choices keep the same relative order. A route available to only one friend can still appear first. The order stays fixed until the list is reopened.

Each row uses the same 1,500 simulated pairs as the earlier shuffled comparison. The counts measure overlapping choices before any request is sent.

| Routes in common | First row, arrival order | First row, common order | Up to three, arrival order | Up to three, common order | Compare numbers, common order |
| --- | ---: | ---: | ---: | ---: | ---: |
| None | 0 | 0 | 0 | 0 | 0 |
| One | 118 | 240 | 873 | 933 | 1,500 |
| Two | 247 | 561 | 1,230 | 1,323 | 1,500 |

The first row still missed 1,260 of the 1,500 pairs with only one shared route. Comparing numbers took 3,169 spoken numbers in that case, down from 3,218. With two shared routes it took 2,133, up from 2,114. The change helped first choices more consistently than it reduced reading aloud. Keep comparing numbers and choosing explicitly. An identical number on unrelated routes still led to 3,000 fruitless requests in the forced collision case.

### What crossed the connections?

The [browser exercise](compare-routes.py) uses nine fictional profiles. Ash and Mira have no mutual contact. Each has one local offer. The other ends of those two offers both reach Kai. Kai never asks to use either offer. When Ash and Mira compare their separate lists, they find no common number and cancel. No requests reach any volunteer.

River and Jo then make a third offer. Each friend now sees two choices and only one shared number. At 320 pixels wide with text at 200%, the script reads the labels and uses the keyboard to choose that number. It never selects by name or position. Reviewing and selecting still sends no request.

After the two friends confirm their choices, River receives one request from Ash. Jo receives one from Mira and forwards it to River for matching. That makes two requests from friends and one forwarded request. The four unselected volunteers receive zero requests. This count covers attempts to use a route. Existing direct links also carry ordinary traffic.

Both friends compare the full connection code and approve before offline posts arrive. They keep their private drafts and exchange replies. Jo stops the route. Nobody tries another volunteer automatically. The other seven profiles retain no additional entries for this conversation.

Run this from the main checkout after creating `../forum-routes` above. Install Python Playwright with Chromium. The script imports the trial’s browser fixtures and runs everything on one machine.

~~~sh
(cd ../forum-routes && npm run build:web)
python3 -Bu bench/trials/compare-routes.py ../forum-routes
~~~

The two screenshots show a different exercise with two shared routes. The nine-profile check measures the case with one shared route. Both use isolated test profiles. Neither establishes whether friends can do this unaided across the internet.

### Why should we both try at the same time?

The route has to be confirmed within 20 seconds. Starting the second request just before the deadline can still leave too little time. Agree on the number first, then choose **Try selected helpers** together. Take the time you need to compare the separate connection code.

The timing checks below use the same nine profiles. Once the friends have selected a number, the test delays each outgoing text frame on the data channels by 150 milliseconds. The app’s own clock keeps running. These settings add waiting time on each link. They do not model packet loss, sleeping phones or internet conditions generally.

~~~sh
python3 -Bu bench/trials/compare-routes.py ../forum-routes --timing slow
python3 -Bu bench/trials/compare-routes.py ../forum-routes --timing late
~~~

- **Slow.** The second friend waits 12.5 seconds. Both friends reach the code comparison, approve, receive the offline posts and exchange live replies.
- **Late.** The second friend waits 18.9 seconds. Both screens report that the connection ended. Each still offers an encrypted file and one unrelated route. The test reopens the offer list, verifies nothing is selected and cancels. Neither post has moved. Both drafts remain in place.

These are two deliberately chosen examples. The exact point where confirmation runs out of time varies. In both checks the four unrelated volunteers received zero requests.

### What to try with people

With consent, give two friends different lists of fictional volunteer names and one shared route. Tell them that they can talk privately on a call. Ask them to arrange a time to meet by exchanging a message in The Forum. Let them decide which volunteer to use. In a separate exercise, have a volunteer withdraw during review.

Check whether both friends can explain who sees a request, which code verifies the connection and when their messages can move. Stop at any uncertainty about identity or consent. Record only where people needed help. Leave names, contact codes, route numbers, recordings and message content out of the notes. This exercise needs volunteers. A second scripted attempt cannot establish voluntary return.

## Returning to a conversation when a helper changes

These checks exercise two volunteer experiments. The regular downloads do not include the volunteer controls. Use fresh test profiles, sample messages and trusted source code. The scripts import software from the checkouts you supply.

## Reproduce the checks

From the root of the main repository, make two clean worktrees in unused sibling folders. Use Node.js 24 and a Python 3.12 environment with Playwright and Chromium installed. The browser check starts its own temporary sites on loopback.

~~~sh
git fetch origin trial/peer-help
git worktree add --detach ../forum-prior ac08494f7b5e0f3130127df57701bbd25d64d389
git worktree add --detach ../forum-next b56cd93cc7467c44c240cd4f19ed6d634fac121b
(cd ../forum-prior && npm ci --ignore-scripts && npm run build:web)
(cd ../forum-next && npm ci --ignore-scripts && npm run build:web)
node bench/trials/volunteer-offers.mjs ../forum-next
python3 -Bu bench/trials/volunteer-return.py ../forum-prior ../forum-next
~~~

The first script exercises the [offer list](https://github.com/kafka-esq/the-forum/blob/b56cd93cc7467c44c240cd4f19ed6d634fac121b/research/helper-links.mjs) in memory. For each of 1,500 pairs, one person sees two offers and the other sees six. Exactly one offer is shared. The script assigns 375 pairs to each outcome.

| What happens during review | Expected result |
| --- | --- |
| The volunteer withdraws | The old selection fails |
| The volunteer disconnects and offers again | A fresh choice is required |
| The connection disappears | The old selection fails |
| Nothing changes | The shared offer remains visible |

The check rejected 2,250 stale choices and kept 750 replacements separate. Copying the fields of a live selection also failed. No connection requests were sent. Closing outstanding offers generated 10,500 withdrawal notices. These counts measure the local decision logic. They do not predict how often volunteers are available.

The second script exercises two scenarios with real Chromium profiles and scripted decisions.

1. Two people save a post. One also saves a draft. A missing icon interrupts the upgrade. The previous app works offline. After a successful retry both browser processes and the site close. Both people reopen offline with their identities and one copy of the post each. Only the author has the draft.
2. Two friends run different builds on separate local sites. One starts in a conversation with someone else who has the same name as the friend. The test uses the contact code to select the intended person. Both guests check their separate codes with the helper and compare a new code with one another. Messages reach the intended chat. The namesake’s post and draft stay separate.

For the [live offer screen](https://github.com/kafka-esq/the-forum/blob/b56cd93cc7467c44c240cd4f19ed6d634fac121b/research/volunteers.md#waiting-for-someone-to-help), run the following from the newer checkout.

~~~sh
python3 -Bu browser-tests/helper-wake.py
python3 -Bu browser-tests/helper-search.py
~~~

The tests exercise decisions on a single machine. A real device might suspend its browser, lose the route or handle a downloaded launcher differently. Never rely on a volunteer to receive messages while you are away.

## How long does it take to open a busy board?

The [volunteer build’s rendering check](https://github.com/kafka-esq/the-forum/blob/16f12bde895129f2d3e33908bd5d563dabc6e6b3/browser-tests/long-history.py) starts each room with the number of fictional posts shown below. A board has one topic for every five posts. The script alternates between the two rooms, adding one post per room on each pass. It checks the room and the new post after each change.

These are median milliseconds from the action to the next animation frame callback, over three passes on one machine. The test used Chromium 143.0.7499.0, a 390 × 844 viewport and the host CPU at normal speed. It runs the renderer in memory, bypassing networking, storage and signature verification. Actual screen presentation may take longer.

| Starting posts per room | Open board | Add board post | Open chat | Add chat message |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 22.2 | 16.8 | 16.7 | 16.8 |
| 500 | 120.3 | 26.6 | 73.3 | 17.2 |
| 2,000 | 657.3 | 115.0 | 286.5 | 30.8 |

Opening the full board was the slowest action. The next experiment should reduce how many topics need initial layout while keeping the selected reply, scroll position, search results and keyboard focus intact. Compare on the same machine with the same fixture. The earlier deferred layout experiment below used a different workload.

Run from the guest trial checkout above with Chromium installed. Point `CHROMIUM` to the browser executable if needed.

~~~sh
python3 -Bu browser-tests/long-history.py --sizes 100 500 2000 --repeat 3
~~~

## Can the board open faster without losing your place?

Use the earlier checkout from the steps above to reproduce the original measurements.

~~~sh
python3 -Bu bench/trials/board-scroll.py ../forum-prior
~~~

The [board check](board-scroll.py) compares the existing renderer with an in-memory CSS experiment. It uses Chromium in offline practice mode. The harness supplies 2,000 fictional posts across 400 topics. It bypasses storage, signature checks and networking. In the experiment only, each topic uses `content-visibility: auto` and `contain-intrinsic-block-size: auto 33rem`. The browser can defer work on offscreen topics and estimate their height.

Each size gets four fresh pages per variant with alternating order. Timing runs from the start of opening the board through a layout read. It excludes the wait for the next frame. For each of 17 large jumps by scroll percentage, compare the topic at the center of the reading area at the first and fourth animation frame callbacks. A gap between topics may have no ID. Entering or leaving a gap counts as a change. The check then uses the app’s own navigation to focus 12 specific topics and replies. It checks both focus and whether the requested heading or reply intersects the reading area.

One local run on Chromium 143.0.7499.0 produced these results. Timings depend on the host. The controlled comparisons within each size are the relevant ones.

| Viewport and text | Layout | Median opening time | Center changed | Jumps focused and visible |
| --- | --- | ---: | ---: | ---: |
| 390 × 844, 100% | Current | 1,447 ms | 0 of 68 | 48 of 48 |
| 390 × 844, 100% | Deferred | 235 ms | 48 of 68 | 48 of 48 |
| 320 × 844, 175% | Current | 1,474 ms | 0 of 68 | 48 of 48 |
| 320 × 844, 175% | Deferred | 274 ms | 48 of 68 | 48 of 48 |

Keep the existing rendering behavior for now. Deferred layout reduced the time to open the board on this machine. It also changed which topic occupied the center while the view settled. For each deferred size only four pairs of samples included a gap, so gaps explain at most four changes per size. Recheck position with varied post lengths, manual scrolling, assistive technology and physical devices before considering a change. No client CSS changed as part of this comparison.

## A separate voluntary exercise

Use three willing people and fictional profiles. Set up two private connections to a mutual contact in advance. Explain that the helper can see who connects, timing and traffic volume. Explain how to compare codes on a separate trusted call and how anyone can stop. Keep both friends’ unsent drafts fictional.

Ask the friends to agree on a meeting time and ask the volunteer to help them talk, then step away. Give no button names. With advance consent, let an offer end once before the friends accept it. Let the volunteer choose whether to offer again.

Record only where someone asked for help, whether the friends found the same final time, and whether everyone understood when the volunteer stopped. Stop if anyone is unsure who can see the conversation. Never collect invitation text, contact codes, names or screenshots. Report assistance and scripted interruptions separately. An unprompted return on another day needs its own consent and observation.
