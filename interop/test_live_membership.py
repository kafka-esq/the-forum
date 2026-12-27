"""Independent stores and simulated ordered WebRTC and site channels."""
from copy import deepcopy
import unittest

import live_groups as groups
from live import Session
from live_store import Store, create
from mail import digest, wire
from pocket import Refuse
from test_live import Endpoint
from test_live_group_ui import show
from test_live_store import attach, temporary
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


class Pipe(Endpoint):
    def start(self, me, peer, secret, scope):
        return digest(['test site', sorted((me[1], peer[1])), scope])


def site_connect(a, b, flags=(True, True), approve=True):
    left, right = Pipe(), Pipe()
    left.other, right.other = right, left
    x = Session(a, left, b.owner[1], membership=flags[0])
    y = Session(b, right, a.owner[1], membership=flags[1])
    x.relay()
    y.relay()
    x.approve(y.compare())
    if approve:
        y.approve(x.compare())
        drain(x, y)
    return x, y


def sent(session):
    return [f['state'] for f in session.channel.writes if f['type'] == 'GROUP']


class SiteMembership(unittest.TestCase):
    def setUp(self):
        self.host, self.a, self.b = map(temporary, ('Host', 'First', 'Second'))
        for guest in self.a, self.b:
            attach(self.host, guest)
            attach(guest, self.host)
        self.people = [self.a.owner[1], self.b.owner[1]]
        self.room = groups.create(self.host, self.people, 'Meal', 'chat')

    def test_session_permission_requires_saved_pair_site_and_both_approvals(self):
        saved = self.people[0]
        for opts in (dict(expected=saved, scope=self.room), dict(expected=saved, groups=True), {}):
            with self.assertRaises(Refuse):
                Session(self.host, Pipe(), membership=True, **opts)
        with self.assertRaises(Refuse):
            Session(self.host, Pipe(), self.people[0], membership=True).offer()
        for flags in (True, False), (False, True), (False, False):
            x, y = site_connect(self.host, self.a, flags)
            for session, enabled in zip((x, y), flags):
                ready = session.channel.writes[0]
                self.assertNotIn('groups', ready)
                self.assertEqual(ready.get('membership'), 1 if enabled else None)
                session.sync.receive(dict(type='READY', binding=session.binding, membership=1, groups=1))
                self.assertFalse(session.sync.membership or session.sync.groups)
                self.assertFalse(sent(session))
            event = x.post(x.contact.rooms['chat'], 'Still here')
            drain(x, y)
            self.assertIn(event['id'], self.a.posts)
            with self.assertRaises(Refuse):
                y.sync.receive(dict(type='GROUP', state=groups.visible(self.host, self.room, self.people[0])))
            self.assertFalse(self.a.data[6])

    def test_first_ready_is_final_even_before_local_approval(self):
        for value in True, '1', 0, 2, None:
            x, y = site_connect(self.host, self.a, approve=False)
            self.assertEqual([f['type'] for f in x.channel.writes], ['READY'])
            self.assertFalse(x.sync.membership)
            y.channel.incoming.clear()
            y.sync.receive(dict(type='READY', binding=y.binding, membership=value, groups=1))
            y.sync.receive(dict(type='READY', binding=y.binding, membership=1))
            self.assertFalse(y.sync.membership)
            self.assertFalse(y.channel.writes)
            y.approve(x.compare())
            self.assertFalse(y.sync.membership or y.sync.groups)
            self.assertFalse(sent(y))

    def first_join(self):
        for guest in self.a, self.b:
            x, y = site_connect(self.host, guest)
            self.assertTrue(x.sync.membership and y.sync.membership)
            self.assertFalse(x.sync.groups or y.sync.groups)
            self.assertFalse(sent(y))
            self.assertEqual(len(sent(x)[0]['introductions']), 1)
            self.assertEqual(sent(x)[0]['nonce'], '')
            self.assertNotIn('Second' if guest is self.a else 'First',
                             show(guest, '1', 'introduce', session=y))
            drain(x, y)
            self.assertEqual(len(sent(y)[0]['introductions']), 2)
            self.assertNotIn(self.room, guest.rooms)
            if guest is self.a:
                self.assertEqual(len(sent(x)), 1)
            else:
                self.assertEqual(len(sent(x)[1]['introductions']), 3)
                self.assertIn('First', show(guest, '1', 'join', session=y))
                drain(x, y)
                self.assertEqual(len(sent(y)[1]['joins']), 2)
                self.assertNotIn(self.room, self.host.rooms)
            x.close()
            y.close()

    def test_reconnect_finishes_missing_decision_no_history_or_automatic_rejoin(self):
        self.first_join()
        old = Store(deepcopy(self.a.data), lambda _: None)
        x, y = site_connect(self.host, self.a)
        self.assertEqual(groups.status(self.a, self.a.data[6][0]), 'review')
        y.decide(self.room, 'join')
        drain(x, y)
        self.assertIn(self.room, self.host.rooms)
        self.assertIn(self.room, self.a.rooms)
        self.assertNotIn(self.room, self.b.rooms)
        self.assertEqual(len(sent(y)[-1]['joins']), 3)
        self.assertEqual(len(sent(x)), 1)
        post = self.host.write(self.host.rooms[self.room], self.room, 'Private group content')
        x, y = site_connect(self.host, self.b)
        self.assertIn(self.room, self.b.rooms)
        self.assertEqual(len(sent(x)), 1)
        self.assertEqual(len(sent(y)), 1)
        self.assertEqual(len(sent(x)[0]['joins']), 3)
        self.assertNotIn(post['id'], self.b.posts)
        self.assertNotIn(post['id'].encode(), wire(x.channel.writes))
        self.assertFalse(any(f.get('room') == self.room for f in x.channel.writes+y.channel.writes))
        x.sync.receive(dict(type='GROUP', state=sent(y)[0]))
        self.assertEqual(len(sent(x)), 1)
        x, y = site_connect(self.host, self.b)
        x.sync.receive(dict(type='RESYNC', binding=x.binding))
        drain(x, y)
        self.assertFalse(sent(x) or sent(y))
        self.assertNotIn('Meal', show(self.b, session=y))
        with self.assertRaises(Refuse):
            x.sync.receive(dict(type='WANT', room=self.room, ids=[post['id']]))
        x, y = site_connect(self.host, old)
        self.assertEqual(groups.status(old, old.data[6][0]), 'review')
        self.assertNotIn(self.room, old.rooms)
        self.assertNotIn(post['id'], old.posts)

    def test_active_guest_replies_only_to_verified_roster_missing_own_agreement(self):
        initial = groups.visible(self.host, self.room, self.people[0])
        self.first_join()
        proposal = groups.visible(self.host, self.room, self.people[0])
        x, y = site_connect(self.host, self.a)
        y.decide(self.room, 'join')
        drain(x, y)
        final = groups.visible(self.host, self.room, self.people[0])
        x, y = site_connect(self.host, self.a)
        malformed = deepcopy(proposal)
        malformed['joins'][0]['signature'] = 'invalid'
        already_joined = deepcopy(final)
        already_joined['joins'] = [j for j in final['joins'] if j['id'] != self.people[1]]
        for state in (initial, malformed, already_joined, final):
            y.sync.receive(dict(type='GROUP', state=state))
            self.assertFalse(sent(y))
        y.sync.receive(dict(type='GROUP', state=proposal))
        y.sync.receive(dict(type='GROUP', state=proposal))
        self.assertEqual(sent(y), [final])
        drain(x, y)
        self.assertFalse(sent(x))

    def test_dismissal_and_failed_commit_never_publish_approval(self):
        x, y = site_connect(self.host, self.a)
        before = deepcopy(self.a.data)
        save = self.a.commit
        def fail(_):
            raise OSError('Disk full')
        self.a.commit = fail
        with self.assertRaises(OSError):
            y.decide(self.room, 'introduce')
        self.assertFalse(sent(y))
        self.assertEqual(self.a.data, before)
        self.a.commit = save
        groups.decide(self.a, self.room, 'leave')
        x, y = site_connect(self.host, self.a)
        self.assertFalse(sent(y))
        self.assertEqual(self.a.data[6], [[self.room, None, None, []]])

    def test_two_guests_never_exchange_decisions(self):
        self.first_join()
        attach(self.a, self.b)
        attach(self.b, self.a)
        x, y = site_connect(self.a, self.b)
        self.assertFalse(sent(x) or sent(y))
        before = deepcopy(self.a.data)
        x.sync.receive(dict(type='GROUP', state=groups.visible(self.b, self.room, self.a.owner[1])))
        self.assertEqual(self.a.data, before)
        self.assertNotIn('Meal', show(self.a, session=x))

    def test_eight_rooms_per_organizer_with_updates_and_next_connection(self):
        rooms = [self.room]
        attach(self.a, self.b)
        for i in range(8):
            rooms.append(groups.create(self.host, self.people, 'Meal '+str(i), 'chat'))
        groups.create(self.a, [self.host.owner[1], self.b.owner[1]], 'Walk', 'board')
        x, y = site_connect(self.host, self.a)
        self.assertEqual(len(sent(x)), 8)
        self.assertEqual(len(sent(y)), 1)
        room = sent(x)[0]['id']
        y.decide(room, 'introduce')
        drain(x, y)
        x.sync.receive(dict(type='RESYNC', binding=x.binding))
        drain(x, y)
        self.assertEqual(len(sent(x)), 8)
        self.assertEqual(len(self.a.data[6]), 9)
        x, y = site_connect(self.host, self.a)
        self.assertEqual({s['id'] for s in sent(x)}, set(rooms)-{room})
        self.assertEqual(len(self.a.data[6]), 10)


if __name__ == '__main__':
    unittest.main()
