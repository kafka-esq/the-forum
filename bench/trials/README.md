# Returning to a conversation when a helper changes

These checks exercise two volunteer experiments. The regular 2.22.3 downloads do not include the volunteer controls. Use fresh test profiles, sample messages and trusted source code. The scripts import software from the checkouts you supply.

## Reproduce the checks

From the root of the main repository, make two clean worktrees in unused sibling folders. Use Node.js 24 and a Python 3.12 environment with Playwright and Chromium installed. The browser check starts its own temporary sites on loopback.

~~~sh
git fetch origin trial/peer-help
git worktree add --detach ../forum-prior f54ec30d339d9869e48741d0633855afb299d7be
git worktree add --detach ../forum-next 5776bb0ceb9d27d7b1ab8815ff03caddbdb0ee90
(cd ../forum-prior && npm ci --ignore-scripts && npm run build:web)
(cd ../forum-next && npm ci --ignore-scripts && npm run build:web)
node bench/trials/volunteer-offers.mjs ../forum-next
python3 -Bu bench/trials/volunteer-return.py ../forum-prior ../forum-next
~~~

The first script exercises the [offer list](https://github.com/kafka-esq/the-forum/blob/5776bb0ceb9d27d7b1ab8815ff03caddbdb0ee90/research/helper-links.mjs) in memory. For each of 1,500 pairs, one person sees two offers and the other sees six. Exactly one offer is shared. The script assigns 375 pairs to each outcome.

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

For the [live offer screen](https://github.com/kafka-esq/the-forum/blob/5776bb0ceb9d27d7b1ab8815ff03caddbdb0ee90/research/volunteers.md#waiting-for-someone-to-help), run the following from the newer checkout.

~~~sh
python3 -Bu browser-tests/helper-wake.py
python3 -Bu browser-tests/helper-search.py
~~~

The tests exercise decisions on a single machine. A real device might suspend its browser, lose the route or handle a downloaded launcher differently. Never rely on a volunteer to receive messages while you are away.

## A separate voluntary exercise

Use three willing people and fictional profiles. Set up two private connections to a mutual contact in advance. Explain that the helper can see who connects, timing and traffic volume. Explain how to compare codes on a separate trusted call and how anyone can stop. Keep both friends’ unsent drafts fictional.

Ask the friends to agree on a meeting time and ask the volunteer to help them talk, then step away. Give no button names. With advance consent, let an offer end once before the friends accept it. Let the volunteer choose whether to offer again.

Record only where someone asked for help, whether the friends found the same final time, and whether everyone understood when the volunteer stopped. Stop if anyone is unsure who can see the conversation. Never collect invitation text, contact codes, names or screenshots. Report assistance and scripted interruptions separately. An unprompted return on another day needs its own consent and observation.
