"""Offline two-client checks with real signing and a controlled transport."""
from collections import deque
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch

from live import Session, code_input, invitation
from live_store import Store, create
from mail import wire
from pocket import Refuse, parse
from test_direct_wire import SDP


class Endpoint:
    def __init__(self):
        self.incoming = deque()
        self.writes = []
        self.applied = []
        self.closed = False

    def describe(self, remote=None):
        if remote is not None:
            self.applied.append(remote)
        return SDP

    def opened(self):
        return not self.closed

    def accept(self, remote):
        self.applied.append(remote)

    def send(self, text):
        self.writes.append(parse(text.encode()))
        self.other.incoming.append(text)

    def close(self):
        self.closed = True

    def poll(self):
        queue = list(self.incoming)
        self.incoming.clear()
        return queue


class Live(unittest.TestCase):
    def setUp(self):
        self.a, self.b = (Store(create(name), lambda _: None) for name in ('Ash', 'Mira'))
        left, right = Endpoint(), Endpoint()
        left.other, right.other = right, left
        self.x, self.y = Session(self.a, left), Session(self.b, right)

    def handshake(self):
        offer = self.x.offer()
        answer = self.y.respond('https://private.example/#join='+offer, lambda c: c == self.a.owner)
        self.assertIsNone(self.x.respond(answer, lambda c: c == self.b.owner))
        self.assertEqual(self.x.compare(), self.y.compare())

    def test_refusal_precedes_setting_remote_description(self):
        with self.assertRaises(Refuse):
            self.y.respond(self.x.offer(), lambda c: False)
        self.assertFalse(self.y.channel.applied or self.y.channel.writes or self.b.people)

    def test_only_selected_profile(self):
        third = create('Ash')[3][0]
        self.b.attach(self.b.contact(third), third)
        self.y.expected = third['id']
        with self.assertRaises(Refuse):
            self.y.respond(self.x.offer(), lambda _: True)
        self.assertFalse(self.y.channel.applied or self.y.channel.writes or self.a.people)

    def test_mismatch_closes_instead_of_confirming(self):
        self.handshake()
        with self.assertRaises(Refuse):
            self.x.approve('wrong')
        self.assertTrue(self.x.channel.closed)
        self.assertFalse(self.x.channel.writes or self.a.people or self.b.people)
        with self.assertRaises(Refuse):
            self.x.approve(self.y.compare())

    def test_wait_for_both_and_reject_early_history(self):
        self.handshake()
        self.y.approve(self.x.compare())
        self.x.poll()
        self.assertFalse(self.x.sync.active or self.y.sync.active or self.a.people or self.b.people)
        self.x.channel.incoming.append('{"type":"HAVE","ids":[]}')
        with self.assertRaises(Refuse):
            self.x.approve(self.y.compare())
        self.assertFalse(self.a.people or self.b.people)

    def test_separate_programs_post_in_both_directions(self):
        self.handshake()
        self.x.approve(self.y.compare())
        self.y.approve(self.x.compare())
        self.x.poll()
        parent = self.x.post(self.x.contact.rooms['board'], 'Should we meet at noon?')
        for _ in range(4):
            self.y.poll()
            self.x.poll()
        reply = self.y.post(self.y.contact.rooms['board'], 'Yes', parent['id'])
        for _ in range(4):
            self.x.poll()
            self.y.poll()
        self.assertEqual(self.a.posts, self.b.posts)
        self.assertEqual(self.a.posts[reply['id']]['parent'], parent['id'])
        for local, endpoint in ((self.a, self.x.channel), (self.b, self.y.channel)):
            for private in local.data[3][1:]:
                self.assertNotIn(private.encode(), wire(endpoint.writes))

    def test_file_can_carry_a_long_code_without_terminal_truncation(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'invitation.txt'
            text = 'CR2.p' + secrets.token_hex(6000)
            path.write_text(text)
            with patch('builtins.input', side_effect=['file', str(path)]):
                self.assertEqual(code_input(False), text)
            with patch('builtins.input', return_value=text):
                with self.assertRaises(Refuse):
                    code_input(False)
            for other in ('CRP2.p123', 'https://example.com/', 'CR2.p'+'x'*32768):
                with self.assertRaises(Refuse):
                    invitation(other)


if __name__ == '__main__':
    unittest.main()
