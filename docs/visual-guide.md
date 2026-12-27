# Planning the next issue with The Forum

Jules, Ravi and Maya put out *Field Notes*, a small independent magazine. Issue 12 goes to the printer on Friday. They need a place to agree on deadlines and check the proofs, even if the person who started the group goes offline.

These screenshots show the working desktop app and a linked browser with fictional people and messages. To begin with a friend in the standalone browser app, follow the [first conversation guide](first-conversation.md).

The three arches identify **The Forum**. The [protocol](../PROTOCOL.md) describes how compatible programs communicate. A different app or community can have its own name, icon and look.

## On the bulletin board

Jules posts the deadline on the **Bulletin board**. Ravi takes the photo credits and Maya takes the interview. Their replies stay with the original post. Maya saves it so she can check the deadline later.

![Maya’s bulletin board. Issue 12 is due at the printer by noon on Friday. Two replies divide up the proofing. A second topic explains how to credit the cover photo.](images/desktop-board.png)

At the top Maya can see who will read her reply. All three members can read the board. To write to Jules alone, she picks Jules under **Private messages**.

## On a phone

Maya links her phone to her computer. She sees the same board, saved topic and unread message. Ravi spots a date in a caption and asks about it in the **Field Notes** chat. Maya checks the archive and Jules corrects the proof. Whoever creates a space chooses whether it works as a chat or a board.

<p align="center">
  <img src="images/phone-inbox.png" width="40%" alt="Maya’s linked phone showing three group spaces, two private conversations and one saved post">
  &nbsp;
  <img src="images/phone-chat.png" width="40%" alt="Field Notes chat. Ravi asks if the station photo is from 1964. Maya confirms the year is 1963 and Jules offers to fix the caption.">
</p>

*Two views of the linked browser in a simulated phone viewport.* These captures use live peers on one computer. Physical phone testing is still ahead.

## When Maya closes her laptop

Each member runs a copy of the software called a **peer**. Peers keep local records and pass signed posts to one another. In this example Ravi and Jules can still talk over their own connection after Maya leaves. If everyone disconnects, the copies they kept can be shared again when they reconnect.

![Three members and four screens. Maya’s linked phone uses her computer. The three computers each connect to both others. Each member has one vote.](images/screens-and-peers.svg)

Maya’s phone needs her computer to fetch updates and send messages. The computer holds her keys and signs for both screens. If the editors set up a governed community in **Advanced view** and vote on a rule for future issues, Maya gets one vote across both screens.

To link a screen, Maya scans a one-time code, compares six digits and approves on her computer. [Setup currently requires private HTTPS](linked-devices.md). A link can be ended early and lasts at most 12 hours.

A **group invitation** includes a person in the initial roster. Adding someone to an established desktop group is still a limitation. A **device link** gives a screen access to your own account, including your inbox. Keep it private. Starting a separate one-to-one browser profile or using a hosted website board still creates a separate identity.

## When Jules is offline

Jules asks Maya where to collect the proofs, then goes offline. Maya replies privately. Her peer tries direct delivery first. If Jules has approved Ravi as a volunteer mailbox, his computer can hold an encrypted copy until Jules reconnects.

![Maya sends a sealed message while Jules is offline. Later Maya is offline and Ravi forwards the sealed copy to Jules.](images/mailbox.svg)

Ravi can see the sender and recipient IDs, timing and message size. His mailbox cannot read the text. A signed receipt confirms that Jules’s device stored the message. It tells Ravi’s software to remove the copy. It says nothing about whether Jules read it.

Without an available mailbox the message can wait on Maya’s computer. Delivery attempts expire after seven days. Group posts work differently. Members who forward them can read them. [Check who can read what](privacy.md) before writing.

## When someone needs a break

A member can [mute one space or pause incoming mail](personal-controls.md) without asking a group leader. These choices follow the account to its linked screens. Check the guide for a screenshot and instructions for undoing each choice.

## When an old topic disappears

[Find a missing post or reply](find-post.md) under **Saved posts**. Another group member can supply it even while the author is away. You can also restore a signed file after checking who will receive it.

## Follow a reply to a reply

In this separate example, two people are deciding on a route. Robin asks which entrance to use on the short trail. The question stays with the short trail, even though the north trail was already suggested. Selecting the quoted line jumps to the exact parent.

<img src="images/reply-branches.png" width="330" alt="Board in dark mode. A question about the entrance sits under the short trail reply, followed by the separate north trail suggestion.">

The two reports here mean the other profile announced a copy of those posts. They say nothing about who read them.

## Read several sites together

[Follow public boards](website-boards.md) from different sites. You can search them offline. To reply, open the original post on the website and check the audience there.

<img src="images/website-boards.png" width="350" alt="A public reading list alternates topics from two different sites.">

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
