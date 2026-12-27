"""Two returning browsers on a private test site, with WebRTC unavailable.

Build dist/web first. No candidate fixture, public server or real profiles.
Set FORUM_RELAY_SCREENSHOT=1 to capture the fictional connected chat.
"""
from base64 import urlsafe_b64decode
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from client import click, fits, post
import groups
import meet
from meet import cold, first
import together

VIA = '#sheet [data-act=via-relay]'
OPENING = 'Still on for the film tonight?'
ANSWER = 'Yes! I can be there by seven.'
PLAN = 'Meet at the north entrance?'
OK = 'Perfect. I’ll bring the tickets.'
TOPIC = 'Friday film club'
NOTE = 'I have two seats reserved.'
LATER = 'Next week’s screening'
OTHER = 'How about a matinee?'


@contextmanager
def profiles(pw, folder, base, offline=False, denied_direct=False):
    # Use real browser processes and on-disk profiles, with no WebRTC
    # exceptions, fixture addresses, injected identities or preapproved links.
    with patch.dict(os.environ, NATIVE_LAN='1'), cold.pair(pw, folder, offline) as pages:
        attempts = []
        for page in pages:
            page.expose_function('unexpectedRTC', lambda: attempts.append(True))
            page.add_init_script("""{
                class Unavailable {
                    constructor() {
                        unexpectedRTC();
                        throw new Error('WebRTC unavailable in this trial');
                    }
                }
                window.RTCPeerConnection = window.webkitRTCPeerConnection = Unavailable;
            }""")
        seen = [meet.observe(page, base) for page in pages]
        yield (*pages, seen)
        assert len(attempts) == int(denied_direct), 'Unexpected WebRTC attempt count.'


def card(page, *, check_route=False):
    if check_route:
        far = page.get_by_role('group', name='Far away', exact=True)
        expect(far).to_contain_text('Talk live through this site')
        far.get_by_role('button', name='Exchange contact cards').click()
        expect(page.locator('#sheet')).to_contain_text('Connect together → Connect via this site')
    else:
        click(page, 'exchange')
    click(page, 'card', '#sheet')
    key = page.locator('#sheet .pair-code').inner_text()
    text = page.locator('#outgoing').input_value()
    assert text.startswith('CRC2.')
    page.click('#dismiss')
    return text, key


def start(a, b, seen, base):
    for page, name in ((a, first.HOST), (b, first.GUEST)):
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
        page.evaluate("document.cookie='test=fictional; path=/'")
    cards = card(a, check_route=True), card(b, check_route=True)
    for page, (text, key) in zip((a, b), reversed(cards)):
        click(page, 'paste-invite')
        page.fill('#input-code', text)
        first.enter(page, '#paste button')
        expect(page.locator('#sheet [data-act=add-card]')).to_be_visible()
        assert page.locator('#sheet .pair-code').inner_text() == key
        assert first.counts(page) == [1, 0]
        first.enter(page, '#sheet [data-act=add-card]')
        expect(page.locator('#sheet-title')).to_contain_text('Contact saved')
        click(page, 'close', '#sheet')
        expect(page.locator(first.ROOMS)).to_have_count(2)
        assert first.counts(page) == [1, 1]
    assert not any(seen)
    chat = a.locator(cold.CURRENT).get_attribute('data-key')
    board = a.locator(first.ROOMS + '[aria-current=false]').get_attribute('data-key')
    assert chat and board and chat != board
    ids = cold.public_ids(a)
    assert ids == cold.public_ids(b)[::-1]
    public = [field for code, _ in cards
              for field in json.loads(urlsafe_b64decode(code[5:]+'==='))[0][1:]]
    assert all(ident in public for ident in ids)
    post(a, OPENING)
    first.open_room(b, board)
    post(b, TOPIC)
    first.open_room(b, chat)
    print('PASS approved both contact cards with no WebRTC or meeting request')
    return chat, board, ids, public


def inspect(requests, base, private):
    # Compare both the serialized HTTP body and decoded packet against
    # public card fields, room IDs, and the full synthetic post text.
    assert requests
    # A live link keeps one receive open. Take a snapshot so heartbeats
    # cannot extend this loop or block the next scripted action.
    for req in tuple(requests):
        assert req.method == 'POST' and req.url == base + 'relay'
        headers = req.all_headers() if req.timing['responseEnd'] >= 0 else req.headers
        assert 'cookie' not in headers and 'authorization' not in headers
        assert headers.get('referer', base) == base
        item = req.post_data_json
        assert set(item) == {'slot', 'side', 'data'}
        assert re.fullmatch(r'[\w-]{43}', item['slot'], re.ASCII)
        assert item['side'] in (0, 1)
        assert re.fullmatch(r'[\w-]+', item['data'], re.ASCII)
        raw = urlsafe_b64decode(item['data']+'===')
        for value in (*private, OPENING, ANSWER, PLAN, OK, TOPIC, NOTE, LATER, OTHER,
                      'CRC2.', 'a=candidate:', '"author"', '"content"'):
            assert value not in req.post_data and value.encode() not in raw


def choice(page, seen):
    first.enter(page, together.START)
    expect(page.locator(VIA)).to_be_visible()
    expect(page.locator(meet.MANUAL)).to_be_visible()
    expect(page.locator(meet.NO_CODES)).to_have_count(0)
    fits(page)
    assert not seen, 'Opening the saved conversation must not start a relay request.'


def unavailable(page, requests, base, private):
    choice(page, requests)
    url = base+'relay'
    page.route(url, lambda route: route.fulfill(status=503))
    first.enter(page, VIA)
    expect(page.locator('#relay-problem')).to_be_visible(timeout=12000)
    expect(page.locator('#relay-problem')).to_contain_text('check the clocks')
    expect(page.locator('#matching')).to_have_count(0)
    fits(page)
    page.click('#dismiss')
    page.unroute(url)
    inspect(requests, base, private)
    assert len(requests) == 1 and requests[0].response().status == 503
    requests.clear()


def cancel(page, requests, base, private):
    choice(page, requests)
    url = base+'relay'
    with page.expect_request(url):
        first.enter(page, VIA)
    expect(page.locator('#relay-wait')).to_be_visible()
    with page.expect_event('requestfailed', predicate=lambda r: r.url == url):
        first.enter(page, meet.CANCEL)
    expect(page.locator('#sheet')).to_be_hidden()
    inspect(requests, base, private)
    assert len(requests) == 1 and requests[0].failure
    requests.clear()


def connect(a, b, seen, base, room, before, previous=None, denied_direct=False):
    for page, requests in zip((a, b), seen):
        assert page.url == base
        assert 'test=fictional' in page.evaluate('document.cookie')
        choice(page, requests)
    if denied_direct:
        # The offerer fails when its RTCPeerConnection constructor is blocked.
        # Its peer times out waiting for the offer. The site must pass no
        # encrypted messages until they both independently choose this route.
        a.wait_for_function('Date.now() % 300000 < 294000')
        for page in (a, b):
            first.enter(page, meet.MEET)
        for page, requests in zip((a, b), seen):
            expect(page.locator('#meet-problem')).to_be_visible(timeout=35000)
            expect(page.locator(VIA)).to_be_visible()
            assert requests and all(req.url == base+'meet' for req in requests)
            requests.clear()
            fits(page)
        print('PASS blocked direct connection offered a separate choice without automatic forwarding')
    a.wait_for_function('Date.now() % 300000 < 294000')
    first.enter(a, VIA)
    expect(a.locator('#relay-wait')).to_be_visible()
    assert not seen[1]
    first.enter(b, VIA)

    def separate():
        assert [meet.saved_events(p, room)[0] for p in (a, b)] == before
        for page in a, b:
            assert first.counts(page) == [1, 1]

    code = meet.approve(a, b, room, previous, separate)
    for page in a, b:
        expect(page.locator('#audience')).to_contain_text('Via this site')
        fits(page)
    return code


def snapshot(page):
    if os.getenv('FORUM_RELAY_SCREENSHOT') != '1':
        return
    page.evaluate('document.fonts.ready')
    page.locator('#write').blur()
    expect(page.locator('#sheet')).to_be_hidden()
    assert not re.search(r'CR2\.|CRC2\.|https?://|#join=|[\w-]{43}|(?:\d+\.){3}\d+|(?:[0-9A-F]{4} ){4}',
                         page.locator('body').inner_text())
    page.screenshot(path=str(meet.ROOT/'docs'/'images'/'relay.png'), animations='disabled', caret='hide')


def trial(pw, folder, base):
    with profiles(pw, folder, base) as (a, b, seen):
        chat, board, ids, public = start(a, b, seen, base)
        private = [chat, board, *public]
        unavailable(a, seen[0], base, private)
        cancel(b, seen[1], base, private)
        print('PASS declined service and cancelled request, with saved contact and offline posts intact')
        meet.cancel_comparison(a, b, chat, seen, VIA)
        for requests in seen:
            inspect(requests, base, private)
            requests.clear()
        code = connect(a, b, seen, base, chat, [1, 1])
        expect(b.locator('.bubble')).to_have_text(OPENING, timeout=12000)
        for sender, reader, text in ((b, a, ANSWER), (a, b, PLAN), (b, a, OK)):
            post(sender, text)
            expect(reader.locator('#messages')).to_contain_text(text, timeout=12000)
        for page in a, b:
            expect(page.locator('.bubble')).to_have_text([OPENING, ANSWER, PLAN, OK])
        snapshot(b)
        for page in a, b:
            first.open_room(page, board)
            expect(page.locator('.topic h3')).to_have_text(TOPIC, timeout=12000)
        groups.reply(a, TOPIC, NOTE)
        groups.assert_reply(b, TOPIC, NOTE)
        for page, requests in zip((a, b), seen):
            assert meet.saved_events(page, board) == [6, 0]
            inspect(requests, base, private)
        print('PASS mutual approval, live two-way chat and threaded response with opaque cookie-free POSTs')

    with profiles(pw, folder, base, offline=True) as (a, b, seen):
        cold.relaunch(a, base, ids, board)
        cold.relaunch(b, base, ids[::-1], board)
        post(a, LATER)
        post(b, OTHER)
        expect(a.locator('#messages')).not_to_contain_text(OTHER)
        expect(b.locator('#messages')).not_to_contain_text(LATER)
        assert not any(seen)

    with profiles(pw, folder, base, denied_direct=True) as (a, b, seen):
        for page, pair in ((a, ids), (b, ids[::-1])):
            page.goto(base)
            first.open_room(page, board)
            assert cold.public_ids(page) == pair
            page.evaluate("document.cookie='test=fictional; path=/'")
        connect(a, b, seen, base, board, [7, 7], code, denied_direct=True)
        for page, requests in zip((a, b), seen):
            expect(page.locator('.topic h3')).to_have_count(3, timeout=12000)
            groups.assert_reply(page, TOPIC, NOTE)
            assert sorted(page.locator('.topic h3').all_inner_texts()) == sorted([TOPIC, LATER, OTHER])
            assert meet.saved_events(page, board) == [8, 0]
            inspect(requests, base, private)
        # Only one person disconnects. The other should be able to start
        # again without waiting for a 20-second relay poll or losing a draft.
        b.fill('#write', cold.DRAFT)
        click(a, 'info', '#title')
        first.enter(a, '#sheet [data-act=disconnect]')
        expect(b.locator(together.START)).to_be_visible(timeout=3000)
        expect(b.locator('#write')).to_have_value(cold.DRAFT)
        for page, requests, pair in ((a, seen[0], ids), (b, seen[1], ids[::-1])):
            expect(page.locator(together.START)).to_be_visible()
            expect(page.locator('#audience')).to_contain_text('No link here')
            assert cold.public_ids(page) == pair and meet.saved_events(page, board) == [8, 0]
            groups.assert_reply(page, TOPIC, NOTE)
            inspect(requests, base, [*private, cold.DRAFT])
        print('PASS fresh approval after full exits, one disconnect freed both browsers with saved posts and draft intact')


if __name__ == '__main__':
    with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as base:
        with TemporaryDirectory() as folder, sync_playwright() as pw:
            trial(pw, Path(folder), base)
