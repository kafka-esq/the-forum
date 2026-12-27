"""Signed consent, retries and local departures using disposable profiles."""
from copy import deepcopy
import unittest
from unittest.mock import Mock

from live_groups import accept, create, decide, status, visible
from live_store import Store
from pocket import Refuse
from test_live_store import attach, temporary
from travel import validate


class Groups(unittest.TestCase):
    def setUp(self):
        self.host, self.a, self.b = temporary('Sam'), temporary('Ren'), temporary('Ren')
        self.hid, self.aid, self.bid = [p.owner[1] for p in (self.host, self.a, self.b)]
        for person in self.a, self.b:
            attach(self.host, person)
            attach(person, self.host)
        self.room = create(self.host, [self.aid, self.bid], ' Cafe\u0301 ', 'board')
        self.offer = visible(self.host, self.room, self.aid)

    def send(self, sender, receiver):
        packet = visible(sender, self.room, receiver.owner[1])
        self.assertTrue(accept(receiver, sender.owner[1], packet))
        self.assertFalse(accept(receiver, sender.owner[1], packet))
        validate(receiver.data)

    def prepare(self):
        for person in self.a, self.b:
            self.send(self.host, person)
            decide(person, self.room, 'introduce')
            self.send(person, self.host)
        for person in self.a, self.b:
            self.send(self.host, person)
            self.assertEqual(status(person, person.data[6][0]), 'review')

    def activate(self):
        self.prepare()
        for person in self.a, self.b:
            decide(person, self.room, 'join')
            self.send(person, self.host)
        for person in self.a, self.b:
            self.send(self.host, person)

    def test_offers_do_not_disclose_the_other_guest_or_the_nonce(self):
        self.assertEqual(self.offer['name'], 'Café')
        self.assertEqual(self.offer['nonce'], '')
        self.assertEqual(len(self.offer['introductions']), 1)
        self.assertIsNone(visible(self.host, self.room, self.hid))
        self.assertIsNone(visible(self.host, 'unknown', self.aid))
        self.send(self.host, self.a)
        self.assertEqual(status(self.a, self.a.data[6][0]), 'offer')
        self.assertIsNone(visible(self.a, self.room, self.hid))
        self.assertRaises(Refuse, decide, self.a, self.room, 'join')
        decide(self.a, self.room, 'introduce')
        self.assertEqual(status(self.a, self.a.data[6][0]), 'waiting')
        self.assertRaises(Refuse, decide, self.a, self.room, 'join')
        reply = visible(self.a, self.room, self.hid)
        self.assertEqual(reply['nonce'], '')
        self.assertEqual(len(reply['joins']), 1)
        self.assertFalse(accept(self.host, self.bid, reply))
        self.assertFalse(accept(self.host, self.aid, dict(reply, nonce=self.aid)))
        self.send(self.a, self.host)
        self.assertEqual(visible(self.host, self.room, self.bid), self.offer)
        self.assertNotIn(self.room, self.host.rooms)
        self.assertNotIn(self.room, self.a.rooms)
        self.assertRaises(Refuse, decide, self.a, self.room, 'introduce')

    def test_unanimous_membership_after_restart_and_reordered_approvals(self):
        self.prepare()
        self.a = Store(deepcopy(self.a.data), lambda _: None)
        old = visible(self.host, self.room, self.aid)
        for person in self.a, self.b:
            self.assertEqual(set(person.people), {self.hid})
            decide(person, self.room, 'join')
            self.assertNotIn(self.room, person.rooms)
            self.assertFalse(accept(person, self.hid, old))
            self.assertRaises(Refuse, decide, person, self.room, 'join')
        self.send(self.b, self.host)
        self.assertNotIn(self.room, self.host.rooms)
        self.send(self.host, self.a)
        self.send(self.a, self.host)
        self.send(self.host, self.b)
        for person in self.host, self.a, self.b:
            self.assertEqual(status(person, person.data[6][0]), 'active')
            self.assertEqual(set(person.rooms[self.room].members), {self.hid, self.aid, self.bid})
        self.assertNotIn(self.bid, self.a.people)
        self.assertIsNone(visible(self.a, self.room, self.bid))

    def test_roster_cannot_bypass_introduction_or_first_review(self):
        attach(self.a, self.b)
        attach(self.b, self.a)
        fresh = Store(deepcopy(self.a.data), lambda _: None)
        self.send(self.host, fresh)
        self.prepare()
        self.assertFalse(accept(fresh, self.hid, visible(self.host, self.room, self.aid)))
        decide(fresh, self.room, 'introduce')
        self.assertFalse(accept(fresh, self.bid, visible(self.b, self.room, self.aid)))
        decide(self.a, self.room, 'join')
        self.send(self.a, self.host)
        decide(self.b, self.room, 'join')
        self.send(self.b, self.host)
        self.send(self.host, fresh)
        self.assertEqual(status(fresh, fresh.data[6][0]), 'review')
        self.assertNotIn(self.room, fresh.rooms)
        decide(fresh, self.room, 'join')
        self.assertIn(self.room, fresh.rooms)

    def test_decline_and_departure_keep_only_a_marker_for_this_room(self):
        self.activate()
        other = create(self.host, [self.aid, self.bid], 'Café', 'board')
        offer = visible(self.host, other, self.aid)
        self.assertTrue(accept(self.a, self.hid, offer))
        decide(self.a, other, 'leave')
        self.assertFalse(accept(self.a, self.hid, offer))
        group = self.a.rooms[self.room]
        event = self.a.write(group, self.room, 'Example')
        pair = self.a.people[self.hid]
        kept = self.a.write(pair, pair.rooms['board'], 'Private')
        decide(self.a, self.room, 'leave')
        self.assertNotIn(event['id'], self.a.posts)
        self.assertRaises(Refuse, self.a.write, group, self.room, 'No longer active')
        reopened = Store(deepcopy(self.a.data), lambda _: None)
        self.assertEqual(reopened.data[6], [[self.room, None, None, []], [other, None, None, []]])
        self.assertEqual(status(reopened, reopened.data[6][0]), 'left')
        self.assertIsNone(visible(reopened, self.room, self.hid))
        self.assertFalse(accept(reopened, self.hid, self.offer))
        self.assertFalse(accept(reopened, self.hid, visible(self.host, self.room, self.aid)))
        self.assertEqual(reopened.posts, {kept['id']: kept})
        self.assertIn(self.room, self.host.rooms)

    def test_per_organizer_offer_limit_survives_restart(self):
        for _ in range(8):
            room = create(self.host, [self.aid, self.bid], 'Same name', 'chat')
            self.assertTrue(accept(self.a, self.hid, visible(self.host, room, self.aid)))
        restored = Store(deepcopy(self.a.data), lambda _: None)
        self.assertFalse(accept(restored, self.hid, self.offer))
        decide(restored, room, 'leave')
        self.assertTrue(accept(restored, self.hid, self.offer))

    def test_invalid_offer_or_commit_failure_changes_nothing(self):
        before = deepcopy(self.a.data)
        for packet in (None, {}, dict(self.offer, id='bad'), dict(self.offer, extra=1),
                       dict(self.offer, name='Renamed'), dict(self.offer, nonce=self.bid),
                       dict(self.offer, joins=[]), dict(self.offer, format='chat')):
            self.assertFalse(accept(self.a, self.hid, packet))
        self.a.commit = Mock(side_effect=OSError('Simulated unavailable storage'))
        self.assertRaises(OSError, accept, self.a, self.hid, self.offer)
        self.assertEqual(self.a.data, before)
        self.assertIsNone(visible(self.a, self.room, self.hid))
        self.assertRaises(Refuse, create, self.host, [self.aid, self.aid], 'Title', 'chat')
        self.assertRaises(Refuse, create, self.host, [self.aid, self.bid], 'Title', 'poll')

    def test_another_contact_cannot_join_by_copying_the_offer(self):
        outsider = temporary('Ren')
        other = attach(self.host, outsider).other
        attach(outsider, self.host)
        self.assertIsNone(visible(self.host, self.room, other))
        self.assertTrue(accept(outsider, self.hid, self.offer))
        decide(outsider, self.room, 'introduce')
        reply = visible(outsider, self.room, self.hid)
        self.assertFalse(accept(self.host, other, reply))
        self.assertEqual(visible(self.host, self.room, self.aid), self.offer)

    def test_invalid_duplicate_cannot_borrow_a_stored_signature(self):
        self.prepare()
        decide(self.b, self.room, 'join')
        self.send(self.b, self.host)
        packet = visible(self.host, self.room, self.aid)
        damaged = deepcopy(packet)
        damaged['introductions'][0]['signature'] = packet['joins'][0]['signature']
        self.assertFalse(accept(self.a, self.hid, damaged))
        self.assertFalse(accept(self.a, self.hid, dict(packet, joins=packet['joins'][::-1])))
        self.assertFalse(accept(self.a, self.hid, dict(packet, nonce=self.bid)))
        self.assertTrue(accept(self.a, self.hid, packet))
        packet['name'] = 'Changed after delivery'
        self.assertEqual(self.a.data[6][0][1]['name'], 'Café')
        validate(self.a.data)
