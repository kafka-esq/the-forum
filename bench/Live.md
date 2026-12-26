# Live peers on one host

With 60 independent peer instances, **all 1,593 expected remote copies of 27 public posts reached disk**. Fifteen peers wrote while disconnected. Thirty signatures left the original leader in office. The thirty-first replaced that leader while the founder was offline. When everyone returned, all 60 peers agreed on the same election result.

Each run used real TCP sockets on IPv4 loopback, TLS 1.3, a separate device directory and signing identity per peer, signed public events, persistent encrypted mail and the normal local HTTP API. All peers ran in one Node.js process on Linux. These are measurements of local integration. Internet latency, independent machine failures, concurrent operating system processes and physical device performance require separate trials.

## Reproduce

From the source repository, install the locked dependencies once and run the script. The default is 36 peers. Any even count from 30 to 60 works.

```sh
npm ci --ignore-scripts
node bench/live.mjs
node bench/live.mjs 60
```

The script binds loopback only, uses ports allocated by the OS and generates a fresh private group. It ignores existing profiles. Its JSON report contains aggregate observations with no capability links or private keys. The script exits with a failure if a check fails or convergence exceeds the 45-second wait for a step. It closes the peers and removes temporary profiles on normal completion or a caught failure. A machine needs sufficient descriptors for simultaneous HTTP listeners, peer listeners, TLS connections and local API calls.

## Recorded runs

| Observation | 30 peers | 36 peers | 60 peers |
| --- | ---: | ---: | ---: |
| Node.js | 26.15.1 | 24.24.0 | 24.24.0 |
| Initially connected public links | 58 | 79 | 166 |
| Peers writing while disconnected | 7 | 9 | 15 |
| Public links among remaining peers | 49 | 54 | 80 |
| Public links after recovery | 65 | 71 | 122 |
| Chat posts | 10 | 11 | 14 |
| Board posts including replies | 9 | 10 | 13 |
| Remote copies on disk / expected | 551 / 551 | 735 / 735 | 1,593 / 1,593 |
| Duplicate journal entries | 0 | 0 | 0 |
| Insufficient approvals | 15 | 18 | 30 |
| Approvals that replaced the founder | 16 | 19 | 31 |
| Replicas agreeing after reconnection | 30 | 36 | 60 |
| Private messages with a receipt / sent | 2 / 2 | 2 / 2 | 2 / 2 |
| Encrypted copies left in mailboxes | 0 | 0 | 0 |

A public link counts once when both endpoints report one another as neighbours. These are snapshots taken when the sampled graph first passes the connectivity check in each phase. Temporary routes can raise the count while connections stabilize. Private calls alone never count as public neighbours. Expected remote copies equal public posts multiplied by the number of peers other than the author. The script checks individual event IDs, authors, rooms, parent links and text in the journals.

### Elapsed time in milliseconds

| Phase | 30 peers | 36 peers | 60 peers |
| --- | ---: | ---: | ---: |
| Prepare profiles and join via signed invitation | 668 | 1,290 | 1,981 |
| Start peers and observe connected graph | 1,660 | 1,872 | 7,693 |
| Establish governed board and replicate first two posts | 366 | 613 | 848 |
| Direct message and signed receipt | 146 | 158 | 161 |
| Propagate mailbox consent and disconnect participants | 847 | 722 | 1,272 |
| Write on both sides and replicate among active peers | 318 | 355 | 630 |
| Propose, verify half, elect and converge among active peers | 787 | 982 | 2,069 |
| Deposit mail, restart relay and collect while sender is offline | 1,335 | 1,371 | 1,614 |
| Reconnect sender and observe receipt | 138 | 129 | 131 |
| Reconnect remaining peers and verify convergence | 1,556 | 964 | 1,197 |
| **Whole run through final checks, before cleanup** | **7,861** | **8,583** | **17,688** |

Each column describes one run. The script uses a monotonic clock and polls at intervals of at least 120 ms while waiting for a condition. Times include local API calls, verification, storage, scheduling, retries and polling. The total includes extra final checks. These figures do not estimate per-packet latency or predict scaling. Fresh keys and the current routing rotation change the connections between runs.

## What happens during the outage?

1. The founder opens a board. The group replicates a topic and a chat post. A participant privately messages someone outside their current connection list. The recipient records the sender as the direct source and the sender receives a receipt.
2. One member volunteers to host mail. The founder approves that member. The script waits for both signed policies to reach the designated sender’s encrypted snapshot.
3. One quarter of the peers, rounded down and including the founder, disconnect. Each writes a post locally. The remaining peers send five chat posts and five board replies. The test checks their journals before allowing anyone to reconnect.
4. The active group replaces the founder using a majority of the original electorate. The founder cannot supply a vote during this phase.
5. The sender deposits a private message for the founder, then disconnects. The relay stops and restarts from its own disk. The founder returns and receives the message from the relay while the sender stays offline. The relay clears its copy. The sender reconnects and receives a delivery receipt.
6. The remaining disconnected peers return. Every journal must contain each planned public event exactly once. Both private conversations must appear once per endpoint, with neither message in any bystander’s local API view. The test verifies final leadership on every peer.

The relay restart exercises persistence in a new runtime instance. All device directories remain on the same host. The two private messages exercise delivery paths, with no claim about sustained private messaging throughput or a formal security audit.
