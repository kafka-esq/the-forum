"""Three fresh profiles. Python as a guest, then organizer on local WebRTC.

Build dist/web first. Optionally pass website web/ and protocol kit directories
as in live-interop.py. No pre-signed group, existing contact or external server.
"""
from contextlib import contextmanager
from importlib import import_module
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect
from client import click, post
import groups
import relay
import together
from together import first

trial = import_module('live-interop')
import live
import live_groups
import live_store
import travel

assert Path(live_groups.__file__).parent == trial.root/'interop'


def cards(web, store):
    other, code = relay.card(web)
    contact, profile = live.review_card(store, other)
    assert live.comparison(contact.other) == code
    own = live.signed_code(b'CRC2.', store.owner, store.signer)
    click(web, 'paste-invite')
    web.fill('#input-code', own.decode())
    first.enter(web, '#paste button')
    expect(web.locator('#sheet [data-act=add-card]')).to_be_visible()
    assert web.locator('#sheet .pair-code').inner_text() == live.comparison(store.owner[1])
    first.enter(web, '#sheet [data-act=add-card]')
    expect(web.locator('#sheet-title')).to_contain_text('Connected with')
    click(web, 'close', '#sheet')
    store.attach(contact, profile)
    assert trial.cold.public_ids(web) == [contact.other, store.owner[1]]
    return contact.rooms['chat']


@contextmanager
def link(web, blank, path, room='', shared=False):
    # Release the lock and close the transport each time. Every step must
    # work from the encrypted file and a newly approved connection alone.
    with live_store.unlocked(path) as store:
        peer = trial.cold.public_ids(web)[0]
        if room:
            first.enter(web, '#ribbon [data-act=group-connect]')
            first.enter(web, '#sheet [data-act=group-together]:has-text("Ash")')
        else:
            first.open_room(web, store.people[peer].rooms['chat'])
            first.enter(web, together.START)
        session = live.Session(store, live.Channel(blank), peer, room, groups=shared)
        try:
            code = trial.returning(session, web, peer)
            first.enter(web, '#sheet [data-act=approve]')
            session.poll()
            assert not session.sync.active
            session.approve(code)
            trial.pump(session, lambda: session.sync.active)
            assert session.sync.groups is shared
            expect(web.locator('#sheet')).to_be_hidden()
            yield session, store
        finally:
            session.close()


def state(store, room):
    return next((row[1] for row in store.data[6] if row[0] == room), None)


def status(store, room):
    return next((live_groups.status(store, row) for row in store.data[6] if row[0] == room), None)


def dialogue(host, blank, mira, base, path):
    for page, name in ((host, 'River'), (mira, 'Mira')):
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
    with live_store.unlocked(path) as store:
        private = cards(host, store)
        first.open_room(host, private)
        post(host, groups.PRIVATE)
    other = groups.pair(host, mira, base, add_third=True)
    post(mira, groups.OTHER)
    expect(host.locator('#messages')).to_contain_text(groups.OTHER)
    room = groups.create(host)
    active = first.ROOMS + '[data-key="' + room + '"]'
    groups.show_list(mira)
    first.enter(mira, groups.PENDING)
    expect(mira.locator('#sheet')).not_to_contain_text('Ash')

    with link(host, blank, path) as (session, store):
        trial.pump(session, lambda: trial.has(session, groups.PRIVATE))
        expect(host.locator('#audience')).to_contain_text('chat and board only')
        assert store.data[6] == []
    with link(host, blank, path, shared=True) as (session, store):
        trial.pump(session, lambda: status(store, room) == 'offer')
        offer = state(store, room)
        assert not offer['nonce'] and len(offer['introductions']) == 1
        assert offer['introductions'][0]['profile']['name'] == 'River'
        assert room not in store.rooms
    print('PASS a private link carried no offer, explicit group support brought only the organizer’s profile')

    with link(host, blank, path, shared=True) as (session, store):
        assert status(store, room) == 'offer'
        session.decide(room, 'introduce')
        assert status(store, room) == 'waiting' and room not in store.rooms
        expect(mira.locator('#sheet')).not_to_contain_text('Ash')
        first.enter(mira, groups.INTRO)
        trial.pump(session, lambda: status(store, room) == 'review')
        assert {i['profile']['name'] for i in state(store, room)['introductions']} == {'Ash', 'Mira', 'River'}
        expect(mira.locator(groups.JOIN)).to_be_visible()
        expect(mira.locator('#sheet')).to_contain_text('Ash')
        assert room not in store.rooms
    with link(host, blank, path, shared=True) as (session, store):
        assert status(store, room) == 'review'
        session.decide(room, 'join')
        assert status(store, room) == 'waiting' and room not in store.rooms
        first.enter(host, groups.PENDING)
        trial.pump(session, lambda: '2 of 3 have joined' in host.locator('#group-panel').inner_text())
        host.click('#dismiss')
        for page in host, mira:
            expect(page.locator(active)).to_have_count(0)
    print('PASS reopened at each consent step, reviewed all three names and waited for the last signature')

    first.enter(mira, groups.JOIN)
    for page in host, mira:
        expect(page.locator(active)).to_have_count(1, timeout=12000)
        if page.locator('#sheet').is_visible():
            page.click('#dismiss')
        first.open_room(page, room)
    post(mira, groups.TOPIC)
    expect(host.locator('.topic h3')).to_have_text(groups.TOPIC)
    with link(host, blank, path, shared=True) as (session, store):
        trial.pump(session, lambda: room in store.rooms and store.rooms[room].posts)
        assert status(store, room) == 'active'
        assert [e['content'] for e in store.rooms[room].posts] == [groups.TOPIC]
        assert [e['content'] for e in store.data[5]] == [groups.PRIVATE]
        first.open_room(host, other)
        declined = groups.create(host)
        trial.pump(session, lambda: status(store, declined) == 'offer')
    with live_store.unlocked(path) as store:
        live_groups.decide(store, declined, 'leave')
        original = store.rooms[room].posts[0]
        store.write(store.rooms[room], room, groups.NOTE, original['id'])
    with link(host, blank, path, shared=True) as (session, store):
        # A later private post crosses the same ordered channel after the
        # organizer has re-announced both the active and declined boards.
        post(host, first.HELLO)
        trial.pump(session, lambda: trial.has(session, first.HELLO) and mira.locator('.response .body').count())
        groups.assert_reply(mira, groups.TOPIC, groups.NOTE)
        assert status(store, declined) == 'left' and status(store, room) == 'active'
    print('PASS caught up after the last approval, returned a signed reply and kept the second board dismissed')

    host.context.close()
    before = trial.cold.public_ids(mira)
    post(mira, groups.LATER)
    with link(mira, blank, path, room=room) as (session, store):
        trial.pump(session, lambda: trial.has(session, groups.LATER))
        parent = next(e['id'] for e in session.contact.posts if e['content'] == groups.LATER)
        session.post(room, groups.REPLY, parent)
        trial.pump(session, lambda: mira.locator('.response .body').count() == 2)
        groups.assert_reply(mira, groups.LATER, groups.REPLY)
        groups.isolated(mira)
        assert trial.cold.public_ids(mira) == before and len(before) == 2
        assert list(store.people) == [before[1]]
    with live_store.unlocked(path) as store:
        assert len(store.rooms[room].posts) == 4
        live_groups.decide(store, room, 'leave')
    with live_store.unlocked(path) as store:
        assert status(store, room) == 'left' and room not in store.rooms
        assert [e['content'] for e in store.posts.values()] == [groups.PRIVATE, first.HELLO]
    print('PASS guests synced without the organizer, no new private contacts, local departure kept private history')
    return private


def organize(ash, blank, mira, base, path):
    # One terminal can connect to just one person at a time. Each later
    # connection needs to carry the other guest’s missed consent records.
    with live_store.unlocked(path) as store:
        for web, name in ((ash, 'Ash'), (mira, 'Mira')):
            web.goto(base)
            first.register(web, name)
            cards(web, store)
        room = live_groups.create(store, list(store.people), groups.TITLE, 'chat')
    active = first.ROOMS + '[data-key="' + room + '"]'
    for web, other, count in ((ash, 'Mira', 2), (mira, 'Ash', 3)):
        with link(web, blank, path, shared=True) as (session, store):
            first.enter(web, groups.PENDING)
            expect(web.locator(groups.INTRO)).to_be_visible()
            expect(web.locator('#sheet')).not_to_contain_text(other)
            first.enter(web, groups.INTRO)
            trial.pump(session, lambda: len(state(store, room)['introductions']) == count)
            if web is mira:
                expect(web.locator('#sheet')).to_contain_text('Ash')
                first.enter(web, groups.JOIN)
                trial.pump(session, lambda: len(state(store, room)['joins']) == 2)
            assert room not in store.rooms
            expect(web.locator(active)).to_have_count(0)
            web.click('#dismiss')
    print('PASS Python organizer collected separate introductions, no other guest disclosed in either offer')

    for web in ash, mira:
        with link(web, blank, path, shared=True) as (session, store):
            if web is ash:
                first.enter(web, groups.PENDING)
                expect(web.locator('#sheet')).to_contain_text('Mira')
                first.enter(web, groups.JOIN)
                trial.pump(session, lambda: room in store.rooms)
                expect(mira.locator(active)).to_have_count(0)
            expect(web.locator(active)).to_have_count(1)
            if web.locator('#sheet').is_visible():
                web.click('#dismiss')
            first.open_room(web, room)
            if web is mira:
                trial.pump(session, lambda: web.locator('.bubble').count())
                expect(web.locator('.bubble')).to_have_text(first.HELLO)
            post(web, first.HELLO if web is ash else first.REPLY)
            trial.pump(session, lambda: len(store.rooms[room].posts) == (1 if web is ash else 2))
            assert not store.data[5] and first.counts(web) == [1, 1]
    with link(ash, blank, path, shared=True) as (session, store):
        first.open_room(ash, room)
        trial.pump(session, lambda: ash.locator('.bubble').count() == 2)
        expect(ash.locator('.bubble')).to_have_text([first.HELLO, first.REPLY])
        assert len(store.posts) == 2 and not store.data[5]
    print('PASS sequential links delivered the final approval and both missed chat posts through the organizer')
    return room


def exercise(flow, name, left, blank, right, base):
    key = secrets.token_bytes(32)
    with TemporaryDirectory() as folder, patch.object(travel, 'recovery_key', return_value=key):
        path = Path(folder)/'private'
        live_store.install(path, live_store.create(name), key)
        room = flow(left, blank, right, base, path)
        # Stop the terminal before restoring its latest owner file into the
        # empty profile that previously supplied only RTC data channels.
        blank.goto(base)
        first.enter(blank, '[data-act=travel-restore]')
        blank.set_input_files('#travel-file', path/'profile.crb')
        blank.fill('#travel-secret', key.hex())
        first.enter(blank, '#travel-review')
        summary = blank.locator('#travel-summary')
        if flow is dialogue:
            expect(summary).to_contain_text('1 contact · 0 groups · 2 posts')
            expect(summary).to_contain_text('0 pending · 2 left or dismissed')
        else:
            expect(summary).to_contain_text('2 contacts · 1 group · 2 posts')
        blank.check('#travel-confirm')
        first.enter(blank, '#travel-install')
        first.open_room(blank, room)
        expected = [groups.PRIVATE, first.HELLO] if flow is dialogue else [first.HELLO, first.REPLY]
        expect(blank.locator('.bubble')).to_have_text(expected)
        print('PASS browser restored the latest Python profile and expected conversation for', name)


if __name__ == '__main__':
    if not __debug__:
        sys.exit('Run with assertions enabled.')
    print('Native LAN' if groups.os.getenv('NATIVE_LAN') else 'Loopback WebRTC fixture')
    groups.run(lambda *pages: exercise(dialogue, 'Ash', *pages))
    groups.run(lambda *pages: exercise(organize, 'River', *pages))
