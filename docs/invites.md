# Start a private group

Three people can exchange **one signed invitation** without contacting a directory or starting a server. The organizer collects public cards, returns the invitation and can then go offline. Each participant decides whether to join. Each computer keeps its own identity and contacts.

The current beta is for people who can reach each other on a trusted private network. Each participant runs one peer, and their web browser connects to that peer on the same computer. The invitation lists everyone’s names, public keys and network addresses in plain text. Share it only with the intended group. Agree on the participants before circulating their cards.

## Set up in a browser

Run `node peer.mjs setup` on each computer. With the Linux package, substitute `./common-room` for `node peer.mjs` in every command. Open only your own setup link. It grants control of your local profile.

1. Pick a name and your device’s private address. Use `127.0.0.1` only when all peers run on the same machine with separate ports and data directories.
2. Send your signed address card to the organizer. Confirm the public keys separately, for instance by comparing screens in person.
3. The organizer collects the other cards and creates an invitation. Distribute the **same invitation** to the whole group by QR code, copied text, a file or an email draft.
4. Before joining, check the full roster and compare the five blocks of the group code with every participant over a separate channel. You may also check the organizer’s full public key. Stop if any details differ.
5. Open your local peer. To start again after shutdown, run `node peer.mjs start` and use the new private link.

**In person**, choose **Show QR code**. On the receiving device, choose **Scan QR code** inside Common Room. You can use a camera or choose a saved image. If there are several squares, advance with **Next**. Keep them private. Compare the safety code before accepting.

**Without a camera**, copy and paste, save a file or choose **Email** to prepare a draft. Long invitations need a manual attachment. Check the recipient. The invitation can reveal names and local addresses to anyone with the email.

The organizer gains no voting privilege from signing an invitation. After connecting, create a community from **Governance** and choose the rules and the form of its home space.

## Update an address from the browser

Stop your peer. Run setup again and open **My network address**. Check your current private address and port, confirm and reissue the card. Share the new signed file privately with every member. This keeps your history and keys.

Each member stops their peer, runs setup, chooses **Update a member’s address**, previews the signed card and checks the new address directly with its owner before confirming. Only a newer revision for a known identity matches. The old invitation is no longer current. If you use a custom peer port, set `RELAY_PEER_PORT` before reissuing your card.

## The same steps in a terminal

Each participant runs only their own line, using their real address. These examples use three different computers.

```sh
node peer.mjs init Nia 192.168.1.11
node peer.mjs init Sasha 192.168.1.12
node peer.mjs init Jo 192.168.1.13
```

Each command exports a signed `.address.json` file and a legacy `.peer.json` file. Use the signed file for an invitation. Never share your private data directory.

Sasha and Jo send their signed cards to Nia. Nia checks their keys via a separate trusted channel and runs this command.

```sh
node peer.mjs invite Walks.invite.json Sasha.address.json Jo.address.json
```

Nia’s own card goes in automatically. The invitation command leaves existing files and pinned contacts alone. Everyone, including Nia, reviews the invitation.

```sh
node peer.mjs inspect Walks.invite.json
```

Check each participant’s name, address, port and signing key. In the next command, replace `NIA_PUBLIC_KEY` with the complete 43-character public key confirmed directly with Nia. Copying a key solely from an untrusted file defeats that check.

```sh
node peer.mjs join Walks.invite.json NIA_PUBLIC_KEY
node peer.mjs start
```

The first command verifies and pins the group locally without making a network connection. The second starts the peer and discovers the others using the supplied addresses. The invitation file is no longer required. Any two group members can connect while the organizer is absent.

## When a device moves

Stop that peer. On Sasha’s computer, repeat initialization using the same data directory and name. To change the peer port too, set `RELAY_PEER_PORT` for this invocation.

```sh
node peer.mjs init Sasha 192.168.1.27
node peer.mjs start
```

Send the new `Sasha.address.json` to the other participants. On each receiving computer, stop the peer, check the new address with Sasha and run the following.

```sh
node peer.mjs address Sasha.address.json
node peer.mjs start
```

The signed card must match an existing contact’s name and keys and have a newer revision. An old invitation cannot overwrite a changed endpoint. The revision comes from the saved local profile. After restoring a backup, reissue the card until its revision exceeds the latest one the group accepted. Reaching a new address may require updating private firewall rules.

## Limits and compatibility

- A saved peer profile has one fixed roster. A changed group needs separate profiles in separate `RELAY_HOME` directories. Keep the original profiles to retain their keys and history. Do not transplant old archives into the new group.
- A valid signature says which key signed a card. It makes no claim about unique people, human presence, consent to every possible use of a card or endpoint reachability. Invitations do not expire. Verify that an invitation is current before accepting it.
- An invitation is an offline address book. It contains no private keys or browser credentials. Someone who merely obtains a copy learns its contents but still lacks an invited peer’s private keys. Members may retain any public room posts they receive.
- The CLI accepts loopback, private-use, link-local and shared IPv4 ranges in the [IANA special-purpose registry](https://www.iana.org/assignments/iana-ipv4-special-registry/). An allowed address alone cannot establish trust. Keep the peer ports reachable only by your intended group. This release does not open router ports, run a rendezvous service or cross NAT on its own.
- Existing v0.2–0.5 groups can continue using their pinned cards. Repeat `init` with the same name and endpoint to issue a signed address card. Legacy `.peer.json` includes a signature over the keys only. Use it exclusively for the older manual `start` workflow after separately verifying the name and address. A v0.1 group must first back up its data, repeat `init` on every device, and provide every other peer’s new card to `start` once, preserving the old names, signing keys and addresses.
- The CLI accepts invitation files up to 4 MiB. The browser setup request limit is 2 MiB. Keep groups small while evaluating the beta.

## File formats for alternative clients

Sign the UTF-8 bytes of each array below using Ed25519. Arrays use compact JavaScript `JSON.stringify` encoding. Keys, proofs and signatures use unpadded base64url. The public signing key is `id`, and the public messaging key is `box`. A group’s organizer is its first card.

```js
// Previous key-binding proof
["common-room.box.v1", id, box]

// Signed address. Start revision at 1 and increment it on reissue.
["common-room.address.v1", id, name, host, port, box, proof, revision]

// Signed invitation. Preserve the order in the file.
["common-room.invite.v1", organizer, cards.map(c => [
  c.id, c.name, c.host, c.port, c.box, c.proof, c.revision, c.signature
])]
```

A card stores exactly the eight fields in the final inner array as named properties. An invitation stores exactly `type` (the string `common-room.invite.v1`), `organizer`, `cards` and `signature`. The recipient verifies every individual card, checks uniqueness of names, keys and endpoints, checks the organizer’s signature and either an independently supplied key or a group code compared by all participants, and compares its own entry and all existing pins before joining.
