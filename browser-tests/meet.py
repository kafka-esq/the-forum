"""Opt-in reconnection after quitting both browsers, and between group members.

Build dist/web first. The only host is local. The default WebRTC fixture supplies
loopback candidates to real Chromium data channels. NATIVE_LAN=1 disables it.
"""
from base64 import urlsafe_b64decode
from contextlib import contextmanager
from importlib import import_module
import os
from pathlib import Path
import re
from subprocess import PIPE, Popen
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from client import WEB, fits, post
import groups
import together

cold = import_module('cold-start')
first = import_module('return')
ROOT = Path(__file__).resolve().parents[1]
MEET = '#sheet [data-act=meet]'
MANUAL = '#sheet [data-act=meet-manual]'
CANCEL = '#sheet [data-act=cancel-pair]'
NO_CODES = '#matching, #outgoing, #input-code, ' + together.QR


@contextmanager
def service():
    assert (WEB/'index.html').is_file(), 'Run npm run build:web first.'
    env = dict(os.environ, PORT='0', FORUM_ORIGIN='', FORUM_WEB=str(WEB))
    with Popen(['node', 'src/meet-server.mjs'], cwd=ROOT, env=env, stdout=PIPE, text=True) as server:
        try:
            line = server.stdout.readline().strip()
            assert re.fullmatch(r'Open http://127\.0\.0\.1:\d+/', line), 'Local host did not start.'
            yield line.split()[1]
        finally:
            server.terminate()


def observe(page, base):
    # Count unexpected endpoints and URL parameters as failures too. Do not
    # print request bodies, comparison codes or identity material.
    assets = {base, *(base+path.name for path in WEB.iterdir() if path.is_file())}
    seen = []

    def record(req):
        if req.method != 'GET' or req.url not in assets:
            seen.append(req)
    page.on('request', record)
    return seen


def preflight(page, seen):
    expect(page.locator(MEET)).to_be_visible()
    expect(page.locator(MANUAL)).to_be_visible()
    expect(page.locator(NO_CODES)).to_have_count(0)
    assert not seen, 'Contacting the host must require an explicit choice.'
    fits(page)


def check_exchange(requests, base, private):
    assert all(len(side) == 3 for side in requests), 'Expected three rounds per participant.'
    slots = set()
    for pair in zip(*requests):
        messages = []
        for req in pair:
            assert req.url == base+'meet' and req.method == 'POST'
            headers = req.all_headers()
            assert 'cookie' not in headers and 'authorization' not in headers
            assert headers.get('referer', base) == base
            body = req.post_data_json
            assert set(body) == {'slot', 'side', 'data'}
            assert re.fullmatch(r'[A-Za-z0-9_-]{43}', body['slot'])
            assert re.fullmatch(r'[A-Za-z0-9_-]+', body['data'])
            raw = urlsafe_b64decode(body['data']+'===')
            for text in (*private, together.TOPIC, together.LATER, together.NOTE,
                         'CR2.', 'a=candidate:', 'a=ice-ufrag:', '127.0.0.1'):
                assert text.encode() not in raw and text not in req.post_data
            messages.append(body)
        left, right = messages
        assert left['slot'] == right['slot'] and left['slot'] not in slots
        slots.add(left['slot'])
        assert {left['side'], right['side']} == {0, 1}
        for req, opposite in zip(pair, reversed(messages)):
            res = req.response()
            assert res.status == 200 and res.json() == {'data': opposite['data']}
            assert 'no-store' in res.headers['cache-control']


def saved_events(page, room):
    # A hidden message in storage would also violate consent. Count journal
    # rows without reading their contents or accessing either private key.
    return page.evaluate("""room => new Promise((resolve, reject) => {
        const open = indexedDB.open('common-room-pocket-v2');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result, tx = db.transaction(['journal','device']);
            const chat = tx.objectStore('journal').count();
            const key = ['forum.group.history',room];
            const group = tx.objectStore('device').count(IDBKeyRange.bound(key,[...key,[]]));
            tx.oncomplete = () => { db.close(); resolve([chat.result, group.result]); };
            tx.onabort = () => reject(tx.error);
        };
    })""", room)


def approve(a, b, room, previous, separate):
    for page in a, b:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        fits(page)
    code = a.locator('#matching').inner_text().split()
    assert len(code) == 5 and previous != code == b.locator('#matching').inner_text().split()
    separate()
    first.enter(a, '#sheet [data-act=approve]')
    expect(b.locator('#matching')).to_be_visible()
    separate()
    first.enter(b, '#sheet [data-act=approve]')
    for page in a, b:
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        expect(page.locator(cold.CURRENT)).to_have_attribute('data-key', room)
        fits(page)
    return code


def cancel_comparison(a, b, room, seen, route=MEET):
    before = [saved_events(page, room) for page in (a, b)]
    a.wait_for_function('Date.now() % 300000 < 294000')
    for page, requests in zip((a, b), seen):
        first.enter(page, together.START)
        preflight(page, requests)
        first.enter(page, route)
    for page in a, b:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
    if route != MEET:
        # The same message should apply when one person has already confirmed.
        first.enter(b, '#sheet [data-act=approve]')
        expect(b.locator('#pair-wait')).to_be_visible()
    first.enter(a, CANCEL)
    expect(a.locator('#sheet')).to_be_hidden()
    # Without a refusal signal, the relay may wait for its outstanding poll.
    problem = b.locator('#meet-problem' if route == MEET else '#relay-problem')
    expect(problem).to_be_visible(timeout=31000)
    expect(b.locator('#sheet-title')).to_have_text('Connection ended')
    expect(problem).to_contain_text('may have cancelled')
    expect(problem).to_contain_text('connection may have dropped')
    expect(problem).not_to_contain_text(re.compile('Wi-Fi|clock'))
    expect(b.locator(NO_CODES)).to_have_count(0)
    fits(b)
    assert [saved_events(page, room) for page in (a, b)] == before
    first.enter(b, CANCEL)
    print('PASS cancellation during comparison stays ambiguous, without sync or setup advice')


def reconnect(a, b, room, seen, base, previous=None, group=False):
    before = [saved_events(page, room) for page in (a, b)]

    def separate():
        together.still_separate(a, b)
        assert [saved_events(page, room) for page in (a, b)] == before

    # This trial measures exactly three rounds. Keep the two clicks clear of
    # the five-minute boundary, which can cause a legitimate hello retry.
    a.wait_for_function('Date.now() % 300000 < 297000')
    for page, requests in zip((a, b), seen):
        preflight(page, requests)
        first.enter(page, MEET)
        if page == a:
            expect(a.locator('#meet-wait')).to_be_visible()
            assert not seen[1]
    code = approve(a, b, room, previous, separate)
    for page in a, b:
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
        expect(page.locator('#messages')).to_contain_text(together.LATER)
        groups.assert_reply(page, together.TOPIC, together.NOTE)
        assert first.counts(page) == [1, 1] and page.url == base
    for page, (pair_count, room_count) in zip((a, b), before):
        expected = [pair_count, room_count+1] if group else [pair_count+1, room_count]
        assert saved_events(page, room) == expected
    private = [room, *cold.public_ids(a), *cold.public_ids(b), first.HOST, first.GUEST,
               groups.TITLE, groups.PRIVATE, groups.OTHER, groups.DRAFT]
    check_exchange(seen, base, private)
    return code


def stop_waiting(page, seen, base, offline):
    first.enter(page, together.START)
    preflight(page, seen)
    if offline and os.getenv('FORUM_MEET_SCREENSHOT') == '1':
        page.locator('#sheet p').first.click()
        page.evaluate('document.fonts.ready')
        assert not re.search(r'CR2\.|https?://|#join=|[\w-]{43}|(?:\d+\.){3}\d+',
                             page.locator('body').inner_text())
        page.screenshot(path=str(ROOT/'docs'/'images'/'meet.png'), animations='disabled', caret='hide')
    endpoint = base+'meet'
    with page.expect_request(endpoint):
        first.enter(page, MEET)
    expect(page.locator('#meet-wait')).to_be_visible()
    with page.expect_event('requestfailed', predicate=lambda r: r.url == endpoint, timeout=5000):
        if offline:
            page.context.set_offline(True)
        else:
            first.enter(page, CANCEL)
    if offline:
        expect(page.locator('#meet-problem')).to_be_visible()
        expect(page.locator('#meet-problem')).to_contain_text('Wi-Fi')
        expect(page.locator(MANUAL)).to_be_visible()
        page.context.set_offline(False)
        first.enter(page, CANCEL)
    expect(page.locator('#sheet')).to_be_hidden()
    assert len(seen) == 1 and seen[0].failure
    seen.clear()


def fallback(a, b, room, base, seen, previous):
    for page, requests in zip((a, b), seen):
        requests.clear()
        page.reload()
        first.open_room(page, room)
    post(a, 'One last question')
    for page, requests in zip((a, b), seen):
        page.route(base+'meet', lambda route: route.fulfill(status=503))
        first.enter(page, together.START)
        preflight(page, requests)
        first.enter(page, MEET)
        expect(page.locator('#meet-problem')).to_be_visible()
        expect(page.locator(NO_CODES)).to_have_count(0)
        first.enter(page, MANUAL)
        expect(page.locator(together.SCAN)).to_be_visible()
    sender, reader = (a, b) if a.locator(together.QR).is_visible() else (b, a)
    together.scan(sender, reader)
    together.scan(reader, sender)
    approve(a, b, room, previous, lambda: expect(b.locator('.topic h3')).to_have_count(2))
    expect(b.locator('#messages')).to_contain_text('One last question', timeout=12000)
    for requests in seen:
        assert len(requests) == 1 and requests[0].response().status == 503
    print('PASS unavailable service offered manual recovery, real QR images connected both profiles')


def pair_trial(pw, root, base):
    with cold.pair(pw, root, False) as (a, b):
        seen = [observe(page, base) for page in (a, b)]
        for page in a, b:
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(a, first.HOST)
        first.enter(a, '#client [data-act=invite]:visible')
        b.evaluate("code=>{location.hash='join='+code}", cold.invitation(a))
        expect(b.locator('#client h1')).to_contain_text(first.HOST)
        first.register(b, first.GUEST)
        initial = first.complete(a, b, True)
        ids = cold.public_ids(a)
        room = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
        for page in a, b:
            first.open_room(page, room)
        post(a, together.TOPIC)
        expect(b.locator('.topic h3')).to_have_text(together.TOPIC)
        assert not any(seen)

    with cold.pair(pw, root, True) as (a, b):
        seen = [observe(page, base) for page in (a, b)]
        cold.relaunch(a, base, ids, room)
        cold.relaunch(b, base, ids[::-1], room)
        post(a, together.LATER)
        groups.reply(b, together.TOPIC, together.NOTE)
        together.still_separate(a, b)
        assert not any(seen)
    print('PASS closed both profiles, reopened offline, saved independent edits and quit again')

    with cold.pair(pw, root, False) as (a, b):
        seen = [observe(page, base) for page in (a, b)]
        for page, expected in ((a, ids), (b, ids[::-1])):
            page.goto(base)
            first.open_room(page, room)
            assert cold.public_ids(page) == expected
            # A real cookie makes the omission check meaningful.
            page.evaluate("document.cookie='unrelated=fictional; path=/'")
        stop_waiting(a, seen[0], base, False)
        stop_waiting(b, seen[1], base, True)
        together.still_separate(a, b)
        print('PASS Cancel and going offline interrupted a waiting request without automatic retry')
        cancel_comparison(a, b, room, seen)
        for requests in seen:
            assert len(requests) == 3 and all(r.url == base+'meet' for r in requests)
            requests.clear()
        for page in a, b:
            first.enter(page, together.START)
        code = reconnect(a, b, room, seen, base, initial)
        print('PASS opt-in after two full exits, three opaque rounds, both approvals, two-way board sync')
        fallback(a, b, room, base, seen, code)


def group_trial(host, ash, mira, plain, base):
    host.goto(plain)
    expect(host.locator('meta[name=forum-meet]')).to_have_count(0)
    seen = [observe(page, base) for page in (ash, mira)]
    groups.setup(host, ash, mira, base)
    room = groups.create(host)
    groups.join(host, ash, mira, room)
    post(host, together.TOPIC)
    for page in ash, mira:
        expect(page.locator('.topic h3')).to_have_text(together.TOPIC, timeout=12000)
    host.context.close()
    post(ash, together.LATER)
    groups.reply(mira, together.TOPIC, together.NOTE)
    for page, name in ((ash, 'Mira'), (mira, 'Ash')):
        first.enter(page, '#ribbon [data-act=group-connect]')
        first.enter(page, f'#sheet [data-act=group-together]:has-text("{name}")')
        expect(page.locator('#sheet')).to_contain_text(groups.TITLE)
    reconnect(ash, mira, room, seen, base, group=True)
    for page in ash, mira:
        expect(page.locator(first.ROOMS)).to_have_count(3)
        groups.isolated(page)
    print('PASS guests connected within the selected board with organizer closed and no new pair contact')


if __name__ == '__main__':
    print('WebRTC candidates:', 'native' if os.getenv('NATIVE_LAN') else 'loopback fixture')
    with service() as base:
        with TemporaryDirectory() as folder, sync_playwright() as pw:
            pair_trial(pw, Path(folder), base)
        groups.run(lambda host, ash, mira, plain: group_trial(host, ash, mira, plain, base))
