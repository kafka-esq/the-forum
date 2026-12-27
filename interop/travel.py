"""Read or reply offline using your own encrypted browser profile. See interop/pocket.md."""
import argparse
import ctypes as c
import getpass
import os
from pathlib import Path
import re
import secrets
import sys
import time
import warnings

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey

from mail import decode, digest, encode, sodium, verify, wire
from pocket import (CARD, UPDATE, Profile, Refuse, check_name, display, label, load,
                    parse, require, save, signed_code)

HEADER = b'CRB1\n'
DOMAIN = 'common-room.pocket.backup.v1'
LIMIT = 16 * 1024 * 1024
MAX_TIME = 8640000000000000
MAX_POSTS = 20000

for func in (sodium.crypto_secretbox_easy, sodium.crypto_secretbox_open_easy):
    func.argtypes = [c.c_void_p, c.c_char_p, c.c_ulonglong, c.c_char_p, c.c_char_p]


class PrivateParser(argparse.ArgumentParser):
    def error(self, message):
        # Even an accidentally pasted key must not appear in an error.
        self.print_usage(sys.stderr)
        self.exit(2, 'Check the command. Enter the recovery key only at its hidden prompt.\n')


def recovery_key():
    # Fail closed if the terminal cannot disable echo. No key in argv or stdin pipes.
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        text = getpass.getpass('Recovery key: ')
    require(len(text) <= 256, 'Check the recovery key.')
    compact = re.sub(r'\s', '', text, flags=re.ASCII)
    require(re.fullmatch('[0-9a-fA-F]{64}', compact), 'Check the recovery key.')
    return bytes.fromhex(compact)


def read_backup(path):
    data = load(path, LIMIT)
    cut = len(HEADER) + 24
    require(data.startswith(HEADER) and len(data) > cut + 16, 'Choose a complete browser backup.')
    nonce, cipher = data[len(HEADER):cut], data[cut:]
    key = recovery_key()
    clear = c.create_string_buffer(len(cipher) - 16)
    try:
        require(sodium.crypto_secretbox_open_easy(clear, cipher, len(cipher), nonce, key) == 0,
                'Check the recovery key and backup file.')
        data = parse(clear.raw)
        # Like the browser, accept only the exact compact UTF-8 serialization.
        require(secrets.compare_digest(clear, wire(data)))
        return data, key
    finally:
        c.memset(clear, 0, len(clear))


def seal(record, key):
    clear = wire(record)
    require(len(clear) + len(HEADER) + 24 + 16 <= LIMIT, 'The new backup would be too large.')
    nonce = secrets.token_bytes(24)
    cipher = c.create_string_buffer(len(clear) + 16)
    require(sodium.crypto_secretbox_easy(cipher, clear, len(clear), nonce, key) == 0)
    return HEADER + nonce + cipher.raw


def public_card(profile):
    require(type(profile) is dict and profile.keys() == {'id', 'name', 'box', 'proof'})
    ident, name, box, proof = (profile[k] for k in ('id', 'name', 'box', 'proof'))
    check_name(name)
    decode(box, 32)
    verify(['common-room.box.v1', ident, box], ident, proof)
    return [CARD, ident, name, box, proof]


class Pair(Profile):
    """Use the same signature and admission checks as the file client, without a profile directory."""

    def __init__(self, owner, contact):
        self.me = owner[1]
        self.peer = public_card(contact)
        self.other = self.peer[1]
        self.public = decode(self.peer[3], 32)
        require(self.other != self.me and self.peer[3] != owner[3])
        members = sorted([self.me, self.other])
        self.rooms = {fmt: digest(['common-room.pocket.room.v2', members, fmt]) for fmt in ('chat', 'board')}
        self.posts = []

    def show_posts(self):
        print('Contact:', label(self.peer))
        for event in sorted(self.posts, key=lambda e: (e['time'], e['id'])):
            kind = 'chat' if event['room'] == self.rooms['chat'] else 'board'
            if event['parent'] is not None:
                kind += ' reply to ' + event['parent']
            author = 'You' if event['author'] == self.me else display(self.peer[2])
            print(event['id'], kind, '|', author, '|', display(event['content']))

    def update(self, event, signer, secret):
        message = wire([UPDATE, self.me, self.other, [event]])
        nonce = secrets.token_bytes(24)
        cipher = c.create_string_buffer(len(message) + 16)
        require(sodium.crypto_box_easy(cipher, message, len(message), nonce, self.public, secret) == 0)
        payload = [UPDATE, self.me, self.other, encode(nonce), encode(cipher.raw)]
        return signed_code(b'CRP2.', payload, signer)


def validate(data):
    require(type(data) is list and len(data) == 7 and data[0] == DOMAIN)
    _, created, last, device, contacts, events, groups = data
    require(all(type(n) is int and 0 <= n <= MAX_TIME for n in (created, last)))
    require(groups == [], 'This client supports pair-only profiles. Open the full backup in The Forum.')
    require(type(contacts) is list and len(contacts) <= 500)
    require(type(events) is list and len(events) <= MAX_POSTS)
    require(type(device) is list and len(device) == 3)
    owner = public_card(device[0])
    der = decode(device[1], 48)
    signer = serialization.load_der_private_key(der, password=None)
    require(isinstance(signer, Ed25519PrivateKey))
    require(signer.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                                 serialization.NoEncryption()) == der)
    require(encode(signer.public_key().public_bytes_raw()) == owner[1])
    secret = decode(device[2], 32)
    box = X25519PrivateKey.from_private_bytes(secret)
    require(encode(box.public_key().public_bytes_raw()) == owner[3])

    people, rooms, posts = {}, {}, {}
    for contact in contacts:
        pair = Pair(owner, contact)
        require(pair.other not in people)
        box.exchange(X25519PublicKey.from_public_bytes(pair.public))
        people[pair.other] = pair
        for room in pair.rooms.values():
            require(room not in rooms)
            rooms[room] = pair
    for event in events:
        require(type(event) is dict and event.get('room') in rooms)
        pair = rooms[event['room']]
        pair.validate(event)
        require(event['id'] not in posts)
        require(event['author'] != owner[1] or event['time'] <= last)
        posts[event['id']] = event
        pair.posts.append(event)
    return owner, signer, secret, people, rooms, posts


def run(args):
    data, key = read_backup(args.backup)
    owner, signer, secret, people, rooms, posts = validate(data)
    if args.action == 'show':
        print('Profile:', label(owner))
        for pair in people.values():
            pair.show_posts()
        return

    require(args.to in posts, 'Choose the exact post ID from this backup.')
    require(len(posts) < MAX_POSTS and data[2] < MAX_TIME, 'This backup cannot hold another post.')
    # Keep the file meant for sharing distinct from either private backup.
    # save() also enforces exclusive creation if the paths change later.
    if args.update:
        require(args.output.resolve() != args.update.resolve(),
                'Choose different files for the private backup and contact update.')
    for path in (args.output, args.update):
        if path and os.path.lexists(path):
            raise FileExistsError
    room = posts[args.to]['room']
    pair = rooms[room]
    print('Replying to', label(pair.peer), file=sys.stderr)
    if sys.stdin.isatty():
        print('Reply: ', end='', file=sys.stderr, flush=True)
        raw = sys.stdin.buffer.readline(6002)
    else:
        raw = sys.stdin.buffer.read(6002)
    text = raw.decode('utf-8').removesuffix('\n')
    now = time.time_ns() // 1_000_000
    at = max(now, data[2] + 1)
    body = ['relay.post.v1', room, owner[1], at, args.to, text]
    event = dict(room=room, author=owner[1], time=at, parent=args.to, content=text,
                 id=digest(body), signature=encode(signer.sign(wire(body))))
    pair.validate(event)
    require(event['id'] not in posts)
    data[1:3] = [now, at]
    data[5].append(event)
    update = pair.update(event, signer, secret) if args.update else None
    # Commit the private copy first. Never emit a shareable update if that failed.
    save(args.output, seal(data, key))
    print('Saved reply', event['id'])
    if update:
        try:
            save(args.update, update)
        except OSError:
            raise Refuse('The backup was saved. Could not save the contact update. Keep both backups private.')
        print('Encrypted update for', label(pair.peer))


if __name__ == '__main__':
    parser = PrivateParser(description=__doc__)
    parser.add_argument('backup', type=Path, help='Your private browser backup file')
    sub = parser.add_subparsers(required=True, dest='action')
    sub.add_parser('show', help='Verify and display the saved pair conversations')
    reply = sub.add_parser('reply', help='Reply to one post and save a new private backup')
    reply.add_argument('output', type=Path, help='New private backup, opened with the same recovery key')
    reply.add_argument('--to', required=True, help='Full post ID printed by show')
    reply.add_argument('--update', type=Path, help='Optional separate file for the other person')
    args = parser.parse_args()
    if os.name != 'posix' or not hasattr(os, 'O_NOFOLLOW'):
        parser.exit(1, 'Use this experimental client on a POSIX system.\n')
    try:
        run(args)
    except Refuse as exc:
        parser.exit(1, str(exc) + '\n')
    except FileExistsError:
        parser.exit(1, 'Output file already exists. Nothing replaced.\n')
    except (getpass.GetPassWarning, KeyboardInterrupt, EOFError):
        parser.exit(1, 'Use a private terminal with hidden recovery key entry.\n')
    except (InvalidSignature, UnsupportedAlgorithm, ValueError, TypeError, RuntimeError, OSError):
        parser.exit(1, 'Cannot verify or save this backup. Check the file, recovery key and output location.\n')
