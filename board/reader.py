"""Read signed Common Room website posts. See docs/reader.md."""
import argparse
import base64
import getpass
import hashlib
import json
import re
import unicodedata
import warnings
from http.client import HTTPException
from itertools import zip_longest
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


def topics(events, lines, *, source=None):
    """Group verified rows without changing their original numbers."""
    heads, latest, children, labels = {}, {}, {}, {}
    for event, line in zip(events, lines):
        ident, parent, time = event['id'], event['parent'], event['time']
        # Board pages always put parents before their replies, even when
        # the authors' clocks disagree. check() enforces that constraint.
        root = ident if parent is None else heads[parent]
        heads[ident] = root
        # A combined feed ranks each board by the last arrival in each
        # thread. The single-board reader keeps its original time ordering.
        latest[root] = len(heads) if source else max(latest.get(root, 0), time)
        labels[ident] = line
        if parent is not None:
            children.setdefault(parent, []).append((time, ident))

    for root in sorted(latest, key=lambda key: (-latest[key], key)):
        result = []
        stack = [(root, 0)]
        while stack:
            ident, depth = stack.pop()
            # Keep even a 10,000-post chain readable in a narrow terminal.
            indent = '  ' * min(depth, 8)
            if depth > 8:
                indent += f'[depth {depth}] '
            result.append(indent + labels[ident])
            if source:
                result.append('  Reply on board ' + source + ident)
            for _, child in sorted(children.get(ident, ()), reverse=True):
                stack.append((child, depth + 1))
        yield result


def thread_lines(events, lines):
    return [line for topic in topics(events, lines) for line in topic]


def fetch_rows(base, room, *, feed=False):
    base = origin(base)
    http = build_opener(ProxyHandler({}), NoRedirect())
    headers, seen, lines, events = {}, {}, [], []
    fields = {'room', 'title', 'posts', 'publicAccess', 'restricted', 'next', 'total'}
    if feed:
        fields.add('follow')
    route = '/feed?after=' if feed else '/posts?after='
    limit = 2 * 1024 * 1024 if feed else 2_000_000
    ceiling = None
    pages = size = 0
    while True:
        pages += 1
        require(not feed or pages <= 128)
        req = Request(base + route + str(len(seen)), headers=headers)
        try:
            with http.open(req, timeout=10) as res:
                require(res.status == 200 and res.headers.get_content_type() == 'application/json')
                body = res.read(limit + 1)
        except HTTPError as err:
            err.close()
            if feed or err.code != 401 or headers or seen:
                raise
            with warnings.catch_warnings():
                warnings.simplefilter('error', getpass.GetPassWarning)
                code = getpass.getpass(f'Invitation code for {base} (hidden): ')
            require(re.fullmatch(r'[A-Za-z0-9_-]{24}', code))
            headers['Authorization'] = 'Bearer ' + code
            continue
        require(len(body) <= limit)
        size += len(body)
        require(not feed or size <= 16 * 1024 * 1024)
        page = json.loads(body.decode('utf-8'), object_pairs_hook=unique)
        require(type(page) is dict and page.keys() == fields)
        if room is None:
            room = page['room']
        require(isinstance(room, str) and re.fullmatch(r'board-[A-Za-z0-9_-]{32}', room) and page['room'] == room)
        posts = page['posts']
        require(type(posts) is list and len(posts) <= 100)
        require(type(page['next']) is int and type(page['total']) is int)
        require(len(seen) + len(posts) == page['next'] <= page['total'] <= 10000)
        if feed:
            require(page['follow'] is True and page['publicAccess'] is True)
            require(type(page['restricted']) is bool)
            if ceiling is None:
                # Freeze the first page's total. A busy board can continue to
                # grow while this reader finishes one bounded snapshot.
                ceiling, title, restricted = page['total'], page['title'], page['restricted']
                require(type(title) is str and title.strip() and len(title.encode('utf-16-le')) <= 320)
                require(all(c.isprintable() or c == '\u200d' for c in title))
            require(page['total'] >= ceiling and page['title'] == title and page['restricted'] == restricted)
            posts = posts[:ceiling - len(seen)]
        for row in posts:
            lines.append(check(row, room, seen))
            events.append(row['event'])
        if len(seen) == (ceiling if feed else page['total']):
            return room, lines, events, page['title'], page['restricted'], size
        require(posts)


def read(base, room=None, *, threads=False):
    room, lines, events, *_ = fetch_rows(base, room)
    return room, thread_lines(events, lines) if threads else lines


def feed_origin(value):
    require(len(value) <= 2048)
    url = urlsplit(origin(value))
    default = 443 if url.scheme == 'https' else 80
    port = f':{url.port}' if url.port and url.port != default else ''
    return f'{url.scheme}://{url.hostname}{port}'


def following(origins, room=None):
    """Read only explicitly published boards. No credentials, queries or fallback."""
    require(1 <= len(origins) <= 100)
    sources = [feed_origin(value) for value in origins]
    require(len(set(sources)) == len(sources))
    queues = []
    total = size = 0
    for base in sources:
        pin = room if not queues else None
        board, lines, events, title, restricted, amount = fetch_rows(base, pin, feed=True)
        total += len(lines)
        size += amount
        require(total <= 20_000 and size <= 32 * 1024 * 1024)
        label = base + ' · ' + title + (' · Approved writers only' if restricted else '')
        queues.append((label, topics(events, lines, source=base+'/#reply='+board+'.')))

    # Verify all sources first. Offer one whole topic per board in the order
    # chosen on the command line, skipping boards that have no more topics.
    for batch in zip_longest(*(queue for _, queue in queues)):
        for (label, _), topic in zip(queues, batch):
            if topic:
                yield label
                yield from topic


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin', help='Board origin, e.g. http://127.0.0.1:8090')
    parser.add_argument('--room', help='Expected board ID for the first origin, checked on every page')
    parser.add_argument('--follow', action='append', metavar='ORIGIN',
                        help='Combine public feeds in thread order. Repeat for more boards. No invitation codes.')
    parser.add_argument('--threads', action='store_true', help='Group replies beneath topics, latest activity first')
    args = parser.parse_args()
    try:
        if args.follow:
            for line in following([args.origin, *args.follow], args.room):
                print(line)
        else:
            board, rows = read(args.origin, args.room, threads=args.threads)
            print(board, *rows, sep='\n')
    except HTTPError as exc:
        if args.follow:
            parser.exit(1, f'Feed returned HTTP {exc.code}. Check that every board allows public following.\n')
        parser.exit(1, f'Board returned HTTP {exc.code}. Check the origin and invitation.\n')
    except (OSError, HTTPException, EOFError, ValueError, TypeError, RecursionError, getpass.GetPassWarning, InvalidSignature):
        parser.exit(1, 'Could not read and verify this board. Check its origin, room, data and terminal.\n')
