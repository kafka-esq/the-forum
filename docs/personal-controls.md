# Decide who reaches you

You can take a break from someone even when no moderator is online. In a desktop group you can also keep one signed post for your own records. These choices work on the computer or an approved linked screen while it can reach that computer. Disconnecting the computer from the group still lets you change your preferences locally.

| What you want | What to choose | What happens |
| --- | --- | --- |
| Keep a single group post before hiding it | Message options → **Keep a signed copy** → **Download signed post** | Saves one readable JSON file. No report is sent. |
| Stop seeing someone’s posts in this space | Message options → **Mute** → **Mute in this space** | Hides their posts in this space and your feed. Other spaces, private messages and voting stay as they were. |
| Stop accepting someone’s private mail | Private conversation → **Conversation details** → **Pause incoming mail** | Earlier messages stay visible. You can still send. Messages waiting for you may arrive when you resume. |
| Reverse a choice | **Settings → Muted and paused** | Choose the person and space or the paused inbox, then confirm. |
| Check a signed file privately | **Settings → Check a signed post** | Reads the file in your browser. It adds nothing to a group, contact list or voting record. |

<img src="images/personal-controls.png" width="375" alt="Muted and paused on a narrow screen. Alice is muted in Repair night. Mail from Bob is paused. Each choice has a separate undo button.">

*The working 2.4 client with sample names in Chromium at a simulated phone width.*

## What other people see

No notification is sent to the person you mute or pause. A sender may infer something from a missing delivery receipt. While paused your computer can still receive encrypted delivery attempts. Other group members can see, quote or forward the original post. Someone copying its words into their own message can make that text visible again.

Your personal preferences apply to the account and its approved screens. The computer retains and may relay muted posts under the normal memory rules. A client that requests the raw group history can read them. An offline copy elsewhere can still contain older material until it reconnects and refreshes. Removing a cached copy cannot erase another device’s data.

If you were replying to a post when it became unavailable, your text stays attached to that reply. Sending is disabled. Unmute the author to resume if you still have the original. **Cancel reply** detaches the text. Check the audience before sending it as a new message or topic.

## Keep a record without starting a case

A saved post in The Forum stays in the group profile. A signed copy is a separate file. Keep the file private. Anyone who gets it can read the text and correlate its public identifiers. The text itself can include names or sensitive information. The file omits the roster, display names, other posts, private mail, local preferences and private keys. The file may identify a parent by its ID. The text of that parent stays out of the download.

To check a file with no account and no running peer, open the standalone browser client and choose **Check a signed post** before entering a name. Choose the original file. Only after the signature checks out can you reveal the signed text and inspect the public key, post ID, space ID, time and any parent ID. The checker displays some invisible controls as character codes. The file is unchanged.

- The signature binds the post to a key. It cannot identify the person at the keyboard, prove when it was sent or establish that a group received it. Different groups can use the same space ID.
- Compare the original conversation, including earlier replies and corrections. A valid excerpt can still mislead. No number of copies of one file supplies independent witnesses.
- The app offers no confidential case submission, automatic sanctions or appeal panel yet. A personal mute carries no authority over another member. Creating a case or exposing a person’s history requires separate decisions about consent, access and review.
- This export covers signed desktop group posts. Desktop private mail, standalone pair conversations and hosted website discussions are outside this action. The offline browser checker only reads the file you choose.

## For other clients

A file up to 16 KiB uses UTF-8 JSON without a byte order mark. Its two fields in order are `format` with the value `the-forum.record.v1`, then `event` with exactly `id`, `room`, `author`, `time`, `parent`, `content` and `signature` in that order. Use JavaScript JSON.stringify with no indentation or two spaces. A single final line break is optional. The reader also accepts CRLF. The [signed post](../PROTOCOL.md#public-room-posts) has its own canonical bytes. The file wrapper makes no additional signed claims.

The client validates the representation, post ID and signature locally before displaying the text. It never follows links in the file, fetches a missing parent, or imports the post as a network event. A browser without Ed25519 support needs an updated client environment to verify the file.
