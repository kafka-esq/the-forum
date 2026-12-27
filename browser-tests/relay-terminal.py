"""Two bare POSIX terminals and local Forum relays, without a browser.

Build dist/web, then run python3 -B browser-tests/relay-terminal.py.
Optional arguments are the extracted protocol kit and website kit, in order.
Only disposable identities, loopback HTTP and simulated keystrokes are used.
"""
from contextlib import contextmanager
import os
from pathlib import Path
import pty
import re
import secrets
import select
import subprocess
import sys
from tempfile import TemporaryDirectory
import termios
from time import monotonic, sleep, time
import traceback

ROOT = Path(__file__).resolve().parents[1]
NUMBER = 'Number or Enter to cancel > '
CONFIRM = 'Type connect to continue, or Enter to cancel > '
APPROVE = 'Enter the five groups they read back, or press Enter to cancel > '
COMMANDS = '/reply number message   /history   /quit'
CHAT = 'Thé ou café ? ☕'
ANSWER = 'Дякую! Чай.'
TOPIC = 'Friday agenda'
REPLY = 'Short reading before lunch.'
LATER = 'I can bring copies.'
ANOTHER = 'A second topic'
LAST = 'Can we meet at noon?'

# Count requests at the host without logging request bodies or identifiers.
SERVICE = """
import {openMeeting} from './src/meet-server.mjs';
const app = await openMeeting({port:0,relay:true});
let count = 0;
app.server.on('request', () => count++);
process.stdin.on('data', () => console.log(count));
console.log(app.address);
"""


@contextmanager
def host(website):
    with subprocess.Popen(['node', '--input-type=module', '-e', SERVICE], cwd=website,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as child:
        try:
            def read():
                if not select.select([child.stdout], [], [], 10)[0]:
                    raise TimeoutError
                return child.stdout.readline().strip()

            def count():
                print('count', file=child.stdin, flush=True)
                return int(read())

            origin = read()
            assert re.fullmatch(r'http://127\.0\.0\.1:\d+', origin)
            yield origin, count
        finally:
            child.terminate()


@contextmanager
def terminal(person, declined=False):
    kit, folder, key, name, peer = person
    master, slave = pty.openpty()
    env = dict(os.environ, PYTHONUTF8='1', CHROMIUM=str(folder / 'no-browser'))
    try:
        with subprocess.Popen([sys.executable, '-Bu', 'interop/live.py', 'open', folder],
                              cwd=kit, env=env, stdin=slave, stdout=slave, stderr=slave,
                              start_new_session=True) as child:
            pending = bytearray()

            def until(prompt, *, timeout=20):
                end = monotonic() + timeout
                marker = prompt.encode()
                while marker not in pending:
                    assert len(pending) < 65536
                    if monotonic() >= end:
                        raise TimeoutError
                    if select.select([master], [], [], 0.25)[0]:
                        pending.extend(os.read(master, 8192))
                    elif child.poll() is not None:
                        raise RuntimeError('Unexpected client exit')
                cut = pending.index(marker) + len(marker)
                value = bytes(pending[:cut]).decode()
                del pending[:cut]
                assert key not in value
                return value

            def send(text):
                raw = (text + '\n').encode()
                assert os.write(master, raw) == len(raw)

            try:
                until('Recovery key: ')
                assert not termios.tcgetattr(slave)[3] & termios.ECHO
                send(key)
                menu = until(NUMBER)
                assert f'Signed in as "{name}"' in menu and f'2. Chat and board with "{peer}"' in menu
                send('2')
                routes = until(NUMBER)
                assert '2. Work offline' in routes and '3. Connect via this site' in routes
                yield until, send
                assert child.wait(timeout=10) == int(declined)
            finally:
                if child.poll() is None:
                    child.kill()
    finally:
        os.close(master)
        os.close(slave)


def profiles(kit, root):
    sys.path.insert(0, str(kit / 'interop'))
    from live_store import Store, create, install
    names = ('Robin', 'River')
    stores = [Store(create(name), lambda _: None) for name in names]
    people = []
    for i, store in enumerate(stores):
        remote = stores[1-i].profile
        store.attach(store.contact(remote), remote)
        key = secrets.token_bytes(32)
        folder = root / names[i]
        install(folder, store.data, key)
        people.append((kit, folder, key.hex(), names[i], names[1-i]))
    return people


def disclose(screen, origin):
    until, send = screen
    send('3')
    warning = until('Private site origin > ')
    send(origin)
    warning += until(CONFIRM)
    assert 'both network addresses, timing and traffic volume' in warning
    assert 'encrypted messages' in warning


def snapshots(people):
    return [(folder / 'profile.crb').read_bytes() for _, folder, *_ in people]


def connect(people, screens, origin, count, previous=None):
    before = snapshots(people)
    n = count()
    for screen in screens:
        disclose(screen, origin)
    assert count() == n
    # Avoid splitting a single handshake across adjacent five-minute windows.
    offset = time() % 300
    if offset > 295:
        sleep(301 - offset)
    for _, send in screens:
        send('connect')
    codes = []
    for until, _ in screens:
        until('Your chat and board will sync.')
        code, = re.findall(r'[A-F0-9]{4}(?: [A-F0-9]{4}){4}', until(APPROVE))
        codes.append(code)
    assert codes[0] == codes[1] != previous
    assert count() > n
    first, second = reversed(screens) if previous else screens
    first[1](codes[1])
    first[0]('Waiting for both approvals.')
    assert snapshots(people) == before
    second[1](codes[0])
    return codes[0]


def exchange(a, b, command, message, label):
    a[1](command + ' ' + message)
    for until, _ in a, b:
        assert label in until('"' + message + '"')


def offline(person, command=None, message=None):
    with terminal(person) as (until, send):
        send('2')
        history = until(COMMANDS)
        assert 'Offline.' in history
        assert '#4 Board reply to 3' in history
        expected_posts = (CHAT, ANSWER, TOPIC, REPLY) + (() if command else (LATER, ANOTHER, LAST))
        for expected in expected_posts:
            assert history.count('"' + expected + '"') == 1
        if command:
            send(command + ' ' + message)
            assert '#5 ' in until('"' + message + '"')
        send('/quit')


def run(kit, website):
    with TemporaryDirectory() as tmp, host(website) as (origin, count):
        people = profiles(kit, Path(tmp))
        before = snapshots(people)
        with terminal(people[0], declined=True) as screen:
            disclose(screen, origin)
            screen[1]('')
        assert count() == 0 and snapshots(people) == before
        print('PASS disclosed forwarding, declined before network use, both profiles unchanged')

        with terminal(people[0]) as a, terminal(people[1]) as b:
            code = connect(people, (a, b), origin, count)
            for until, _ in a, b:
                assert 'Connected.' in until(COMMANDS)
            exchange(a, b, '/chat', CHAT, '#1 Chat')
            exchange(b, a, '/chat', ANSWER, '#2 Chat')
            exchange(a, b, '/post', TOPIC, '#3 Board')
            exchange(b, a, '/reply 3', REPLY, '#4 Board reply to 3')
            a[1]('/quit')
            assert 'keep writing offline' in b[0]('Type /quit and reopen to reconnect.', timeout=3)
            b[1]('/history')
            assert '#4 Board reply to 3' in b[0]('"' + REPLY + '"')
            b[1]('/quit')
        print('PASS two terminal clients, Unicode chat, one /quit promptly returned the other to local history')

        n = count()
        offline(people[0], '/chat', LATER)
        offline(people[1], '/post', ANOTHER)
        assert count() == n
        with terminal(people[0]) as a, terminal(people[1]) as b:
            connect(people, (a, b), origin, count, code)
            for (until, _), missing in ((a, ANOTHER), (b, LATER)):
                present = until(COMMANDS)
                assert 'Connected.' in present
                if missing not in present:
                    until('"' + missing + '"')
            exchange(b, a, '/chat', LAST, '#7 Chat')
            for _, send in a, b:
                send('/quit')
        for person in people:
            offline(person)
        print('PASS full exits, separate offline edits, fresh comparison, seven posts saved once each')


def interruption(kit, website):
    # Own the relay process here so it can be stopped while both terminals
    # stay open. The separate HTTPS trial supplies its own long-lived proxy.
    with TemporaryDirectory() as tmp:
        people = profiles(kit, Path(tmp))
        with terminal(people[0]) as a, terminal(people[1]) as b:
            with host(website) as (origin, count):
                code = connect(people, (a, b), origin, count)
                for until, _ in a, b:
                    assert 'Connected.' in until(COMMANDS)
                exchange(a, b, '/post', TOPIC, '#1 Board')
            before = snapshots(people)
            ended = [until('Type /quit and reopen to reconnect.') for until, _ in (a, b)]
            assert all('keep writing offline' in message for message in ended)
            assert 'Saved on this device. Delivery is unknown. No need to post again.' in ended[0]
            a[1]('/reply 1 ' + REPLY)
            assert '#2 Board reply to 1' in a[0]('"' + REPLY + '"')
            after = snapshots(people)
            assert after[0] != before[0] and after[1] == before[1]
            for _, send in a, b:
                send('/quit')

        with host(website) as (origin, count), terminal(people[0]) as a, terminal(people[1]) as b:
            connect(people, (a, b), origin, count, code)
            for until, _ in a, b:
                history = until(COMMANDS)
                assert 'Connected.' in history
                if REPLY not in history:
                    history += until('"' + REPLY + '"')
                assert '#2 Board reply to 1' in history
            for _, send in a, b:
                send('/quit')

        for person in people:
            with terminal(person) as (until, send):
                send('2')
                history = until(COMMANDS)
                assert 'Offline.' in history and '#2 Board reply to 1' in history
                assert history.count('"' + TOPIC + '"') == history.count('"' + REPLY + '"') == 1
                send('/quit')
        print('PASS relay stopped mid-conversation, one offline reply persisted on both sides after fresh approval')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 3:
        sys.exit('Use python3 -B browser-tests/relay-terminal.py [protocol-kit [website-kit]]')
    try:
        kits = [Path(sys.argv[i]).resolve() if i < len(sys.argv) else ROOT for i in (1, 2)]
        run(*kits)
        interruption(*kits)
    except Exception as error:
        # Test failures must never include a terminal transcript, key or code.
        lines = [str(f.lineno) for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(lines)}')
