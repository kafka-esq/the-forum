<img src="docs/bridge.svg" width="238" align="right" alt="A footbridge over the river at sunrise">

# Common Room

A peer-to-peer social protocol for conversations that can outlive their host.

Members keep local copies of messages and exchange missing posts when they reconnect. A reader can follow the same conversation as a live chat or a threaded forum.

[One-page overview](docs/Common-Room-Overview.pdf) · [Founding constitution](CONSTITUTION.md) · [Protocol](PROTOCOL.md) · [Setup](CLI.md)

## See it work

Choose **Code → Download ZIP**, extract the folder, open **Common-Room.html**, then select **Run handoff**.

Sam starts a thread and disconnects. Alice replies, Bob receives the post, then Alice disconnects. When Sam returns, Bob passes along Alice’s original signed reply. Select **Inspect signature** to see which key signed it and which peer delivered it.

## Two ways to run the prototype

**Single-file simulation.** Open `Common-Room.html` in a current browser with Web Crypto and Ed25519 support. Use one tab. Select **Run handoff** for a five-step demonstration. Select **Inspect signature** at the end to see the original event. **Back to demo** restores your own posts. There is no build step.

The simulation runs three independent copies of the same event engine inside one browser page. The page controls all three demo keys. It queues frames in memory and never contacts another machine. It uses local storage when available, so clearing site data can remove its history. If your browser restricts files, run `python3 -m http.server 8000 --bind 127.0.0.1` in a folder containing only the demo file and open [the local demo](http://127.0.0.1:8000/Common-Room.html).

**Live local peers.** If you have the Linux x64 build, extract it and run `./common-room` in that folder. The executable includes Node.js. See [the quick start](packaging/START-HERE.txt).

To start from source, open a terminal in the project folder with Node.js 22+ installed and run

```sh
node peer.mjs demo
```

Open the three local addresses it prints. Each peer has a real TCP listener, its own keys, a separate on-disk history and a local web interface. The demo command runs all three in one process. The live version starts empty. For separate processes on different computers, use the public card setup in [CLI.md](CLI.md). Each device runs its own instance.

**Use sample text only.** This is experimental software. Peer traffic and local histories are unencrypted. Do not expose it to the public internet. Keep the private data directory on the original device.

## What to try

1. Sam posts a question under **runs**. Wait for Alice and Bob to receive it.
2. Switch Sam offline. Select Alice and use **Reply** on the question. Look for her reply on Bob’s device.
3. Switch Alice offline. Reconnect Sam. Her message appears with **Via Bob**. Select the shield to inspect the event.
4. Select **Forum** as Sam and **Chat** as Bob. The parent ID connects both versions of the conversation.
5. Try posting from both sides of a disconnect. Reconnect and compare the histories. Select **View log** to see the actual event IDs exchanged.

In live mode a switch disconnects the local peer only. Closing a browser tab leaves its Node process running. Posts persist when you restart. In the single-file simulation, each name selects a device and its switch controls the simulated connection.

## Design boundaries

- A fixed roster of two or three participants shares the two channels. Each person has one key in this version. Access to a key does not establish humanity, uniqueness, or who wrote the words.
- No central server, global chain, or vote orders the posts. Each peer keeps the valid events it has seen, and display order is a local choice. Honest peers holding the same set display the same order for a given view.
- Peers need a path to another authorized copy for catch-up. A post on a lost device that never shared it cannot be recovered. No delivery deadlines or emergency guarantees.
- Signatures cover immutable text and its reply reference. Delivery metadata is the receiving device’s local observation. A missing parent can arrive later.
- No dynamic membership, deletion, end-to-end encryption, human verification, moderation, discovery, Bluetooth or SMS. This prototype focuses on the exchange of text, on a trusted network.

## Build the Linux x64 executable

Use the [official Node.js v26.15.1 Linux x64 archive](https://nodejs.org/dist/v26.15.1/) on a compatible Linux x64 system. Extract it and point `NODE` at the absolute path of its `bin/node`. Keep the included `LICENSE` alongside the `bin` directory. The packaging script uses GNU tar, xz and sha256sum.

```sh
NODE=/absolute/path/to/node-v26.15.1-linux-x64/bin/node sh packaging/build-linux.sh
```

The script rebuilds both pages, runs the source tests, bundles the live interface and peer code, then extracts the archive into a temporary directory. It tests both the demo and three separate peer processes from that copy. On success, `dist/` contains the archive and its SHA-256 checksum. Only the packaging step needs this version of Node.

## Development

No third-party packages. `node build.mjs` generates both HTML pages from the source. `node --test` runs the test suite. The tests include a complete independent-process handoff on loopback using temporary identities. See [PROTOCOL.md](PROTOCOL.md) for the event format and three commands.

| File | Responsibility |
| --- | --- |
| src/core.mjs | Shared keys, signed events, validation, deduplication and sync |
| src/transport.mjs | TCP peer sessions with mutual identity checks |
| src/runtime.mjs | Local browser interface, disk journals, link lifecycle |
| peer.mjs | Command-line entry point, identities and public peer cards |
| src/simulator.js | Three isolated event stores linked by an in-page message queue |
| src/ui.js, src/shell.html, src/styles.css | Interface, thread grouping and guided handoff |
| Common-Room.html | Standalone demo, generated by the build |
| index.html | Local peer interface served by the Node runtime |
