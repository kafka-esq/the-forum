# When the chair is away

**Proposal and offline experiment.** The 2.1 client has local muting in the desktop group interface. Officers can post notices. There is no report inbox, deputy role or shared moderation action in this release.

Consider a meeting where someone is harassing another member. Anyone can go sit elsewhere. The people asked to chair the meeting can call a brief pause. The entire club can choose a new chair if the old one never comes back.

## What a member should see

- **Mute for me** takes effect on this device immediately, even offline. No report is required.
- **Report** previews the specific post, optional explanation and intended recipients before sending. Let the member exclude anyone involved, including an officer. Share only the chosen evidence in an encrypted report. Explain any identifying details or delivery metadata. Never attach a whole conversation or put the report in a public ballot.
- Show **Saved on this device**, **Delivered** and **Reviewed** separately. If nobody eligible can receive it, say so and keep it local. A mailbox holding a copy cannot count as a human review. Ask before sharing evidence with a replacement reviewer.
- A member subject to a pause sees its scope, reason, expiry and a private way to appeal to someone else. Give enough information to challenge the action while protecting bystanders. If safe review is impossible, let the pause expire. Neither withdrawing a report nor an appeal should require the accused person's permission.

## Narrow, recallable authority

The community elects a small reserve in advance under the usual voting threshold. A grant names its space, its deputies, the independent reviewers and its expiry. Loss of contact alone creates no authority. In the absence of a reserve, personal protections still work. A majority of the full electorate can replace an absent leader under the existing [governance rules](../GOVERNANCE.md). A minority cut off from the rest cannot install itself by counting only connected voters.

As a starting experiment, require two different deputies to agree on the same incident, rule, subject and deadline. Exclude the reporter, subject and other conflicts. Allow a posting pause in one space for **at most one hour**. End it sooner if the grant expires or an independent reviewer lifts it. Preserve reading, voting, appeal and private connections. A longer restriction or membership change would require its own ordinary decision with due process. Silence grants no extension.

Keep the emergency allowance spent for that person and space under the grant, even after the pause expires. A new accusation cannot keep the clock running. This trades off response to repeat disruptions against coordinated harassment by deputies. A fresh mandate needs an explicit decision and a record of prior action. If two deputies collude, they can still cause a wrongful pause. Small groups without two unconflicted deputies would rely on local controls and the usual vote.

## Learning from a review

An individual may come to trust someone's judgment in similar situations. Let a reviewer assess the evidence before seeing a deputy's recommendation whenever possible. Keep that comparison private, include cases where neither would intervene, count each case once and revisit it after an appeal. Do not award votes, an office or a stronger sanction. Agreement with a leader can also reward obedience. A deputy who challenges an abusive chair may be exactly who the community needs.

[Discourse's review queue](https://meta.discourse.org/t/managing-user-reputation-and-flag-priorities/123464) shows one way to use past flag decisions. Here the proposed use is feedback for the reviewer alone. [Mastodon's moderation tools](https://docs.joinmastodon.org/admin/moderation/) separate reports, actions and appeals. A distributed implementation also needs a plan for absent and conflicted reviewers.

## Reproduce the experiment

Run `node bench/deputies.mjs` in a checkout. The [model](deputies.mjs) projects one subject, one reporter and one grant from assumed authentic events. It uses a shared clock in minutes. It contains no real reports or user data.

| Fixture | Observed result |
| --- | --- |
| 3,000 report records plus duplicate support from a single deputy | No room-wide pause. Report volume gave no authority. |
| Two halves of a split, one eligible deputy on each | Neither side acted alone. The combined evidence allowed a pause until minute 80. |
| Six events including a replay, a later attempt and an independent release | All 720 delivery permutations converged. The release cancelled the pause even when it arrived first. |
| A branch knew only of a later action at minute 79 | At minute 85 it still restricted posting. Learning the earlier action at minute 20 ended the restriction. The original deadline had already passed. |
| Five invented cases with a consistently punitive leader and four reversals on appeal | Copying the leader matched five of five initial decisions and one of five final decisions. This is a counterexample to an agreement score, not a prediction of reviewer behaviour. |

A peer cannot enforce a decision it has never received. Even a correct merge cannot restore lost speaking time. Before using this with people, test clocks and replay after restart, grant changes, compromised deputies, detection of conflicts without disclosing reporters, report delivery and retention, and the ability to appeal during an outage. There is no guarantee of a common deadline across disconnected peers.
