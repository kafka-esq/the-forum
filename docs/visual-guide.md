# A night at The Forum

![Concept art of neighbours repairing bicycles together in a courtyard](images/repair-night.jpg)

*Repair night · AI-generated concept art.* The group screenshots below come from the working 2.2 private beta. The [illustrated backup guide](backup.md) shows the 2.3 desktop setup. The people and conversations are fictional.

Jules, Ravi and Maya share tools and a courtyard. They need a place to plan Thursday’s bike workshop that will keep working when the person who set it up closes their laptop.

Start with [two people making a plan](first-conversation.md) to see the first invitation on a phone-sized screen. The rest of this guide follows a separate desktop group.

## Before Thursday

Jules posts the plan on the **Bulletin board**. Ravi asks if his daughter can come. Maya replies and saves the topic. The time, place and replies stay together, even while the group talks about other things.

![Maya’s desktop showing two board topics, two replies about repair night and one unread private message](images/desktop-board.png)

At the top Maya can see who will read her reply. All three members can read the board. To write to Jules alone, she picks Jules under **Private messages**.

## At the workshop

Maya links her phone to her computer. She can see the same board, saved topic and unread message. **Repair night** is a chat, so when Ravi needs a wrench he can get a quick answer. The person creating a space chooses its format.

<p align="center">
  <img src="images/phone-inbox.png" width="40%" alt="Maya’s linked phone showing three group spaces, two private conversations and one saved post">
  &nbsp;
  <img src="images/phone-chat.png" width="40%" alt="Repair night chat. Maya points Ravi to the red toolbox. Later he reports his daughter patched her first flat.">
</p>

*Two views of the linked browser in a simulated phone viewport.* These captures use live peers on one computer. Physical phone testing is still ahead.

## When Maya closes her laptop

Each member runs a copy of the software called a **peer**. Peers keep local records and pass signed posts to one another. In this example Ravi and Jules can still talk over their own connection after Maya leaves. If everyone disconnects, the copies they kept can be shared again when they reconnect.

![Three members and four screens. Maya’s linked phone uses her computer. The three computers each connect to both others. Each member has one vote.](images/screens-and-peers.svg)

Maya’s phone needs her computer to fetch updates and send messages. The computer holds her keys and signs for both screens. If the group creates a governed community in **Advanced view**, each eligible key gets one vote across all its screens. To link a screen, she scans a one-time code, compares six digits and approves on her computer. [Setup currently requires private HTTPS](linked-devices.md). A link can be ended early and lasts at most 12 hours.

A **group invitation** includes a person in the initial roster. Adding someone to an established desktop group is still a limitation. A **device link** gives a screen access to your own account, including your inbox. Keep it private. Starting a separate one-to-one browser profile or using a hosted website board still creates a separate identity.

## When Jules is offline

Suppose Maya needs to tell Jules where to pick up a borrowed tool. Her peer tries direct delivery first. Jules has approved Ravi as a volunteer mailbox, so his computer can hold an encrypted copy if Jules is away.

![Maya sends a sealed message while Jules is offline. Later Maya is offline and Ravi forwards the sealed copy to Jules.](images/mailbox.svg)

Ravi can see the sender and recipient IDs, timing and message size. His mailbox cannot read the text. A signed receipt confirms that Jules’s device stored the message. It tells Ravi’s software to remove the copy. It says nothing about whether Jules read it.

Without an available mailbox the message can wait on Maya’s computer. Delivery attempts expire after seven days. Group posts work differently. Members who forward them can read them. [Check who can read what](privacy.md) before writing.

## When someone needs a break

A member can [mute one space or pause incoming mail](personal-controls.md) without asking a group leader. These choices follow the account to its linked screens. Check the guide for a screenshot and instructions for undoing each choice.

## When an old topic disappears

[Find a missing post or reply](find-post.md) under **Saved posts**. Another group member can supply it even while the author is away. You can also restore a signed file after checking who will receive it.

## Try it with someone

Use sample conversations on a trusted private network. Follow the [private beta walkthrough](../BETA.md) or see [what still needs testing](beta-checklist.md).

<details>
<summary>Recreate the screenshots from a source checkout</summary>

Use Node.js with npm, OpenSSL and Python with Playwright and Chromium installed. Run these commands from the repository root. The last command replaces the three screenshot files in `docs/images/`.

```sh
npm ci --ignore-scripts
npm run build
python3 -B browser-tests/screenshots.py
```

Set `CHROMIUM` to your browser executable if needed. The script starts three disposable peers on loopback, creates sample posts with a test clock and links a second browser using a temporary certificate. It captures the board at 1200 × 800 and both phone views at 384 × 800. New keys may change avatar colours. The two SVG diagrams simplify the connections for this example.

</details>
