"""Offline membership files using disposable contacts and real signatures."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import live_group_files as files
import live_groups as groups
from live_store import Store
from mail import decode, encode, wire
from pocket import Refuse, pack_box, unpack_box
from test_live_group_ui import show
from test_live_store import attach, temporary
from travel import validate


class MembershipFiles(unittest.TestCase):
    def setUp(self):
        self.host, self.a, self.b = map(temporary, ('Host', 'Lee', 'Lee'))
        self.hid, self.aid, self.bid = (s.owner[1] for s in (self.host, self.a, self.b))
        for guest in self.a, self.b:
            attach(self.host, guest)
            attach(guest, self.host)
        self.room = groups.create(self.host, [self.aid, self.bid], 'Café ☀', 'board')
        self.offer = files.pack(self.host, self.room, self.aid)

    def transfer(self, sender, recipient):
        code = files.pack(sender, self.room, recipient.owner[1])
        self.assertTrue(code.startswith(files.PREFIX))
        old = deepcopy(recipient.data)
        info = files.preview(recipient, code)
        self.assertEqual(old, recipient.data)
        self.assertEqual(info, {'id': self.room, 'from': sender.owner[1], 'format': 'board',
                                'name': 'Café ☀', 'changed': True})
        self.assertEqual(files.import_file(recipient, code), info)
        updated = deepcopy(recipient.data)
        self.assertFalse(files.import_file(recipient, code)['changed'])
        self.assertEqual(recipient.data, updated)
        validate(updated)
        return code

    def introduced(self):
        for guest in self.a, self.b:
            self.transfer(self.host, guest)
            self.assertRaises(Refuse, files.pack, guest, self.room, self.hid)
            groups.decide(guest, self.room, 'introduce')
            self.transfer(guest, self.host)
        for guest in self.a, self.b:
            self.transfer(self.host, guest)
            self.assertRaises(Refuse, files.pack, guest, self.room, self.hid)
            self.assertNotIn(self.room, guest.rooms)

    def sealed(self, sender, recipient, fields):
        return pack_box(files.PREFIX, files.DOMAIN, sender.owner[1], recipient.owner[1],
                        sender.people[recipient.owner[1]].public, sender.signer, sender.secret, fields)

    def test_full_roundtrip_replay_and_separate_posts(self):
        self.introduced()
        restored = Store(deepcopy(self.a.data), lambda _: None)
        for guest in self.a, self.b:
            groups.decide(guest, self.room, 'join')
            self.transfer(guest, self.host)
            self.assertNotIn(self.room, guest.rooms)
        self.host.write(self.host.rooms[self.room], self.room, 'Private group content')
        for guest in self.a, self.b:
            code = self.transfer(self.host, guest)
            self.assertFalse(guest.rooms[self.room].posts)
            self.assertEqual(list(guest.people), [self.hid])
            _, fields = unpack_box(code, files.PREFIX, files.DOMAIN, guest.owner[1],
                                   {self.hid: guest.people[self.hid].public}, guest.secret)
            self.assertEqual(fields, [groups.visible(self.host, self.room, guest.owner[1])])
            if guest is self.a:
                files.import_file(restored, code)
                self.assertEqual(groups.status(restored, restored.data[6][0]), 'review')
                self.assertNotIn(self.room, restored.rooms)
        self.assertFalse(files.import_file(self.a, self.offer)['changed'])
        self.assertIn(self.room, self.a.rooms)
        self.assertTrue(files.pack(self.a, self.room, self.hid))

    def test_unapproved_or_guest_to_guest_even_with_personal_contacts(self):
        self.introduced()
        attach(self.a, self.b)
        attach(self.b, self.a)
        state = groups.visible(self.a, self.room, self.hid)
        self.assertRaises(Refuse, files.preview, self.host, self.sealed(self.a, self.host, [state]))
        groups.decide(self.a, self.room, 'join')
        self.assertRaises(Refuse, files.pack, self.a, self.room, self.bid)
        state = groups.visible(self.a, self.room, self.bid)
        code = self.sealed(self.a, self.b, [state])
        self.assertRaises(Refuse, files.import_file, self.b, code)

    def test_preview_then_dismiss_blocks_import(self):
        self.transfer(self.host, self.a)
        groups.decide(self.a, self.room, 'introduce')
        code = files.pack(self.a, self.room, self.hid)
        self.assertTrue(files.preview(self.host, code)['changed'])
        groups.decide(self.host, self.room, 'leave')
        self.assertRaises(Refuse, files.import_file, self.host, code)
        self.assertEqual(self.host.data[6], [[self.room, None, None, []]])

    def test_wrong_recipient_contact_format_size_and_canonical_json(self):
        self.assertRaises(Refuse, files.import_file, self.b, self.offer)
        blank = deepcopy(self.a.data)
        blank[4] = []
        self.assertRaises(Refuse, files.preview, Store(blank, lambda _: None), self.offer)
        self.assertTrue(files.preview(self.a, b' \t' + self.offer + b'\r\n')['changed'])
        self.assertNotEqual(files.pack(self.host, self.room, self.aid), self.offer)
        clear = decode(self.offer[5:].decode())
        bad_outer = files.PREFIX + encode(b' ' + clear).encode()
        state = groups.visible(self.host, self.room, self.aid)
        with patch('pocket.wire', side_effect=lambda value: wire(value) +
                   (b' ' if value[0] == files.DOMAIN and len(value) == 4 else b'')):
            bad_inner = self.sealed(self.host, self.a, [state])
        for code in (self.offer[:-2], self.offer[:12] + b' ' + self.offer[12:], self.offer + b'\xff',
                     b'CRG2.' + self.offer[5:], b'x' * (files.LIMIT + 1), bad_outer, bad_inner,
                     self.offer.ljust(files.FILE_LIMIT + 1),
                     self.sealed(self.host, self.a, [dict(state, name='Changed')]),
                     self.sealed(self.host, self.a, [dict(state, targets=[])]),
                     self.sealed(self.host, self.a, [state, []])):
            self.assertRaises(Refuse, files.import_file, self.a, code)
            self.assertFalse(self.a.data[6])

    def test_terminal_recipients_confirmation_cancellation_and_exclusive_create(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / 'Invitation.txt'
            choice = '1' if self.aid < self.bid else '2'
            show(self.host, '1', 'send', choice, '')
            self.assertFalse(path.exists())
            show(self.host, '1', 'send', choice, 'confirm', str(path))
            original = path.read_bytes()
            self.assertTrue(files.preview(self.a, original)['changed'])
            self.assertIn('No file replaced', show(self.host, '1', 'send', choice, 'confirm', str(path)))
            self.assertEqual(path.read_bytes(), original)
            show(self.a, '2', str(path), '')
            self.assertFalse(self.a.data[6])
            show(self.a, '2', str(path), 'save')
            self.assertEqual(groups.status(self.a, self.a.data[6][0]), 'offer')
            self.assertIn('Already up to date', show(self.a, '3', str(path)))
            show(self.a, '1', 'introduce')
            answer = Path(folder) / 'Reply.txt'
            show(self.a, '1', 'send', 'confirm', str(answer))
            self.assertTrue(files.preview(self.host, answer.read_bytes())['changed'])


if __name__ == '__main__':
    unittest.main()
