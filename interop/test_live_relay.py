"""Interoperability with the same packet format as src/site-link.mjs.

No browser, HTTP access, operator, external keys or message files.
"""
import asyncio
from io import StringIO
import time
import unittest
from unittest.mock import Mock, patch

from live import LinkLost, Session, conversation, exchange_cards, review_card
from live_relay import Exchange, Refuse, Relay, site_origin, unpack
from mail import encode, wire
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


class ContactLinks(unittest.TestCase):
    def setUp(self):
        self.ash, self.mira = temporary('Ash'), temporary('Mira')
        self.card = signed_code(b'CRC2.', self.mira.owner, self.mira.signer).decode()
        self.link = 'https://forum.example/club/#join=' + self.card
        self.ash.commit = Mock()
        for name in ('socket.getaddrinfo', 'socket.socket', 'live_relay.Relay.start', 'live.launch'):
            blocked = patch(name, side_effect=AssertionError('Unexpected network or browser use'))
            call = blocked.start()
            self.addCleanup(blocked.stop)
            self.addCleanup(call.assert_not_called)

    def exchange(self, *answers):
        with patch('builtins.input', side_effect=answers), patch('builtins.print'):
            return exchange_cards(self.ash)

    def test_code_and_https_links_review_the_same_profile(self):
        for prefix in ('', 'https://forum.example/#join=', 'https://forum.example/index.html#join=',
                       'https://forum.example:8443/club/quiet-hours#join=', 'https://[::1]/club/#join='):
            with self.subTest(prefix=prefix):
                contact, profile = review_card(self.ash, prefix + self.card)
                self.assertEqual(contact.peer, self.mira.owner)
                self.assertEqual(profile, self.mira.profile)
        self.assertFalse(self.ash.people)
        self.ash.commit.assert_not_called()

    def test_explicit_comparison_then_reopen_or_decline_without_replacing(self):
        for answer in ('', 'wrong'):
            with self.assertRaises(Refuse):
                self.exchange(self.link, answer)
        self.ash.commit.assert_not_called()
        saved = self.exchange(self.link, comparison(self.mira.owner[1]))
        for text in (self.card, self.link):
            with self.assertRaises(Refuse):
                review_card(self.ash, text)
            self.assertIsNone(self.exchange(text, ''))
            self.assertIsNone(self.exchange(text, 'opne'))
            self.assertIs(self.exchange(text, 'open'), saved)
        self.assertEqual(self.ash.people, {self.mira.owner[1]: saved})
        self.ash.commit.assert_called_once()

    def test_signed_change_to_known_profile_cannot_open_saved_conversation(self):
        saved = attach(self.ash, self.mira)
        renamed = list(self.mira.owner)
        renamed[2] = 'Changed name'
        rekeyed = list(self.mira.owner)
        rekeyed[3] = temporary('Other').owner[3]
        rekeyed[4] = encode(self.mira.signer.sign(wire(['common-room.box.v1', rekeyed[1], rekeyed[3]])))
        for profile in renamed, rekeyed:
            changed = signed_code(b'CRC2.', profile, self.mira.signer).decode()
            with self.assertRaises(Refuse):
                self.exchange('https://forum.example/#join=' + changed)
        self.assertIs(self.ash.people[self.mira.owner[1]], saved)
        self.assertEqual(saved.peer, self.mira.owner)
        self.ash.commit.assert_called_once()

    def test_malformed_links_controls_and_wrong_signature(self):
        from cryptography.exceptions import InvalidSignature
        for prefix in ('http://forum.example/', 'https://user@forum.example/', 'https://forum.example/?a=1',
                       'https:///forum.example/', 'https://forum.example/#other', 'https://forum.example/#join=',
                       'https://forum.example/../', 'https://forum.example/club//', 'https://forum.example/\t',
                       'https://forum.example\\',
                       'https://forum.example/ bad/', 'https://forum.example/\x1b', 'text https://forum.example/'):
            with self.subTest(prefix=prefix), self.assertRaises(Refuse):
                self.exchange(prefix + '#join=' + self.card)
        for text in (self.link + '\r', '\t' + self.card, self.link + '#', self.link + '&extra=1',
                     self.link.replace('CRC2.', 'CR2.'), self.link.replace('#join=', '#JOIN=')):
            with self.assertRaises(Refuse):
                self.exchange(text)
        changed = list(self.mira.owner)
        changed[2] = 'Mira\x1b'
        with self.assertRaises(Refuse):
            self.exchange('https://forum.example/#join=' + signed_code(b'CRC2.', changed, self.mira.signer).decode())
        wrong = signed_code(b'CRC2.', self.mira.owner, self.ash.signer).decode()
        with self.assertRaises(InvalidSignature):
            self.exchange('https://forum.example/#join=' + wrong)
        self.ash.commit.assert_not_called()
        self.assertFalse(self.ash.people)


class RelayChecks(unittest.IsolatedAsyncioTestCase):
    async def until(self, condition):
        async with asyncio.timeout(5):
            while not condition():
                await asyncio.sleep(0.002)

    async def test_explicit_quit_delivers_pending_post_before_loss_without_echo(self):
        # The actual worker loops and encrypted exchanges run on independent
        # threads. Only the HTTP call is replaced by in-memory matching.
        slots, loop = Slots(), asyncio.get_running_loop()

        async def post(client, origin, row):
            return await asyncio.wrap_future(asyncio.run_coroutine_threadsafe(slots.post(row), loop))

        ash, mira = temporary('Ash'), temporary('Mira')
        attach(ash, mira)
        attach(mira, ash)
        a, b = [Session(store, Relay('https://forum.example'), peer.owner[1])
                for store, peer in ((ash, mira), (mira, ash))]
        self.addCleanup(a.close)
        self.addCleanup(b.close)
        with patch('live_relay.post', post), patch('live_relay.time.time_ns', return_value=1710000000000000000):
            await asyncio.gather(asyncio.to_thread(a.relay), asyncio.to_thread(b.relay))
            a.approve(comparison(b.binding))
            b.approve(comparison(a.binding))
            await self.until(lambda: all(s.sync.active or s.channel._incoming for s in (a, b)))
            a.poll()
            b.poll()
            self.assertTrue(a.sync.active and b.sync.active)
            event = ash.write(a.contact, a.contact.rooms['chat'], 'One last note')
            raw = wire(dict(type='EVENT', room=event['room'], event=event))
            a.channel.send(raw.decode())
            await self.until(lambda: raw in b.channel._incoming and len(slots.waiting) == 2)
            with patch('sys.stdin', StringIO('/quit\n')), patch('builtins.print'), \
                    patch('live.select.select', return_value=([1], [], [])):
                await asyncio.to_thread(conversation, ash, a.contact, a)
            await self.until(lambda: b.channel._remote_end)
            count = len(slots.requests)
            with self.assertRaises(LinkLost):
                b.poll()
            self.assertEqual(mira.posts[event['id']], event)
            self.assertTrue(a.closed and b.closed)
            self.assertEqual(len(slots.requests), count)
            for s in (a, b):
                self.assertFalse(s.channel._worker.is_alive())
                self.assertFalse(s.channel._incoming or s.channel._outgoing)

    async def test_quit_before_writer_takes_approval_is_silent(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        attach(ash, mira)
        channel = Relay('https://forum.example')
        channel._binding = encode(bytes(32))
        channel._loop, channel._wake = asyncio.get_running_loop(), asyncio.Event()
        session = Session(ash, channel, mira.owner[1])
        with patch.object(channel, 'start', return_value=channel._binding):
            session.relay()
        session.sync.approve()
        session.sync.receive(dict(type='READY', binding=session.binding, end=1))
        self.assertTrue(session.sync.active and channel._outgoing)
        session.close(quit=True)
        self.assertTrue(channel._closed.is_set())
        self.assertFalse(channel._ending or channel._outgoing or channel._queued)

    async def test_quit_serializes_after_inflight_write_drops_queue_and_has_a_deadline(self):
        for blocked in (False, True):
            sent, release = [], asyncio.Event()

            async def submit(key, params, payload):
                sent.append((params[-1], unpack(payload)))
                await release.wait()
                return bytes(32)

            link = Relay('https://forum.example')
            link._binding, link._wake = encode(bytes(32)), asyncio.Event()
            link._loop = asyncio.get_running_loop()
            ready = wire(dict(type='READY', binding=link._binding, end=1))
            end = dict(type='END', binding=link._binding)
            link.send(ready.decode())
            link._task = asyncio.create_task(link._write(Mock(side=0, round=submit), b''))
            await self.until(lambda: sent)
            link.send('{"type":"UNSENT"}')
            start = time.monotonic()
            stopping = asyncio.create_task(asyncio.to_thread(link.close, end))
            await self.until(lambda: link._ending is not None)
            with self.assertRaises(Refuse):
                link.send('{}')
            if not blocked:
                release.set()
            await stopping
            await asyncio.gather(link._task, return_exceptions=True)
            self.assertLess(time.monotonic() - start, 1.2)
            self.assertEqual(sent, [(0, [ready])] + ([] if blocked else [(1, [wire(end)])]))
            self.assertFalse(link._queued or link._outgoing)

    async def test_volunteer_hello_across_a_period_boundary(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        slots = Slots()
        origin = 'https://match-' + 'b' * 32 + '.invalid'
        a, b = [Exchange(origin, local.owner, peer.owner, '', slots.post)
                for local, peer in ((ash, mira), (mira, ash))]
        edge = 1710000000000000000
        period = edge // 300_000_000_000 - 1
        with patch('live_relay.time.time_ns', side_effect=[edge-1, edge+1]):
            first, second = await asyncio.wait_for(asyncio.gather(
                a.start(ash.secret, helper_period=period),
                b.start(mira.secret, helper_period=period)), 4)
        self.assertEqual(first, second)
        self.assertFalse(slots.waiting)
        self.assertEqual(len(slots.requests), 4)

    async def test_named_volunteer_uses_offer_period(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        slots = Slots()
        origin = 'https://help-' + 'a' * 32 + '.invalid'
        a, b = [Exchange(origin, local.owner, peer.owner, '', slots.post)
                for local, peer in ((ash, mira), (mira, ash))]
        with patch('live_relay.time.time_ns', side_effect=[599999999999, 600000000001]):
            first, second = await asyncio.wait_for(asyncio.gather(
                a.start(ash.secret, helper_period=1),
                b.start(mira.secret, helper_period=1)), 4)
        self.assertEqual(first, second)
        self.assertEqual(len(slots.requests), 4)
        self.assertFalse(slots.waiting)

    async def test_volunteer_period_is_scoped_and_current(self):
        ash, mira = temporary('Ash'), temporary('Mira')
        helper = 'https://match-' + 'b' * 32 + '.invalid'
        period = 5700000
        with patch('live_relay.time.time_ns', return_value=period * 300_000_000_000):
            for site, scope, value in [
                ('https://forum.example', '', period), (helper + '.example', '', period),
                (helper, ash.owner[1], period), (helper, '', period-2), (helper, '', period+2),
                (helper, '', str(period)), (helper, '', float(period)), (helper, '', True),
                (helper.replace('match-', 'help-'), ash.owner[1], period),
                (helper.replace('match-', 'help-'), '', period-2),
            ]:
                send = Mock()
                exchange = Exchange(site, ash.owner, mira.owner, scope, send)
                with self.assertRaises(Refuse):
                    await exchange.start(ash.secret, helper_period=value)
                send.assert_not_called()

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
