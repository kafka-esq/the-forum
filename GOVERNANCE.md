# Who can replace the founder?

The founder chooses the initial government. The electorate can replace any leader, including the founder, without the incumbent’s permission whenever there are enough other voters for a majority. Losing office leaves the person’s posts, membership and connections intact.

## Creating a community

Choose **Governance → Create community** in the web app. Each charter creates a separate chat or message board within the current group. **Every member of the pinned group can post and vote from the start.** The founder chooses the first government. No founding officer can leave another group member off the ballot. The creator and each receiving device enforce this rule independently, even when an older client signs a narrower charter.

| Model | Starting officers | Who can put up a provisional notice? |
| --- | --- | --- |
| Representative democracy (default) | One designated voter, initially the creator unless another is chosen | The current representative |
| Direct democracy | None | Nobody. Notices need a full vote. |
| Council | Two or more voters, or one in a one-voter community | A majority of councillors |
| Founder-led | The creator | The current leader |

After creation, the two single-leader models have the same limited powers. The founder label identifies the original creator forever. It confers no permanent rights. Leadership can be replaced as a slate or removed entirely by switching to direct democracy.

**The threshold is floor(eligible voters ÷ 2) + 1.** With one voter that person decides. Two must agree on every binding change. Three require two, twelve require seven, and 3,000 require 1,501. Neither approval as a mailbox, storage contributions, social trust, activity nor the number of current connections adds a vote.

1. **Propose.** An eligible member can propose a new notice, a complete leadership slate, or a different model with its slate. A community saved under the old rules can also vote on an observer’s application. The proposer signs the first yes. Proposals appear under Governance independently of feed ranking.
2. **Vote.** Each eligible key can cast one signed public choice per proposal. Choices are visible to the group. A replay adds no vote. Opposite choices from the same key spoil that key’s ballot. Neither absence nor a spoiled vote reduces the required majority.
3. **Decide.** A proposal passes upon reaching the threshold. It is rejected when enough objections or spoiled ballots make passage impossible. The same author can try again after rejection. There is no clock-based time limit. Every successful motion starts a new revision. Unfinished motions on the old revision close and can be proposed again.
4. **Reconcile.** Each peer independently reconstructs the decision history from signed records. Competing proposals can each gather a majority on different replicas. Once merged, both are marked contested, the prior rules remain in force and voters can start a fresh round. A late conflicting ballot can also undo a narrow result and its later decisions. A passed result describes what the device can verify now. There is no irreversible settlement.

A leader-backed notice can appear immediately as provisional. If multiple notices have officer support, none takes provisional precedence. Members can reject a notice, approve its replacement or clear it with an empty notice. A majority-approved notice is protected against unilateral edits until leadership or model changes. Reaffirming the current model and the same officers preserves this protection. An approved notice stays visible after leadership changes unless superseded. Upgrade the whole group to 2.2 together. Earlier clients could release the protection after a vote that kept the same government.

## Who gets a vote?

Every new charter names the entire fixed set of member keys. Before joining, compare the roster with the people you expect in the group. A founder can still invite a different set of people to a separate group. Several keys may belong to a single person. This is a practical limit on eligibility in a private beta. It leaves the constitutional goal of one vote per person dependent on the people verifying invitations.

For example, suppose four neighbours establish a board. Three signatures are needed to replace the founder. If the founder disconnects, the other three can still elect a leader. If only two of them are reachable, the decision must wait. A long absence can prevent a legitimate change. Ballots are public within the group and may expose dissenters. See the [signed trial results](bench/Governance.md).

### Upgrading a community from v0.5

Full-roster charters continue to synchronize normally. A restricted charter survives **only on devices that already saved it** in their verified local decision logs. The program preserves those earlier results and identifies the community as legacy. The founder cannot switch on this exception in a command or send a record that claims to predate the upgrade.

An observer in that older community can sign a request to join the electorate. Existing voters decide whether to admit them. A signature from an observer carries no voting weight in that round, even if their application later passes. A signed record may be stored before its proposal arrives. During reconciliation each device checks eligibility against the relevant round.

A device that missed the original restricted charter cannot distinguish a late copy from an attempt to create one today. It refuses the charter, so the old room will be absent there. For a common starting point, use a **new community** with the full roster. Its posts and decisions start fresh. Keep the original archive for reference. Do not copy another participant’s identity or private files.

## What if nobody is available to review abuse?

The desktop group interface lets a member mute someone in a space locally. The [deputy experiment](bench/Deputies.md) tests short posting pauses and independent review. Reports, shared restrictions and appeals remain proposals.

## Constitutional goals still to implement

Article XI goes beyond this experimental implementation. The project still needs an admission process that can assess independent relationships, participation and time while protecting anonymity. Permanent office, expulsion and public exposure of history should never follow automatically from a provisional result. This version has no public directory, dynamic device admission, secret ballots, scheduled terms, automated sanctions, voter removal or binding appeals. Its officers control notices only.

Future versions could separate discovery, reading, joining and voting. Leadership could allow public access under a mandate. Opening a private community should require member approval and a fresh space without old posts, membership lists or private messages. Ballot rules should prevent an incumbent from expelling challengers. Delegation should remain off for leadership and voting rights.

## Evidence and analogies

Two ideas guided this change. Ostrom’s work suggests looking at who has a say in rules that affect them. Observations of group movement in baboons suggest testing what happens when several peers can initiate a change without a dominant individual. The [trial](bench/Governance.md) asks whether members can replace a disconnected founder. Neither analogy establishes a voting threshold or proves resistance to abuse.

- Ariana Strandburg-Peshkin and colleagues, [Shared decision-making drives collective movement in wild baboons](https://pubmed.ncbi.nlm.nih.gov/26089514/) (2015). Agreement among several initiators mattered more than rank in one troop. The analogy supports letting anyone propose a change.
- Elinor Ostrom, [Beyond Markets and States](https://www.nobelprize.org/uploads/2018/06/ostrom_lecture.pdf#page=15) (2009). Her research on shared resources highlights membership boundaries, participation in rulemaking and accessible dispute resolution.
- Aaron Shaw and Benjamin M. Hill, [Laboratories of Oligarchy?](https://doi.org/10.1111/jcom.12082) (2014). Across 683 wikis, larger contributor pools were associated with lower odds of adding administrators.
- The Python core team and community, [PEP 13, Python Language Governance](https://peps.python.org/pep-0013/#vote-of-no-confidence). A second member can support a recall motion. The council cannot expel members during that vote. Python uses a different removal threshold.
- Joseph Campbell, Alessandra Casella and colleagues, [Liquid Democracy. Two Experiments on Delegation in Voting](https://www.nber.org/papers/w30794) (2022, [manuscript](https://blogs.cuit.columbia.edu/ac186/files/2022/12/LD_manuscript.Dec18.pdf)). In both tasks, extensive delegation yielded less accurate group decisions than universal voting or optional abstention.
- Christoph Carl Kling and colleagues, [Voting Behaviour and Power in Online Democracy](https://arxiv.org/abs/1503.07723) (2015). In Germany’s Pirate Party, delegated power concentrated, though influential delegates often sided with the majority.
