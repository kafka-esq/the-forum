"""Signed Forum WebRTC invitations and replies. No network or contact store."""
import gzip
from ipaddress import ip_address
import re
import time
import zlib

from cryptography.exceptions import InvalidSignature

from mail import decode, digest, encode, verify, wire
from pocket import SPACE, Refuse, parse, require
from travel import public_card

LIMIT = 16384
TTL = 900000
PAIR = 'common-room.direct.v2'
GROUP = 'common-room.direct.group.v1'
CANDIDATE = re.compile(
    r'a=candidate:([\w+/.-]{1,64}) 1 udp (\d{1,10}) ([\w.:-]+) (\d{1,5}) typ host(?: .*)?',
    re.ASCII | re.I)
FINGERPRINT = re.compile(r'a=fingerprint:sha-256 (?:[0-9a-f]{2}:){31}[0-9a-f]{2}', re.ASCII | re.I)
INVALID = 'Check the connection code and selected conversation.'


def _local(address):
    if re.fullmatch(r'[a-z0-9-]{1,63}\.local\.?', address, re.ASCII | re.I):
        return True
    try:
        ip = ip_address(address)
    except ValueError:
        return False
    if ip.version == 6:
        return address == '::1' or bool(re.match(r'^(?:f[cd][a-f\d]{2}|fe[89ab][a-f\d]):',
                                                  address, re.ASCII | re.I))
    a, b = ip.packed[:2]
    return (a in (10, 127) or (a == 172 and 16 <= b <= 31) or
            (a, b) in ((192, 168), (169, 254)) or (a == 100 and 64 <= b <= 127))


def _clean(sdp):
    require(type(sdp) is str and len(sdp) <= LIMIT and re.fullmatch(r'[\x20-\x7e\r\n]+', sdp), INVALID)
    lines = []
    media = candidates = 0
    for line in re.split(r'\r?\n', sdp.strip()):
        require(re.fullmatch(r'[a-z]=[^\r\n]{0,1024}', line), INVALID)
        if line.startswith('m='):
            require(re.fullmatch(r'm=application \d+ UDP/DTLS/SCTP webrtc-datachannel', line, re.I), INVALID)
            media += 1
        elif line.startswith('c='):
            line = 'c=IN IP4 0.0.0.0'
        elif line.lower().startswith('a=candidate:'):
            match = CANDIDATE.fullmatch(line)
            if not match or candidates >= 16:
                continue
            foundation, priority, address, port = match.groups()
            if not _local(address) or not 1 <= int(port) <= 65535:
                continue
            line = f'a=candidate:{foundation} 1 udp {priority} {address} {port} typ host'
            candidates += 1
        elif line.lower().startswith('a=remote-candidates:'):
            continue
        lines.append(line)
    require(media == 1 and lines[0] == 'v=0' and any(FINGERPRINT.fullmatch(s) for s in lines), INVALID)
    require(candidates, 'No local connection. Try a private Wi-Fi network or use an encrypted file.')
    return '\r\n'.join(lines) + '\r\n'


def _binding(scope, offer):
    if scope != '':
        require(type(scope) is str, INVALID)
        decode(scope, 32)
    if offer is not None:
        # A reply may only refer to an original, verified offer in this scope.
        require(type(offer) is dict and offer.get('type') == 'offer' and
                read(offer.get('code'), scope=scope) == offer, INVALID)
    return (GROUP if scope else PAIR, 'answer' if offer else 'offer', offer['digest'] if offer else '')


def _expiry(expires):
    now = time.time_ns() // 1_000_000
    require(type(expires) is int and expires <= now + TTL + 300000, INVALID)
    require(now < expires, 'This code expired. Check both clocks and start again.')


def _unpack(code):
    require(type(code) is str and len(code) <= 2 * LIMIT, INVALID)
    code = code.translate(dict.fromkeys(map(ord, SPACE)))
    require(re.fullmatch(r'CR2\.[pg][\w-]+', code, re.ASCII), INVALID)
    raw = decode(code[5:])
    if code[4] == 'g':
        # Never expand an unbounded gzip stream. Require a single complete member.
        stream = zlib.decompressobj(16 + zlib.MAX_WBITS)
        raw = stream.decompress(raw, LIMIT + 1)
        require(stream.eof and not stream.unused_data and not stream.unconsumed_tail, INVALID)
    require(len(raw) <= LIMIT, INVALID)
    pair = parse(raw)
    require(type(pair) is list and len(pair) == 2 and type(pair[0]) is list and len(pair[0]) == 9 and
            type(pair[1]) is str, INVALID)
    return code, pair


def read(code, offer=None, scope=''):
    """Read an offer, or verify a reply against the complete pending offer."""
    try:
        domain, kind, previous = _binding(scope, offer)
        code, pair = _unpack(code)
        payload, signature = pair
        require(payload[:2] == [domain, kind] and payload[3] == previous, INVALID)
        expires = payload[2]
        _expiry(expires)
        require(offer is None or expires == offer['expires'], INVALID)
        require(all(type(item) is str for item in payload[4:]), INVALID)
        profile = dict(zip(('id', 'name', 'box', 'proof'), payload[4:8]))
        public_card(profile)
        require(offer is None or profile['id'] != offer['profile']['id'], INVALID)
        # Sign the externally supplied group ID without exposing it in the code.
        verify(payload + ([scope] if scope else []), profile['id'], signature)
        sdp = payload[8]
        require(_clean(sdp) == sdp, INVALID)
        return dict(code=code, type=kind, digest=digest(pair), previous=previous, expires=expires,
                    profile=profile, sdp=sdp)
    except (ValueError, TypeError, RecursionError, InvalidSignature, zlib.error):
        raise Refuse(INVALID) from None


def issue(profile, signer, sdp, offer=None, scope=''):
    """Sign the local data-channel description using the owner's established keys."""
    try:
        domain, kind, previous = _binding(scope, offer)
        expires = offer['expires'] if offer else time.time_ns() // 1_000_000 + TTL
        _, ident, name, box, proof = public_card(profile)
        payload = [domain, kind, expires, previous, ident, name, box, proof, _clean(sdp)]
        signature = encode(signer.sign(wire(payload + ([scope] if scope else []))))
        raw = wire([payload, signature])
        require(len(raw) <= LIMIT, INVALID)
        packed = gzip.compress(raw, mtime=0)
        code = 'CR2.g' + encode(packed) if len(packed) < len(raw) else 'CR2.p' + encode(raw)
        # Enforce the same checks locally, including that the signer matches the profile.
        return read(code, offer, scope)
    except (ValueError, TypeError, InvalidSignature):
        raise Refuse(INVALID) from None


def comparison(binding):
    """Display the first ten bytes of the verified answer digest."""
    try:
        require(type(binding) is str, INVALID)
        return decode(binding, 32)[:10].hex(' ', 2).upper()
    except ValueError:
        raise Refuse(INVALID) from None
