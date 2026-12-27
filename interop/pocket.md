# Exchange files with a browser from Python

For live conversation or offline work on an encrypted owner profile, use the [terminal client](live.md). The file-only example below uses a different profile directory.

The [Python client](pocket.py) can exchange [version 2 browser contact cards and encrypted updates](../docs/browser-protocol.md#file-exchange) without running JavaScript or connecting to a network. It supports a chat, a board and replies with one approved person per profile. Each new profile generates fresh signing and encryption keys. Different names alone cannot conceal reuse of an existing key.

**Use disposable profiles and sample messages.** The profile directory holds unencrypted private keys and the approved contact. Keep it outside the repository and any shared, synced or web-served directory. Protect the computer, backups, terminal history and screen. Only exchange the card and update files you explicitly create for sharing.

## Requirements

Use a POSIX system with private file permissions, Python 3.10 or later, a maintained release of [cryptography](https://cryptography.io/en/latest/) with the raw key APIs introduced in version 40, and a system [libsodium](https://doc.libsodium.org/public-key_cryptography/authenticated_encryption) shared library with `crypto_box_easy`. The script imports [mail.py](mail.py) from the same directory. Run the examples from the repository root, using a Python environment with those dependencies installed.

The Python client uses cryptography for Ed25519 signatures and X25519 key handling, and libsodium for authenticated NaCl boxes with a fresh 24-byte nonce per file. Both libraries are separate system dependencies. Review the [Apache or BSD licence choice for cryptography](https://github.com/pyca/cryptography/blob/main/LICENSE) and [libsodium’s ISC licence](https://github.com/jedisct1/libsodium/blob/master/LICENSE) before bundling either in another client.

## Continue your own browser conversations

Use [travel.py](travel.py) to carry your own profile between clients on a trusted POSIX device with the dependencies above, including libsodium secretbox. No network connection is necessary. This path accepts any number of saved pair contacts within the [backup limits](../docs/browser-protocol.md#owner-backup). It also supports existing three-person groups. A move keeps pending introductions, join decisions and records of groups you left or dismissed. Use the browser to make new membership decisions.

1. In the standalone browser client, [save and check your encrypted backup](../docs/first-conversation.md#move-your-browser-profile). Close the original app. Put the file in a private directory outside the repository and all shared or synced folders.
2. Run the first command below, changing the path to your own file. Type the recovery key at the hidden terminal prompt. **Keep the terminal private.** The output includes messages, contact names and full post IDs. Avoid session recording or shared scrollback.
3. Copy just the ID of the post you want to reply to. Replace `POST_ID` below. Enter your key and reply when prompted. Both output paths must be unused.

```sh
folder="$HOME/forum-private"
python3 -B interop/travel.py "$folder/The-Forum-Profile.forum" show
python3 -B interop/travel.py "$folder/The-Forum-Profile.forum" reply "$folder/updated.forum" --to POST_ID --update "$folder/reply.txt"
```

Only **reply.txt** is for the other person. It is an ordinary encrypted `CRP2.` update with one new reply. Omit `--update` and its path to keep the reply offline. The original stays unchanged. Keep **both .forum files and the recovery key private**. The new file uses the same key with a fresh nonce. Restore **updated.forum** into an empty trusted browser profile to continue. Keep only one copy active. If the update cannot be saved after the new backup was written, restore the new backup and share a normal message update from there.

## Continue a group

The browser and `travel.py` share the seven-field owner backup. Follow the previous backup and privacy steps and use `show` to find the exact IDs. Each active group shows its room ID, format, member IDs and signed posts. Compare names and codes before exchanging anything. Two rooms can have the same title. Replace each uppercase placeholder with a complete ID. The IDs and file paths may appear in shell history. Keep the recovery key out of commands and scripts.

```sh
python3 -B interop/travel.py "$folder/The-Forum-Profile.forum" show
python3 -B interop/travel.py "$folder/The-Forum-Profile.forum" reply "$folder/replied.forum" --to POST_ID --member MEMBER_ID --update "$folder/for-one-member.txt"
```

This signs a reply in the parent’s group. The private `replied.forum` keeps your whole profile and your new reply. **Only the .txt update is for the selected member.** It includes one signed reply and the earlier post’s ID. Everyone in the group can read that reply when it syncs. To keep the reply on this device until you move back to the browser, omit both `--member` and `--update`.

To receive a file, use your most recent backup as input. For a group update, supply its exact room ID. For a pair update omit `--room`. Each command below writes a new private file. Continue from that file and keep its key separate.

```sh
python3 -B interop/travel.py "$folder/replied.forum" receive "$folder/received.forum" --from-file "$folder/from-member.txt" --room ROOM_ID
python3 -B interop/travel.py "$folder/received.forum" receive "$folder/next.forum" --from-file "$folder/from-contact.txt"
```

The client checks the file, sender, room, roster and all signed posts before creating the next backup. Repeated posts add no extra copies. A group update cannot add a personal contact or admit members. Restore only the latest verified file into a fresh browser. Older backups can still act as you. You cannot revoke them.

The [cross-client trial](../browser-tests/group-travel.py) covers a move between two clients with the organizer offline, two boards sharing a name, a pending invitation, a departed room, a separate pair chat and a nested reply. In a full checkout with the test dependencies below, run `python3 -B browser-tests/group-travel.py`.

To repeat the mixed-version group check from the portable source directory, supply paths to trusted, extracted kits. In this example the conversation starts on 2.13, passes through its separate Python implementation, then continues in a fresh 2.12 browser. A reply from that older browser must reopen in the correct 2.13 board.

```sh
python3 -B browser-tests/group-travel.py ../The-Forum-2.13.0-website/web ../The-Forum-2.13.0-protocol-kit ../The-Forum-2.12.0-website/web
```

## Pair once

Choose a new directory in a private location. Use a separate working directory for exchange files. The commands refuse to overwrite an existing profile, contact or output file.

```sh
mkdir -m 700 "$HOME/forum-exchange"
exchange="$HOME/forum-exchange"
profile="$HOME/forum-river"
python3 -B interop/pocket.py "$profile" init River
python3 -B interop/pocket.py "$profile" card "$exchange/river-card.txt"
```

On the other device, open the card in the browser client using **Use an invitation → Choose a file**. Compare **all five groups** shown by the browser with the groups printed by the Python client, in person or over a separate trusted call. Only then approve. In the browser, choose **Exchange without Wi-Fi → Share my card → Save as a file**. Pass that file back privately as `their-card.txt`.

```sh
python3 -B interop/pocket.py "$profile" pair "$exchange/their-card.txt"
```

This verifies the signatures and previews the name and code. Ask the other person to read the five groups on their own card. If those groups match, substitute their actual uppercase groups for the example below. Stop if any group differs.

```sh
python3 -B interop/pocket.py "$profile" pair "$exchange/their-card.txt" --code "1234 5678 9ABC DEF0 1234"
```

## Send and read

Run a write command, type the sample message, press Enter and then Ctrl-D. The script reads UTF-8 text from standard input and removes one final newline. Each output includes one signed post for the approved contact. For chat, use this command.

```sh
python3 -B interop/pocket.py "$profile" write "$exchange/chat.txt"
```

To start a board topic, add `--board`.

```sh
python3 -B interop/pocket.py "$profile" write "$exchange/topic.txt" --board
```

Give the chosen update file to the browser user. They can open the conversation details, choose **Open their update** and review before adding messages. Ask them to choose **Send encrypted update** and share the saved file with you. Copy it to `incoming.txt`. A browser's full update can include both authors' earlier messages from both rooms.

```sh
python3 -B interop/pocket.py "$profile" read "$exchange/incoming.txt"
python3 -B interop/pocket.py "$profile" write "$exchange/reply.txt" --reply-to "$exchange/incoming.txt" --number 2
```

Replace `2` with the number beside the post in that exact incoming file. A reply inherits the original room. The reader verifies the approved sender, recipient, envelope and all signed records before printing anything. It displays duplicate IDs once per file, escapes terminal controls and marks an absent parent as missing. Reading the same update again shows the same records. This client keeps no local transcript, read state or receipt log.

## Limits and checks

- Protect each card like contact information. It exposes a name and public keys. A complete update exposes both signing IDs and file size. Long-term key exposure can reveal previously recorded files. Full device access can defeat local checks. The client has no independent audit.
- Use complete, unfragmented files. Live WebRTC, numbered carrier parts, QR codes, desktop groups, mailbox delivery, automatic synchronization and key recovery are outside this example. File exchange has no proof of recent delivery. Keep your original incoming files if you need to refer back to them.
- The [browser trial](../browser-tests/interop.py) uses an isolated localhost origin, Playwright and Chromium. Install the locked Node dependencies first if needed. Set `CHROMIUM` to an executable path or use Playwright's installed Chromium.

```sh
npm run build:web
python3 -B browser-tests/interop.py
```

Tested on Linux x64 with Python 3.12.16, cryptography 50.0.0, libsodium 1.0.18, Playwright 1.62.0 and Chromium 158. The cached web client reloads offline, exchanges cards and four signed posts with separate Python processes and restores a threaded reply. The trial also checks duplicate delivery, wrong profiles, a substituted contact file, malformed signed batches and input limits. This is one browser on one host.
