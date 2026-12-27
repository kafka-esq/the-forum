# Carrying an update across a slow link

A Forum contact can write while disconnected and hand an update to someone who can reach the other person. The carrier needs to preserve a few lines of text. It has no role in deciding who belongs or what a signature means.

## Try it

1. Choose a nickname on each device and open **+ (Connect with someone)**. Choose **Exchange contact cards** on a site with forwarding or **Exchange without Wi-Fi** elsewhere, then **Share my card**. Exchange cards privately and check both codes through a trusted channel. A card includes visible profile information.
2. In the conversation details, select **Send encrypted update**. Under **Slow connection? Send less**, choose the last 1, 5 or 20 of your own messages across chat and board for this contact. Transfer the resulting numbered parts. A reply may precede its parent. Send a full update later to fill gaps.
3. The recipient can submit parts in batches and ask for the missing numbers. Keep that tab open until complete. After reconstruction the app checks the update and accepts each valid post once. Repeating a part or importing the complete file again should leave the conversation unchanged.

## Use your own carrier

With the portable source or Git checkout and Node.js, start with a single unfragmented contact card (`CRC2.`) or encrypted update (`CRP2.`). Send the lines by any route that preserves the ASCII characters. Here, the file stands in for the link.

```sh
node carrier.mjs split 160 < update.txt > parts.txt
node carrier.mjs join < parts.txt > original.txt
```

The join command writes a complete code plus a newline to standard output. With missing parts it writes their numbers to standard error, exits 2 and leaves standard output empty. Append the replacements to the original input and retry. Invalid input exits 1. Import the completed code into the intended browser profile. A successful join alone cannot authenticate the sender.

Each line is `R2.<id>.<part>.<total>.<check>.<data>`. Both digests use unpadded base64url. The ID encodes the first 12 bytes of SHA-256 of the entire original code. Part and total each have three lowercase base-36 digits, padded with zeroes, starting at 001. The check encodes the first six bytes of SHA-256 of the ASCII header through the dot after total, followed immediately by data. Split the code into consecutive chunks up to the line width minus 37. Width is 64–2048 characters, with 160 as the default. Limit one code to 2 MiB and 4,096 parts. The receiver rejects mixed transfers and conflicting copies. See [implementation](../src/courier.mjs) and [browser protocol](browser-protocol.md).

## Cost and limits

A test with “Meet at the footbridge.” produced **10 lines and 1,573 bytes** including line feeds. At a hypothetical 300 bits per second the bytes alone take about 42 seconds. Framing, setup and retries add time. A 160-character line is a size target. A carrier may bill for several segments, change the encoding, strip punctuation or impose different limits.

- Relays see transfer IDs, lengths, repetitions and timing. Contact cards are readable. Anyone can recalculate damage checks. The final client still needs to verify the signed contact and authenticate the sealed update.
- The adapter supplies framing and recovery. It does not provide a Bluetooth mesh, phone modem, SMS gateway, delivery guarantee or emergency service. No hardware or phone network was tested.
- Start a new adapter with a loopback and an interrupted transfer. Next, measure two physical devices with the network off, locked screens, low battery and interference. Expose cost and privacy before sending. Never silently downgrade to readable messages.

Compare [Briar’s transports](https://briarproject.org/manual/), [delay-tolerant bundles](https://www.rfc-editor.org/rfc/rfc9171.html) and [V.21](https://www.itu.int/rec/T-REC-V.21/en). These are design references. Common Room uses its own framing.
