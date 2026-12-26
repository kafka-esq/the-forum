# Move or recover an independent device

A backup preserves one joined device and the private keys that identify it. **Anyone with the file and its passphrase can act as you and read your stored conversations.** Keep the two separately. Only restore files you made and still trust. There is no password reset.

After restoring, [check who can hold mail for you](backup-policy.md). A newer signed withdrawal can be recovered once you reconnect to a peer that still holds it.

## Make a copy

1. Stop your independent Common Room peer with Ctrl+C. Use the same data home you used to join.
2. Choose a new file outside the device directory. The command refuses to overwrite an existing file.
3. Enter a long, unique passphrase twice at the hidden prompt. Store it in a password manager.

```sh
./common-room backup "$HOME/common-room.crbackup"
```

For a source installation, use `node peer.mjs` in place of `./common-room`. If you set `RELAY_HOME` when joining, set it to that same path for the backup command. Source and packaged builds have different default data locations.

Copy the encrypted file to private storage. Use a different filename for each snapshot. Keep your previous known-good copy until you have checked the new one.

## Restore into a fresh home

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

- Passphrases need at least 12 characters after trimming the ends, at most 1,024 UTF-8 bytes, and no control characters. Leading and trailing spaces remain part of the exact passphrase. Use the same spelling and Unicode representation for restore.
- For automation, redirect a single passphrase line from a trusted secret provider to standard input. A redirected backup accepts that line once. Never put credentials in arguments, environment variables or shell history.
- The combined device files may total up to 64 MiB. Each key file and card may use up to 4 KiB, contacts up to 4 MiB, and each journal up to 250,000 records with at most 1 MiB per line. The program reads the snapshot in memory. Key derivation alone uses about 128 MiB.
- Paths through symbolic links are refused. Input files must be ordinary files with a single hard link. Use a private local directory and keep other programs from modifying it during the operation.
- The program authenticates the entire backup before writing any recovered data. It checks keys, contacts, signed history and local archive authentication in a temporary private directory before installing `device`. A wrong passphrase or modified file leaves the existing profile untouched. After a power failure, a `.restore-*` directory may contain sensitive temporary data. Keep it private.

## Portable format v1

The clear header contains the UTF-8 bytes of `Common Room backup v1` followed by LF, a fresh 16-byte salt and a fresh 12-byte nonce. It is authenticated as additional data. Node’s [scrypt](https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback) derives 32 bytes from the UTF-8 passphrase with fixed N = 131072, r = 8 and p = 1. The header is followed by AES-256-GCM ciphertext and a 16-byte authentication tag. No untrusted archive parameter controls the derivation cost.

Plaintext starts with nine big-endian unsigned 32-bit lengths followed by the corresponding file bytes in order. The first four slots are required. A length of `0xffffffff` marks an absent optional slot. The order is `identity.json`, `private-keys.json`, `card.json`, `contacts.json`, `spaces.json`, `events.jsonl`, `governance.jsonl`, `mail.enc` and `memory.enc`. The format stores no filenames or directory paths.

Run `node --test test/backup.test.mjs` from the source tree for roundtrip, authentication, rollback, file boundary and CLI checks.
