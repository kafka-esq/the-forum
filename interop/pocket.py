"""Offline client for one approved Forum browser contact. See pocket.md."""
import argparse
import ctypes as c
import json
import os
from pathlib import Path
import secrets
import stat
import sys
import time
import unicodedata

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey

from mail import decode, digest, encode, sodium, verify, wire

CARD = "common-room.pocket.contact.v2"
UPDATE = "common-room.pocket.exchange.v2"
GROUP_UPDATE = "common-room.pocket.group-update.v1"
LIMIT = 2097152
SPACE = "\t\n\v\f\r \xa0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff" + "".join(map(chr, range(0x2000, 0x200b)))


class Refuse(Exception):
    pass


def require(ok, why="Invalid or damaged file."):
    if not ok:
        raise Refuse(why)


def unique(pairs):
    record = dict(pairs)
    require(len(record) == len(pairs))
    return record


def parse(raw):
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)


def load(path, limit, private=False):
    # Do not follow links, block on named pipes, or read an unlimited input.
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as source:
        info = os.fstat(source.fileno())
        require(stat.S_ISREG(info.st_mode))
        if private:
            require(info.st_uid == os.getuid() and info.st_nlink == 1 and info.st_mode & 0o077 == 0,
                    "Check permissions on your private profile files.")
        data = source.read(limit + 1)
        require(len(data) <= limit, "File too large.")
        return data


def save(path, data):
    # Exclusive creation also protects the original pin from a concurrent pair.
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as output:
        output.write(data)
        output.flush()
        os.fsync(output.fileno())


def signed_code(prefix, payload, signer):
    record = wire([payload, encode(signer.sign(wire(payload)))])
    return prefix + encode(record).encode("ascii")


def unpack(data, prefix, domain, *, strict=False):
    raw = data.strip()
    require(raw.startswith(prefix))
    encoded = decode(raw[len(prefix):].decode("ascii"))
    entry = parse(encoded)
    if strict:
        require(encoded == wire(entry))
    require(type(entry) is list and len(entry) == 2)
    body, signature = entry
    require(type(body) is list and len(body) == 5 and body[0] == domain)
    require(all(type(field) is str for field in body) and type(signature) is str)
    return body, signature


def check_name(name):
    require(type(name) is str and 1 <= len(name) <= 64 and name.strip(SPACE) and
            not any(unicodedata.category(ch) in ("Cc", "Cs", "Zl", "Zp") or
                    ch in "\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"
                    for ch in name), "Invalid display name.")


def display(text):
    # Quote untrusted names and keep control and bidi formatting out of terminals.
    quoted = json.dumps(text, ensure_ascii=False)
    return "".join(ch if ch.isprintable() else ascii(ch)[1:-1] for ch in quoted)


def label(card):
    _, ident, name, _, _ = card
    code = decode(ident, 32)[:10].hex(" ", 2).upper()
    return display(name) + "  " + code


def validate_post(record, rooms, members):
    require(type(record) is dict and record.keys() ==
            {"id", "room", "author", "time", "parent", "content", "signature"})
    room, author, at = record["room"], record["author"], record["time"]
    parent, text = record["parent"], record["content"]
    require(room in rooms and author in members)
    require(type(at) is int and 0 <= at <= 8640000000000000)
    if parent is not None:
        require(type(parent) is str)
        decode(parent, 32)
    require(type(text) is str and text.strip(SPACE) and len(text.encode("utf-16-le")) <= 4000,
            "Use 1 to 2,000 UTF-16 units of nonblank text.")
    body = ["relay.post.v1", room, author, at, parent, text]
    require(digest(body) == record["id"] and type(record["signature"]) is str)
    verify(body, author, record["signature"])


def pack_box(prefix, domain, sender, recipient, public, signer, secret, fields):
    """Seal caller-selected fields in a signed envelope for one contact."""
    header = [domain, sender, recipient]
    plain = wire(header + fields)
    nonce = secrets.token_bytes(24)
    cipher = c.create_string_buffer(len(plain) + 16)
    require(len(public) == len(secret) == 32)
    require(sodium.crypto_box_easy(cipher, plain, len(plain), nonce, public, secret) == 0)
    return signed_code(prefix, header + [encode(nonce), encode(cipher.raw)], signer)


def unpack_box(code, prefix, domain, owner, authorized, secret, *, strict=False):
    """Only open an envelope for the caller's approved sender keys."""
    body, sig = unpack(code, prefix, domain, strict=strict)
    _, sender, recipient, nonce, cipher = body
    require(recipient == owner and sender != owner and sender in authorized,
            "This update belongs to a different pair or group.")
    verify(body, sender, sig)
    cipher = decode(cipher)
    public = authorized[sender]
    require(len(cipher) > 16 and len(public) == len(secret) == 32)
    plain = c.create_string_buffer(len(cipher) - 16)
    try:
        require(sodium.crypto_box_open_easy(plain, cipher, len(cipher), decode(nonce, 24),
                                            public, secret) == 0)
        data = parse(plain.raw)
        if strict:
            require(secrets.compare_digest(plain.raw, wire(data)))
    finally:
        c.memset(plain, 0, len(plain))
    require(type(data) is list and data[:3] == body[:3])
    return sender, data[3:]


def make_update(event, sender, recipient, public, signer, secret, room=None):
    prefix, domain = (b"CRP2.", UPDATE) if room is None else (b"CRG2.", GROUP_UPDATE)
    fields = ([] if room is None else [room]) + [[event]]
    return pack_box(prefix, domain, sender, recipient, public, signer, secret, fields)


def open_update(path, owner, authorized, secret, room=None):
    """Only open a file from the caller's approved contacts or one selected roster."""
    prefix, domain = (b"CRP2.", UPDATE) if room is None else (b"CRG2.", GROUP_UPDATE)
    sender, fields = unpack_box(load(path, LIMIT), prefix, domain, owner, authorized, secret)
    expected = [] if room is None else [room]
    require(len(fields) == len(expected) + 1 and fields[:-1] == expected)
    records = fields[-1]
    require(type(records) is list and len(records) <= 2000)
    # Callers still verify every event, including relay authors and duplicates.
    return sender, records


def ordered_posts(records):
    return sorted(records, key=lambda e: (e["time"], e["id"]))


class Profile:
    def __init__(self, root, name=None):
        self.pin = root / "contacts.json"
        path = root / "identity.json"
        if name is not None:
            name = unicodedata.normalize("NFC", name.strip(SPACE))
            check_name(name)
            root.mkdir(mode=0o700)
            save(path, wire([name, encode(Ed25519PrivateKey.generate().private_bytes_raw()),
                             encode(X25519PrivateKey.generate().private_bytes_raw())]))
        info = root.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and info.st_mode & 0o077 == 0,
                "Choose a private profile directory that only you can open.")
        name, seed, box = parse(load(path, 4096, private=True))
        check_name(name)
        self.signer = Ed25519PrivateKey.from_private_bytes(decode(seed, 32))
        self.secret = decode(box, 32)
        self.me = encode(self.signer.public_key().public_bytes_raw())
        self.key = X25519PrivateKey.from_private_bytes(self.secret)
        public = encode(self.key.public_key().public_bytes_raw())
        proof = encode(self.signer.sign(wire(["common-room.box.v1", self.me, public])))
        self.card = [CARD, self.me, name, public, proof]

    def inspect(self, data):
        card, sig = unpack(data, b"CRC2.", CARD)
        _, sender, name, public, proof = card
        check_name(name)
        require(sender != self.me and public != self.card[3], "Choose the other person's card.")
        verify(["common-room.box.v1", sender, public], sender, proof)
        verify(card, sender, sig)
        # Reject a key giving a null shared result before pinning.
        self.key.exchange(X25519PublicKey.from_public_bytes(decode(public, 32)))
        return card

    def connect(self):
        saved = parse(load(self.pin, 8192, private=True))
        require(type(saved) is list and len(saved) == 3 and saved[:2] == [self.me, self.card[3]]
                and type(saved[2]) is str and len(saved[2]) <= 4096, "The profile keys have changed.")
        self.peer = self.inspect(saved[2].encode("ascii"))
        self.other = self.peer[1]
        self.public = decode(self.peer[3], 32)
        members = sorted([self.me, self.other])
        self.rooms = {fmt: digest(["common-room.pocket.room.v2", members, fmt]) for fmt in ("chat", "board")}

    def validate(self, record):
        validate_post(record, self.rooms.values(), (self.me, self.other))

    def write(self, room, text, parent=None):
        at = time.time_ns() // 1_000_000
        body = ["relay.post.v1", room, self.me, at, parent, text]
        record = dict(room=room, author=self.me, time=at, parent=parent, content=text,
                      id=digest(body), signature=encode(self.signer.sign(wire(body))))
        self.validate(record)
        return make_update(record, self.me, self.other, self.public, self.signer, self.secret)

    def read(self, path):
        _, records = open_update(path, self.me, {self.other: self.public}, self.secret)
        events = {}
        for record in records:
            self.validate(record)
            events[record["id"]] = record
        return ordered_posts(events.values())

    def show(self, records):
        index = {(event["room"], event["id"]): i for i, event in enumerate(records, 1)}
        for i, event in enumerate(records, 1):
            fmt = "chat" if event["room"] == self.rooms["chat"] else "board"
            who = "You" if event["author"] == self.me else display(self.peer[2])
            parent = event["parent"]
            ref = "" if parent is None else " reply to " + str(index.get((event["room"], parent), "missing post"))
            print(f"{i}. {fmt}{ref} | {who} | {display(event['content'])}")


def run(args):
    profile = Profile(args.profile, getattr(args, "name", None))
    if args.action == "init":
        print("Your comparison code:", label(profile.card))
    elif args.action == "card":
        save(args.file, signed_code(b"CRC2.", profile.card, profile.signer))
        print("Your comparison code:", label(profile.card))
    elif args.action == "pair":
        data = load(args.file, 4096)
        card = profile.inspect(data)
        if args.code is None:
            print("Check with the other person:", label(card))
            print("No changes. Repeat with --code and their five groups to save this contact.")
            return
        require(args.code == decode(card[1], 32)[:10].hex(" ", 2).upper(), "Codes differ. Nothing saved.")
        save(profile.pin, wire([profile.me, profile.card[3], data.strip().decode("ascii")]))
        print("Saved contact:", label(card))
    else:
        profile.connect()
        if args.action == "read":
            profile.show(profile.read(args.file))
            return
        parent = None
        require(bool(args.reply_to) == (args.number is not None), "Supply both --reply-to and --number.")
        if args.reply_to:
            entries = profile.read(args.reply_to)
            require(1 <= args.number <= len(entries), "Choose a post number from that file.")
            entry = entries[args.number - 1]
            room, parent = entry["room"], entry["id"]
        else:
            room = profile.rooms["board" if args.board else "chat"]
        if sys.stdin.isatty():
            print("Enter a message, then finish with Ctrl-D.", file=sys.stderr)
        text = sys.stdin.buffer.read(6002).decode("utf-8").removesuffix("\n")
        save(args.file, profile.write(room, text, parent))
        print("Encrypted update for", label(profile.peer))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", type=Path, help="Private local directory for this pair")
    commands = parser.add_subparsers(required=True, dest="action")
    commands.add_parser("init", help="Create a new profile").add_argument("name")
    commands.add_parser("card", help="Save your signed card").add_argument("file", type=Path)
    pair = commands.add_parser("pair", help="Inspect or save one contact")
    pair.add_argument("file", type=Path)
    pair.add_argument("--code", help="Other person's confirmed five groups, quoted and space-separated")
    commands.add_parser("read", help="Verify and display one incoming update").add_argument("file", type=Path)
    write = commands.add_parser("write", help="Write one encrypted update using text from standard input")
    write.add_argument("file", type=Path)
    choice = write.add_mutually_exclusive_group()
    choice.add_argument("--board", action="store_true")
    choice.add_argument("--reply-to", type=Path, help="An incoming file to reply to")
    write.add_argument("--number", type=int, help="Post number from reading that exact file")
    args = parser.parse_args()
    if os.name != "posix" or not hasattr(os, "O_NOFOLLOW"):
        parser.exit(1, "Use this experimental client on a POSIX system with private file permissions.\n")
    try:
        run(args)
    except Refuse as exc:
        parser.exit(1, str(exc) + "\n")
    except FileExistsError:
        parser.exit(1, "File, contact or profile already exists. Nothing replaced.\n")
    except FileNotFoundError:
        parser.exit(1, "Check the file path and that you have created a profile and paired a contact.\n")
    except (InvalidSignature, ValueError, TypeError, OSError, RecursionError):
        parser.exit(1, "Cannot read, verify or save this item. Check the source, profile and permissions.\n")
