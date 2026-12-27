"""One private terminal profile. Persist the browser's encrypted owner format."""
from contextlib import contextmanager, suppress
import errno
import fcntl
import os
import secrets
import time
import unicodedata

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey

from mail import digest, encode, wire
from pocket import SPACE, Refuse, check_name, load, require
from travel import (DOMAIN, LIMIT, MAX_POSTS, MAX_TIME, Group, Pair, inspect_group, public_card,
                    read_backup, seal, validate)


def now():
    return time.time_ns() // 1_000_000


def create(name):
    name = unicodedata.normalize('NFC', name.strip(SPACE))
    check_name(name)
    signer = Ed25519PrivateKey.generate()
    box = X25519PrivateKey.generate()
    ident = encode(signer.public_key().public_bytes_raw())
    public = encode(box.public_key().public_bytes_raw())
    proof = encode(signer.sign(wire(['common-room.box.v1', ident, public])))
    profile = dict(id=ident, name=name, box=public, proof=proof)
    seed = signer.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption())
    return [DOMAIN, now(), 0, [profile, encode(seed), encode(box.private_bytes_raw())], [], [], []]


def _same(directory, name, info):
    return os.path.samestat(info, os.stat(name, dir_fd=directory, follow_symlinks=False))


def _private(info):
    return info.st_uid == os.getuid() and info.st_mode & 0o077 == 0


@contextmanager
def _new_folder(parent, name):
    """Exclusively claim and lock one private directory. Never remove its contents."""
    os.mkdir(name, 0o700, dir_fd=parent)
    info = os.stat(name, dir_fd=parent, follow_symlinks=False)
    require(_private(info), 'Choose a private folder for the new profile.')
    directory = None
    try:
        directory = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
        require(os.path.samestat(info, os.fstat(directory)), 'The new folder changed during setup.')
        fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield directory
    finally:
        # On success the staging name is gone and the destination has a
        # different inode. On failure rmdir can only remove an empty folder.
        with suppress(OSError):
            if _same(parent, name, info):
                os.rmdir(name, dir_fd=parent)
        if directory is not None:
            os.close(directory)


@contextmanager
def _staged_profile(parent, name, raw):
    with _new_folder(parent, name) as directory:
        folder = os.fstat(directory)
        fd = os.open('profile.crb', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=directory)
        with os.fdopen(fd, 'wb') as output:
            original = os.fstat(fd)
            try:
                output.write(raw)
                output.flush()
                os.fsync(fd)
                os.fsync(directory)
                yield directory, fd
            finally:
                # Never follow the descriptor into a published profile, even
                # if interrupted before rename returned to the caller.
                with suppress(FileNotFoundError):
                    if _same(parent, name, folder) and _same(directory, 'profile.crb', original):
                        os.unlink('profile.crb', dir_fd=directory)


def install(root, data, key):
    """Publish only a complete first save. Never replace an existing profile."""
    validate(data)
    raw = seal(data, key)
    stage = '.forum-init-' + secrets.token_hex(16)
    parent = os.open(root.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        with _staged_profile(parent, stage, raw) as (directory, fd):
            # Exclusive mkdir rejects pre-existing folders, even empty ones.
            # A directory rename cannot replace a file or nonempty directory.
            with _new_folder(parent, root.name) as reservation:
                folder, saved = os.fstat(directory), os.fstat(fd)
                require(_private(folder) and _private(saved) and saved.st_nlink == 1 and
                        saved.st_size == len(raw) and _same(directory, 'profile.crb', saved) and
                        os.listdir(directory) == ['profile.crb'] and _same(parent, stage, folder) and
                        _same(parent, root.name, os.fstat(reservation)),
                        'The new profile changed on disk. Choose a private folder.')
                try:
                    os.rename(stage, root.name, src_dir_fd=parent, dst_dir_fd=parent)
                except OSError as error:
                    if error.errno in (errno.ENOTEMPTY, errno.EEXIST, errno.ENOTDIR):
                        raise FileExistsError from error
                    raise
            os.fsync(parent)
            require(os.path.samestat(folder, root.lstat()) and _same(directory, 'profile.crb', saved),
                    'The saved profile changed on disk. Keep the key and check the private folder.')
    finally:
        os.close(parent)


@contextmanager
def unlocked(root):
    """A second local process must not fork this file's history."""
    directory = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(directory)
        require(_private(info), 'Only you should be able to open this folder.')
        try:
            fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Refuse('This profile is already open. Close the other session first.')
        path = root / 'profile.crb'
        try:
            original = load(path, LIMIT, private=True)
        except FileNotFoundError:
            raise Refuse('No saved profile in this folder. Keep your key and check the '
                         'interrupted setup instructions in interop/live.md.') from None
        data, key = read_backup(path)

        def verify_current():
            require(holding and os.path.samestat(info, root.lstat()) and
                    load(path, LIMIT, private=True) == original,
                    'The profile changed on disk. Reopen it before continuing.')

        def commit(updated):
            nonlocal original
            blob = seal(updated, key)
            # Write the complete encrypted copy before replacing our working file.
            # Never replace the backup supplied at import.
            tmp = root / ('.save-' + secrets.token_hex(16))
            # Only remove a scratch file that this process created.
            with os.fdopen(os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as output:
                try:
                    output.write(blob)
                    output.flush()
                    os.fsync(output.fileno())
                    verify_current()
                    os.replace(tmp, path)
                finally:
                    tmp.unlink(missing_ok=True)
            original = blob
            os.fsync(directory)

        holding = True
        verify_current()
        yield Store(data, commit, verify_current)
    finally:
        holding = False
        os.close(directory)


class Store:
    """One process, one open conversation. Abort the session on a failed commit."""

    def __init__(self, data, commit, verify_current=lambda: None):
        self.data, self.commit, self.verify_current = data, commit, verify_current
        self.profile = data[3][0]
        self.owner, self.signer, self.secret, self.people, self.rooms, self.posts = validate(data)

    def contact(self, remote, expected=None, scope=''):
        # Compare the full profile before applying remote SDP. New connections
        # never silently upgrade to saved contacts with their existing history.
        self.verify_current()
        card = public_card(remote)
        ident = card[1]
        require(ident != self.owner[1] and card[3] != self.owner[3], 'Choose the other person.')
        if scope:
            group = self.rooms.get(scope)
            require(isinstance(group, Group) and ident == expected and group.members.get(ident) == card,
                    'Choose the expected member of this active group.')
            return group
        if expected is not None:
            contact = self.people.get(expected)
            require(contact and contact.peer == card, 'The code does not match the saved contact.')
            return contact
        require(ident not in self.people, 'This person is already saved. Choose the saved conversation.')
        require(len(self.people) < 500, 'This profile cannot add another contact.')
        contact = Pair(self.owner, remote)
        X25519PrivateKey.from_private_bytes(self.secret).exchange(X25519PublicKey.from_public_bytes(contact.public))
        require(all(room not in self.rooms for room in contact.rooms.values()))
        return contact

    def attach(self, contact, remote):
        self.verify_current()
        if isinstance(contact, Group) or contact.other in self.people:
            return
        require(public_card(remote) == contact.peer)
        self.data[4].append(remote)
        self.data[1] = now()
        self.commit(self.data)
        self.people[contact.other] = contact
        self.rooms.update({room: contact for room in contact.rooms.values()})

    def save_group(self, row):
        """Persist one consent transition before changing any in-memory routes."""
        self.verify_current()
        require(type(row) is list and len(row) == 4)
        room, state, _, history = row
        groups = list(self.data[6])
        index = next((i for i, old in enumerate(groups) if old[0] == room), None)
        # Membership changes carry no posts. Only departure can replace an
        # active group. Never erase the marker that prevents its reappearance.
        require(type(history) is list and not history)
        if index is None:
            require(state is not None and room not in self.rooms and len(groups) < 500)
            groups.append(row)
        else:
            require(groups[index][1] is not None and (room not in self.rooms or state is None))
            groups[index] = row
        box = X25519PrivateKey.from_private_bytes(self.secret)
        group = inspect_group(row, self.owner, self.people, box)
        updated = list(self.data)
        updated[1], updated[6] = now(), groups
        self.commit(updated)
        self.data[:] = updated
        if group:
            self.rooms[room] = group
        elif state is None:
            prior = self.rooms.pop(room, None)
            if prior:
                for event in prior.posts:
                    del self.posts[event['id']]

    def add(self, contact, event):
        # Check the signed room independently of the outer inventory frame.
        self.verify_current()
        contact.validate(event)
        require(self.rooms.get(event['room']) is contact)
        if event['id'] in self.posts:
            return False
        require(len(self.posts) < MAX_POSTS, 'The profile is full. Keep the current copy.')
        self.data[1] = now()
        if event['author'] == self.owner[1]:
            self.data[2] = max(self.data[2], event['time'])
        if not isinstance(contact, Group):
            self.data[5].append(event)
        contact.posts.append(event)
        self.commit(self.data)
        self.posts[event['id']] = event
        return True

    def write(self, contact, room, text, parent=None):
        require(self.rooms.get(room) is contact and self.data[2] < MAX_TIME)
        if parent is not None:
            require(parent in self.posts and self.posts[parent]['room'] == room, 'Choose a post in this room.')
        at = max(now(), self.data[2] + 1)
        body = ['relay.post.v1', room, self.owner[1], at, parent, text]
        event = dict(id=digest(body), room=room, author=self.owner[1], time=at,
                     parent=parent, content=text, signature=encode(self.signer.sign(wire(body))))
        require(self.add(contact, event))
        return event
