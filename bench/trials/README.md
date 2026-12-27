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

These screenshots show fictional profiles on the trial build. Both lists start with nothing selected. The numbers have expired.

| Ash’s screen | Mira’s screen |
| --- | --- |
| <img src="route-ash.png" width="310" alt="Ash sees 372 160 beside River and 113 743 beside Pat."> | <img src="route-mira.png" width="310" alt="Mira sees 372 160 beside Jo and 113 743 beside Tao."> |

If the same number appears twice on one device, skip it. Numbers can repeat across unrelated routes too. A match never proves identity or tells you whether the other person is online. No route is selected automatically. A volunteer can see attempts on their own connection. A request for a specific route may disclose a relationship if volunteers compare notes.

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
