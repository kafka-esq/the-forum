# Exchange encrypted desktop mail with another implementation

For the standalone browser protocol, see [live conversations in Python](live.md) and [offline transfers](pocket.md).

An independent Python endpoint and the [desktop implementation](../src/private.mjs) exchange three private messages in each direction. Each endpoint creates its own disposable identity. Only public cards, signed envelopes and signed receipts pass through local pipes. A third JavaScript identity acts as the mailbox. It verifies each envelope and its application rejects opening mail addressed to someone else.

From the repository root, install the locked Node dependencies with `npm ci --ignore-scripts` if needed. The check uses Python 3, [cryptography](https://cryptography.io/en/latest/hazmat/primitives/asymmetric/ed25519/) for Ed25519 and a system [libsodium](https://doc.libsodium.org/public-key_cryptography/authenticated_encryption) shared library for authenticated boxes. The [independent file client](pocket.md) uses these dependencies too. Both run offline.

```sh
python3 -B interop/mail.py
```

Verified on Linux with Node 24.24.0, Python 3.12, cryptography 50.0.0 and libsodium 1.0.18. A successful run prints a PASS line and exits with status zero. Any mismatch fails the run.

Both sides derive the group from the roster and verify card proofs, envelope digests, signatures, decrypted text and receipt bindings. The samples cover a single byte, multilingual text with a newline and embedded zero byte, and 2,000 three-byte characters. The fixed timestamps allow reproducible [wire format](../PROTOCOL.md#private-messages) checks with fresh keys and nonces. Desktop test key files are created in temporary directories and removed after loading. No application profile is used.

This checks agreement between implementations for these examples. The Python endpoint is a test fixture. It omits production input handling, transport, live relay storage, policy and delivery expiry. For actual delivery logic run `node --test test/mailbox.test.mjs test/private-runtime.test.mjs`. These checks do not establish forward secrecy, device security or independent review.
