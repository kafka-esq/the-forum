# Mailbox permissions after restoring a backup

A [device backup](backup.md) records your mailbox choices at one point in time. Other members may still hold a later policy signed by your device. When the restored peer reconnects, it can learn those permissions again.

**Review Mailbox after restoring.** Let the peer reconnect to members who were present for your latest change. If you see a recovery notice, check who can hold your messages, whether you volunteer storage and how many copies you want. Save your choices to authorize the next revision. Keep the original device offline.

## How consent is preserved

Suppose an old backup approved Sam and Alice. Later you removed Sam and added Bob. The restored device learns your later signature from a neighbour. Alice is the only approved host on both lists. Sam stays removed. You can choose to approve Bob again when you review the settings.

| Setting | Automatic result |
| --- | --- |
| Approved hosts for incoming mail | Only peers approved in both signed policies |
| Volunteer to hold others’ mail | On only when both policies allow it |
| Target number of copies | The smaller target |
| Space limit, paused senders and local read positions | Remain local to the restored profile |

A stricter policy takes effect immediately after verification. The device drops held envelopes for which it no longer has permission and asks reachable senders to retry. Once a withdrawal reaches another participant, their own policy checks apply. A device cannot compel an absent peer to erase old copies.

## Synchronization

Peers still exchange pages of up to 128 `[owner, version]` pairs in `MAIL_HAVE`. A page can now include the receiving peer’s own stored revision. When it does, the sender includes the policy signature as the optional `ownerSignature` field on that page. This also identifies a disagreement if an offline edit after restoration reused a revision number.

An inventory or a signature hint can prompt a `MAIL_WANT`. Neither changes a permission. The owner checks the complete `MAIL_POLICY` record against the local group and signing identity before adopting any setting.

- If a higher signed revision already has exactly the safe settings, reuse it unchanged.
- If the two settings need to be combined, or if distinct signed choices use the same revision, the owner signs the intersection at one revision above both. It sends that correction to connected peers, including the peer supplying the other record.
- Identical and older policies produce no new revision. Ordinary sync still exchanges inventories. Untouched default LAN policies stay private until changed.

The authenticated local view includes `private.mailbox.version` and `private.mailbox.reconciled`. The second stays true across restarts after recovery until an explicit save. Clients should submit the displayed `version` to `POST /api/mailbox`. The peer rejects a stale version so an older form cannot silently undo a withdrawal. Legacy clients can omit the field.

## Limits

Recovery depends on an updated peer retaining and sharing the newer policy. A v0.6 peer understands the inventory pairs but can omit the owner’s entry. A conflicting revision with the same number may remain undiscovered until the owner connects to a peer holding that version. A restored peer can act on an old grant before it learns about a withdrawal. Check permissions even if there is no notice. Saving a policy cannot revoke a lost private key, and this process does not reconstruct missing private conversations.

Run the local regression checks from the repository root.

```sh
node --test test/policy-restore.test.mjs test/mailbox.test.mjs test/mail-routing.test.mjs
```
