"""Disposable second implementation for match-client.mjs only.

A pipe stands in for an approved, ordered parent link. No profile files,
sockets, website or private keys from the JS client. One request at a time.
"""
import asyncio
from pathlib import Path
import re
import secrets
import sys
import time

from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'interop'))
import live_relay
from mail import decode, encode, wire
from pocket import parse


def send(frame):
    raw = wire(frame)
    assert len(raw) <= live_relay.FRAME
    sys.stdout.buffer.write(raw + b'\n')
    sys.stdout.buffer.flush()


def read():
    line = sys.stdin.buffer.readline(live_relay.FRAME + 2)
    assert line.endswith(b'\n') and len(line) <= live_relay.FRAME + 1
    value = parse(line[:-1])
    assert type(value) is dict and wire(value) == line[:-1]
    return value


class Route:
    def __init__(self, named):
        self.named = named
        offer = read()
        self.lease = offer['lease']
        self.period = offer['period']
        assert re.fullmatch('[0-9a-f]{32}', self.lease)
        assert type(self.period) is int and abs(self.period - time.time_ns() // 300_000_000_000) <= 1
        kind = 'HELPOFFER' if named else 'HELPWINDOW'
        assert offer == dict(type=kind, lease=self.lease, sequence=1,
                             period=self.period, mode='carry')
        self.n = 0
        self.split_in = self.split_out = False

    async def request(self, row):
        self.n += 1
        assert self.n <= 512
        if self.n == 1 and not self.named:
            send(dict(type='HELPSEEK', lease=self.lease, slot=row['slot']))
            assert read() == dict(type='HELPMATCH', lease=self.lease)
        raw = wire(dict(key=self.n, row=row)).decode('ascii')
        assert 0 < len(raw) <= 87600
        last = int(len(raw) > 44000)
        self.split_out |= bool(last)
        for i in range(last + 1):
            send(dict(type='HELP1', lease=self.lease, n=self.n, i=i, last=last,
                      data=raw[44000*i:44000*(i+1)]))
        data = ''
        for i in range(2):
            frame = read()
            if i == 0:
                last = frame['last']
                assert type(last) is int and last in (0, 1)
                self.split_in |= bool(last)
            part = frame['data']
            assert frame == dict(type='HELP1', lease=self.lease, n=self.n, i=i, last=last, data=part)
            assert 0 < len(part) <= 44000 and (i == last or len(part) == 44000)
            data += part
            if i == last:
                break
        assert len(data) <= 87600
        response = parse(data.encode('ascii'))
        assert wire(response).decode('ascii') == data
        assert response == dict(key=self.n, value=response['value'])
        return response['value']


async def run():
    secret = X25519PrivateKey.generate()
    me = dict(id=encode(secrets.token_bytes(32)), box=encode(secret.public_key().public_bytes_raw()))
    send(dict(contact=me))
    peer = read()['contact']
    for field in ('id', 'box'):
        decode(peer[field], 32)
    assert sys.argv[1:] in ([], ['--named'])
    route = Route(bool(sys.argv[1:]))
    origin = ('https://help-' if route.named else 'https://match-') + route.lease + '.invalid'
    exchange = live_relay.Exchange(origin, (None, me['id'], None, me['box']),
                                   (None, peer['id'], None, peer['box']), '', route.request)
    binding, key = await exchange.start(secret.private_bytes_raw(), helper_period=route.period)

    async def write(counter, frame):
        raw = wire([frame])
        reply = await exchange.round(key, ['data', binding, exchange.side, counter],
                                     raw + bytes(-len(raw) % 256))
        assert reply == bytes(32)

    async def receive(counter):
        raw = await exchange.round(key, ['data', binding, 1-exchange.side, counter], bytes(32))
        return [parse(item) for item in live_relay.unpack(raw)]

    ready = dict(type='READY', binding=binding)
    await write(0, ready)
    # JavaScript may receive our READY while preparing its first batch.
    # It can include the first message in that batch after the approval.
    frames = await receive(0)
    assert frames.pop(0) == ready
    await write(1, {'type': 'TRIAL', 'from': 'python', 'payload': 'y' * 39000})
    for counter in (1, 2):
        if len(frames) < 2:
            frames += await receive(counter)
    assert frames == [{'type': 'TRIAL', 'from': 'js', 'payload': 'x' * 39000}, {'type': 'RECEIVED'}]
    assert route.split_in and route.split_out
    await write(2, dict(type='RECEIVED'))
    assert read() == dict(type='HELPSTOP', lease=route.lease)


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable Python assertions for this test.')
    asyncio.run(run())
