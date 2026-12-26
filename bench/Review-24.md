# What if a majority mutes one member?

**The Forum 2.4.0 · Private beta · 26 December 2026**

In a group of sixty, thirty-one members muted the same prospective leader in one space. All thirty-one stopped seeing that member’s first post in their personal feeds. The other twenty-nine kept seeing it. Every peer still had the post in its journal. No proposal appeared and all sixty remained eligible to vote.

We then took fifteen members offline, including the founder. The candidate wrote again, proposed a leadership change and won it by an explicit majority. Thirty votes were insufficient. Thirty-one were enough. The returning peers accepted the same decision. The script deliberately has people mute and vote for the same person to test whether the two actions are technically independent.

| Check | Observed |
| --- | --- |
| Original post after reconnection | 60 local journals, 29 feeds |
| New chat and board activity | 27 posts, including 15 written offline |
| Remote delivery after reconnection | 1,593 of 1,593 copies, zero duplicate stores |
| Private deliveries | One direct, one through a restarted relay, both acknowledged, no leftover relay copies |
| Leadership after the outage | All 60 agreed on the new leader |

[Raw observations](results/live-v24-60.json) · [Live exercise](live.mjs) · [Personal controls](../docs/personal-controls.md)

## Where the incentive changes

If muting someone also counted as a negative vote, an organizer could encourage members to use a personal preference to remove a rival. These clients never tally personal mutes as sanctions, endorsements or votes. A linked screen changes the same account’s preference.

The trial used real peer instances, independent profiles and encrypted loopback connections on one Linux x64 machine with Node 24.24.0. Every peer followed the protocol. The trial does not test what happens if peers deliberately refuse to relay selected posts, if an organized majority votes against someone, or if one person gains several signing identities. A mute cannot prevent someone else quoting a message. Personal controls and an impartial appeals process solve different problems.

## Reproduce

From the portable kit or a checkout with the locked dependencies installed, run `node bench/live.mjs 60`. Timings, identities and neighbour counts vary. A failed invariant stops the trial. The output contains aggregate counts without keys, addresses or message contents.
