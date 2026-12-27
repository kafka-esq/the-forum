"""Drive a disposable POSIX terminal client and a separate live browser.

Build dist/web first. Run with CHROMIUM=/path/to/chromium python3 -B
browser-tests/live-terminal.py. Set NATIVE_LAN=1 to skip the loopback fixture.
Only test prompts and synthetic messages travel over the pseudo-terminal.
"""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import pty
import re
import select
import subprocess
import sys
from tempfile import TemporaryDirectory
import termios
from threading import Thread
from time import monotonic
import traceback

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, post
from direct import launch_options, loopback_fixture

first = import_module('return')
ROOT = Path(__file__).resolve().parents[1]
NATIVE = bool(os.getenv('NATIVE_LAN'))
NUMBER = 'Number or Enter to cancel > '
COMMANDS = '/reply number message   /history   /quit'
OFFLINE = 'Bring the printed agenda.'
KEY = rb'[A-F0-9]{8}(?: [A-F0-9]{8}){7}'

# Only the connecting subprocess needs candidate assistance. Its commands,
# prompts, profile, comparison, approvals and synchronization are unmodified.
LOOPBACK = """
from contextlib import contextmanager
import os, sys
sys.path[:0] = ['interop', 'browser-tests']
import live
from direct import launch_options, loopback_fixture

@contextmanager
def launch(pw):
    with pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options) as browser:
        context = browser.new_context()
        context.add_init_script(loopback_fixture)
        yield context

live.launch = launch
live.main()
"""


@contextmanager
def terminal(folder, action, online=False):
    runner = ['-c', LOOPBACK] if online and not NATIVE else ['interop/live.py']
    master, slave = pty.openpty()
    try:
        with subprocess.Popen([sys.executable, '-Bu', *runner, action, folder], cwd=ROOT,
                              stdin=slave, stdout=slave, stderr=slave, start_new_session=True) as child:
            pending = bytearray()

            def until(prompt):
                end = monotonic() + 20
                marker = prompt.encode()
                while marker not in pending:
                    assert len(pending) < 131072
                    ready = select.select([master], [], [], max(0, end - monotonic()))[0]
                    if not ready:
                        raise TimeoutError
                    pending.extend(os.read(master, 8192))
                cut = pending.index(marker) + len(marker)
                received = bytes(pending[:cut])
                del pending[:cut]
                return received

            def send(text, *, secret=False):
                if secret and termios.tcgetattr(slave)[3] & termios.ECHO:
                    raise RuntimeError('Unexpected echo at key prompt')
                raw = (text + '\n').encode()
                written = os.write(master, raw)
                assert written == len(raw)

            try:
                yield until, send
                assert child.wait(timeout=10) == 0
            finally:
                if child.poll() is None:
                    child.kill()
    finally:
        os.close(master)
        os.close(slave)


def create(folder):
    with terminal(folder, 'init') as (until, send):
        until('Choose a nickname > ')
        send(first.HOST)
        # Read the single printed key, then enter it only after echo is off.
        key, = re.findall(KEY, until('Recovery key: '))
        send(key.decode(), secret=True)
        assert key not in until('Profile created.')
    return key.decode()


def login(until, send, key):
    until('Recovery key: ')
    send(key, secret=True)
    signed = until(NUMBER)
    assert key.encode() not in signed and b'Signed in as "River"' in signed
    return signed


def live(folder, key, page, base):
    archive = folder / 'profile.crb'
    original = archive.read_bytes()
    with terminal(folder, 'open', online=True) as (until, send):
        assert b'1. Meet a new person' in login(until, send, key)
        send('1')
        assert b'1. I will send the invitation' in until(NUMBER)
        send('1')
        offered = until('Paste their reply > ')
        invite, = re.findall(rb'CR2\.[pg][\w-]+', offered)
        first.welcome(page, base, invite.decode())
        first.register(page, first.GUEST)
        first.enter(page, '#sheet [data-act=accept-direct]')
        reply = page.locator('#outgoing').input_value()
        assert reply.startswith('CR2.')
        send(reply)
        review = until('Type connect to continue, or Enter to cancel > ')
        assert b'Check this person "Robin"' in review
        send('connect')
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        code = ' '.join(page.locator('#matching').inner_text().split())
        assert re.fullmatch(r'[A-F0-9]{4}(?: [A-F0-9]{4}){4}', code)
        until('Your chat and board will sync.')
        challenge = until('Enter the five groups they read back, or press Enter to cancel > ')
        assert code.encode() in challenge
        first.enter(page, '#sheet [data-act=approve]')
        expect(page.locator('#pair-wait')).to_be_visible()
        assert first.counts(page) == [1, 0] and archive.read_bytes() == original
        send(code)
        assert b'Connected.' in until(COMMANDS)
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        assert first.counts(page) == [1, 1] and archive.read_bytes() != original
        print('PASS first terminal invitation, matching codes and browser approval before terminal approval')

        send('/chat ' + first.HELLO)
        expect(page.locator('.bubble')).to_have_text(first.HELLO)
        post(page, first.REPLY)
        assert b'#2 Chat' in until('"' + first.REPLY + '"')
        board = page.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
        first.open_room(page, board)
        post(page, first.TOPIC)
        assert b'#3 Board' in until('"' + first.TOPIC + '"')
        send('/reply 3 ' + first.NOTE)
        expect(page.locator('.topic .response .body')).to_have_text(first.NOTE)
        assert b'#4 Board reply to 3' in until('"' + first.NOTE + '"')
        send('/quit')
    print('PASS two-way live chat, browser topic and numbered terminal reply')


def offline(folder, key):
    for repeat in (False, True):
        with terminal(folder, 'open') as (until, send):
            assert b'2. Chat and board with "Robin"' in login(until, send, key)
            send('2')
            assert b'2. Work offline' in until(NUMBER)
            send('2')
            earlier = until(COMMANDS)
            assert b'Offline.' in earlier
            send('/history')
            last = OFFLINE if repeat else first.NOTE
            history = until('"' + last + '"')
            for text in (first.HELLO, first.REPLY, first.TOPIC, first.NOTE):
                assert earlier.count(text.encode()) == history.count(text.encode()) == 1
            assert b'#4 Board reply to 3' in history
            if not repeat:
                send('/chat ' + OFFLINE)
                assert b'#5 Chat' in until('"' + OFFLINE + '"')
            else:
                assert earlier.count(OFFLINE.encode()) == history.count(OFFLINE.encode()) == 1
            send('/quit')
    print('PASS offline terminal history, reply target and local chat after two process exits')


def run():
    assert (WEB/'index.html').is_file()
    with TemporaryDirectory() as tmp:
        folder = Path(tmp) / 'profile'
        key = create(folder)
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as server, \
                sync_playwright() as pw:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                with pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                        args=[] if NATIVE else launch_options) as browser:
                    context = browser.new_context(viewport={'width': 375, 'height': 812})
                    if not NATIVE:
                        context.add_init_script(loopback_fixture)
                    live(folder, key, context.new_page(), f'http://127.0.0.1:{server.server_port}/')
            finally:
                server.shutdown()
        offline(folder, key)


if __name__ == '__main__':
    if not __debug__:
        sys.exit('Run with assertions enabled.')
    print('WebRTC candidates:', 'native' if NATIVE else 'loopback fixture')
    try:
        run()
    except Exception as error:
        # Playwright exceptions and terminal transcripts can contain invitations.
        frames = traceback.extract_tb(error.__traceback__)
        lines = [str(f.lineno) for f in frames if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(lines)}')
