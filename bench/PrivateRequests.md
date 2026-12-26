# Can someone with an older client help recover a post?

A 2.6 reader knew who might still have a copy. A 2.5 member received an ordinary private message with the post ID and instructions. The 2.5 member could supply the [signed file](../docs/find-post.md) without upgrading. The trial used two expired posts and kept the author offline throughout recovery.

| Check | Result per run |
| --- | --- |
| Members | 24 separate local profiles. After expiry, just one online peer had both originals. |
| First request | The reader and holder started with no link. The holder received the request directly and the reader received a receipt. |
| Second request | The holder disconnected. An approved mailbox stored the envelope, restarted and delivered it to the returning holder while the reader was offline. The reader got a receipt on return. |
| Privacy checks | Only the two participants’ final client views contained the private text. While the mailbox held the second request, its stored envelope exposed neither the requested post ID nor the message text. |
| Repeat confirmations | The reader’s second submission of each same request returned HTTP 409. Each participant had two messages. |
| File recovery | Both exact signed posts survived a reader restart. Repeating both restores added zero duplicates to the journal. |

The [exercise](PrivateRequests.mjs) used an even split between 2.6.0 and the extracted 2.5.0 portable kit, including both a 2.5 holder and a 2.5 mailbox. It also ran entirely on 2.6.0. All profiles ran in one Node process on one Linux x64 computer with separate storage, local HTTP APIs and real TLS loopback sockets. Node 24.24.0 ran both configurations. Node 26.15.1 repeated the mixed run.

## Reproduce

From a checkout with dependencies installed or the extracted current portable kit, run either command. Supply a trusted local kit for the second command because the test executes its code.

```sh
node bench/PrivateRequests.mjs
node bench/PrivateRequests.mjs /path/to/The-Forum-2.5.0-portable
```

The script advances the test profiles’ clocks by eight days to exercise expiration. It submits confirmed requests through `/api/request-post` and models a willing person returning a file by passing its bytes between the two file codecs in memory. A separate confirmation calls `/api/recover-post`. The member still has to choose to provide the readable file and use a private way to transfer it.

The trial says nothing about discovering an unknown holder, whether someone will help or how often devices on different networks can connect. Mailbox hosts see addressing and timing metadata. Group members may already know the post ID. The checks inspect application state on cooperating peers and cannot replace an independent privacy review.
