# Who can replace the founder?

The founder chooses the initial government. The electorate can replace any leader, including the founder, without the incumbent’s permission whenever there are enough other voters for a majority. Losing office leaves the person’s posts, membership and connections intact.

## What v0.5 does

Choose **Governance → Create community** in the web app. Each charter creates a separate chat or message board within the current group. Everyone in that group can post. Everyone starts with voting rights by default. The founder can designate some members as observers at creation. Check the list before relying on a vote.

| Model | Starting officers | Who can put up a provisional notice? |
| --- | --- | --- |
| Representative democracy (default) | One designated voter, initially the creator unless another is chosen | The current representative |
| Direct democracy | None | Nobody. Notices need a full vote. |
| Council | Two or more voters, or one in a one-voter community | A majority of councillors |
| Founder-led | The creator | The current leader |

After creation, the two single-leader models have the same limited powers. The founder label identifies the original creator forever. It confers no permanent rights. Leadership can be replaced as a slate or removed entirely by switching to direct democracy.

**The threshold is floor(eligible voters ÷ 2) + 1.** With one voter that person decides. Two must agree on every binding change. Three require two, twelve require seven, and 3,000 require 1,501. Neither approval as a mailbox, storage contributions, social trust, activity nor the number of current connections adds a vote.

1. **Propose.** An eligible member can propose a new notice, a complete leadership slate, a different model with its slate, or an application for voting rights. The proposer signs the first yes. Proposals appear under Governance independently of feed ranking.
2. **Vote.** Each eligible key can cast one signed public choice per proposal. Choices are visible to the group. A replay adds no vote. Opposite choices from the same key spoil that key’s ballot. Neither absence nor a spoiled vote reduces the required majority.
3. **Decide.** A proposal passes upon reaching the threshold. It is rejected when enough objections or spoiled ballots make passage impossible. The same author can try again after rejection. There is no clock-based time limit. Every successful motion starts a new revision. Unfinished motions on the old revision close and can be proposed again.
4. **Reconcile.** Each peer independently reconstructs the decision history from signed records. Competing proposals can each gather a majority on different replicas. Once merged, both are marked contested, the prior rules remain in force and voters can start a fresh round. A late conflicting ballot can also undo a narrow result and its later decisions. A passed result describes what the device can verify now. There is no irreversible settlement.

A leader-backed notice can appear immediately as provisional. If multiple notices have officer support, none takes provisional precedence. Members can reject a notice, approve its replacement or clear it with an empty notice. A majority-approved notice is protected against unilateral edits until leadership or model changes. An approved notice stays visible after leadership changes unless superseded.

## Who gets a vote?

A signed charter names the initial electorate. An observer must sign an application. Existing voters then decide whether to admit them. The candidate cannot vote on admission. Changes apply to subsequent rounds. All voters in a round see the same denominator even during an outage. The group’s underlying list of permitted device keys stays fixed.

**A voting key is not proof of a unique human.** Several approved keys controlled by one person can still count separately. A founder who starts with a small electorate can exclude most members from power. A long absence can block a legitimate majority. Public ballots can expose dissenters. Check the [stress results](bench/Governance.md) before judging where this approach fits.

## Constitutional goals still to implement

Article XI goes beyond this experimental implementation. The project still needs an admission process that can assess independent relationships, participation and time while protecting anonymity. Permanent office, expulsion and public exposure of history should never follow automatically from a provisional result. The prototype has no public directory, dynamic device admission, secret ballots, scheduled terms, automated sanctions, voter removal or binding appeals. Its officers control notices only.

The design proposal for later versions separates discovery, reading, joining and voting. A group can start by invitation. Leadership could allow public access under a mandate. Opening a private community should require member approval and a fresh space without old posts, membership lists or private messages. Ballot rules should prevent an incumbent from expelling challengers. Delegation should remain off for leadership and voting rights.

## Evidence and analogies

- Ariana Strandburg-Peshkin and colleagues, [Shared decision-making drives collective movement in wild baboons](https://pubmed.ncbi.nlm.nih.gov/26089514/) (2015). Agreement among several initiators mattered more than rank in one troop. The analogy supports letting anyone propose a change.
- Elinor Ostrom, [Beyond Markets and States](https://www.nobelprize.org/uploads/2018/06/ostrom_lecture.pdf#page=15) (2009). Her research on shared resources highlights membership boundaries, participation in rulemaking and accessible dispute resolution.
- Aaron Shaw and Benjamin M. Hill, [Laboratories of Oligarchy?](https://doi.org/10.1111/jcom.12082) (2014). Across 683 wikis, larger contributor pools were associated with lower odds of adding administrators.
- The Python core team and community, [PEP 13, Python Language Governance](https://peps.python.org/pep-0013/#vote-of-no-confidence). A second member can support a recall motion. The council cannot expel members during that vote. Python uses a different removal threshold.
- Joseph Campbell, Alessandra Casella and colleagues, [Liquid Democracy. Two Experiments on Delegation in Voting](https://www.nber.org/papers/w30794) (2022, [manuscript](https://blogs.cuit.columbia.edu/ac186/files/2022/12/LD_manuscript.Dec18.pdf)). In both tasks, extensive delegation yielded less accurate group decisions than universal voting or optional abstention.
- Christoph Carl Kling and colleagues, [Voting Behaviour and Power in Online Democracy](https://arxiv.org/abs/1503.07723) (2015). In Germany’s Pirate Party, delegated power concentrated, though influential delegates often sided with the majority.
