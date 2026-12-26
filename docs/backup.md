# Move a desktop group account

A backup preserves one joined device and the private keys that identify it. **Anyone with the file and its passphrase can act as you and read your stored conversations.** Keep the two separately. Only restore files you made and still trust. There is no password reset.

After restoring, [check who can hold mail for you](backup-policy.md). A newer signed withdrawal can be recovered once you reconnect to a peer that still holds it.

## Save and check your backup

Use the original computer that runs your group. Linked screens, standalone browser pairs, practice rooms and hosted boards have no access to this backup. Browser drafts stay behind. Save any unfinished writing separately.

1. Choose **Settings → Back up or move → Quit for backup**. This disconnects linked screens. Close the tab and launch the desktop app as usual. Quitting alone saves no file.
2. Enter a long, unique passphrase twice. Select **Download encrypted backup**. Keep the downloaded `.crbackup` file in private storage and the passphrase somewhere else.
3. Choose **Check a backup** and reopen the file you actually saved. Enter the same passphrase. Look for **Backup checked** and your name. Keep your previous copy until this succeeds.

![Desktop setup with two passphrase fields, Download encrypted backup and Check a backup](images/backup.png)

The check reads the saved history and compares the signing identity to this profile. A match cannot tell you whether this was your latest backup or whether some earlier data was already missing. If you are staying on this computer, choose **Done → Open The Forum** to resume normal startup. If you are moving, **quit and leave this copy stopped**.

## On the replacement computer

1. Open The Forum with an unused data folder. Before entering a name, choose **Restore a backup**. If an account already exists, protect that account first. Use a fresh computer, a clean portable folder or the separate data directory described below.
2. Select the file, enter your passphrase and choose **Review backup**. Compare the name, group size and public key with the original. Cancel if anything differs. The review lasts five minutes.
3. Confirm that the original is stopped, then choose **Restore on this computer**. Desktop setup keeps the restored profile offline, including across restarts, until you choose **Open The Forum**. Check **My network address** first. If it changed, send each member your new signed card privately.
4. Check your recent posts, saved items and mailbox permissions. Previously queued messages can resume delivery. A restore does not revoke keys on other computers.

![Restore a backup with a local file picker, backup passphrase and Review backup button](images/restore.png)

If setup loses its connection before reporting the result, reopen the app on the replacement computer and look for **Profile restored**. Keep the original stopped. Never delete a device folder to force a retry.

## Command line for an existing group

The commands use the same version 1 file as desktop setup. A manual `start` command can connect directly. Check the saved address before starting.

### Make a copy

1. Stop your independent Common Room peer with Ctrl+C. Use the same data home you used to join.
2. Choose a new file outside the device directory. The command refuses to overwrite an existing file.
3. Enter a long, unique passphrase twice at the hidden prompt. Store it in a password manager.

```sh
./common-room backup "$HOME/common-room.crbackup"
```

For a source installation, use `node peer.mjs` in place of `./common-room`. If you set `RELAY_HOME` when joining, set it to that same path for the backup command. Source and packaged builds have different default data locations.

Copy the encrypted file to private storage. Use a different filename for each snapshot. Keep your previous known-good copy until you have checked the new one.

### Restore into a fresh home

Stop the original peer and leave it offline. Move the backup to the replacement computer. Choose a new local data directory that has no `device` subdirectory. An existing device, even an empty directory, blocks restoration.

```sh
export RELAY_HOME="$HOME/common-room-recovered"
./common-room restore "$HOME/common-room.crbackup"
```

Use this same `RELAY_HOME` whenever you start the recovered device. The restore command opens no peer connections. If your network address and port are unchanged, run `./common-room start` and open the fresh private link printed in your terminal.

If your address or port changed, update it first. For example, someone whose existing display name is River might run the following commands, substituting their own private address and peer port.

```sh
RELAY_PEER_PORT=4201 ./common-room init River 192.168.1.24
./common-room start
```

Send the new `River.address.json` privately to the other members. With their peers stopped, they run `./common-room address River.address.json` and restart. The address revision has to be newer than each recipient’s saved revision. If a member rejects a stale update, check whether you have a more recent snapshot.

**Never run the original and restored copies together.** Both can sign as the same voter. Independent histories can conflict, cause spoiled ballots or repeat pending deliveries. The process lock protects one local home only. A restore cannot revoke a lost or stolen signing key.

## What the file contains

The snapshot includes the signing identity, private messaging keys, public card and pinned contacts. It also includes any saved space declarations, public post journal, governance journal, local memory and mailbox archive. Mailbox data can contain pending encrypted copies held for other members. A restore returns to the snapshot date. Expiry rules apply again when the peer starts.

The backup omits browser drafts, cached app data, downloaded invitations, demo and mesh identities, temporary files and arbitrary files in the profile directory. It cannot recover posts forgotten before backup or guarantee that peers still hold anything created later. Protect the working profile with your operating system’s access controls and disk encryption. Backup encryption covers the portable file only.

## Limits and failure handling

- Keep setup private. Anyone who controls the setup link for a joined profile on this computer could choose their own passphrase and export a copy. The page sends the passphrase to the local setup process over loopback. Browser extensions, saved passwords, downloads and temporary files may persist independently of the app.
- Passphrases need at least 12 characters after trimming the ends, at most 1,024 UTF-8 bytes, and no control characters. Leading and trailing spaces remain part of the exact passphrase. Use the same spelling and Unicode representation for restore.
- For automation, redirect a single passphrase line from a trusted secret provider to standard input. A redirected backup accepts that line once. Never put credentials in arguments, environment variables or shell history.
- The combined device files may total up to 64 MiB. Each key file and card may use up to 4 KiB, contacts up to 4 MiB, and each journal up to 250,000 records with at most 1 MiB per line. The program reads the snapshot in memory. Key derivation alone uses about 128 MiB.
- Paths through symbolic links are refused. Input files must be ordinary files with a single hard link. Use a private local directory and keep other programs from modifying it during the operation.
- The program authenticates the entire backup before writing any recovered data. It checks keys, contacts, signed history and local archive authentication in a temporary private directory before installing `device`. A wrong passphrase or modified file leaves the existing profile untouched. After a power failure, a `.restore-*` directory may contain sensitive temporary data. Keep it private.

## Portable format v1

The clear header contains the UTF-8 bytes of `Common Room backup v1` followed by LF, a fresh 16-byte salt and a fresh 12-byte nonce. It is authenticated as additional data. Node’s [scrypt](https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback) derives 32 bytes from the UTF-8 passphrase with fixed N = 131072, r = 8 and p = 1. The header is followed by AES-256-GCM ciphertext and a 16-byte authentication tag. No untrusted archive parameter controls the derivation cost.

Plaintext starts with nine big-endian unsigned 32-bit lengths followed by the corresponding file bytes in order. The first four slots are required. A length of `0xffffffff` marks an absent optional slot. The order is `identity.json`, `private-keys.json`, `card.json`, `contacts.json`, `spaces.json`, `events.jsonl`, `governance.jsonl`, `mail.enc` and `memory.enc`. The format stores no filenames or directory paths.

Run `node --test test/backup.test.mjs test/recovery.test.mjs` from the source tree for roundtrip, authentication, rollback, file boundary and CLI checks. Run `python3 -B browser-tests/recovery.py` with Chromium and Playwright to exercise a move, including an interrupted confirmation.
