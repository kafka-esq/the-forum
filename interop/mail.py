"""Round-trip disposable desktop mail with the JS implementation. No network."""
import base64
import ctypes as c
import ctypes.util
import hashlib
import json
import secrets
import subprocess
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


def check(condition):
    if not condition:
        raise ValueError("Mail interoperability check failed")


# Use the system library's combined-mode NaCl box interface. All lengths are
# explicit, including for the embedded NUL in the second message.
library = ctypes.util.find_library("sodium")
if not library:
    raise SystemExit("Install the libsodium shared library to run this check.")
sodium = c.CDLL(library)
check(sodium.sodium_init() >= 0)
sodium.crypto_box_keypair.argtypes = [c.c_void_p, c.c_void_p]
for func in (sodium.crypto_box_easy, sodium.crypto_box_open_easy):
    func.argtypes = [c.c_void_p, c.c_char_p, c.c_ulonglong, c.c_char_p, c.c_char_p, c.c_char_p]
for name, size in (("publickey", 32), ("secretkey", 32), ("nonce", 24), ("mac", 16)):
    length = getattr(sodium, "crypto_box_" + name + "bytes")
    length.restype = c.c_size_t
    check(length() == size)


def box_keys():
    pk, sk = c.create_string_buffer(32), c.create_string_buffer(32)
    check(sodium.crypto_box_keypair(pk, sk) == 0)
    return pk.raw, sk.raw


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def decode(text, size=None):
    data = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    check(encode(data) == text and (size is None or len(data) == size))
    return data


def wire(fields):
    return json.dumps(fields, separators=(",", ":"), ensure_ascii=False).encode()


def digest(fields):
    return encode(hashlib.sha256(wire(fields)).digest())


def verify(fields, sender, signature):
    Ed25519PublicKey.from_public_bytes(decode(sender, 32)).verify(decode(signature, 64), wire(fields))


def body(group, e):
    return ["common-room.dm.v1", group, e["from"], e["to"], e["time"],
            e["ephemeral"], e["nonce"], e["cipher"]]


def ack(group, e):
    return ["common-room.received.v1", group, e["from"], e["to"], e["time"], e["id"]]


def receive(e, group, peer, me, secret):
    check(e["from"] == peer["id"] and e["to"] == me)
    check(digest(body(group, e)) == e["id"])
    verify(body(group, e), peer["id"], e["signature"])
    cipher = decode(e["cipher"])
    check(17 <= len(cipher) <= 6016)
    out = c.create_string_buffer(len(cipher) - 16)
    check(sodium.crypto_box_open_easy(out, cipher, len(cipher), decode(e["nonce"], 24),
                                      decode(e["ephemeral"], 32), secret) == 0)
    return out.raw.decode("utf-8")


def reply(text, group, peer, me, signing, time):
    pk, sk = box_keys()
    nonce = secrets.token_bytes(24)
    message = text.encode("utf-8")
    out = c.create_string_buffer(len(message) + 16)
    check(sodium.crypto_box_easy(out, message, len(message), nonce, decode(peer["box"], 32), sk) == 0)
    e = {"from": me, "to": peer["id"], "time": time, "ephemeral": encode(pk),
         "nonce": encode(nonce), "cipher": encode(out.raw)}
    fields = body(group, e)
    return dict(e, id=digest(fields), signature=encode(signing.sign(wire(fields))))


def receipt_fields(e):
    return {k: e[k] for k in ("id", "from", "to", "time")}


def run():
    signing = Ed25519PrivateKey.generate()
    me = encode(signing.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw))
    pk, secret = box_keys()
    card = {"id": me, "box": encode(pk),
            "proof": encode(signing.sign(wire(["common-room.box.v1", me, encode(pk)])))}
    expected = ["a", "Café 🌿\nНіч\x00end", "界" * 2000]
    script = Path(__file__).with_name("desktop.mjs")
    with subprocess.Popen(["node", str(script)], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as node:
        try:
            node.stdin.write(wire(card) + b"\n")
            node.stdin.flush()
            result = json.loads(node.stdout.readline())
            peer, relay = result["peer"], result["relay"]
            for entry in (peer, relay):
                verify(["common-room.box.v1", entry["id"], entry["box"]], entry["id"], entry["proof"])
            roster = sorted([[p["id"], p["box"]] for p in (card, peer, relay)])
            group = digest(["common-room.group.v2", roster])
            check(len(result["messages"]) == len(expected))
            replies = []
            for message, sample in zip(result["messages"], expected):
                text = receive(message, group, peer, me, secret)
                check(text == sample)
                receipt = dict(receipt_fields(message), signature=encode(signing.sign(wire(ack(group, message)))))
                response = reply(text, group, peer, me, signing, message["time"] + 100)
                replies.append({"receipt": receipt, "envelope": response})
            node.stdin.write(wire(replies) + b"\n")
            node.stdin.close()
            receipts = json.loads(node.stdout.readline())
            check(len(receipts) == len(replies))
            for sent, receipt in zip(replies, receipts):
                check(receipt_fields(receipt) == receipt_fields(sent["envelope"]))
                verify(ack(group, receipt), peer["id"], receipt["signature"])
            check(node.wait(timeout=10) == 0)
        finally:
            if node.poll() is None:
                node.kill()
    print("PASS  3 Node / Python round trips, 6 signed envelopes and 6 signed receipts")


if __name__ == "__main__":
    run()
