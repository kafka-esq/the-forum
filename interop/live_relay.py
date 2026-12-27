"""Encrypted, single-use connection to a saved peer through one chosen site.

The terminal owns the profile, approval prompts, history and disk writes.
Only this module issues HTTP requests. It never loads the website, follows
a link or starts a connection on its own. See docs/browser-protocol.md.
"""
import asyncio
from collections import deque
import ctypes as c
import hashlib
from ipaddress import ip_address
import re
import secrets
import threading
import time
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from mail import decode, encode, sodium, wire
from pocket import Refuse, parse, require


DOMAIN = 'common-room.site-link.v1'
FRAME = 49152
BATCH = 65536
QUEUE = 1048576
ENDED = 'The site connection ended. Reopen the same profile to check saved changes and reconnect.'
INVALID = 'Enter only the trusted HTTPS site address, without a path, credentials, invitation or code.'

for func in (sodium.crypto_secretbox_easy, sodium.crypto_secretbox_open_easy):
    func.argtypes = [c.c_void_p, c.c_char_p, c.c_ulonglong, c.c_char_p, c.c_char_p]


def site_origin(value):
    """Accept a canonical site origin or its root. Do not normalize ambiguous hosts."""
    require(type(value) is str and 0 < len(value) <= 300 and value.isascii() and
            all(32 < ord(ch) < 127 for ch in value), INVALID)
    try:
        url = urlsplit(value)
        host, port = url.hostname, url.port
        require(host and url.scheme in ('https', 'http'), INVALID)
        require(url.scheme == 'https' or host in ('localhost', '127.0.0.1', '::1'), INVALID)
        if ':' in host or re.fullmatch('[0-9.]+', host):
            address = ip_address(host)
            name = f'[{address}]' if address.version == 6 else str(address)
        else:
            require(len(host) <= 253 and not re.fullmatch(r'(?:[0-9]+|0x[0-9a-f]+)', host.split('.')[-1])
                    and all(re.fullmatch('[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label)
                            for label in host.split('.')), INVALID)
            name = host
        require(port != 0, INVALID)
        if port is not None and port != (443 if url.scheme == 'https' else 80):
            name += ':' + str(port)
        origin = url.scheme + '://' + name
        require(value in (origin, origin + '/'), INVALID)
        return origin
    except ValueError:
        raise Refuse(INVALID) from None


def seal(plain, key):
    nonce = secrets.token_bytes(24)
    cipher = c.create_string_buffer(len(plain) + 16)
    require(sodium.crypto_secretbox_easy(cipher, plain, len(plain), nonce, key) == 0, ENDED)
    return encode(nonce + cipher.raw)


def opened(data, key):
    require(type(data) is str and 96 <= len(data) <= 87435, ENDED)
    raw = decode(data)
    require(72 <= len(raw) <= BATCH + 40, ENDED)
    clear = c.create_string_buffer(len(raw) - 40)
    try:
        require(sodium.crypto_secretbox_open_easy(clear, raw[24:], len(raw)-24, raw[:24], key) == 0, ENDED)
        return clear.raw
    finally:
        c.memset(clear, 0, len(clear))


def unpack(padded):
    require(0 < len(padded) <= BATCH and len(padded) % 256 == 0, ENDED)
    raw = padded.rstrip(b'\0')
    require(len(padded)-len(raw) < 256, ENDED)
    frames = parse(raw)
    require(type(frames) is list and len(frames) <= 32 and wire(frames) == raw, ENDED)
    texts = []
    for frame in frames:
        require(type(frame) is dict, ENDED)
        value = wire(frame)
        require(len(value) <= FRAME, ENDED)
        texts.append(value)
    return texts


class Exchange:
    def __init__(self, origin, own, peer, scope, request):
        # The application has already verified the pins for this specific scope.
        for card in (own, peer):
            decode(card[1], 32)
            decode(card[3], 32)
        if scope:
            decode(scope, 32)
        require(own[1] != peer[1] and own[3] != peer[3], ENDED)
        self.remote = X25519PublicKey.from_public_bytes(decode(peer[3], 32))
        self.context = [site_origin(origin), scope, *sorted([own[1], peer[1]])]
        self.side = int(own[1] > peer[1])
        self.request = request

    async def round(self, key, parameters, plain, retry=False):
        info = wire([*self.context, *parameters])
        material = HKDF(hashes.SHA256(), 96, DOMAIN.encode(), info).derive(key)
        keys = material[32:64], material[64:]
        response = await self.request(dict(slot=encode(material[:32]), side=self.side,
                                           data=seal(plain, keys[self.side])))
        if response is None and retry:
            return None
        return opened(response, keys[1-self.side])

    async def start(self, secret, *, helper_period=None):
        # An optional volunteer exchange runs over an existing private
        # connection. Its origin is just a session label. Never use this
        # clock input on a real site or in a group.
        if helper_period is not None:
            origin, scope = self.context[:2]
            require(not scope and re.fullmatch(r'https://(?:match|help)-[0-9a-f]{32}\.invalid', origin)
                    and type(helper_period) is int and helper_period >= 0 and
                    abs(helper_period - time.time_ns() // 300_000_000_000) <= 1, ENDED)
        pinned = X25519PrivateKey.from_private_bytes(secret).exchange(self.remote)
        for _ in range(3):
            window = time.time_ns() // 300_000_000_000 if helper_period is None else helper_period
            ephemeral = X25519PrivateKey.generate()
            public = ephemeral.public_key().public_bytes_raw()
            other = await self.round(pinned, ['hello', window], public, retry=True)
            if other is None:
                continue
            require(len(other) == 32 and other != public, ENDED)
            ordered = [encode(public), encode(other)]
            if self.side:
                ordered.reverse()
            transcript = [DOMAIN, *self.context, window, *ordered]
            digest = hashlib.sha256(wire(transcript)).digest()
            binding = encode(digest)
            key = ephemeral.exchange(X25519PublicKey.from_public_bytes(other))
            confirmation = await self.round(key, ['open', binding], digest)
            require(secrets.compare_digest(confirmation, digest), ENDED)
            return binding, key
        raise Refuse(ENDED)

async def post(client, origin, request):
    """A single bounded same-site POST. Never follow redirects or retry."""
    raw = wire(request)
    require(len(raw) <= 90000, ENDED)
    headers = {'Origin': origin, 'Content-Type': 'application/json',
               'Cache-Control': 'no-store', 'Accept-Encoding': 'identity'}
    async with client.post(origin + '/relay', data=raw, headers=headers,
                           allow_redirects=False) as response:
        if response.status == 204:
            return None
        require(response.status == 200 and response.content_type == 'application/json' and
                'Content-Encoding' not in response.headers, ENDED)
        body = bytearray()
        async for piece in response.content.iter_chunked(8192):
            require(len(body) + len(piece) <= 90000, ENDED)
            body.extend(piece)
        item = parse(body)
        require(type(item) is dict and item.keys() == {'data'} and type(item['data']) is str, ENDED)
        return item['data']


class Relay:
    """Single-use session with one HTTP read and one write loop.

    The worker handles heartbeats while the user compares the code. Only the
    caller can submit READY. The worker has no access to the profile file.
    """

    def __init__(self, origin):
        self.origin = site_origin(origin)
        self._incoming, self._outgoing = deque(), deque()
        self._received = self._queued = 0
        self._lock = threading.Lock()
        self._started = threading.Event()
        self._closed = threading.Event()
        self._flushed = threading.Event()
        self._ready = self._remote_end = False
        self._ending = None
        self._binding = self._worker = self._loop = self._task = None

    def start(self, own, peer, secret, scope):
        import aiohttp
        require(not self._worker and not self._closed.is_set(), ENDED)
        self._worker = threading.Thread(target=self._work, args=(aiohttp, own, peer, secret, scope),
                                        daemon=True, name='forum-relay')
        self._worker.start()
        try:
            require(self._started.wait(85) and self.opened(), ENDED)
            return self._binding
        except BaseException:
            self.close()
            raise

    def _work(self, *args):
        try:
            asyncio.run(self._connect(*args))
        except (Exception, asyncio.CancelledError):
            # Keep URLs, packets and key material out of terminal errors.
            pass
        finally:
            self._closed.set()
            self._flushed.set()
            self._started.set()

    async def _connect(self, http, own, peer, secret, scope):
        self._loop = asyncio.get_running_loop()
        self._task = asyncio.current_task()
        self._wake = asyncio.Event()
        require(not self._closed.is_set(), ENDED)
        async with http.ClientSession(cookie_jar=http.DummyCookieJar(), trust_env=False,
                                      auto_decompress=False, skip_auto_headers={'User-Agent'},
                                      timeout=http.ClientTimeout(total=26, ceil_threshold=30)) as client:
            exchange = Exchange(self.origin, own, peer, scope, lambda row: post(client, self.origin, row))
            binding, key = await exchange.start(secret)
            self._binding = binding
            self._started.set()
            tasks = [asyncio.create_task(self._read(exchange, key)),
                     asyncio.create_task(self._write(exchange, key))]
            try:
                await asyncio.gather(*tasks)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)

    async def _write(self, exchange, key):
        for counter in range(2**53):
            if not self._wake.is_set():
                try:
                    await asyncio.wait_for(self._wake.wait(), 10)
                except asyncio.TimeoutError:
                    pass
            size = 2
            frames = []
            with self._lock:
                require(not self._closed.is_set(), ENDED)
                if self._remote_end:
                    return
                ending = self._ending
                if ending is not None and time.monotonic() >= ending:
                    return
                while self._outgoing and len(frames) < 32:
                    extra = len(self._outgoing[0]) + bool(frames)
                    if size + extra > BATCH:
                        break
                    size += extra
                    frames.append(self._outgoing.popleft())
                    self._queued -= len(frames[-1])
                if not self._outgoing:
                    self._wake.clear()
                if frames and not self._ready:
                    self._ready = parse(frames[0]).get('type') == 'READY'
            payload = b'[' + b','.join(frames) + b']' + bytes(-size % 256)
            reply = await exchange.round(key, ['data', self._binding, exchange.side, counter], payload)
            require(reply == bytes(32), ENDED)
            if ending is not None:
                self._flushed.set()
                return
        raise Refuse(ENDED)

    async def _read(self, exchange, key):
        for counter in range(2**53):
            if self._ending is not None:
                return
            params = ['data', self._binding, 1-exchange.side, counter]
            frames = unpack(await exchange.round(key, params, bytes(32)))
            with self._lock:
                if self._ending is not None:
                    return
                require(not self._closed.is_set() and len(self._incoming) + len(frames) <= 256, ENDED)
                self._received += sum(map(len, frames))
                require(self._received <= QUEUE, ENDED)
                self._incoming.extend(frames)
                # Stop polling on an authenticated END candidate. Only Sync
                # can validate the negotiation, exact binding and scope after
                # it has processed all earlier frames in order.
                if any(b'"END"' in raw and parse(raw).get('type') == 'END' for raw in frames):
                    self._remote_end = True
                    self._outgoing.clear()
                    self._queued = 0
                    self._wake.set()
                    return
        raise Refuse(ENDED)

    def opened(self):
        require(not self._closed.is_set() and self._ending is None, ENDED)
        return self._binding is not None

    def send(self, text):
        require(type(text) is str, ENDED)
        raw = text.encode()
        with self._lock:
            # Processing posts queued before END may generate acknowledgments.
            # Commit those posts locally but never reply on a finished link.
            if self._remote_end:
                return
            require(self.opened(), ENDED)
            require(0 < len(raw) <= FRAME and len(self._outgoing) < 256 and
                    self._queued + len(raw) <= QUEUE, ENDED)
            self._queued += len(raw)
            self._outgoing.append(raw)
        try:
            self._loop.call_soon_threadsafe(self._wake.set)
        except RuntimeError:
            raise Refuse(ENDED) from None

    def poll(self):
        with self._lock:
            if not (self._remote_end and self._incoming):
                require(self.opened(), ENDED)
            rows = [value.decode() for value in self._incoming]
            self._incoming.clear()
            self._received = 0
            return rows

    def close(self, end=None):
        deadline = time.monotonic() + (1 if end else 2)
        try:
            if end and not self._closed.is_set():
                with self._lock:
                    # A local approval still sitting in the queue is not a
                    # mutual connection. In that case leave without signalling.
                    self._outgoing.clear()
                    self._queued = 0
                    if not self._ready or self._remote_end:
                        return
                    self._ending = deadline - 0.1  # leave time for cancellation
                    self._outgoing.append(wire(end))
                    self._queued = len(self._outgoing[0])
                # Never race an in-flight write or reuse its counter. Only
                # the existing writer may send the final encrypted batch.
                try:
                    self._loop.call_soon_threadsafe(self._wake.set)
                    self._flushed.wait(max(0, self._ending - time.monotonic()))
                except RuntimeError:
                    pass
        finally:
            self._stop(deadline)

    def _stop(self, deadline):
        if not self._closed.is_set():
            self._closed.set()
            if self._task is not None:
                try:
                    self._loop.call_soon_threadsafe(self._task.cancel)
                except RuntimeError:
                    pass
        if self._worker:
            self._worker.join(timeout=max(0, deadline - time.monotonic()))
        with self._lock:
            self._incoming.clear()
            self._outgoing.clear()
            self._remote_end = False
            self._received = self._queued = 0
