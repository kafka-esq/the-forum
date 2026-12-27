"""Browser and Python through the opt-in relay, with no WebRTC.

Build dist/web first. Optionally pass the extracted website web/ directory
and protocol kit root together. Uses only fictional signed profiles and groups,
normal encrypted restore, and a local site on loopback.
"""
from contextlib import closing, contextmanager
from copy import deepcopy
import os
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from client import fits, post
import groups
import meet
from meet import cold, first
import relay
import together

root = Path(__file__).resolve().parents[1]
if sys.argv[1:]:
    if len(sys.argv) != 3:
        sys.exit('Pass website web/ and protocol kit root together.')
    meet.WEB, root = (Path(arg).resolve(strict=True) for arg in sys.argv[1:])
    if (meet.WEB.parent/'src/meet-server.mjs').is_file():
        meet.ROOT = meet.WEB.parent
sys.path.insert(0, str(root/'interop'))
import live
import live_relay
import live_store
import live_sync
import travel
from test_live_store import attach, signed_group, temporary

for module in (live, live_relay, live_store, live_sync, travel):
    assert Path(module.__file__).parent == root/'interop'

APPROVE = '#sheet [data-act=approve]'
EARLY = [f'Archive note {i}' for i in range(129)]


@contextmanager
def browser(pw, folder, base, offline=False):
    errors, attempts = [], []
    ctx = pw.chromium.launch_persistent_context(
        user_data_dir=str(folder/'browser'), executable_path=os.getenv('CHROMIUM'),
        viewport={'width': 375, 'height': 825}, reduced_motion='reduce', offline=offline)
    try:
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.set_default_timeout(15000)
        page.on('pageerror', lambda error: errors.append(type(error).__name__))
        page.expose_function('unexpectedRTC', lambda: attempts.append(True))
        page.add_init_script("""window.RTCPeerConnection = window.webkitRTCPeerConnection = class {
            constructor() { unexpectedRTC(); throw Error('No WebRTC for this trial'); }
        }""")
        yield page, meet.observe(page, base)
    finally:
        ctx.close()
    assert page.is_closed() and not errors and not attempts


def restore(page, base, folder, snapshot):
    key = secrets.token_bytes(32)
    live_store.install(folder/'owner', snapshot.data, key)
    page.goto(base)
    page.wait_for_function('navigator.serviceWorker.controller !== null')
    first.enter(page, '[data-act=travel-restore]')
    page.set_input_files('#travel-file', folder/'owner/profile.crb')
    page.fill('#travel-secret', key.hex())
    first.enter(page, '#travel-review')
    expect(page.locator('#travel-summary')).to_contain_text('1 contact')
    page.check('#travel-confirm')
    first.enter(page, '#travel-install')
    expect(page.locator(first.ROOMS)).to_have_count(2 + len(snapshot.data[6]))
    assert cold.public_ids(page) == [snapshot.owner[1], *snapshot.people]


def pump(session, condition):
    deadline = time.monotonic() + 25
    while True:
        session.poll()
        if condition():
            return
        if time.monotonic() >= deadline:
            raise AssertionError('Both clients did not converge in time.')
        time.sleep(0.025)


def compare(web, seen, session, base, previous=None):
    if session.scope:
        first.enter(web, '#ribbon [data-act=group-connect]')
        first.enter(web, '#sheet [data-act=group-together]:has-text("Ash")')
    else:
        first.enter(web, together.START)
    expect(web.locator(relay.VIA)).to_be_visible()
    assert not seen
    web.wait_for_function('Date.now() % 300000 < 294000')
    with web.expect_request(base+'relay'):
        first.enter(web, relay.VIA)
    session.relay()
    code = session.compare()
    expect(web.locator('#matching')).to_be_visible(timeout=12000)
    assert previous != code == web.locator('#matching').inner_text()
    assert not session.sync.active
    fits(web)
    return code


def finish(web, session):
    pump(session, lambda: session.sync.active)
    expect(web.locator('#sheet')).to_be_hidden(timeout=12000)
    expect(web.locator('#audience')).to_contain_text('Via this site')
    fits(web)


def check_end(session, *, expected):
    # Stay well inside the relay's ordinary poll timeout. Only a valid
    # END deactivates sync before reporting link loss to the terminal.
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        try:
            session.poll()
        except live.LinkLost:
            assert expected and session.closed and not session.sync.active
            return
        time.sleep(0.025)
    assert not expected, 'The terminal still considered the relay connected.'


def legacy_approval(session, code):
    # An older client sends the same READY without the optional end flag.
    send = session.channel.send

    def without_end(text):
        frame = live.parse(text.encode())
        if frame['type'] == 'READY':
            assert frame['end'] == 1
            del frame['end']
            text = live.wire(frame).decode()
        return send(text)

    with patch.object(session.channel, 'send', without_end):
        session.approve(code)


def dialogue(pw, folder, base):
    river, robin = temporary('River'), temporary('Robin')
    contact = attach(river, robin)
    attach(robin, river)
    chat, board = (contact.rooms[k] for k in ('chat', 'board'))
    for text in EARLY:
        river.write(contact, chat, text)
    peer = river.owner[1]
    private = [chat, board, peer, robin.owner[1], first.HELLO, first.REPLY, first.TOPIC, first.LATER, first.NOTE]
    path, key = folder/'terminal', secrets.token_bytes(32)
    live_store.install(path, robin.data, key)
    saved = path/'profile.crb'
    before = saved.read_bytes()
    with patch.object(travel, 'recovery_key', return_value=key):
        with browser(pw, folder, base) as (web, seen), live_store.unlocked(path) as store:
            restore(web, base, folder, river)
            first.open_room(web, chat)
            with closing(live.Session(store, live_relay.Relay(base[:-1]), peer)) as session:
                cancelled = compare(web, seen, session, base)
                first.enter(web, APPROVE)
                pump(session, lambda: session.sync._remote)
                assert not session.sync.active
                first.enter(web, meet.CANCEL)
                expect(web.locator('#sheet')).to_be_hidden()
                check_end(session, expected=False)
            assert saved.read_bytes() == before and not store.posts
            assert meet.saved_events(web, chat) == [len(EARLY), 0]
            relay.inspect(seen, base, private)
            seen.clear()
            with closing(live.Session(store, live_relay.Relay(base[:-1]), peer)) as session:
                code = compare(web, seen, session, base, cancelled)
                session.approve(code)
                assert not session.sync.active and not store.posts
                first.enter(web, APPROVE)
                finish(web, session)
                pump(session, lambda: len(store.posts) >= len(EARLY))
                assert set(store.posts) == set(river.posts)
                post(web, first.HELLO)
                pump(session, lambda: len(store.posts) == len(EARLY)+1)
                assert session.contact.posts[-1]['content'] == first.HELLO
                session.post(chat, first.REPLY)
                pump(session, lambda: web.locator('.bubble').last.inner_text() == first.REPLY)
                first.open_room(web, board)
                post(web, first.TOPIC)
                pump(session, lambda: len(store.posts) == len(EARLY)+3)
                parent = session.contact.posts[-1]['id']
                assert session.contact.posts[-1]['content'] == first.TOPIC
                first.enter(web, '#title [data-act=info]')
                first.enter(web, '#sheet [data-act=disconnect]')
                check_end(session, expected=True)
                expect(web.locator(together.START)).to_be_visible()
                assert meet.saved_events(web, board) == [len(EARLY)+3, 0]
                relay.inspect(seen, base, private)
                print('PASS silent cancellation, fresh code, 129 posts across two pages, chat, board and prompt disconnect')
        with browser(pw, folder, base, offline=True) as (web, seen), live_store.unlocked(path) as store:
            cold.relaunch(web, base, [peer, robin.owner[1]], board)
            post(web, first.LATER)
            store.write(store.people[peer], board, first.NOTE, parent)
            expect(web.locator('#messages')).not_to_contain_text(first.NOTE)
            assert not seen and first.NOTE.encode() not in saved.read_bytes()
        with browser(pw, folder, base) as (web, seen), live_store.unlocked(path) as store:
            web.goto(base)
            first.open_room(web, board)
            with closing(live.Session(store, live_relay.Relay(base[:-1]), peer)) as session:
                current = compare(web, seen, session, base, code)
                first.enter(web, APPROVE)
                pump(session, lambda: session.sync._remote)
                assert not session.sync.active and len(store.posts) == len(EARLY)+4
                assert meet.saved_events(web, board) == [len(EARLY)+4, 0]
                legacy_approval(session, current)
                finish(web, session)
                pump(session, lambda: len(store.posts) == len(EARLY)+5 and web.locator('.response .body').count())
                groups.assert_reply(web, first.TOPIC, first.NOTE)
                expect(web.locator('.topic h3')).to_have_count(2)
                assert meet.saved_events(web, board) == [len(EARLY)+5, 0]
                first.enter(web, '#title [data-act=info]')
                first.enter(web, '#sheet [data-act=disconnect]')
                expect(web.locator(together.START)).to_be_visible()
                check_end(session, expected=False)
                relay.inspect(seen, base, private)
        with live_store.unlocked(path) as store:
            assert len(store.posts) == len(EARLY)+5
            assert [e['content'] for e in store.posts.values() if e['parent'] == parent] == [first.NOTE]
            assert sum(e['content'] == first.LATER for e in store.posts.values()) == 1
        print('PASS full exits, offline changes and signed reply without duplicates or an END to a legacy peer')


def single_group(pw, folder, base):
    ash, mira, organizer = temporary('Ash'), temporary('Mira'), temporary('River')
    boards = [signed_group(ash, organizer, mira) for _ in range(2)]
    room, second = (b[0] for b in boards)
    for guest, private in ((ash, groups.PRIVATE), (mira, groups.OTHER)):
        pair = attach(guest, organizer)
        guest.write(pair, pair.rooms['chat'], private)
        guest.data[6].extend(deepcopy(boards))
    mira = live_store.Store(mira.data, lambda _: None)
    mira.write(mira.rooms[second], second, 'A separate discussion')
    peer = mira.owner[1]
    path, key = folder/'terminal', secrets.token_bytes(32)
    live_store.install(path, ash.data, key)
    with patch.object(travel, 'recovery_key', return_value=key):
        with browser(pw, folder, base) as (web, seen), live_store.unlocked(path) as store:
            restore(web, base, folder, mira)
            first.open_room(web, room)
            post(web, groups.TOPIC)
            store.write(store.rooms[second], second, 'Separate in the terminal too')
            with closing(live.Session(store, live_relay.Relay(base[:-1]), peer, room)) as session:
                code = compare(web, seen, session, base)
                session.approve(code)
                first.enter(web, APPROVE)
                finish(web, session)
                expect(web.locator('#audience')).to_contain_text('All 3 group members')
                pump(session, lambda: len(session.contact.posts) == 1)
                parent = session.contact.posts[0]
                assert parent['content'] == groups.TOPIC
                session.post(room, groups.NOTE, parent['id'])
                pump(session, lambda: web.locator('.response .body').count())
                groups.assert_reply(web, groups.TOPIC, groups.NOTE)
                assert meet.saved_events(web, room) == [1, 2]
                assert meet.saved_events(web, second) == [1, 1]
                assert cold.public_ids(web) == [peer, organizer.owner[1]]
                first.open_room(web, second)
                expect(web.locator('.topic h3')).to_have_text('A separate discussion')
                first.open_room(web, room)
                first.enter(web, '#ribbon [data-act=group-connect]')
                first.enter(web, '#sheet [data-act=group-disconnect]')
                check_end(session, expected=True)
                assert meet.saved_events(web, room) == [1, 2] and meet.saved_events(web, second) == [1, 1]
                relay.inspect(seen, base, [room, second, groups.PRIVATE, groups.OTHER, groups.TOPIC, groups.NOTE])
        with live_store.unlocked(path) as store:
            assert list(store.people) == [organizer.owner[1]]
            assert store.data[5] == ash.data[5]
            assert [e['content'] for e in store.rooms[second].posts] == ['Separate in the terminal too']
            assert [e['content'] for e in store.rooms[room].posts] == [groups.TOPIC, groups.NOTE]
    print('PASS two guests exchanged only the selected board, separate same-name board and private contacts intact')


if __name__ == '__main__':
    with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as base, sync_playwright() as pw:
        for trial in dialogue, single_group:
            with TemporaryDirectory() as folder:
                trial(pw, Path(folder), base)
