# Run Common Room with live peers

Use Node.js 22 or newer. Run the commands in the unpacked project folder. There are no packages to install.

## Three peers on one computer

```sh
node peer.mjs demo
```

Open the three addresses the command prints in separate browser tabs.

| Peer | Local browser | Peer TCP port |
| --- | --- | --- |
| Sam | [http://127.0.0.1:4101](http://127.0.0.1:4101) | 4201 |
| Alice | [http://127.0.0.1:4102](http://127.0.0.1:4102) | 4202 |
| Bob | [http://127.0.0.1:4103](http://127.0.0.1:4103) | 4203 |

Each peer starts with its own identity and empty history. The three peers run in one Node process with separate TCP listeners, keys and journals. The browser controls the local peer. Closing its tab leaves the peer running.

1. Wait until all three are connected. Post a question in Sam’s **runs** channel and check that Alice and Bob see it.
2. Disconnect Sam using the online control. Have Alice reply to Sam’s question.
3. Wait until Bob displays Alice’s reply. Disconnect Alice. Reconnect Sam.
4. Compare Sam’s forum view with Bob’s chat. Sam receives the original reply signed by Alice through Bob. The sync log records the exchange.

Stop all three with Ctrl+C. Run the same command again to reload the saved conversations.

## Separate computers on a trusted private LAN

**Keep this prototype on a trusted network and use sample text.** The peers sign and verify the traffic. Anyone able to observe that traffic can still read it. No internet-facing port forwarding is needed. Other users of the same computer may be able to control the loopback API, so use your own computer.

Place a fresh copy of the project onto each computer. Never copy an initialized `.relay` directory between participants.

**1. Create one local identity per device.** Use the computer's own LAN IPv4 address in place of the example. Run only the matching command on each computer.

```sh
# Sam's computer
node peer.mjs init Sam 192.168.1.11
# Alice's computer
node peer.mjs init Alice 192.168.1.12
# Bob's computer
node peer.mjs init Bob 192.168.1.13
```

**2. Exchange the public cards.** Copy each generated `.peer.json` file to the other participants' project folders. Each card contains a display name, public key, address and port. Compare the public key with the one the participant's terminal printed, using a trusted channel. The first start pins the cards you supply.

**3. Start each peer.** On each computer, use the other two participants’ cards.

```sh
# Sam's computer
node peer.mjs start Alice.peer.json Bob.peer.json
# Alice's computer
node peer.mjs start Sam.peer.json Bob.peer.json
# Bob's computer
node peer.mjs start Sam.peer.json Alice.peer.json
```

Each person opens [http://127.0.0.1:4101](http://127.0.0.1:4101) on their own computer. All peers need matching rosters and access to one another on the peer TCP ports. The web interface listens only on loopback. The creator can exit using Ctrl+C while other people keep exchanging posts.

**4. Restart a peer** with `node peer.mjs start`. Its saved roster and key are reused. To update a LAN address, rerun `init` with the same name on that computer and distribute the updated public card. Restart the others with their full lists of contacts as in step 3. Version 0.1 accepts address changes while keeping membership fixed.

## Data and troubleshooting

- Local identities and plaintext history live under `.relay/demo/` or `.relay/device/` beside `peer.mjs`. Keep the entire directory private, including backups. The provenance field records which peer delivered a post first. The signature covers the post itself.
- To use a separate data folder, set `RELAY_HOME` before running the command. For example, on Linux or macOS use `RELAY_HOME="$HOME/common-room-test" node peer.mjs demo`.
- If a port is busy, stop the other instance or set `RELAY_WEB_PORT` and `RELAY_PEER_PORT`. Demo mode takes three consecutive ports in each range. For LAN peers the TCP port is recorded at initialization.
- Newly written posts can reach others only when a peer with a copy reconnects. Never remove the only copy of a peer's keys or unsynchronized posts.
- Run `node --test` to exercise the protocol, transport and local runtime. The runtime tests create temporary stores and run the handoff with independent processes on loopback.
