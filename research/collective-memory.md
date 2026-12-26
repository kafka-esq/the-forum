# What deserves to survive?

Discussion draft for [Article X](../CONSTITUTION.md#x-collective-memory). The live client and constitution are unchanged by this experiment.

A neighbourhood workshop has a long argument about a broken ramp. The next year, a new member needs to know which entrance works, who promised to fix the ramp and when the next vote happens. They have little reason to see the argument at the top of the feed. One participant may need the exact exchange for an appeal. Someone else may treasure a single reply that made them feel welcome.

That one thread has several futures. A popularity score cannot choose between them.

## What people pass on

- **Stories.** In [fieldwork with Tsimane communities](https://doi.org/10.1016/j.evolhumbehav.2017.10.006), researchers found that children and adults learned traditional stories particularly from older relatives, especially grandparents. One person’s sustained interest can carry knowledge across generations.
- **Instructions.** On [Simeulue](https://doi.org/10.1193/1.2204966), accounts of the 1907 tsunami helped people recognize danger in 2004. Long stretches without an occasion to use knowledge tell us little about its future value.
- **Identity.** [Robyn Fivush’s review](https://pubmed.ncbi.nlm.nih.gov/20636128/) describes how children build a sense of their past through conversation. Paul Connerton distinguishes [forgetting that allows a new identity from imposed erasure](https://journals.sagepub.com/doi/10.1177/1750698007083889). A young person should have room to grow. A leader should have no power to make a contested action quietly disappear.
- **Audience.** [Local Contexts](https://localcontexts.org/label/tk-community-use-only/) documents community-defined restrictions on circulation. Passing something down can come with obligations about who may see it.

These examples suggest questions for design. They cannot tell us what every community should keep, or set a universal expiry date.

## Three decisions a participant can understand

| Choice | What the person means | What the software should do |
| --- | --- | --- |
| Let it fade | I’m done with this conversation. | Let it recede from my feed. Allow temporary copies to expire. Avoid automatic anniversary reminders. |
| Save for myself | I want to come back to it. | Keep a local copy without advertising my interest or promising to preserve the post for others. |
| Keep for the group | We want someone joining later to be able to find this. | Ask for willing holders, an audience and a point to review the decision. Show if the commitment cannot be met. Give holders no extra votes. |

These are proposed meanings. The [current memory code](../src/memory.mjs) extends retention through attention, saves and authorship. A local save keeps a thread on the device. The save choice stays local, but a conforming peer can answer group requests for the retained post. There is no private vault for a saved group post. Private mail is outside this lookup system.

A group may choose to write a short, dated guide from a conversation, with attribution and permission. Preserve corrections and a way to challenge the summary. Do not automatically carry private disclosures, personal addresses, or a whole argument into the guide. A summary changes what future readers see. Where exact words matter, retain the original for the appropriate audience.

**Power needs a record.** A decision that still binds someone needs a retrievable rule, outcome, rationale and route to appeal. Preserve relevant evidence under restricted access through review. Give affected people a route independent of the official whose decision is contested. A majority should have no ability to erase a minority’s appeal or make a sensitive report public by acclaim. Expiry cannot promise to erase copies already made.

[Can a keeper prevent another copy?](custody.md) proposes a limit on the power of a holder and tests signed handoff, selective refusal and alternative routes to the same record. A personal save makes no commitment to the group.

## What the experiment measured

In each trial a reader knew the signed post ID. The author was offline. Exactly one randomly placed online peer still held the post. This tests the ability to locate an existing copy. The model assigned who kept the copy. It measured neither intent nor social value.

Run `node research/recall-hints.mjs` from a full checkout. It compares the [unchanged benchmark](../bench/recall.mjs) with two disposable copies. Both keep the real author for signature checks. Only the hint used to choose a next hop changes. The same seed controls the outage, placement and reader. The script checks direct hits and all other benchmark conditions match. Each row uses 3,000 peers, 2,400 online, 500 independent searches, a direct request to neighbours and one further path of at most 20 hops.

| Seed | Current author hint | No hint | Perfect location of the copy |
| --- | ---: | ---: | ---: |
| 121 | 3 | 7 | 452 |
| 17 | 1 | 1 | 448 |
| 42 | 5 | 7 | 455 |
| **Total successes in 1,500 searches** | **9** | **15** | **1355** |

The perfect hint assumes every relay knows the location of the one remaining copy. It is an optimistic comparison. It says nothing about obtaining consent, learning locations, keeping them current, or what information would leak. The live client uses the author as its routing hint. The extra hits in the unguided condition are too few to justify a routing change.

The idea resembles [transactive memory](https://web.mit.edu/curhan/www/docs/Articles/15341_Readings/Group_Performance/Liang_et_al_Group_vs_Individ_%281995%29_%20PersnltySocialPsychBulltn.pdf), where a group benefits from knowing who knows what. We could explore this only for material explicitly offered to the group. Keep private saves outside any directory.

## What should count as failure?

For passing conversation, measure whether members can follow a thread while it matters, and how quickly unwanted attention subsides. For personal saves, test recovery on the owner’s device. For a group commitment, test whether an authorized newcomer can retrieve the current version after a founder leaves, whether a volunteer can withdraw, and whether the group is told when it loses its last custodian. Test an unpopular appeal separately. A claim that the group is preserving an item needs evidence.

The [volunteer incentive trial](incentives.md) tests what happens when highly reliable volunteers have a shared reason to withhold one record. The next experiment should compare the [volunteer model](../bench/preservation.mjs) with real routing under churn, withdrawal, stale hints and disagreement. An algorithm must never infer consent from how often someone reads a post.
