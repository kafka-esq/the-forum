# Can another member help two people connect?

Imagine River and Robin can each reach Maya, but they cannot reach one another. Maya can offer a temporary path between the two links. River and Robin already know and have checked one another’s contact cards. They still decide whether to talk. Helping gives Maya no membership, vote or right to keep the conversation.

**Research experiment.** The installed client does not volunteer anyone’s device. No public directory, address service or default relay has been introduced.

## Three different jobs

| Job | What a peer could do | What it needs |
| --- | --- | --- |
| Help two people meet | Match their temporary requests | Both people need a way to reach the same helper |
| Carry a live conversation | Pass opaque packets between two existing links | Both links must be open, and the helper must agree |
| Hold something for later | Keep an encrypted copy until the recipient returns | Separate permission for storage and a retrieval path. This experiment holds no offline mail |

[BitTorrent’s distributed directory](https://www.bittorrent.org/beps/bep_0005.html) separates finding a peer from obtaining the file. For a private conversation, publishing who is looking for whom would defeat part of the purpose. Here we start from two existing private links. How people find a mutual helper without giving an observer a list of contacts remains open.

## What the experiment checks

Run from a checkout with the locked dependencies installed.

```sh
npm run build:web
node research/reachability.mjs
node --test research/volunteer-check.mjs
python3 -Bu browser-tests/volunteer.py
```

The first program exhausts small sets of possible conditions. With three known helpers there are eight ways they can be online or offline. If all three can introduce the pair, seven states have a possible introduction. If only one can forward and direct traffic is blocked, only four states have a live route. These are counts of synthetic states. They say nothing about the likelihood of a given state. If the two people are never online together, there is no live path.

The second program passes real encrypted Forum traffic over two in-memory links. It uses the existing site-link exchange at the endpoints. The volunteer matches opaque slots for one approved pair. It cannot request a new destination. A large packet fits in two ordered pieces. The tests exercise reordering, loss of a connection, repeated pieces, cancellation, expiry and capacity limits.

The third check needs Playwright and Chromium. Set CHROMIUM to the executable path if needed. It opens three independent Chromium processes and connects each endpoint to the volunteer over a real, signed WebRTC connection restricted to loopback. Linux runners can add `--same-host` when Chromium chooses a private adapter. In that mode each signed description must use only loopback or exact private IPv4 addresses the kernel lists as local and routes over loopback. The test supplies contact pins and simulates approval. It runs two separate trials.

1. **Introduce and leave.** The helper matches six encrypted requests from the existing meeting exchange. The two people check the signed offer and answer against the contacts they already know. The helper’s browser exits. Only after both links to it close do the two people approve their new direct link and exchange a signed post and reply. This needs an independent direct route. The temporary offer allows six requests, one waiting row, one minute and 180,000 budgeted bytes. A lost round can require a fresh offer. This small budget bounds the work, but cannot tell the helper what is inside encrypted rows.
2. **Stay and carry.** No direct channel joins the endpoints. The helper carries a separate encrypted session. The test verifies 22 signed posts, including a reply and a batch that needs both pieces. Dropping one leg stops delivery.

Both trials block posts after only one person approves. Neither trial discovers strangers, exercises the shipping interface or tests separate physical networks. No volunteer is selected automatically. An invitation can tell people where to start, but they still need to reach the helper.

A helper sees its two neighbours, sizes and timing. It can obstruct delivery or retain traffic. Endpoint approval and identity checks remain necessary. The tests do not establish anonymity or resistance to colluding observers.

## What if each person uses a different site?

The last two cases in `research/volunteer-check.mjs` start two independently bound site relays on this computer. River can use one, Robin the other. A volunteer maintains an approved, encrypted link to each of them using a single program. The two sites have no configured route to each other. Only the volunteer has connections on both sites. The people already have each other’s verified contact details.

River approves first. Sending remains blocked until Robin approves. One signed post and one signed reply pass in opposite directions. Each endpoint verifies the author, room and reply relationship. The helper handles opaque rows. The test then shuts down one relay. Both endpoints lose their path. The other case shuts down the opposite relay. No alternate destination is contacted.

These two cases use real HTTP on loopback, one Node process, distinct ports, generated keys and simulated approvals. They exercise the existing site-link and volunteer code. The test supplies both routes, the volunteer and a common context name under `.invalid` that is never looked up. This is a stand-in for an agreed protocol context. It is not a web address for a client to contact. Two independent websites do not automatically share a browser profile. The regular client cannot yet act as this bridge.

This arrangement still needs both relays. It demonstrates a participant connecting two otherwise separate paths. It provides no evidence about public reachability, finding a volunteer, anonymity, or a bridge surviving the loss of either of its links.

## Limits of an offer

- The experiment takes two distinct authenticated, private link handles from a trusted adapter. It requires a local decision to create a lease. An incoming message cannot name the destination.
- The lease lasts up to five minutes. It admits up to four unmatched requests, a twenty-second wait, 512 requests and a 4 MiB budget counting each serialized row twice. Framing and network overhead are extra. All are experimental limits on one offer.
- Closing a link or withdrawing the offer clears unmatched traffic. Timeouts and retries need to stay visible. No automatic fallback should contact a different person.
- Before client integration, define how a user offers help without disclosing contacts, how a request is scoped and withdrawn, and how to share a total device budget across offers. Test sleep, metered connections, power use and abuse on separate networks. Review the design independently before any wider use.

A working helper cannot solve first contact from an empty address book. A private invitation can supply a starting point. Communities should be free to maintain more than one route, including direct and offline alternatives.
