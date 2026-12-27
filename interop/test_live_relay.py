"""Interoperability with the same packet format as src/site-link.mjs.

No browser, HTTP access, operator, external keys or message files.
"""
import asyncio
import unittest
from unittest.mock import patch

from live import Session, exchange_cards, review_card
from live_relay import Exchange, Refuse, Relay, site_origin, unpack
from mail import wire
from pocket import signed_code
from direct_wire import comparison
from test_live_store import attach, temporary


class Slots:
    def __init__(self):
        self.waiting, self.requests = {}, []

    async def post(self, row):
        self.requests.append(row)
        slot = row['slot']
        if slot in self.waiting:
            peer, response = self.waiting.pop(slot)
            if peer['side'] == row['side']:
                raise AssertionError('Duplicate side')
            response.set_result(row['data'])
            return peer['data']
        response = asyncio.get_running_loop().create_future()
        self.waiting[slot] = row, response
        return await response


class RelayChecks(unittest.IsolatedAsyncioTestCase):
    async def test_site_connection_and_batches(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        slots = Slots()
        a, b = [Exchange('https://forum.example', local.owner, peer.owner, '', slots.post)
                for local, peer in ((ash, mira), (mira, ash))]
        with patch('live_relay.time.time_ns', return_value=1710000000000000000):
            first = await asyncio.wait_for(asyncio.gather(a.start(ash.secret), b.start(mira.secret)), 4)
            second = await asyncio.wait_for(asyncio.gather(a.start(ash.secret), b.start(mira.secret)), 4)
        self.assertEqual(first[0], first[1])
        self.assertEqual(second[0], second[1])
        self.assertNotEqual(first[0], second[0])
        binding, key = second[0]
        self.assertFalse(slots.waiting)
        self.assertEqual(len(slots.requests), 8)
        frame = {'type': 'TEST', 'value': 'Café 🌿'}
        raw = wire([frame])
        params = ['data', binding, a.side, 0]
        left, right = await asyncio.wait_for(asyncio.gather(
            a.round(key, params, raw + bytes(-len(raw) % 256)),
            b.round(key, params, bytes(32))), 4)
        self.assertEqual(left, bytes(32))
        self.assertEqual(unpack(right), [wire(frame)])
        for row in slots.requests:
            self.assertEqual(set(row), {'data', 'slot', 'side'})
            for field in (ash.owner[1], mira.owner[1], binding, frame['value']):
                self.assertNotIn(field, str(row))

    async def test_no_match_has_a_finite_wait(self):
        calls = []

        async def wait(row):
            calls.append(row)
            return None

        ash, mira = temporary('Ash'), temporary('Mira')
        link = Exchange('https://forum.example', ash.owner, mira.owner, '', wait)
        with self.assertRaises(Refuse):
            await link.start(ash.secret)
        self.assertEqual(len(calls), 3)

    @patch('builtins.print')
    def test_cards_need_comparison_and_a_fresh_identity(self, output):
        ash, mira = temporary('Ash'), temporary('Mira')
        card = signed_code(b'CRC2.', mira.owner, mira.signer).decode()
        with patch('builtins.input', return_value=''):
            self.assertIsNone(exchange_cards(ash))
        self.assertFalse(ash.people)
        with patch('builtins.input', side_effect=[card, 'wrong']), self.assertRaises(Refuse):
            exchange_cards(ash)
        self.assertFalse(ash.people)
        with patch('builtins.input', side_effect=[card, comparison(mira.owner[1])]):
            saved = exchange_cards(ash)
        self.assertEqual(saved.peer, mira.owner)
        self.assertEqual(ash.people, {mira.owner[1]:saved})
        with self.assertRaises(Refuse):
            review_card(ash, card)
        with self.assertRaises(Refuse):
            review_card(mira, card)
        self.assertFalse(mira.people)

    def test_site_rejects_a_card_signed_by_someone_else(self):
        from cryptography.exceptions import InvalidSignature
        ash, mira = temporary('Ash'), temporary('Mira')
        wrong = signed_code(b'CRC2.', mira.owner, ash.signer).decode()
        with self.assertRaises(InvalidSignature):
            review_card(ash, wrong)
        self.assertFalse(ash.people)

    def test_sites(self):
        for site in ('http://[::1]:8132', 'http://127.0.0.1:8012', 'http://localhost',
                     'https://private.example', 'https://private.example:8043'):
            self.assertEqual(site_origin(site + '/'), site)
            self.assertEqual(site_origin(site), site)
        for site in ('http://example.org', 'http://localhost.example', 'http://127.1',
                     'https://user@example.org', 'https://a/#join=invitation',
                     'https://example.org:bad', 'https://example.org:0', 'http://localhost\\another',
                     'https://example.com:82360', 'https://a//', 'https://b/relay',
                     'https://a?\n', 'https://a#', 'https://a?', 'https://a/%23', 'CR2.test'):
            with self.subTest(site=site), self.assertRaises(Refuse):
                Relay(site)

    def test_frame_boundaries(self):
        self.assertEqual(unpack(b'[]' + bytes(254)), [])
        for raw in (b'[]', b'[]' + bytes(510), b'[ ]' + bytes(253),
                    b'[1]' + bytes(253), bytes(256), bytes(65536 + 256)):
            with self.assertRaises((Refuse, ValueError)):
                unpack(raw)
        raw = wire([{}] * 33)
        with self.assertRaises(Refuse):
            unpack(raw + bytes(-len(raw) % 256))

    def test_session_requires_the_right_contact_before_any_request(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        attach(ash, mira)
        ident = mira.owner[1]
        for expected, scope in [(None, ''), (ash.owner[1], ''), (ident, 'another-group')]:
            channel = Relay('https://forum.example')
            with patch.object(channel, 'start') as start, self.assertRaises(Refuse):
                Session(ash, channel, expected, scope).relay()
            start.assert_not_called()

    def test_site_approval_rechecks_the_saved_profile(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        attach(ash, mira)
        channel = Relay('https://forum.example')
        session = Session(ash, channel, mira.owner[1])
        with patch.object(channel, 'start', return_value=mira.owner[1]), \
                patch.object(channel, 'send') as send:
            session.relay()
            ash.verify_current = lambda: (_ for _ in ()).throw(Refuse('Changed'))
            session.sync.approve()
            with self.assertRaises(Refuse):
                session.sync.receive(dict(type='READY', binding=session.binding, resume=1))
            self.assertEqual(send.call_count, 1)
            self.assertFalse(session.sync.active)


if __name__ == '__main__':
    unittest.main()
