"""Offline checks for independent connection codes. No browser, sockets or user keys."""
import gzip
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from direct_wire import comparison, issue, read
from mail import decode, digest, encode, wire
from pocket import Refuse, parse

SDP = ('v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'
       'c=IN IP4 0.0.0.0\r\na=fingerprint:sha-256 ' + '03:' * 31 + '03\r\n'
       'a=candidate:one 1 udp 99 test-peer.local 4040 typ host\r\n')
ROOM = digest(['disposable group'])
OTHER = digest(['other group'])


def person(name):
    signer = Ed25519PrivateKey.generate()
    ident = encode(signer.public_key().public_bytes_raw())
    public = encode(X25519PrivateKey.generate().public_key().public_bytes_raw())
    proof = encode(signer.sign(wire(['common-room.box.v1', ident, public])))
    return dict(id=ident, name=name, box=public, proof=proof), signer


def fields(code):
    packed = decode(code[5:])
    return parse(gzip.decompress(packed) if code[4] == 'g' else packed)


def plain(payload, signer):
    return 'CR2.p' + encode(wire([payload, encode(signer.sign(wire(payload)))]))


class DirectWire(unittest.TestCase):
    def setUp(self):
        self.a, self.b = person('Søren'), person('Ира')
        self.start = issue(*self.a, SDP)
        self.reply = issue(*self.b, SDP, self.start)

    def test_round_trip_and_comparison(self):
        self.assertEqual(read(self.start['code']), self.start)
        self.assertEqual(read(self.reply['code'], self.start), self.reply)
        self.assertEqual(self.reply['expires'], self.start['expires'])
        self.assertEqual(self.reply['previous'], digest(fields(self.start['code'])))
        self.assertEqual(comparison(encode(bytes(range(32)))), '0001 0203 0405 0607 0809')
        self.assertRaises(Refuse, comparison, encode(bytes(31)))
        for prefix, pack in [('CR2.g', gzip.compress), ('CR2.p', bytes)]:
            code = prefix + encode(pack(wire(fields(self.reply['code']))))
            self.assertEqual(read(code[:5] + '\n' + code[5:], self.start)['digest'], self.reply['digest'])

    def test_group_scope(self):
        start = issue(*self.a, SDP, scope=ROOM)
        reply = issue(*self.b, SDP, start, ROOM)
        self.assertEqual(read(reply['code'], start, ROOM), reply)
        self.assertNotIn(ROOM.encode(), wire(fields(start['code'])))
        self.assertRaises(Refuse, read, start['code'])
        self.assertRaises(Refuse, read, start['code'], scope=OTHER)
        self.assertRaises(Refuse, read, self.start['code'], scope=ROOM)
        self.assertRaises(Refuse, issue, *self.b, SDP, start, OTHER)
        self.assertRaises(Refuse, read, reply['code'], start, OTHER)
        self.assertRaises(Refuse, issue, *self.a, SDP, scope='bad')

    def test_wrong_kind_signer_or_offer(self):
        self.assertRaises(Refuse, read, self.reply['code'])
        self.assertRaises(Refuse, read, self.start['code'], self.start)
        self.assertRaises(Refuse, read, self.reply['code'], issue(*self.a, SDP.replace('4040', '5050')))
        self.assertRaises(Refuse, read, self.reply['code'], dict(self.start, expires=0))
        self.assertRaises(Refuse, issue, self.a[0], self.b[1], SDP)
        self.assertRaises(Refuse, issue, *self.a, SDP, self.start)
        offer, sig = fields(self.start['code'])
        offer[5] = 'Changed'
        self.assertRaises(Refuse, read, 'CR2.p' + encode(wire([offer, sig])))
        for idx, bad in [(1, 'answer'), (3, OTHER), (5, 'bad\rname'), (6, OTHER),
                         (7, self.b[0]['proof']), (8, None)]:
            changed = offer.copy()
            changed[idx] = bad
            self.assertRaises(Refuse, read, plain(changed, self.a[1]))

    def test_expiry_and_reply_time(self):
        reply, _ = fields(self.reply['code'])
        reply[2] -= 100
        self.assertRaises(Refuse, read, plain(reply, self.b[1]), self.start)
        with patch('direct_wire.time.time_ns', return_value=self.start['expires'] * 1_000_000):
            self.assertRaises(Refuse, read, self.start['code'])
            self.assertRaises(Refuse, issue, *self.b, SDP, self.start)
        offer, _ = fields(self.start['code'])
        for bad in [True, 0, self.start['expires'] + 900000]:
            offer[2] = bad
            self.assertRaises(Refuse, read, plain(offer, self.a[1]))

    def test_canonical_remote_and_local_candidates(self):
        dirty = (SDP.replace('0.0.0.0', '192.168.0.1').replace('typ host', 'typ host generation 0') +
                 'a=candidate:two 1 udp 33 203.0.113.8 55 typ host\r\n'
                 'a=candidate:two 1 tcp 33 192.168.0.1 55 typ host\r\n'
                 'a=remote-candidates:1 10.0.0.1 8080\r\n')
        self.assertEqual(issue(*self.a, dirty.replace('\r\n', '\n'))['sdp'], SDP)
        offer, _ = fields(self.start['code'])
        offer[8] = dirty
        self.assertRaises(Refuse, read, plain(offer, self.a[1]))
        for address in ['127.0.0.1', '10.0.0.1', '100.64.0.1', '192.168.0.1', '172.31.0.1',
                        '169.254.1.2', '::1', 'fd01::2', 'fe80::1']:
            text = SDP.replace('test-peer.local', address)
            self.assertEqual(issue(*self.a, text)['sdp'], text)
        many = SDP + SDP.split('03\r\n')[-1] * 20
        self.assertEqual(issue(*self.a, many)['sdp'].count('a=candidate:'), 16)
        for old, new in [('test-peer.local', '203.0.113.4'), ('test-peer.local', '172.32.0.1'),
                         ('test-peer.local', 'fe80::::1'), ('4040', '65536'), ('4040', '0'),
                         ('udp', 'tcp'), ('typ host', 'typ relay'), ('v=0', 'v=0\0'),
                         ('sha-256', 'sha-1'), ('application', 'video'), ('v=0', 'v=0\r\na=' + 'x' * 1025)]:
            self.assertRaises(Refuse, issue, *self.a, SDP.replace(old, new))
        self.assertRaises(Refuse, issue, *self.a, SDP + SDP)

    def test_bounded_inputs(self):
        raw = wire(fields(self.start['code']))
        zipped = gzip.compress(raw)
        for bad in [None, 123, '', '#join=' + self.start['code'], 'CR2.p***', 'CR2.g' + encode(b'broken'),
                    self.start['code'] + '=', ' ' * 32768 + self.start['code'],
                    'CR2.p' + encode(raw + b' ' * 16384), 'CR2.p' + encode(b'[' * 4000),
                    'CR2.g' + encode(gzip.compress(raw + b' ' * 200000)),
                    'CR2.g' + encode(zipped[:-1]), 'CR2.g' + encode(zipped + b'ignored'),
                    'CR2.g' + encode(zipped + gzip.compress(b''))]:
            self.assertRaises(Refuse, read, bad)


if __name__ == '__main__':
    unittest.main()
