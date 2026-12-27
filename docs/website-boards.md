# Follow public discussions

Read websites together on one device. When you want to reply, the original website opens at the right comment. You can use a different name on each site.

<img src="images/website-boards.png" width="354" alt="The reader shows a topic from Library events followed by one from Open studio. Each identifies its website.">

*The working reader at phone width. This example uses two fictional sites with local test posts.*

## Start reading

1. On a public board that offers **Follow this board**, copy the board address. Leave out invitations, credentials and links to individual posts.
2. In the standalone browser app, open **Website boards → Follow a board**. You can do this without creating a peer identity. Paste the address and choose **Preview board**. The app contacts that site directly.
3. Check the address, title and size. Choose **Follow this board** to keep a readable copy on this device. Repeat with another site.
4. Select **Refresh** to check all followed sites. Each board gets a turn in the list. Within one site, a new reply brings that topic back up. Filter by site or search the saved posts offline.
5. Open a topic and choose **Reply on board** under the post you mean. The original site opens in a separate tab. Check its address, audience and posting name. Only submit if you intend to post publicly. Approved-writer boards may require the operator to add your board key.

Choose **Manage → Remove board** to delete a subscription and its cached posts. Your posts and profile on the website remain there. If the site has changed hands or the reader cannot verify a refresh, check the source. A failed update leaves the previous local copy in place.

## Privacy and limits

- This list belongs to this browser and site. Anyone with that browser profile can see saved subscriptions and posts. Backups of your private conversations exclude the list.
- Opening or searching a saved list does not poll any sites. Preview and Refresh reveal requests, network address, cursor and potentially the reader's origin to the websites. Browser network policies may block a request.
- The reader omits cookies, referrer and invitation codes, refuses redirects and sends no posts. Opening a website is a separate visit subject to that site's own rules. Never enter credentials for a private group in the public reader.
- Each website controls its availability and order. Signature checks cannot establish a complete history or prove a person's identity. Going private later cannot recall copies already shared with readers.
- The reader accepts up to 10,000 posts or 16 MiB of rows per board. The local list holds up to 100 boards, 20,000 posts or 32 MiB across all sites. A refresh may be limited further by disk space.

## Try two independent boards locally

From the portable source or website kit, run these commands in separate terminals on one computer with Node.js 24 or later. Use **new, empty directories** for sample content. Publishing an existing private board this way would expose its past messages to anyone with access.

```sh
PORT=8091 BOARD_DATA=.sample-library BOARD_OPEN=yes BOARD_FOLLOW=yes BOARD_TITLE="Library events" node board/server.mjs
```

```sh
PORT=8092 BOARD_DATA=.sample-studio BOARD_OPEN=yes BOARD_FOLLOW=yes BOARD_TITLE="Open studio" node board/server.mjs
```

These examples use POSIX shell syntax. The servers listen only on loopback. Open `http://127.0.0.1:8091` and `http://127.0.0.1:8092`, then create a sample topic and reply on each. Open the browser app separately. Follow both addresses. Stop one site, add a reply on the other, refresh and check the saved topic on the unavailable site. Stop both. With a previously installed copy of the app, quit and reopen offline, then search for the reply.

See the [operator guide](../board/README.md), [public feed contract](board-protocol.md#public-following) and [independent Python reader](reader.md). Do not serve this documentation directory or either data directory.
