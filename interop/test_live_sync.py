"""Run python3 -B interop/test_live_sync.py for an offline protocol check."""
from collections import deque
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from live_sync import Sync
from mail import digest, encode, wire
from pocket import Refuse, validate_post


LINK, CHAT, BOARD, GROUP = [digest([s]) for s in ('link', 'chat', 'board', 'group')]
READY = dict(type='READY', binding=LINK, groups=1, resume=1)
SIGNER = Ed25519PrivateKey.generate()
AUTHOR = encode(SIGNER.public_key().public_bytes_raw())


def post(n, room=CHAT, parent=None):
    text = 'New plan ' + str(n)
    body = ['relay.post.v1', room, AUTHOR, n, parent, text]
    return dict(id=digest(body), room=room, author=AUTHOR, time=n, parent=parent,
                content=text, signature=encode(SIGNER.sign(wire(body))))


def verify(record):
    validate_post(record, (CHAT, BOARD, GROUP), (AUTHOR,))


class LiveSync(unittest.TestCase):
    def setUp(self):
        self.out = []
        self.attached = []
        self.stored = []

    def open(self, rooms=None, scope='', ready=READY):
        if rooms is None:
            rooms = {CHAT: [], BOARD: []}

        def persist(event):
            verify(event)
            self.stored.append(event)

        session = Sync(LINK, rooms, self.out.append, lambda: self.attached.append(True), persist, scope)
        if ready:
            session.receive(ready)
            session.approve()
            self.out.clear()
        return session

    def test_approval_in_either_order_no_premature_inventory(self):
        for local_first in (False, True):
            session = self.open(ready=None)
            if local_first:
                session.approve()
                self.assertEqual(self.out, [dict(type='READY', binding=LINK, resume=1)])
            else:
                session.receive(READY)
                self.assertEqual(self.out, [])
            self.assertFalse(session.active)
            self.assertEqual(self.attached, [])
            session.approve()
            session.receive(READY)
            session.receive(READY)
            session.approve()
            self.assertTrue(session.active)
            self.assertEqual(self.attached, [True])
            self.assertEqual(self.out, [dict(type='READY', binding=LINK, resume=1),
                                        dict(type='HAVE', room=CHAT, ids=[]),
                                        dict(type='HAVE', room=BOARD, ids=[])])
            self.out.clear()
            self.attached.clear()

    def test_fail_closed_during_approval(self):
        for frame in (dict(READY, room=None), dict(READY, room=GROUP), dict(READY, binding=CHAT),
                      dict(type='RESYNC', binding=LINK), dict(type='WANT', room=CHAT, ids=[]),
                      dict(type='EVENT', room=CHAT, event=post(1))):
            session = self.open(ready=None)
            session.approve()
            self.out.clear()
            with self.assertRaises(Refuse):
                session.receive(frame)
            with self.assertRaises(Refuse):
                session.receive(READY)
            self.assertFalse(session.active)
            self.assertEqual(self.out + self.attached + self.stored, [])

    def test_group_scope_is_independent_of_personal_approval(self):
        with self.assertRaises(Refuse):
            self.open({CHAT: [], GROUP: []}, GROUP, None)
        session = self.open({GROUP: []}, GROUP, None)
        with self.assertRaises(Refuse):
            session.receive(READY)
        session = self.open({GROUP: []}, GROUP, None)
        session.approve()
        self.assertEqual(self.out, [dict(type='READY', room=GROUP, binding=LINK, resume=1)])
        session.receive(dict(type='READY', binding=LINK, room=GROUP, resume=1))
        sample = post(1, GROUP)
        session.receive(dict(type='EVENT', room=GROUP, event=sample))
        self.assertEqual(self.stored, [sample])
        self.assertEqual(self.out[-1], dict(type='HAVE', room=GROUP, ids=[sample['id']]))
        self.out.clear()
        for request in [dict(type='RESYNC', binding=LINK), dict(type='RESYNC', room=GROUP, binding=CHAT)]:
            session.receive(request)
        self.assertEqual(self.out, [])
        session.receive(dict(type='RESYNC', room=GROUP, binding=LINK))
        self.assertEqual(self.out, [dict(type='HAVE', room=GROUP, ids=[sample['id']])])
        self.out.clear()
        with self.assertRaises(Refuse):
            session.receive(dict(type='WANT', room=CHAT, ids=[sample['id']]))
        self.assertEqual(self.out, [])

    def test_serve_only_known_records_in_requested_room(self):
        original = post(0)
        rooms = {CHAT: [original], BOARD: []}
        session = self.open(rooms)
        key = original['id']
        original['content'] = 'overwritten'
        session.receive(dict(type='WANT', room=BOARD, ids=[key]))
        session.receive(dict(type='WANT', room=CHAT, ids=[GROUP, key, key]))
        self.assertEqual(self.out, [dict(type='EVENT', room=CHAT, event=post(0))])
        session.publish(post(1, BOARD))
        self.assertEqual(rooms[BOARD], [])
        with self.assertRaises(Refuse):
            session.publish(post(1, GROUP))

    def test_no_acknowledgment_of_failed_consent_write_or_unverified_post(self):
        def fail(*args):
            raise Refuse('Storage closed.')

        session = Sync(LINK, {CHAT: []}, self.out.append, fail, verify)
        session.approve()
        self.out.clear()
        with self.assertRaises(Refuse):
            session.receive(READY)
        self.assertFalse(session.active)
        self.assertEqual(self.out, [])
        for store, record in [(fail, post(0)), (verify, dict(post(0), content='changed')),
                              (verify, dict(post(0), signature=post(1)['signature']))]:
            session = Sync(LINK, {CHAT: []}, self.out.append, lambda: None, store)
            session.receive(READY)
            session.approve()
            self.out.clear()
            with self.assertRaises(Refuse):
                session.receive(dict(type='EVENT', room=CHAT, event=record))
            self.assertFalse(session.active)
            self.assertEqual(self.out, [])

    def test_proactive_event_duplicate_and_conflict(self):
        session = self.open()
        event = post(1)
        frame = dict(type='EVENT', room=CHAT, event=event)
        session.receive(frame)
        session.receive(frame)
        self.assertEqual(self.stored, [event])
        self.assertEqual(self.out, [dict(type='HAVE', room=CHAT, ids=[event['id']])])
        with self.assertRaises(Refuse):
            session.receive(dict(frame, event=dict(event, content='other')))

    def test_malformed_frames_never_emit_partial_responses(self):
        sample = post(9)
        for frame in (None, [], {}, dict(type='GROUP', room=CHAT),
                      dict(type='WANT', room=CHAT, ids=[sample['id'], 'invalid']),
                      dict(type='HAVE', room=CHAT, ids=[CHAT] * 129),
                      dict(type='HAVE', room=CHAT, ids=[[]]), dict(type='HAVE', room=CHAT, ids=None),
                      dict(type='HAVE', room=GROUP, ids=[CHAT]),
                      dict(type='EVENT', room=BOARD, event=sample)):
            session = self.open({CHAT: [sample], BOARD: []})
            with self.assertRaises(Refuse):
                session.receive(frame)
            self.assertEqual(self.out + self.stored, [])

    @patch('live_sync.monotonic')
    def test_request_window_timeouts_and_recovery(self, clock):
        clock.return_value = 0
        session = self.open()
        events = [post(i) for i in range(36)]
        ids = [event['id'] for event in events]
        frame = dict(type='HAVE', room=CHAT, ids=ids)
        session.receive(frame)
        session.receive(frame)
        self.assertEqual(self.out, [dict(type='WANT', room=CHAT, ids=ids[:16])])
        # A proactive queued event must never be requested later.
        session.receive(dict(type='EVENT', room=CHAT, event=events[16]))
        session.receive(dict(type='EVENT', room=CHAT, event=events[7]))
        self.assertEqual(self.out[-1]['ids'], ids[17:18])
        clock.return_value = 20
        session.tick()
        self.assertEqual(self.out[-1]['ids'], ids[18:34])
        clock.return_value = 40
        session.tick()
        self.assertEqual(self.out[-1]['ids'], ids[34:])
        session.receive(frame)
        self.assertEqual(self.out[-1]['ids'], ids[:7] + ids[8:15])

    @patch('live_sync.monotonic')
    def test_bound_pending_and_retry_overflow_on_later_inventory(self, clock):
        clock.return_value = 0
        session = self.open()
        ids = [digest([i]) for i in range(17000)]
        for start in range(0, len(ids), 128):
            session.receive(dict(type='HAVE', room=BOARD, ids=ids[start:start + 128]))
        self.assertEqual(len(session._pending), 16)
        self.assertEqual(len(session._waiting), 16384)
        for step in range(1, 1026):
            clock.return_value = step * 20
            session.tick()
        self.assertEqual(len(session._pending) + len(session._waiting), 0)
        session.receive(dict(type='HAVE', room=BOARD, ids=ids[-1:]))
        self.assertEqual(self.out[-1]['ids'], ids[-1:])

    @patch('live_sync.monotonic')
    def test_coalesced_inventory_only_when_negotiated(self, clock):
        clock.return_value = 0
        frame = dict(type='RESYNC', binding=LINK)
        for ready in (dict(type='READY', binding=LINK), dict(READY, resume=True)):
            legacy = self.open(ready=ready)
            legacy.receive(READY)  # duplicate approval cannot change capabilities
            legacy.receive(frame)
            self.assertEqual(self.out, [])
        session = self.open()
        session.receive(dict(frame, room=CHAT))
        session.receive(dict(frame, binding=CHAT))
        self.assertEqual(self.out, [])
        for _ in range(4):
            session.receive(frame)
        self.assertEqual(len(self.out), 2)
        clock.return_value = 5
        session.tick()
        session.tick()
        self.assertEqual([f['type'] for f in self.out], ['HAVE'] * 4)

    @patch('live_sync.monotonic')
    def test_resume_retries_do_not_starve_unrequested_posts(self, clock):
        clock.return_value = 0
        session = self.open()
        ids = [digest([i]) for i in range(18)]
        session.receive(dict(type='HAVE', room=CHAT, ids=ids))
        for t in (2, 7, 12, 17):
            clock.return_value = t
            session.receive(dict(type='RESYNC', binding=LINK))
            self.assertEqual(self.out[-1], dict(type='WANT', room=CHAT, ids=ids[:16]))
        clock.return_value = 20
        session.tick()
        self.assertEqual(self.out[-1], dict(type='WANT', room=CHAT, ids=ids[16:]))

    def test_two_live_sessions_exchange_three_inventory_pages_and_late_parent(self):
        outgoing = [deque(), deque()]
        histories = [[], []]
        posts = [post(n) for n in range(310)]
        reply = post(318, BOARD, post(312, BOARD)['id'])

        def endpoint(index):
            def store(record):
                verify(record)
                histories[index].append(record)
            rooms = {CHAT: [] if index else posts, BOARD: [reply] if index else []}
            return Sync(LINK, rooms, outgoing[index].append, lambda: None, store)

        peers = [endpoint(0), endpoint(1)]
        for peer in peers:
            peer.approve()

        def drain():
            budget = 5000
            while any(outgoing):
                for index, queue in enumerate(outgoing):
                    if queue:
                        budget -= 1
                        self.assertGreater(budget, 0)
                        peers[1 - index].receive(queue.popleft())

        drain()
        self.assertEqual(histories[1], posts)
        self.assertEqual(histories[0], [reply])
        parent = post(312, BOARD)
        peers[0].publish(parent)
        drain()
        self.assertEqual(histories[1], posts + [parent])
        self.assertEqual(histories[0], [reply])


if __name__ == '__main__':
    unittest.main()
