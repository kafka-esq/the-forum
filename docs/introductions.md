# Meeting someone in a private group

**Design proposal after 2.1.0.** These controls are not in the released client. See [what is private today](privacy.md). The founding [constitution](../CONSTITUTION.md) protects both the choice to be anonymous and the choice to remain in touch.

Imagine you recognise someone from a support meeting at the grocery store. You let them decide whether to say hello. You would never introduce them to a friend as “someone from my support group.” The client should show the same discretion.

## What name do you use here?

Ask that one question when someone joins. Show the answer as it will appear to other members before sharing it. Start with an empty field in a private group. Do not fill it from the address book or another community.

A community can express a preference on its invitation. A neighbourhood association might say “Please use the name your neighbours know you by.” A support group might say “Choose a nickname just for this group.” Pseudonyms are welcome by default. A community that needs to check eligibility can arrange a private introduction. Someone confirming “this person belongs here” needs no power to publish the person’s name. A name proves neither humanity nor uniqueness.

Keep one stable membership per admission. A display name change must preserve votes, restrictions, blocks and existing relationships. A new name cannot prove a second entitlement to vote. Human review of duplicate admissions remains necessary. A change in group policy must never expose a previous name or silently relabel past posts.

## If you ever want to talk

After a meeting you can offer someone your number and walk away. They decide whether to call. The app can give someone that choice without exchanging phone numbers.

1. **Offer to talk.** River selects Ash in the discussion. The preview says “Ash will see an invitation from River. They can reply whenever they like.” The offer contains only the name Ash already sees for River and a private way to reply. No free-form text, attachment, outside profile or tracking link. Members can turn offers off.
2. **Let it rest.** Ash can reply, dismiss or block. No read receipt, rejection notice, follow-up prompt or public activity. Just one pending offer per pair. Enforce limits on the receiving device, including after a restart. Someone delivering an envelope must never count as Ash accepting it.
3. **Reply as Ash.** A reply opens a private connection under the names they already know. Explain before sending that they can keep talking if either leaves the group. This single decision is enough. Neither person needs a second friend request or permission from a leader. End further contact from either side at any time.
4. **Share more only by choice.** Later, River might tell Ash a first name in conversation. That disclosure changes no other screen. Neither person's aliases, other memberships or mutual contacts are suggested. Meeting again somewhere else starts fresh unless both people choose to make a connection there.

If either person leaves before a reply, close the pending introduction once the membership change is known. Wait for membership confirmation before sending a queued reply. Only the recipient sees that it is waiting. A block overrides late delivery. After a reply, the two people need a route independent of the group to actually stay in touch. Leaving cannot retract information already delivered.

## What the implementation must prove

| Exercise | Required outcome |
| --- | --- |
| Two people meet in a second community. A third peer compares both rosters. | Names, public keys, contact cards, shared avatars and automatic profile suggestions supply no built-in cross-community link. Explain residual clues such as reused text, addresses and timing. |
| A locked screen lights up. A member looks at the group feed. | A generic notification reveals neither group nor sender. No public post, member list change, friend count, presence update or activity entry reveals the offer. |
| An offline recipient dismisses or blocks. A duplicate arrives after restart or a name change. | No repeated prompt or acceptance signal. Account for stale membership, replay and simultaneous offers before enabling this flow. |
| Ash replies, then the group disappears. | They can exchange encrypted messages again over an independent route using only their pair connection. A former group leader cannot sever it. |
| A mailbox helps with delivery. | Measure exactly what the mailbox can infer. If a route exposes the pair to another member, explain this before sending and allow cancellation. Never promise an invisible relationship. |

**Current gap.** Desktop membership cards and browser profiles reuse stable public identifiers. The hosted board keeps a separate identity by board ID in browser storage. Changing a label alone leaves a visible key. Current desktop mailboxes see both public IDs. A new private connection will need separate keys, a way to authenticate the transition and a route that works after departure. Avoid adding a public directory or a central identity provider.

## Precedents

- [SimpleX profiles and incognito connections](https://simplex.chat/docs/guide/chat-profiles.html) illustrate how to choose a separate identity before joining. Test what a second group actually sees.
- [Signal message requests and blocking](https://support.signal.org/hc/en-us/articles/360007060072-Block-numbers-usernames-or-groups) give the recipient the choice. Test silence as carefully as acceptance.
- [W3C guidance on identifier correlation](https://www.w3.org/TR/did-core/#did-correlation-risks) explains why separate identifiers must also avoid reusing identifying details. Compare complete records across contexts before promising separation.
