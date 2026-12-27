# Read a discussion from Python

The [terminal reader](../board/reader.py) is an independent example of the [website board API](board-protocol.md). It reads signed topics and replies without running any JavaScript, creating an account or writing to the board.

Use Python 3.10+ and the `cryptography` package. Run these commands from the repository root in a Python environment of your choice. The second command assumes you have started the [local example board](../board/README.md).

```sh
python3 -m pip install cryptography
python3 board/reader.py http://127.0.0.1:8090
```

For a remote board, supply its exact HTTPS origin, such as `https://discussion.example.org`. Check the address before entering any code. Private boards prompt once with input hidden. The reader refuses redirects, skips proxies and accepts plain HTTP only on localhost or 127.0.0.1.

## Read multiple public sites

To read the same two public sites as the [browser example](website-boards.md#try-two-independent-boards-locally), run the following command. Replace the addresses with your own.

```sh
python3 -B board/reader.py http://127.0.0.1:8091 --follow http://127.0.0.1:8092
```

Repeat `--follow ORIGIN` to add more sites. This mode never prompts for an invitation code. It requires a public feed on every site and verifies all sources before printing. Topics alternate by site in the order you chose. Each includes the source address and each message has an exact link for replying on the original board. The terminal never submits a post. The optional `--room` pins only the first site. Unlike the browser app, the terminal keeps no offline library. The command and output may remain in terminal history.

## Read one site

The first line gives the room ID. You can pin a known room by appending `--room` and the full ID to your command. A reply marked `#2 → #1` refers to the first row in this reading. Each display name is followed by the start of its signing key. Key prefixes and names are only visual hints.

Add `--threads` to put topics with the latest activity first. Replies appear beneath their parents, oldest sibling first. After eight levels the reader prints the exact depth to keep lines short. Row numbers still follow the original board order, so `#2 → #1` means the same thing in either view.

The reader verifies the event digest, both Ed25519 signatures, board identity, unique IDs and earlier reply targets before displaying any rows. It reads at most 10,000 posts and keeps them in memory. Terminal output may remain in scrollback. An operator can withhold posts and a valid signature alone cannot identify a human.
