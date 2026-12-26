"""Read signed Common Room website posts. See docs/reader.md."""
import argparse
import base64
import getpass
import hashlib
import json
import re
import unicodedata
import warnings
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def require(value):
    if not value:
        raise ValueError('Invalid board data')


def origin(value):
    require(re.fullmatch(r'https?://[A-Za-z0-9.-]+(?::[0-9]{1,5})?/?', value))
    url = urlsplit(value)
    require(url.port != 0 and (url.scheme == 'https' or url.hostname in ('127.0.0.1', 'localhost')))
    return value.rstrip('/')


def binary(text, size):
    require(isinstance(text, str) and len(text) == (size * 8 + 5) // 6)
    data = base64.urlsafe_b64decode(text + '==')
    require(len(data) == size and base64.urlsafe_b64encode(data).rstrip(b'=').decode() == text)
    return data


def encode(items):
    return json.dumps(items, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def check(row, room, seen):
    require(type(row) is dict and row.keys() == {'event', 'name', 'proof'})
    event, name = row['event'], row['name']
    require(type(event) is dict and event.keys() == {'room','id','author','time','parent','content','signature'})
    require(event['room'] == room and type(event['time']) is int and 0 <= event['time'] <= 8640000000000000)
    require(isinstance(name, str) and 1 <= len(name) <= 32 and name[0].isalnum())
    require(all(c in ' ._-' or unicodedata.category(c)[0] in 'LMN' for c in name))
    text, parent, ident = event['content'], event['parent'], event['id']
    require(isinstance(text, str) and text.strip() and len(text.encode('utf-16-le')) <= 4000)
    require(parent is None or (isinstance(parent, str) and parent in seen))
    body = encode(['relay.post.v1', room, event['author'], event['time'], parent, text])
    require(binary(ident, 32) == hashlib.sha256(body).digest() and ident not in seen)
    key = Ed25519PublicKey.from_public_bytes(binary(event['author'], 32))
    key.verify(binary(event['signature'], 64), body)
    key.verify(binary(row['proof'], 64), encode(['common-room.byline.v1', room, ident, name]))
    seen[ident] = len(seen) + 1
    return f"#{seen[ident]}" + (f" → #{seen[parent]}" if parent else "") + \
        f"  {name} [{event['author'][:10]}]  " + ''.join(c if c.isprintable() else ' ' for c in text)


def unique(pairs):
    data = dict(pairs)
    require(len(data) == len(pairs))
    return data


def read(base, room=None):
    base = origin(base)
    http = build_opener(ProxyHandler({}), NoRedirect())
    headers, seen, lines = {}, {}, []
    while True:
        req = Request(base + '/posts?after=' + str(len(seen)), headers=headers)
        try:
            with http.open(req, timeout=10) as res:
                require(res.status == 200 and res.headers.get_content_type() == 'application/json')
                body = res.read(2_000_001)
        except HTTPError as err:
            err.close()
            if err.code != 401 or headers or seen:
                raise
            with warnings.catch_warnings():
                warnings.simplefilter('error', getpass.GetPassWarning)
                code = getpass.getpass(f'Invitation code for {base} (hidden): ')
            require(re.fullmatch(r'[A-Za-z0-9_-]{24}', code))
            headers['Authorization'] = 'Bearer ' + code
            continue
        require(len(body) <= 2_000_000)
        page = json.loads(body.decode('utf-8'), object_pairs_hook=unique)
        require(type(page) is dict and page.keys() == {'room','title','posts','publicAccess','restricted','next','total'})
        if room is None:
            room = page['room']
        require(isinstance(room, str) and re.fullmatch(r'board-[A-Za-z0-9_-]{32}', room) and page['room'] == room)
        posts = page['posts']
        require(type(posts) is list and len(posts) <= 100)
        require(type(page['next']) is int and type(page['total']) is int)
        require(len(seen) + len(posts) == page['next'] <= page['total'] <= 10000)
        lines.extend(check(row, room, seen) for row in posts)
        if page['next'] == page['total']:
            return room, lines
        require(posts)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin', help='Board origin, e.g. http://127.0.0.1:8090')
    parser.add_argument('--room', help='Expected board ID, checked on every page')
    args = parser.parse_args()
    try:
        board, rows = read(args.origin, args.room)
    except HTTPError as exc:
        parser.exit(1, f'Board returned HTTP {exc.code}. Check the origin and invitation.\n')
    except (OSError, EOFError, ValueError, TypeError, RecursionError, getpass.GetPassWarning, InvalidSignature):
        parser.exit(1, 'Could not read and verify this board. Check its origin, room, data and terminal.\n')
    print(board, *rows, sep='\n')
