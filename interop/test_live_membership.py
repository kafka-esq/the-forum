"""Three independent stores and simulated ordered WebRTC channels."""
from copy import deepcopy
import unittest

import live_groups as groups
from live import Session
from live_store import Store, create
from mail import wire
from pocket import Refuse
from test_live import Endpoint
from travel import validate


def connect(a, b, flags=(True, True), approve=True):
    left, right = Endpoint(), Endpoint()
    left.other, right.other = right, left
    x = Session(a, left, b.owner[1], groups=flags[0])
    y = Session(b, right, a.owner[1], groups=flags[1])
    response = y.respond(x.offer(), lambda c: c == a.owner)
    x.respond(response, lambda c: c == b.owner)
    x.approve(y.compare())
    if approve:
        y.approve(x.compare())
        drain(x, y)
    return x, y


def drain(x, y):
    for _ in range(32):
        x.poll()
        y.poll()
        if not (x.channel.incoming or y.channel.incoming):
            return
    raise AssertionError('Consent messages did not settle.')


class Membership(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c = (Store(create(name), lambda data: None) for name in ('A', 'B', 'C'))
        for peer in self.b, self.c:
            self.a.attach(self.a.contact(peer.profile), peer.profile)
            peer.attach(peer.contact(self.a.profile), self.a.profile)
        self.room = groups.create(self.a, [self.b.owner[1], self.c.owner[1]], 'One topic', 'board')

    def test_pair_opt_in_only_and_first_ready_is_final(self):
        for flags in ((True, False), (False, True), (False, False)):
            x, y = connect(self.a, self.b, flags)
            for session in x, y:
                session.sync.receive(dict(type='READY', binding=session.binding, groups=1))
                self.assertFalse(session.sync.groups)
                self.assertNotIn(self.room.encode(), wire(session.channel.writes))
            self.assertFalse(self.b.data[6])
        x, y = connect(self.a, self.b, approve=False)
        self.assertFalse(self.b.data[6])
        self.assertEqual([f['type'] for f in x.channel.writes], ['READY'])
        with self.assertRaises(Refuse):
            y.decide(self.room, 'introduce')
        with self.assertRaises(Refuse):
            x.relay()
        with self.assertRaises(Refuse):
            Session(self.a, Endpoint(), self.b.owner[1], self.room, groups=True)
        with self.assertRaises(Refuse):
            Session(self.a, Endpoint(), groups=True)

    def test_unsolicited_group_frames_cannot_extend_pair(self):
        x, y = connect(self.a, self.b, flags=(True, False))
        with self.assertRaises(Refuse):
            y.sync.receive(dict(type='GROUP', state=groups.visible(self.a, self.room, self.b.owner[1])))
        self.assertFalse(self.b.data[6])

    def test_local_leave_preserved_after_reconnect_and_privacy_between_rooms(self):
        room = self.room
        for guest in self.b, self.c:
            x, y = connect(self.a, guest)
            self.assertEqual(groups.status(guest, guest.data[6][0]), 'offer')
            with self.assertRaises(Refuse):
                y.decide(room, 'join')
            y.decide(room, 'introduce')
            drain(x, y)
            self.assertFalse(any(f.get('room') == room for f in x.channel.writes+y.channel.writes))
            self.assertNotIn(room, guest.rooms)
            x.close()
            y.close()

        for guest in self.b, self.c:
            x, y = connect(self.a, guest)
            self.assertEqual(groups.status(guest, guest.data[6][0]), 'review')
            if guest is self.b:
                older = deepcopy(guest.data)
            y.decide(room, 'join')
            drain(x, y)
            if guest is self.b:
                self.assertNotIn(room, self.a.rooms)
            x.close()
            y.close()

        self.assertNotIn(room, self.b.rooms)
        # Restart with a pending join. A private-only link does not finish it.
        b = Store(deepcopy(self.b.data), lambda data: None)
        parent = self.a.write(self.a.rooms[room], room, 'Draft schedule')
        # A backup from before the first guest joined requires fresh review,
        # even if the organizer already has a newer signed decision.
        stale = Store(older, lambda data: None)
        x, y = connect(self.a, stale)
        self.assertEqual(groups.status(stale, stale.data[6][0]), 'review')
        self.assertNotIn(parent['id'], stale.posts)
        y.decide(room, 'join')
        drain(x, y)
        self.assertEqual(stale.rooms[room].posts, [parent])
        self.assertEqual([f['type'] for f in y.channel.writes].count('RESYNC'), 1)
        x.close()
        y.close()
        x, y = connect(self.a, b, flags=(False, True))
        self.assertNotIn(room, b.rooms)
        self.assertNotIn(parent['id'].encode(), wire(x.channel.writes))
        x, y = connect(self.a, b)
        self.assertEqual(b.rooms[room].posts, [parent])
        self.assertEqual(b.data[5], [])
        self.assertEqual(len(b.people), 1)
        self.assertEqual(x.channel.writes[1]['type'], 'GROUP')
        for f in x.channel.writes:
            if f.get('room') == room and f['type'] == 'HAVE':
                self.assertIn(parent['id'], f['ids'])
        x.close()
        y.close()
        groups.decide(b, room, 'leave')
        b = Store(deepcopy(b.data), lambda data: None)
        x, y = connect(self.a, b)
        private = x.post(x.contact.rooms['chat'], 'Still here')
        drain(x, y)
        self.assertEqual(b.data[6], [[room, None, None, []]])
        self.assertNotIn(room, b.rooms)
        self.assertEqual(list(b.posts), [private['id']])
        self.assertNotIn(room.encode(), wire(y.channel.writes))
        validate(b.data)

    def test_failed_write_does_not_announce_or_activate(self):
        x, y = connect(self.a, self.b)
        prior = deepcopy(self.b.data)
        sent = list(y.channel.writes)
        def fail(_):
            raise OSError('Disk full')
        self.b.commit = fail
        with self.assertRaises(OSError):
            y.decide(self.room, 'introduce')
        self.assertEqual(y.channel.writes, sent)
        self.assertEqual(prior, self.b.data)
        self.assertNotIn(self.room, self.b.rooms)


if __name__ == '__main__':
    unittest.main()
