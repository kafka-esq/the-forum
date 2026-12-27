"""First contact between an empty browser profile and a real Python terminal.

Build dist/web first. Optionally pass an extracted website web/ and protocol
kit root. Requires OpenSSL for the local HTTPS case. No external site or stored fixture.
"""
from importlib import import_module
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import traceback
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from client import click, post
import meet
from meet import first
import relay

term = import_module('live-terminal')
trial = import_module('relay-interop')
term.ROOT = trial.root
CODE = rb'[A-F0-9]{4}(?: [A-F0-9]{4}){4}'


def exchange(web, seen, profile, until, send, *, link=None):
    original = profile.read_bytes()
    send('2')
    offered = until('Paste their contact card, or Enter to finish > ')
    card, = re.findall(rb'(?m)^(CRC2\.[\w-]+)\r?$', offered)
    comparison, = re.findall(CODE, offered)
    theirs, check = link or relay.card(web)
    click(web, 'paste-invite')
    web.fill('#input-code', card.decode())
    first.enter(web, '#paste button')
    expect(web.locator('#sheet [data-act=add-card]')).to_be_visible()
    assert web.locator('#sheet .pair-code').inner_text() == comparison.decode()
    assert first.counts(web) == [1, 0]
    send(theirs)
    until('Enter the five groups from their card, or Enter to cancel > ')
    assert profile.read_bytes() == original and not seen
    first.enter(web, '#sheet [data-act=add-card]')
    expect(web.locator('#sheet-title')).to_have_text('Contact saved')
    click(web, 'close', '#sheet')
    expect(web.locator(first.ROOMS)).to_have_count(2)
    assert first.counts(web) == [1, 1]
    send(check)
    until('Saved contact')
    assert b'How would you like to continue?' in until(term.NUMBER)
    assert profile.read_bytes() != original and not seen
    print('PASS two fresh profiles exchanged and verified both cards without contacting the relay')


def offline_link(pw, folder):
    links = import_module('contact-link')
    path = folder/'terminal'
    key = term.create(path)
    profile = path/'profile.crb'
    with links.site(meet.WEB, folder) as (url, pin), pw.chromium.launch_persistent_context(
            user_data_dir=str(folder/'browser'), executable_path=os.getenv('CHROMIUM'),
            args=['--ignore-certificate-errors-spki-list='+pin], reduced_motion='reduce') as context:
        web = context.pages[0]
        web.goto(url)
        web.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(web, first.GUEST)
        context.set_offline(True)
        seen = []
        web.on('request', lambda request: seen.append(True))
        web.on('websocket', lambda socket: seen.append(True))
        click(web, 'exchange')
        link = links.contact(web, url, folder)
        with term.terminal(path, 'open') as (until, send):
            assert b'2. Exchange contact cards' in term.login(until, send, key)
            exchange(web, seen, profile, until, send, link=link)
            send('2')
            assert b'Offline.' in until(term.COMMANDS)
            send('/quit')
        assert not seen

    # With the HTTPS site stopped, the saved identity works after a full restart.
    before = profile.read_bytes()
    for answer in ('', 'open'):
        with term.terminal(path, 'open') as (until, send):
            assert b'3. Exchange contact cards' in term.login(until, send, key)
            send('3')
            until('Paste their contact card, or Enter to finish > ')
            send(link[0])
            assert b'matches your saved contact' in until('Type open to choose how to continue, or Enter to cancel > ')
            send(answer)
            if answer:
                assert b'How would you like to continue?' in until(term.NUMBER)
                send('2')
                assert b'Offline.' in until(term.COMMANDS)
                send('/quit')
        assert profile.read_bytes() == before
    print('PASS browser HTTPS card link to terminal, then cancel and reopen offline without changing the profile')


def connect(web, seen, base, profile, until, send):
    saved = profile.read_bytes()
    send('3')
    until('Private site origin > ')
    send(base[:-1])
    until('Type connect to continue, or Enter to cancel > ')
    relay.choice(web, seen)
    web.wait_for_function('Date.now() % 300000 < 294000')
    with web.expect_request(base+'relay'):
        first.enter(web, relay.VIA)
    send('connect')
    expect(web.locator('#matching')).to_be_visible(timeout=12000)
    code = ' '.join(web.locator('#matching').inner_text().split())
    challenge = until('Enter the five groups they read back, or press Enter to cancel > ')
    assert re.fullmatch(CODE, code.encode()) and code.encode() in challenge
    first.enter(web, trial.APPROVE)
    expect(web.locator('#pair-wait')).to_be_visible()
    assert profile.read_bytes() == saved and first.counts(web) == [1, 1]
    send(code)
    assert b'Connected.' in until(term.COMMANDS)
    expect(web.locator('#sheet')).to_be_hidden(timeout=12000)
    expect(web.locator('#audience')).to_contain_text('Via this site')
    print('PASS explicit site choice and matching fresh comparison on both clients')


def run(pw, folder, base):
    path = folder/'terminal'
    key = term.create(path)
    profile = path/'profile.crb'
    with trial.browser(pw, folder, base) as (web, seen):
        web.goto(base)
        web.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(web, first.GUEST)
        # Only the web client has a browser available. Native terminal, no
        # candidate assistance or Playwright launcher injected in the child.
        with patch.dict(os.environ, CHROMIUM=str(folder/'unavailable')), term.terminal(path, 'open') as (until, send):
            assert b'2. Exchange contact cards' in term.login(until, send, key)
            exchange(web, seen, profile, until, send)
            connect(web, seen, base, profile, until, send)
            send('/chat ' + first.HELLO)
            expect(web.locator('.bubble')).to_have_text(first.HELLO, timeout=12000)
            post(web, first.REPLY)
            assert b'#2 Chat' in until('"' + first.REPLY + '"')
            board = web.locator(first.ROOMS + '[aria-current=false]').get_attribute('data-key')
            first.open_room(web, board)
            post(web, first.TOPIC)
            assert b'#3 Board' in until('"' + first.TOPIC + '"')
            send('/reply 3 ' + first.NOTE)
            expect(web.locator('.topic .response .body')).to_have_text(first.NOTE, timeout=12000)
            assert b'#4 Board reply to 3' in until('"' + first.NOTE + '"')
            assert meet.saved_events(web, board) == [4, 0]
            relay.inspect(seen, base, [board, first.HELLO, first.REPLY, first.TOPIC, first.NOTE])
            send('/quit')
    print('PASS live chat both ways, shared topic, signed terminal reply and no WebRTC')


if __name__ == '__main__':
    if not __debug__:
        sys.exit('Run with assertions enabled.')
    try:
        with TemporaryDirectory() as folder, sync_playwright() as pw:
            offline_link(pw, Path(folder))
        with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as base:
            with TemporaryDirectory() as folder, sync_playwright() as pw:
                run(pw, Path(folder), base)
    except Exception as error:
        # Never include terminal output, input values, connection codes or page contents.
        frames = traceback.extract_tb(error.__traceback__)
        lines = [str(f.lineno) for f in frames if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(lines)}')
