"""Offline two-client checks with real signing and a controlled transport."""
from collections import deque
from io import StringIO
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch

from live import Session, code_input, conversation, invitation
from live_store import Store, create, install, unlocked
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
        self.sessions()

    def sessions(self, known=False):
        left, right = Endpoint(), Endpoint()
        left.other, right.other = right, left
        self.x = Session(self.a, left, self.b.owner[1] if known else None)
        self.y = Session(self.b, right, self.a.owner[1] if known else None)

    def handshake(self):
        offer = self.x.offer()
        answer = self.y.respond('https://private.example/#join='+offer, lambda c: c == self.a.owner)
        self.assertIsNone(self.x.respond(answer, lambda c: c == self.b.owner))
        self.assertEqual(self.x.compare(), self.y.compare())

    def connect(self):
        self.handshake()
        self.x.approve(self.y.compare())
        self.y.approve(self.x.compare())
        self.x.poll()

    def terminal(self, lines):
        self.screen = StringIO()
        with patch('sys.stdin', StringIO(lines)), patch('sys.stdout', self.screen), \
             patch('live.select.select', return_value=([1], [], [])):
            conversation(self.a, self.x.contact, self.x)
        return self.screen.getvalue()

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
        self.connect()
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

    def test_link_lost_after_save_keeps_post_and_offline_reply_across_restart(self):
        key = secrets.token_bytes(32)
        with tempfile.TemporaryDirectory() as folder, patch('travel.recovery_key', return_value=key):
            root = Path(folder) / 'profile'
            install(root, self.a.data, key)
            with unlocked(root) as self.a:
                self.sessions()
                self.connect()
                with patch.object(self.x.channel, 'send', side_effect=Refuse('private details')) as send:
                    screen = self.terminal('/post First topic\n/reply 1 Next detail\n/quit\n')
                self.assertEqual(send.call_count, 1)
                self.assertEqual(screen.count('First topic'), 1)
                self.assertIn('Saved on this device. Delivery is unknown. No need to post again.', screen)
                self.assertIn('keep writing offline', screen)
                self.assertIn('#2 Board reply to 1', screen)
                self.assertNotIn('private details', screen)
                self.assertTrue(self.x.closed and self.x.channel.closed)
                self.assertFalse(self.b.posts)
                first, reply = self.x.contact.posts
                self.assertEqual(reply['parent'], first['id'])
                self.y.close()
            with unlocked(root) as self.a:
                self.assertEqual(list(self.a.posts.values()), [first, reply])
                self.sessions(known=True)
                self.connect()
                for _ in range(4):
                    self.y.poll()
                    self.x.poll()
                self.assertEqual(self.b.posts, self.a.posts)
                self.assertEqual(self.y.contact.posts, [first, reply])

    def test_poll_loss_stays_in_same_conversation_offline(self):
        self.connect()
        with patch.object(self.x.channel, 'poll', side_effect=ConnectionError) as poll, \
             patch.object(self.x.channel, 'send') as send:
            screen = self.terminal('/chat Offline note\n/quit\n')
        self.assertEqual(poll.call_count, 1)
        send.assert_not_called()
        self.assertIn('Type /quit and reopen to reconnect.', screen)
        self.assertEqual(screen.count('Offline note'), 1)
        self.assertTrue(self.x.closed and self.x.channel.closed)
        self.assertEqual(self.x.contact.posts[0]['content'], 'Offline note')
        self.assertFalse(self.b.posts)

    def test_poll_loss_after_announcement_never_claims_delivery_or_reposts(self):
        self.connect()
        self.x.channel.writes.clear()  # Skip the two initial inventories.
        with patch.object(self.x.channel, 'poll', side_effect=[[], Refuse('connection lost')]):
            screen = self.terminal('/chat First note\n/chat Second offline\n/quit\n')
        self.assertEqual(screen.count('First note'), 1)
        self.assertIn('Saved on this device. Delivery is unknown. No need to post again.', screen)
        self.assertLess(screen.index('First note'), screen.index('Delivery is unknown'))
        self.assertLess(screen.index('Delivery is unknown'), screen.index('Second offline'))
        first, second = self.x.contact.posts
        announced = [f['ids'] for f in self.x.channel.writes if f['type'] == 'HAVE']
        self.assertEqual(announced, [[first['id']]])
        self.assertEqual(second['content'], 'Second offline')
        self.assertFalse(self.b.posts)

    def test_commit_failure_stops_without_echo_or_offline_retry(self):
        self.connect()
        with patch.object(self.a, 'commit', side_effect=OSError('disk full')) as commit, \
             patch.object(self.x.channel, 'send') as send, self.assertRaisesRegex(OSError, 'disk full'):
            self.terminal('/chat Uncommitted\n/chat Never attempted\n/quit\n')
        self.assertEqual(commit.call_count, 1)
        send.assert_not_called()
        self.assertTrue(self.x.closed and self.x.channel.closed)
        self.assertFalse(self.a.posts)
        for message in ('Uncommitted', 'Never attempted', 'Saved on this device', 'keep writing offline'):
            self.assertNotIn(message, self.screen.getvalue())

    def test_protocol_refusal_is_not_an_offline_fallback(self):
        self.connect()
        self.x.channel.incoming.append('{"type":"HAVE","ids":[]}')
        with self.assertRaises(Refuse):
            self.terminal('/chat Never attempted\n/quit\n')
        self.assertTrue(self.x.closed and self.x.channel.closed)
        self.assertFalse(self.a.posts)
        self.assertNotIn('keep writing offline', self.screen.getvalue())

    def test_internal_publish_refusal_reports_saved_post_and_stops(self):
        self.connect()
        with patch.object(self.x.sync, 'publish', side_effect=Refuse('wrong scope')), \
             self.assertRaisesRegex(Refuse, 'Saved on this device.*Sync stopped'):
            self.terminal('/chat Already saved\n/chat Not attempted\n/quit\n')
        self.assertTrue(self.x.closed and self.x.channel.closed)
        self.assertEqual([e['content'] for e in self.a.posts.values()], ['Already saved'])
        self.assertNotIn('keep writing offline', self.screen.getvalue())

    def test_disk_failure_while_polling_does_not_become_transport_loss(self):
        self.connect()
        self.y.post(self.y.contact.rooms['chat'], 'From Mira')
        self.x.poll()
        self.y.poll()
        with patch.object(self.a, 'commit', side_effect=OSError('disk full')), \
             self.assertRaisesRegex(OSError, 'disk full'):
            self.terminal('/chat Never attempted\n/quit\n')
        self.assertTrue(self.x.closed and self.x.channel.closed)
        self.assertFalse(self.a.posts)
        self.assertNotIn('From Mira', self.screen.getvalue())
        self.assertNotIn('keep writing offline', self.screen.getvalue())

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
