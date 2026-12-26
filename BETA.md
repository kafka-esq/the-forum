# Common Room 1.0 · Private beta

**Start with three people who know each other, on three computers.** Try a group conversation that carries on when its founder leaves. Use made-up messages throughout. No shared host or online account is needed.

## Before you start

Use the same version on each computer and a trusted private IPv4 network, such as a home LAN or an existing private VPN. Each machine needs a reachable peer port, by default TCP 4201. Keep the browser interface on the same computer. Do not forward ports over the internet.

Choose a build, extract the whole archive and open a terminal in the extracted folder. The portable ZIP includes the application dependency. Keep a clean copy to give to others. **Never share your used folder, terminal link or data directory.** The portable version stores keys in a hidden `.relay` directory there by default.

| Action | Linux x64 bundle | Portable ZIP with Node.js 24+ or 22.13+ on 22.x |
| --- | --- | --- |
| Create a device or update an address | `./common-room setup` | `node peer.mjs setup` |
| Return to your group | `./common-room start` | `node peer.mjs start` |
| Start away from your network | `./common-room start --offline` | `node peer.mjs start --offline` |
| Rehearse with three local identities | `./common-room demo` | `node peer.mjs demo` |

If you have a source checkout, first install the locked dependency with `npm ci --ignore-scripts`, then use the portable commands. Stop a running peer with Ctrl+C before changing modes.

## Join once

1. Each person runs setup, opens their own private terminal link and chooses a name and reachable private address. A loopback address such as `127.0.0.1` stays on its own computer.
2. Give one organizer the signed address cards privately. Compare the full public keys through another channel, such as a call or in person. The organizer selects **I’m organizing a group**, adds all the other cards and distributes the same saved invitation to everyone.
3. Each recipient loads the invitation and checks the organizer’s public key separately. Verify one key per person. Reject an unfamiliar member or a duplicate person. The list is fixed. **Everyone**, including the organizer, joins and selects **Open Common Room**. Keep each terminal open.

Cards and invitations contain addresses and public keys. Every member can read group posts and signed votes. Each member gets one vote in new communities. A signature cannot tell whether two accounts belong to the same person.

## A first field trial

Choose one person to be the founder, one the sender and one the mailbox host.

1. **Establish a shared history.** Post a greeting in **General** and a topic on **Bulletin board**. Reply from a second computer. From **Governance**, have the founder create a community. Wait for all three to see it.
2. **Test consent.** The host opens **Mailbox**, enables holding encrypted copies and saves. In the founder’s mailbox settings approve the host for incoming mail. Keep all three online while these settings travel. Send a private test message from the sender to the founder and look for **Delivered**.
3. **Disconnect the founder.** Use the switch beside the founder’s name. The founder writes a second greeting while offline. The other two people should still be able to talk. Have the sender propose a change of leadership and the host vote yes. Those two votes form a majority.
4. **Hand off private mail.** Send a second private message to the offline founder. Wait for the stored confirmation. Stop the sender and restart the host. Bring the founder back while the sender remains away. The founder should see the host as the route. The host should clear its copy. Reconnect the sender and check the delivery receipt. Compare the election result and greeting on all three computers. Each greeting should appear once.
5. **Test a browser outage.** On a private browser profile enable **About → Keep public rooms offline**. Wait for the service worker to install. Stop the local peer, reload, and draft a reply to a shared post. Restart and unlock with the new link. Check the draft and send it manually. Clear the offline copy in **About** when finished.

If the local peer is running, it can sign group posts and queue private messages without a network. Without that process the optional browser copy holds up to 200 recent group posts and public drafts. Anyone using that browser profile can read them. A browser may evict its copy. Private mail requires the local peer.

## Recovery and limits

- **Peers cannot connect.** Check that everyone joined the same invitation, is online and selected an address reachable by the others. Some guest networks isolate devices. If an address changes, stop the peer, run setup and open **My network address**. Send the newly signed card privately to each member. Each runs setup and chooses **Update a member’s address**. Confirm the address separately. See [invitations](docs/invites.md).
- **Something important may disappear.** Save it before it expires. When only one unrelated holder remained and the author was offline, the lookup found 6 of 1,000 posts in [simulations with 3,000 peers](docs/recall.md). If no copy survives, the post is lost.
- **Moving devices.** Make an [encrypted backup](docs/backup.md) of a stopped peer. Restore only into a fresh directory. Keep the original offline. Reconnect and [check mailbox permissions](docs/backup-policy.md). A backup predating a withdrawal can temporarily restore an old permission.
- **Trust has limits.** A majority can control decisions. Reconnection can change a result. There is no automatic member expulsion or replacement for a lost key. Mailbox hosts see message metadata. Private messages lack forward secrecy if the recipient’s long-term key is compromised. There has been no independent security audit.

## Report what happened

For each failure, note the version, operating system, browser, group size, which peers were offline, the steps, expected result and observed result. Send the organizer a description privately. Leave out real messages, screenshots of terminal links, addresses, invitation files, keys, logs, profile folders and backups.

The [live trial](bench/Live.md) used separate stores and encrypted connections on one Linux computer. This beta is intended to find problems that emerge across real computers, operating systems and networks. See [CLI.md](CLI.md) for storage locations, upgrades and recovery.
