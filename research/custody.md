# Who gets to say whether another copy can exist?

Proposed addition to [Article X](../CONSTITUTION.md#x-collective-memory), open for discussion. These experiments leave the constitution and the live protocol unchanged.

> Those entrusted with its preservation derive no authority from that responsibility.
>
> A keeper may withdraw from that responsibility. No keeper may obstruct an authorized copy or use access as leverage.
>
> The exercise of power shall remain accountable for as long as its consequences endure.

A member should be able to say “I can’t keep doing this.” They should never be able to say “Withdraw your appeal or nobody else gets the minutes.”

A keeper who controls the only surviving copy already has leverage. The network cannot compel an offline computer to cooperate. The design has to prevent that dependence **before** the original leaves.

## What this means for the client

1. **Agree on the record.** Name the version, purpose, authorized readers, who may hold or replace copies, and when to review the commitment. An agreement to retain the decision about a ramp does not include every private exchange about it. Preserve relevant corrections and the route to challenge it.
2. **Make the first copies while the source is still here.** The source can supply willing, authorized holders separately. Confirm by retrieving and checking the exact record through different holders. A promise to store it, three files on one person's equipment or three devices linked to one host are weak grounds for relying on it. A successful read shows only what worked then.
3. **Let any willing authorized source supply a replacement.** The recipient must be eligible under the same agreement. Check the original signature, expected record ID, group context and authority separately. Where the agreement allows it, an authorized receiver can retain the verified copy immediately. No further approval, unique password, index or relay controlled by a departing keeper should stand in the way. A single operator controlling all the keys or discovery routes can still block access.
4. **Show gaps honestly.** “One copy reachable. Another is needed.” On a failed check, try other permitted sources within a budget. If none answer, show “No copy reachable right now.” Keep any remaining good copy through a voluntary handoff if its holder agrees. A flat battery and intentional refusal look alike. Silence alone is no finding of misconduct.
5. **Control the audience throughout.** A personal save never volunteers its owner. No index of private saves. Never use a wider audience as a fallback. An official under challenge must have no sole control over the decision, the route to an independent review or the means of reading the record. The affected person needs a usable record of the grounds and a way to challenge them. Sensitive exhibits need separate, restricted handling.

A volunteer can always leave. An ordinary post may fade. The group can end a commitment under the agreed rules. Keeping a decision reviewable does not require permanently publishing witnesses’ details. The consequence of losing the record behind an active restriction needs a separate governance decision. The experiment neither lifts nor extends a restriction on a failed lookup.

The [LOCKSS preservation network](https://www.lockss.org/use-lockss/how-lockss-works) periodically checks copies and arranges repair between peers. The [NDSA preservation guidance](https://www.ndsa.org/documents/Levels_v1.pdf) highlights independent control of copies. Here we must also consider control of the only practical route to them.

## Can another holder pass on the original?

Run `node research/handoff.mjs` in a checkout. [Five in-process peers](handoff.mjs) use the existing signed group post and request handlers. The author supplies two holders and goes offline. The first holder ignores the replacement’s request. The other holder supplies the replacement, then drops its own copy. The replacement serves a fifth member without asking the first keeper or author. The final signed file is byte-identical to the original.

The room handler refuses a nonmember request. The exported file itself is readable by anyone who receives it. The harness supplies membership, authenticated peer IDs, the post ID and the route. It tests copying under the current group rules. It provides no persistent storage commitment, confidential evidence channel or automatic discovery.

## What if the only route points at a keeper who refuses?

Run `node research/repair-routes.mjs` in a checkout. [The experiment](repair-routes.mjs) compares the existing author hint with trying one or up to three known holders in order. A disposable copy of the lookup module changes only the hint used to choose the next hop. Reply and author checks still use the original signer and all imported copies pass the normal verification code.

Each cell counts successes in **1,500 searches**. The final column gives mean additional query and reply frames per search in the same order. Failures count. Ordinary neighbour requests and subsequent gossip are excluded.

| First holders refusing | Author hint | First holder | Try up to three | Mean extra frames in each strategy |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 36 | 1,347 | 1,497 | 18.1 / 17.2 / 19.1 |
| 1 | 20 | 8 | 1,485 | 18.1 / 9.6 / 28.4 |
| 2 | 9 | 4 | 1,363 | 18.1 / 9.6 / 36.4 |
| 3 | 0 | 0 | 0 | 18.0 / 9.6 / 28.6 |

- Seeds 17, 42 and 121 each give 500 placements with 3,000 simulated peers. After a settled outage 2,400 are online. The author is away. A reader and three distinct holders are drawn from the online peers. All policies see the same placements and topology. Each trial starts fresh.
- Every strategy first asks immediate neighbours. A willing holder encountered on any path can answer, even if another holder is the target. A refusing holder supplies nothing and drops any request for this record. This explains occasional successes even when targeting a silent keeper. Each additional search has at most 20 outward hops and 20 returning hops. Trying three targets costs up to three such searches.
- All relays know the next intended holder in the experimental strategies. The model grants that knowledge for free, assumes the same roster throughout, clears lookup state between attempts and excludes congestion. It measures neither how a reader discovers a commitment nor the privacy cost, latency or ongoing overhead of maintaining it. It also gives every holder a working copy at the start. Actual availability in a community remains unmeasured.
- The signed transfer and routing experiments both passed on Node 24.24.0 and 26.15.1. The counts matched across versions. The 2.4 client still uses the [single author hint](../docs/recall.md).

**What remains to test.** Try a small, agreed set of volunteers known only to the appropriate group. Derive candidates for explicitly preserved records without tracking people's saves. Check stale rosters, exhausted storage, expiry, interrupted transfers, custodian withdrawal and a leader controlling the only route. Track how often an authorized reader can repair a missing copy without first reaching that leader. Compare with the [volunteer selection study](incentives.md) and test the [opportunity to be heard](review-queue.md) independently.
