# Finding one shared path

**Experimental browser branch only.** Ash sees offers from two volunteers. Mira sees offers from two different volunteers. One person on Ash’s list is working with one person on Mira’s. The friends have checked each other’s cards, but neither needs to know which volunteers are working together.

Each person chooses a saved contact and reviews up to three offers. Both must be present. Only the selected volunteers receive a request. If a connection is found, the friends still compare their fresh code and both approve before exchanging posts.

## One local list

The browser shows [one list](volunteers.md#finding-the-same-connection-on-different-lists) even when the friend sees fewer choices. It compares both types of six-digit label against the same input. The one-helper buttons still open a separate review. Only the explicitly checked two-helper routes enter path selection. Checking a route locks the filter until all checks are cleared. Ending a checked route invalidates the review.

## What a caller agrees to

Every selected volunteer can tell that the caller asked for help. Even a path that loses the race can briefly reserve a pair of volunteers and exchange encrypted setup traffic. Trying three paths can consume three offers. A helper sees its own connections, timing and traffic sizes. Helpers who compare observations may infer relationships. The caller does not transmit a list of the other paths.

A client should show the helper names before starting. State that every selected helper may see the attempt. Keep cancellation available. After the choice, show the selected local helper and the fresh comparison. If it fails, offer a new decision. There is no background search or silent switch.

The [earlier experiment](paired-helpers.md) establishes how each pair of volunteers offers help. They still need a prior private connection and independent consent. The search only considers offers that are already present. There is no public directory, discovery of strangers or dialing a supplied network address.

## Why the two screens agree

Both phones could pick different paths if each just used its first reply. The [caller adapter](path-choice.mjs) uses the existing case-sensitive order of the two endpoint IDs to break the tie. That determines who sends the first proposal. It has no effect on trust or future decisions.

1. Snapshot one to three different live offers, the two verified profiles and the private room. A copied or stale review cannot start the attempt. Within a client instance, allow only one active search or selected connection for this ordered pair.
2. Open an independent [encrypted exchange](../src/site-link.mjs) through each reviewed offer. Each has its own session, temporary origin and deadline. The endpoint with the higher ID sends AVAILABLE over each working exchange.
3. The endpoint with the lower ID proposes the first path on which it receives AVAILABLE. It retires the others and sends PICK only on this one. Its peer retires the other paths when it receives PICK and returns PICKED. The proposer answers COMMIT. Each control carries the full binding of its own exchange. None of these controls travel as a plaintext volunteer directive.
4. Only a confirmed choice can expose a comparison or accept READY. One side can reach comparison before the other. A lost confirmation can prevent completion. No event can be sent or received through the adapter before both READY decisions on that path. The application still verifies each signed post.
5. Stop after 20 seconds without confirmation. Check both clocks on access as well as scheduling the timeout. A path lost before a proposal may leave another approved choice available. After a proposal is accepted locally, losing it ends that attempt. Stopping, cancelling or closing it cannot resume a discarded path.

The [browser trial](volunteers.md#when-there-is-no-common-helper) binds choices to approved direct or personal site connections, rechecks the saved contact before starting and after selection, and attaches only after the comparison. The browser supplies both private room IDs to enable HAVE, WANT, NEXT and EVENT. The original one-room harness accepts only EVENT after approval. The guard against simultaneous attempts is local to one JavaScript module instance. It does not coordinate separate tabs or devices.

## Reproduce

Run from the trial checkout with locked Node dependencies, Python Playwright and Chromium available. Set CHROMIUM to the executable path when needed.

~~~sh
node --test research/path-choice-check.mjs
python3 -Bu browser-tests/volunteer.py
npm run build:web
python3 -Bu browser-tests/helper-search.py
~~~

The [adapter tests](path-choice-check.mjs) try every pair of nonempty subsets of three paths in opposite list order. They also exercise a silent helper, late packets, lost nomination and acceptance, explicit cancellation, stale reviews and one signed post.

The [interface scenario](../browser-tests/helper-search.py) uses eight synthetic profiles on a single machine. It exercises withdrawal while deciding, cancellation, two overlapping paths, a fresh comparison, private chat, a threaded board and all ten original direct connections.

The [browser checks](../browser-tests/volunteer.py) use isolated Chromium processes on one computer with scripted decisions. The six-process trial lets each person receive a different match first. The eight-process trial gives them three offers and asks each to choose two, with exactly one overlap. The test driver compares the chosen paths, checks that unused helpers stop forwarding before approval, verifies a signed reply and a larger batch, then withdraws the chosen path. It checks every original private link afterward. These exercises cannot establish real-world reach, independent security, accessibility or adoption.
