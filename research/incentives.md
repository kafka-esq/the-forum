# Who benefits when a record disappears?

A design review for The Forum. This model has no effect on live accounts, storage or governance.

A volunteer can be the most reliable person in a room for years and still have an interest in making one appeal hard to find. The incentive changes precisely when the record matters most.

## Questions to ask before adopting a feature

1. **Who pays and who benefits?** Include members on metered devices, people who leave, the person making an unpopular report, a newcomer and anyone who can run many clients. A person who volunteers may value the service itself, the group’s success, or the influence the position offers.
2. **What can a participant gain by changing behaviour?** Compare honest participation with abstention, selective help, acting together, and gaining trust before a dispute. Include a person who cares about only one outcome. Test a short-term payoff even if a later penalty would hurt.
3. **What can peers actually observe?** Silence is compatible with a dead battery, a network failure, refusal and intentional obstruction. Try another route first. An absence alone is weak evidence for punishment.
4. **Which mistakes can people reverse?** Test refusal, withdrawal, an appeal against the official in charge, replacement of a leader and exit. Limit irreversible consequences of one decision. Check who can see sensitive material in each fallback.
5. **What would make us reject the design?** Set the important outcome before tuning. Report the worst affected subgroup and the cost to an ordinary person beside the average. Repeat under different assumptions about participation, hidden coordination and capacity.

[Diekmann’s volunteer’s dilemma](https://doi.org/10.1177/0022002785029004003) illustrates why a public benefit can be undersupplied when each individual would prefer someone else to pay. [Ostrom’s work on governing commons](https://www.nobelprize.org/uploads/2018/06/ostrom_lecture.pdf) suggests giving affected people a voice in rule changes, making monitors accountable and keeping dispute resolution accessible. Here the scarce resources include storage, bandwidth, time and attention.

## Experiment with three volunteer copies

Run `node research/volunteers.mjs` in a checkout. The script models 30 batches of 500 equal-sized records the group has already chosen to preserve. Each batch starts with 300 volunteers, eight slots each and three distinct holders per record. It assigns all 1,500 slots before any outage. Sixty randomly chosen volunteers are then offline. Candidate order, histories and outages are paired across policies. The test uses simulated choices, with no real keys, transfers or tracking.

Thirty volunteers share a private interest. They initially answer routine requests. For each record we ask what would happen if **that one record** became contentious and the coalition declined to serve it. Everyone else online honours the agreement. The model considers each dispute separately. Assignments never change within a batch.

- **History first** takes the top three available volunteers by the number of successes over 20 prior opportunities. Random ordering breaks ties. Slots fill one record at a time.
- **Draw** chooses three volunteers at random from those with capacity.
- **Different circles** draws one per circle from three different circles. Ten assumed circles each contain 30 people. In one scenario all 30 aligned volunteers share a circle. In another, three belong to each circle. The experiment never infers real social relationships.

### Does earning a perfect record buy control?

Ordinary histories use an 80% independent success probability per opportunity. We then let the same coalition achieve a perfect history, keeping all other scores, positions and outages fixed. Under the first policy with the coalition in one circle, their share of slots rose from **4,638 to 7,200 of 45,000**. Their exclusive control rose from **12 to 1,971 of 15,000 records**. History had no effect under either draw. This makes the benefit of appearing reliable measurable. Whether it outweighs the cost of earning that history depends on the value of a particular dispute to them.

### When everyone in the coalition has a perfect history

Each column counts records out of 15,000. Exclusive control means every assigned holder is aligned, before outages. Ordinary loss counts records with no holder online. Extra loss counts records that would be available after that same outage if the coalition helped, and unavailable if it withheld. Exclusive control overlaps the loss columns. Only ordinary and extra loss can be added.

| Policy | Coalition | Exclusive control | Ordinary loss | Extra loss |
| --- | --- | ---: | ---: | ---: |
| History first | Together | 1,971 | 133 | 2,070 |
| Draw | Together | 17 | 100 | 223 |
| Different circles | Together | 0 | 106 | 158 |
| History first | Dispersed | 1,976 | 117 | 2,086 |
| Draw | Dispersed | 15 | 100 | 220 |
| Different circles | Dispersed | 15 | 106 | 232 |

This is a comparison of allocation rules under explicit assumptions. It does not estimate the prevalence of collusion. History-first placement gives top scorers the earliest records until their slots fill. A different order, smaller batches or assigning first copies to all records before seconds may give different results. A group of friends is not necessarily a faction. Different labels cannot establish independence.

The model assumes the reader knows every holder and can contact each online one. It excludes the original author, other copies, changing membership, selective volunteering, privacy leakage, contested admission and the costs of acquiring or maintaining multiple identities. The [routing experiment](collective-memory.md) measures a different failure. A holder can be willing and reachable yet hard to find. Do not multiply the two results to predict delivery.

## Two further experiments

- [Who can prevent another copy?](custody.md) tests a holder declining to supply one record and whether a reader can find another source.
- [Can a reviewer hear the next person?](review-queue.md) tests how opening thousands of cases can bury an appeal or a later witness, even when reports have no direct power.

## What to test next

- Compare assignment in rounds with immediate assignment, especially for small groups and people arriving late. Include an ordinary outage that takes an entire household or workplace offline.
- Vary who actually volunteers. A coalition that is small in the community can be large in the volunteer pool. Test it declining ordinary records, concentrating on appeals, and nominating enough material to exhaust the shared budget.
- Allow people to withdraw. Recheck availability before a handoff is treated as complete. Make gaps visible to the people who rely on the record without publishing individual reading habits.
- Keep an independent, restricted route for a person contesting a decision. Test whether they can still appeal after leadership changes, without giving everyone access to the underlying evidence.

No volunteer should gain a vote, a moderation role or an advantage in the feed from holding data. The promising direction is a bounded draw among willing, eligible people, with a separate path for affected parties. Whether that can be implemented privately and fairly in a changing peer group remains open.
