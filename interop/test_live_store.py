"""Disposable terminal profiles. No browser, network, terminal prompts or user data."""
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import get_context
import os
from pathlib import Path
import secrets
import signal
import stat
from tempfile import TemporaryDirectory
from threading import Barrier
import unittest
from unittest.mock import patch

from live import install_profile
from live_store import Store, create, install, unlocked
from mail import digest, encode, wire
from pocket import Refuse
from travel import HEADER, public_card, read_backup, seal, validate


def temporary(name):
    return Store(create(name), lambda _: None)


def attach(store, member):
    contact = store.contact(member.profile)
    store.attach(contact, member.profile)
    return contact


def kill_installer(target, data, key, after):
    """Only the spawned installer dies. Run the actual rename for the post-save case."""
    rename = os.rename

    def stop(*args, **kwargs):
        if after:
            rename(*args, **kwargs)
        os.kill(os.getpid(), signal.SIGKILL)

    with patch('live_store.os.rename', stop):
        install(target, data, key)


def signed_group(guest, founder, other):
    """A joined board with one private contact and one group-only member."""
    creator = founder.profile['id']
    name, kind = 'Sample board', 'board'
    members = sorted([guest, founder, other], key=lambda person: person.profile['id'])
    nonce = encode(secrets.token_bytes(32))
    fields = [public_card(p.profile)[1:] for p in members]
    room = digest(['common-room.pocket.group.v1', nonce, creator, name, kind, fields])
    introductions, joins = [], []
    for person, card in zip(members, fields):
        intro = ['common-room.pocket.introduce.v1', room, creator, name, kind, card]
        join = ['common-room.pocket.join.v1', room, card[0]]
        introductions.append(dict(profile=person.profile, signature=encode(person.signer.sign(wire(intro)))))
        joins.append(dict(id=card[0], signature=encode(person.signer.sign(wire(join)))))
    state = dict(id=room, creator=creator, name=name, format=kind, nonce=nonce,
                 introductions=introductions, joins=joins)
    return [room, state, None, []]


class LiveStore(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name) / 'saved'
        self.path = self.root / 'profile.crb'
        self.key = secrets.token_bytes(32)
        self.prompt = patch('travel.recovery_key', return_value=self.key)
        self.key_entry = self.prompt.start()
        self.addCleanup(self.prompt.stop)
        self.owner = temporary(' Sa\u0301m ')
        self.peer = temporary('Mira')
        self.other = temporary('Mira')
        install(self.root, self.owner.data, self.key)

    def test_encrypted_profile_reopens_and_requires_exclusive_access(self):
        before = self.path.read_bytes()
        self.assertTrue(before.startswith(HEADER))
        self.assertNotIn(self.owner.profile['id'].encode(), before)
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.root.stat().st_mode), 0o700)
        with unlocked(self.root) as store:
            self.assertEqual(store.profile, self.owner.profile)
            self.assertEqual(store.profile['name'], 'Sám')
            with self.assertRaises(Refuse), unlocked(self.root):
                self.fail('Two writers acquired the same profile')
            self.assertEqual(self.key_entry.call_count, 1)
            link = attach(store, self.peer)
            message = store.write(link, link.rooms['chat'], 'Fictional test message')
        self.assertNotEqual(self.path.read_bytes(), before)
        self.assertNotIn(message['content'].encode(), self.path.read_bytes())
        data, _ = read_backup(self.path)
        self.assertEqual(validate(data)[-1], {message['id']: message})
        with unlocked(self.root) as restored:
            saved = restored.contact(self.peer.profile, link.other)
            self.assertEqual(saved.posts, [message])
        self.assertRaises(FileExistsError, install, self.root, self.other.data, self.key)

    def test_wrong_key_and_open_permissions(self):
        before = self.path.read_bytes()
        self.key_entry.return_value = secrets.token_bytes(32)
        with self.assertRaises(Refuse), unlocked(self.root):
            self.fail('Incorrect key accepted')
        self.key_entry.return_value = self.key
        self.path.chmod(0o644)
        with self.assertRaises(Refuse), unlocked(self.root):
            self.fail('World-readable profile accepted')
        self.path.chmod(0o600)
        self.root.chmod(0o755)
        with self.assertRaises(Refuse), unlocked(self.root):
            self.fail('Public directory accepted')
        self.assertEqual(self.path.read_bytes(), before)

    def test_first_write_failure_allows_same_folder_retry(self):
        original = self.path.read_bytes()
        target = self.root.parent / 'restored'
        for error, expected in ((OSError('disk full'), Refuse), (KeyboardInterrupt(), KeyboardInterrupt)):
            with patch('live_store.os.fsync', side_effect=error), self.assertRaises(expected) as failure:
                install_profile(target, self.owner.data, self.key)
            if expected is Refuse:
                self.assertIn('try again in an unused folder', str(failure.exception))
            self.assertEqual(list(target.parent.iterdir()), [self.root])
            self.assertEqual(self.path.read_bytes(), original)
        install_profile(target, self.owner.data, self.key)
        with unlocked(target) as restored:
            self.assertEqual(restored.profile, self.owner.profile)

    def test_failed_publication_removes_only_our_empty_folder(self):
        target = self.root.parent / 'fresh'
        with patch('live_store.os.rename', side_effect=OSError('disk full')):
            self.assertRaises(OSError, install, target, self.owner.data, self.key)
        self.assertEqual(list(target.parent.iterdir()), [self.root])
        target.mkdir()
        self.assertRaises(FileExistsError, install, target, self.owner.data, self.key)
        self.assertTrue(target.is_dir())
        self.assertFalse(list(target.iterdir()))

    def test_replaced_staging_file_is_neither_published_nor_removed(self):
        target = self.root.parent / 'fresh'
        other = self.path.read_bytes()
        sync = os.fsync

        def swap(fd):
            sync(fd)
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                return
            scratch, = target.parent.glob('.forum-init-*/profile.crb')
            scratch.unlink()
            scratch.write_bytes(other)

        with patch('live_store.os.fsync', side_effect=swap):
            self.assertRaises(Refuse, install, target, self.other.data, self.key)
        self.assertFalse(target.exists())
        replacement, = target.parent.glob('.forum-init-*/profile.crb')
        self.assertEqual(replacement.read_bytes(), other)

    def test_first_save_never_replaces_a_competing_file(self):
        target = self.root.parent / 'fresh'
        other = self.path.read_bytes()
        rename = os.rename

        def race(*args, **kwargs):
            (target / 'profile.crb').symlink_to(self.path)
            rename(*args, **kwargs)

        with patch('live_store.os.rename', side_effect=race):
            self.assertRaises(FileExistsError, install, target, self.other.data, self.key)
        self.assertTrue((target / 'profile.crb').is_symlink())
        self.assertEqual(self.path.read_bytes(), other)
        self.assertEqual(set(target.parent.iterdir()), {self.root, target})

    def test_replaced_reservation_survives_cleanup(self):
        target = self.root.parent / 'fresh'
        moved = target.parent / 'moved'
        listing = os.listdir

        def swap(directory):
            target.rename(moved)
            target.mkdir(mode=0o700)
            return listing(directory)

        with patch('live_store.os.listdir', side_effect=swap):
            self.assertRaises(Refuse, install, target, self.owner.data, self.key)
        self.assertTrue(target.is_dir())
        self.assertFalse(list(target.iterdir()))
        self.assertEqual(set(target.parent.iterdir()), {self.root, target, moved})

    def test_only_one_concurrent_install_claims_the_destination(self):
        target = self.root.parent / 'fresh'
        ready, sync = Barrier(2), os.fsync

        def rendezvous(fd):
            sync(fd)
            if stat.S_ISREG(os.fstat(fd).st_mode):
                ready.wait(timeout=5)

        def publish(person):
            try:
                install(target, person.data, self.key)
                return person.profile
            except FileExistsError:
                return None

        with patch('live_store.os.fsync', side_effect=rendezvous), ThreadPoolExecutor(2) as pool:
            results = list(pool.map(publish, [self.owner, self.other]))
        self.assertEqual(results.count(None), 1)
        with unlocked(target) as restored:
            self.assertIn(restored.profile, results)
        self.assertEqual(set(target.parent.iterdir()), {self.root, target})

    def test_staging_directory_sync_failure_does_not_claim_destination(self):
        target = self.root.parent / 'fresh'
        sync = os.fsync

        def fail_directory_sync(fd):
            if stat.S_ISDIR(os.fstat(fd).st_mode):
                raise OSError('sync failed')
            sync(fd)

        with patch('live_store.os.fsync', side_effect=fail_directory_sync):
            self.assertRaises(OSError, install, target, self.owner.data, self.key)
        self.assertEqual(list(target.parent.iterdir()), [self.root])

    def test_parent_sync_failure_preserves_published_profile(self):
        target = self.root.parent / 'fresh'
        sync = os.fsync

        def fail_directory_sync(fd):
            if os.path.samestat(os.fstat(fd), target.parent.stat()):
                raise OSError('sync failed')
            sync(fd)

        with patch('live_store.os.fsync', side_effect=fail_directory_sync):
            with self.assertRaisesRegex(Refuse, 'Keep the key and reopen'):
                install_profile(target, self.owner.data, self.key)
        with unlocked(target) as restored:
            self.assertEqual(restored.profile, self.owner.profile)
        self.assertEqual(set(target.parent.iterdir()), {self.root, target})

    def test_cleanup_after_rename_cannot_delete_the_profile(self):
        target = self.root.parent / 'fresh'
        rename = os.rename

        def interrupt(*args, **kwargs):
            rename(*args, **kwargs)
            raise KeyboardInterrupt

        with patch('live_store.os.rename', side_effect=interrupt):
            self.assertRaises(KeyboardInterrupt, install, target, self.owner.data, self.key)
        with unlocked(target) as restored:
            self.assertEqual(restored.profile, self.owner.profile)
        self.assertEqual(set(target.parent.iterdir()), {self.root, target})

    def test_process_death_before_and_after_directory_publication(self):
        contact = attach(self.owner, self.peer)
        topic = self.owner.write(contact, contact.rooms['board'], 'Test topic')
        reply = self.owner.write(contact, contact.rooms['board'], 'Test reply', topic['id'])
        original = self.path.read_bytes()
        for after in (False, True):
            with self.subTest(after_rename=after), TemporaryDirectory() as parent:
                target = Path(parent) / 'fresh'
                process = get_context('spawn').Process(
                    target=kill_installer, args=(target, self.owner.data, self.key, after))
                process.start()
                try:
                    process.join(timeout=15)
                    self.assertEqual(process.exitcode, -signal.SIGKILL)
                finally:
                    if process.is_alive():
                        process.kill()
                        process.join()
                    process.close()
                if after:
                    self.assertEqual(list(target.parent.iterdir()), [target])
                    saved = target
                else:
                    self.assertEqual(list(target.iterdir()), [])
                    with self.assertRaisesRegex(Refuse, 'Keep your key'), unlocked(target):
                        self.fail('Opened an empty reservation')
                    saved, = target.parent.glob('.forum-init-*')
                    self.assertRaises(FileExistsError, install, target, self.other.data, self.key)
                self.assertEqual(stat.S_IMODE(saved.stat().st_mode), 0o700)
                self.assertEqual((saved / 'profile.crb').stat().st_nlink, 1)
                with unlocked(saved) as restored:
                    self.assertEqual(restored.profile, self.owner.profile)
                    self.assertEqual(list(restored.posts.values()), [topic, reply])
                    self.assertEqual(list(restored.people), [contact.other])
                self.assertEqual(self.path.read_bytes(), original)

    def test_reading_an_invitation_does_not_add_a_contact(self):
        before = self.path.read_bytes()
        with unlocked(self.root) as store:
            pending = store.contact(self.peer.profile)
            self.assertRaises(Refuse, store.write, pending, pending.rooms['board'], 'Too early')
            incoming = attach(self.peer, self.owner)
            event = self.peer.write(incoming, incoming.rooms['chat'], 'Too early')
            self.assertRaises(Refuse, store.add, pending, event)
            self.assertRaises(Refuse, store.attach, pending, self.other.profile)
            self.assertRaises(Refuse, store.contact, self.owner.profile)
            self.assertFalse(store.people or store.posts)
            self.assertEqual(self.path.read_bytes(), before)

    def test_pin_checks_and_room_isolation(self):
        with unlocked(self.root) as store:
            a = attach(store, self.peer)
            b = attach(store, self.other)
            snapshot = self.path.read_bytes()
            self.assertRaises(Refuse, store.contact, self.peer.profile, b.other)
            self.assertRaises(Refuse, store.contact, dict(self.peer.profile, name='Changed'), a.other)
            self.assertRaises(Refuse, store.contact, self.peer.profile)
            self.assertRaises(Refuse, store.contact, self.peer.profile, a.other, a.rooms['board'])
            self.assertRaises(Refuse, store.write, a, b.rooms['board'], 'Wrong room')
            other = attach(self.other, self.owner)
            foreign = self.other.write(other, other.rooms['board'], 'Only this board')
            self.assertRaises(Refuse, store.add, a, foreign)
            self.assertEqual(self.path.read_bytes(), snapshot)
            accepted = store.write(a, a.rooms['board'], 'A topic')
            self.assertRaises(Refuse, store.write, a, a.rooms['chat'], 'Wrong parent', accepted['id'])
            self.assertRaises(Refuse, store.write, b, b.rooms['board'], 'Other board', accepted['id'])
        with unlocked(self.root) as restored:
            self.assertEqual(restored.posts, {accepted['id']: accepted})

    def test_recover_local_event_once_and_preserve_its_clock(self):
        # A peer retained a signed post that predates restoration from this backup.
        old = attach(self.owner, self.peer)
        with patch('live_store.now', return_value=3000000000000):
            recovered = self.owner.write(old, old.rooms['board'], 'Earlier post')
        with unlocked(self.root) as store:
            link = attach(store, self.peer)
            self.assertTrue(store.add(link, recovered))
            before = self.path.read_bytes()
            self.assertFalse(store.add(link, dict(recovered)))
            self.assertRaises(Refuse, store.add, link, dict(recovered, content='Changed'))
            self.assertEqual(self.path.read_bytes(), before)
        with unlocked(self.root) as restored:
            link = restored.people[old.other]
            self.assertFalse(restored.add(link, recovered))
            with patch('live_store.now', return_value=2000000000000):
                reply = restored.write(link, link.rooms['board'], 'Follow-up', recovered['id'])
            self.assertEqual(reply['time'], recovered['time'] + 1)
        with unlocked(self.root) as restored:
            self.assertEqual(restored.people[old.other].posts, [recovered, reply])

    def test_group_link_is_scoped_and_does_not_create_a_private_contact(self):
        attach(self.owner, self.peer)
        group = signed_group(self.owner, self.peer, self.other)
        room, member = group[0], self.other.profile['id']
        self.owner.data[6].append(group)
        self.path.write_bytes(seal(self.owner.data, self.key))
        with unlocked(self.root) as store:
            selected = store.contact(self.other.profile, member, room)
            self.assertRaises(Refuse, store.contact, self.peer.profile, member, room)
            self.assertRaises(Refuse, store.contact, self.other.profile, member, digest(['other']))
            store.attach(selected, self.other.profile)
            self.assertNotIn(member, store.people)
            pair = store.people[self.peer.profile['id']]
            self.assertRaises(Refuse, store.write, selected, pair.rooms['chat'], 'Not allowed')
            self.assertRaises(Refuse, store.write, pair, room, 'Not allowed')
            topic = store.write(selected, room, 'Group only')
            self.assertRaises(Refuse, store.add, pair, topic)
        with unlocked(self.root) as restored:
            self.assertNotIn(member, restored.people)
            self.assertEqual(restored.rooms[room].posts, [topic])
            self.assertEqual(restored.data[5], [])

    def test_refuses_to_replace_changed_file(self):
        replacement = seal(self.other.data, self.key)
        with unlocked(self.root) as store:
            link = attach(store, self.peer)
            self.path.write_bytes(replacement)
            self.assertRaises(Refuse, store.write, link, link.rooms['chat'], 'Stale')
        self.assertEqual(self.path.read_bytes(), replacement)
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_identity_changed_while_entering_recovery_key(self):
        replacement = seal(self.other.data, self.key)

        def swap_then_unlock():
            self.path.write_bytes(replacement)
            return self.key

        self.key_entry.side_effect = swap_then_unlock
        with self.assertRaises(Refuse), unlocked(self.root):
            self.fail('The selected file changed while the key prompt was open')
        self.assertEqual(self.path.read_bytes(), replacement)

    def test_saved_contact_cannot_attach_or_replay_after_file_changes(self):
        with unlocked(self.root) as store:
            saved = attach(store, self.peer)
            old = store.write(saved, saved.rooms['board'], 'Earlier message')
        replacement = seal(self.other.data, self.key)
        with unlocked(self.root) as store:
            chosen = store.contact(self.peer.profile, saved.other)
            self.path.write_bytes(replacement)
            self.assertRaises(Refuse, store.contact, self.peer.profile, saved.other)
            self.assertRaises(Refuse, store.attach, chosen, self.peer.profile)
            self.assertRaises(Refuse, store.add, chosen, old)
        self.assertEqual(self.path.read_bytes(), replacement)

    def test_change_during_commit_preserves_replacement(self):
        fsync = os.fsync
        replacement = seal(self.other.data, self.key)

        def change_after_flush(file_descriptor):
            fsync(file_descriptor)
            self.path.write_bytes(replacement)

        with unlocked(self.root) as store:
            saved = attach(store, self.peer)
            with patch('live_store.os.fsync', side_effect=change_after_flush):
                self.assertRaises(Refuse, store.write, saved, saved.rooms['chat'], 'Stale')
        self.assertEqual(self.path.read_bytes(), replacement)
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_context_exit_revokes_write_access(self):
        with unlocked(self.root) as store:
            link = attach(store, self.peer)
        before = self.path.read_bytes()
        self.assertRaises(Refuse, store.attach, link, self.peer.profile)
        self.assertRaises(Refuse, store.write, link, link.rooms['board'], 'Too late')
        self.assertEqual(self.path.read_bytes(), before)

    def test_partial_write_does_not_leave_scratch_files(self):
        with unlocked(self.root) as store:
            link = attach(store, self.peer)
            before = self.path.read_bytes()
            with patch('live_store.os.fsync', side_effect=OSError('Simulated failure')):
                self.assertRaises(OSError, store.write, link, link.rooms['chat'], 'Interrupted')
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_failed_replace_keeps_previous_ciphertext(self):
        with unlocked(self.root) as store:
            link = attach(store, self.peer)
            before = self.path.read_bytes()
            with patch('live_store.os.replace', side_effect=OSError('Simulated failure')):
                self.assertRaises(OSError, store.write, link, link.rooms['chat'], 'Interrupted')
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.root.iterdir()), [self.path])
        with unlocked(self.root) as restored:
            self.assertFalse(restored.posts)
            self.assertEqual(list(restored.people), [link.other])


if __name__ == '__main__':
    unittest.main()
