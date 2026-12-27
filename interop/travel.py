"""Read, reply or receive updates offline using your own encrypted browser profile. See interop/pocket.md."""
import argparse
import ctypes as c
import getpass
import os
from pathlib import Path
import re
import secrets
import sys
import time
import unicodedata
import warnings

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey

from mail import decode, digest, encode, sodium, verify, wire
from pocket import (CARD, SPACE, Profile, Refuse, check_name, display, label, load,
                    make_update, open_update, parse, require, save, validate_post)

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


def group_name(name, size):
    check_name(name)
    require(len(name) <= size and name == unicodedata.normalize('NFC', name.strip(SPACE)))


def roster(profiles, box):
    """Verify each group pin and the canonical order committed to by the organizer."""
    members, keys = {}, set()
    previous = ''
    for profile in profiles:
        card = public_card(profile)
        _, ident, name, public, _ = card
        group_name(name, 64)
        require(ident > previous and public not in keys)
        raw = decode(public, 32)
        require(int.from_bytes(raw, 'little') < 2**255 - 19)
        box.exchange(X25519PublicKey.from_public_bytes(raw))
        members[ident] = card
        keys.add(public)
        previous = ident
    return members


class Group:
    """A verified active group. Its member keys do not create personal contacts."""

    def __init__(self, state, members, posts):
        self.room = state['id']
        self.name = state['name']
        self.kind = state['format']
        self.members = members
        self.posts = posts

    def validate(self, event):
        validate_post(event, (self.room,), self.members)

    def title(self):
        return f'{display(self.name)} {self.kind} {self.room}'

    def show_posts(self, me):
        print('Group:', self.title())
        for ident, card in self.members.items():
            if ident != me:
                print('Member:', label(card), ident)
        for event in sorted(self.posts, key=lambda e: (e['time'], e['id'])):
            kind = self.kind
            if event['parent'] is not None:
                kind += ' reply to ' + event['parent']
            author = event['author']
            who = 'You' if author == me else label(self.members[author])
            print(event['id'], kind, '|', who, '|', display(event['content']))


def inspect_group(row, owner, people, box):
    """Preserve pending approvals and departures without giving them a route."""
    room, state, targets, posts = row
    if state is None:
        require(targets is None and not posts)
        return None
    require(type(state) is dict and state.keys() ==
            {'id', 'creator', 'name', 'format', 'nonce', 'introductions', 'joins'})
    creator, name, kind = state['creator'], state['name'], state['format']
    introductions, joins = state['introductions'], state['joins']
    require(state['id'] == room and kind in ('chat', 'board'))
    group_name(name, 40)
    require(type(introductions) is list and 1 <= len(introductions) <= 3)
    require(type(joins) is list and 1 <= len(joins) <= 3)
    require(all(type(i) is dict and i.keys() == {'profile', 'signature'} for i in introductions))
    introduced = roster([i['profile'] for i in introductions], box)
    require(creator in introduced)
    founder = creator == owner[1]
    if founder:
        require(type(targets) is list and len(targets) == 3)
        members = roster(targets, box)
        require(all(members.get(i) == card for i, card in introduced.items()))
    else:
        require(targets is None and (len(introduced) == 1 or owner[1] in introduced))
        members = introduced
    for ident, card in members.items():
        if ident == owner[1]:
            require(card == owner)
        elif founder or ident == creator:
            require(ident in people and people[ident].peer == card)

    nonce = state['nonce']
    if founder or len(introduced) == 3:
        decode(nonce, 32)
        fields = [card[1:] for card in members.values()]
        require(digest(['common-room.pocket.group.v1', nonce, creator, name, kind, fields]) == room)
    else:
        require(nonce == '')
    for intro in introductions:
        ident = intro['profile']['id']
        verify(['common-room.pocket.introduce.v1', room, creator, name, kind, members[ident][1:]],
               ident, intro['signature'])
    joined = []
    for entry in joins:
        require(type(entry) is dict and entry.keys() == {'id', 'signature'})
        ident = entry['id']
        require(ident in introduced and (not joined or ident > joined[-1]))
        verify(['common-room.pocket.join.v1', room, ident], ident, entry['signature'])
        joined.append(ident)
    require(creator in joined and (len(introduced) == 3 or len(joined) == 1))
    if len(joined) < 3:
        require(not posts)
        return None
    return Group(state, members, posts)


def validate(data):
    require(type(data) is list and len(data) == 7 and data[0] == DOMAIN)
    _, created, last, device, contacts, events, groups = data
    require(all(type(n) is int and 0 <= n <= MAX_TIME for n in (created, last)))
    require(type(groups) is list and len(groups) <= 500)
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

    def index(event):
        require(event['id'] not in posts)
        require(event['author'] != owner[1] or event['time'] <= last)
        posts[event['id']] = event

    for event in events:
        require(type(event) is dict and event.get('room') in rooms)
        pair = rooms[event['room']]
        pair.validate(event)
        index(event)
        pair.posts.append(event)
    seen = set(rooms)
    for row in groups:
        require(type(row) is list and len(row) == 4)
        room, _, _, history = row
        decode(room, 32)
        require(room not in seen and type(history) is list and len(history) + len(posts) <= MAX_POSTS)
        seen.add(room)
        group = inspect_group(row, owner, people, box)
        if group:
            rooms[room] = group
            for event in history:
                group.validate(event)
                index(event)
    return owner, signer, secret, people, rooms, posts


def receive(args, data, key, owner, secret, people, rooms, posts):
    if args.room is None:
        authorized = {ident: pair.public for ident, pair in people.items()}
        dest = data[5]
    else:
        group = rooms.get(args.room)
        require(isinstance(group, Group), 'Choose the exact active group ID from this backup.')
        authorized = {ident: decode(card[3], 32) for ident, card in group.members.items()}
        dest = group.posts
    sender, records = open_update(args.from_file, owner[1], authorized, secret, args.room)
    scope = people[sender] if args.room is None else group
    incoming = {}
    for event in records:
        scope.validate(event)
        if event['id'] not in posts:
            incoming[event['id']] = event
    require(len(posts) + len(incoming) <= MAX_POSTS, 'This update exceeds the backup limit.')
    dest.extend(incoming.values())
    data[1] = time.time_ns() // 1_000_000
    # An earlier snapshot can recover a more recent local post from a peer.
    for event in incoming.values():
        if event['author'] == owner[1]:
            data[2] = max(data[2], event['time'])
    save(args.output, seal(data, key))
    print('Added', len(incoming), 'post' if len(incoming) == 1 else 'posts')


def run(args):
    data, key = read_backup(args.backup)
    owner, signer, secret, people, rooms, posts = validate(data)
    if args.action == 'show':
        print('Profile:', label(owner))
        for pair in people.values():
            pair.show_posts()
        pending = sum(1 for _, state, _, _ in data[6] if state and len(state['joins']) < 3)
        left = sum(1 for _, state, _, _ in data[6] if state is None)
        if pending or left:
            print(f'Also preserved {pending} pending and {left} departed or dismissed groups.')
        for group in rooms.values():
            if isinstance(group, Group):
                group.show_posts(owner[1])
        return
    if args.action == 'receive':
        return receive(args, data, key, owner, secret, people, rooms, posts)

    require(args.to in posts, 'Choose the exact post ID from this backup.')
    require(len(posts) < MAX_POSTS and data[2] < MAX_TIME, 'This backup cannot hold another post.')
    # Keep the file meant for sharing distinct from either private backup.
    # save() also enforces exclusive creation if the paths change later.
    if args.update:
        require(args.output.resolve() != args.update.resolve(),
                'Choose different files for the private backup and encrypted reply.')
    for path in (args.output, args.update):
        if path and os.path.lexists(path):
            raise FileExistsError
    room = posts[args.to]['room']
    scope = rooms[room]
    if isinstance(scope, Group):
        if args.update:
            require(args.member in scope.members and args.member != owner[1],
                    'Use --member with the full ID of another person in this group.')
            recipient = scope.members[args.member]
            print('Update for', label(recipient), file=sys.stderr)
        else:
            require(args.member is None, 'Use --member only with --update.')
        print('Group reply for all members of', scope.title(), file=sys.stderr)
        dest, group_id = scope.posts, room
    else:
        require(args.member is None, 'Use --member only for a group update.')
        recipient = scope.peer
        print('Replying to', label(recipient), file=sys.stderr)
        dest, group_id = data[5], None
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
    scope.validate(event)
    require(event['id'] not in posts)
    data[1:3] = [now, at]
    dest.append(event)
    if args.update:
        update = make_update(event, owner[1], recipient[1], decode(recipient[3], 32), signer, secret, group_id)
    # Commit the private copy first. Never emit a shareable update if that failed.
    save(args.output, seal(data, key))
    print('Saved reply', event['id'])
    if args.update:
        try:
            save(args.update, update)
        except OSError:
            raise Refuse('The backup was saved. Could not save the reply file. Keep both backups private.')
        print('Encrypted update for', label(recipient))


if __name__ == '__main__':
    parser = PrivateParser(description=__doc__)
    parser.add_argument('backup', type=Path, help='Your private browser backup file')
    sub = parser.add_subparsers(required=True, dest='action')
    sub.add_parser('show', help='Verify and display the saved pair and group conversations')
    reply = sub.add_parser('reply', help='Reply to one post and save a new private backup')
    reply.add_argument('output', type=Path, help='New private backup, opened with the same recovery key')
    reply.add_argument('--to', required=True, help='Full post ID printed by show')
    reply.add_argument('--update', type=Path, help='Optional encrypted reply file for one recipient')
    reply.add_argument('--member', help='For group updates only, the full ID of one other group member')
    receive_cmd = sub.add_parser('receive', help='Check an encrypted update and save a new private backup')
    receive_cmd.add_argument('output', type=Path, help='New private backup, opened with the same recovery key')
    receive_cmd.add_argument('--from-file', type=Path, required=True, help='An encrypted pair or group update')
    receive_cmd.add_argument('--room', help='Required for group files only, the full active group ID')
    # A base64url ID can start with "-" and look like an option to argparse.
    argv = []
    for token in sys.argv[1:]:
        if argv and argv[-1] in ('--to', '--member', '--room') and re.fullmatch('[-_A-Za-z0-9]{43}', token):
            argv[-1] += '=' + token
        else:
            argv.append(token)
    args = parser.parse_args(argv)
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
    except (InvalidSignature, UnsupportedAlgorithm, ValueError, TypeError, RuntimeError, OSError, OverflowError):
        parser.exit(1, 'Cannot verify or save this backup. Check the file, recovery key and output location.\n')
