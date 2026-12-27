"""Real browser ↔ independent Python live protocol. Both use Chromium WebRTC.

Build web first. Optionally pass an extracted website web/ directory and
protocol kit root. Only fictional identities and local connections. Set
NATIVE_LAN=1 for an environment that offers native LAN candidates.
"""
from importlib import import_module
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from playwright.sync_api import expect
import groups
import together
from client import click, post
from together import first

root = Path(__file__).resolve().parents[1]
if len(sys.argv) > 1:
    if len(sys.argv) != 3:
        sys.exit('Pass website web/ and protocol kit root together.')
    groups.WEB, root = (Path(arg).resolve(strict=True) for arg in sys.argv[1:])
cold = import_module('cold-start')
sys.path.insert(0, str(root/'interop'))
import live
import live_store
import travel

assert Path(live.__file__).parent == root/'interop'
assert Path(travel.__file__).parent == root/'interop'


def pump(session, condition, seconds=15):
    deadline = time.monotonic() + seconds
    while True:
        session.poll()
        if condition():
            return
        if time.monotonic() > deadline:
            raise AssertionError('Both clients did not converge in time.')
        time.sleep(0.025)


def returning(session, web, peer):
    expect(web.locator(together.SCAN)).to_be_visible()
    if session.store.owner[1] < peer:
        together.paste(web, session.offer())
        expect(web.locator('#outgoing')).to_be_attached()
        session.respond(web.locator('#outgoing').input_value(), lambda c: c[1] == peer)
    else:
        code = web.locator('#outgoing').input_value()
        together.paste(web, session.respond(code, lambda c: c[1] == peer))
    return check(session, web)


def check(session, web):
    code = session.compare()
    expect(web.locator('#matching')).to_be_visible()
    assert code == web.locator('#matching').text_content()
    assert not session.sync.active
    return code


def has(session, text):
    return any(p['content'] == text for p in session.contact.posts)


def dialogue(web, blank, restore, base):
    web.goto(base)
    first.register(web, 'River')
    peer = cold.public_ids(web)[0]
    key = secrets.token_bytes(32)
    with TemporaryDirectory() as folder, patch.object(travel, 'recovery_key', return_value=key):
        path = Path(folder)/'private'
        live_store.install(path, live_store.create('Robin'), key)
        saved = path/'profile.crb'
        untouched = saved.read_bytes()
        with live_store.unlocked(path) as owner:
            ident = owner.owner[1]
            for mismatch in (True, False):
                session = live.Session(owner, live.Channel(blank))
                first.enter(web, '#client [data-act=invite]:visible')
                reply = session.respond(cold.invitation(web), lambda c: c[1] == peer)
                first.enter(web, '#sheet [data-act=receive]')
                web.fill('#input-code', reply)
                first.enter(web, '#paste button')
                first.enter(web, '#sheet [data-act=accept-direct]')
                code = check(session, web)
                if mismatch:
                    try:
                        session.approve('wrong')
                        raise AssertionError('Accepted a mismatching code')
                    except live.Refuse:
                        pass
                    assert session.closed and not owner.people and first.counts(web) == [1, 0]
                    assert saved.read_bytes() == untouched
                    web.reload()
                    expect(web.locator('#layout')).to_be_visible()
            session.approve(code)
            assert not owner.people and first.counts(web) == [1, 0] and saved.read_bytes() == untouched
            first.enter(web, '#sheet [data-act=approve]')
            pump(session, lambda: session.sync.active)
            expect(web.locator(first.ROOMS)).to_have_count(2)
            assert list(owner.people) == [peer] and cold.public_ids(web) == [peer, ident]
            if not sys.argv[1:]:
                expect(web.locator('#audience')).to_have_text('Connected · Encrypted chat and board only')
            chat, board = (session.contact.rooms[k] for k in ('chat', 'board'))
            post(web, first.HELLO)
            pump(session, lambda: has(session, first.HELLO))
            session.post(chat, first.REPLY)
            pump(session, lambda: web.locator('#messages').get_by_text(first.REPLY, exact=True).count())
            first.open_room(web, board)
            post(web, first.TOPIC)
            pump(session, lambda: has(session, first.TOPIC))
            parent = next(e['id'] for e in session.contact.posts if e['content'] == first.TOPIC)
            assert len(owner.posts) == 3
            session.close()
            print('PASS mismatched comparison and one approval persisted nothing. Python and browser shared chat and board')
        web.context.set_offline(True)
        web.reload()
        first.open_room(web, board)
        post(web, first.LATER)
        with live_store.unlocked(path) as owner:
            owner.write(owner.people[peer], board, first.NOTE, parent)
        assert first.NOTE.encode() not in saved.read_bytes()
        expect(web.locator('#messages')).not_to_contain_text(first.NOTE)
        web.context.set_offline(False)
        web.reload()
        first.open_room(web, board)
        blank.reload()
        with live_store.unlocked(path) as owner:
            session = live.Session(owner, live.Channel(blank), peer)
            first.enter(web, together.START)
            current = returning(session, web, peer)
            assert current != code
            first.enter(web, '#sheet [data-act=approve]')
            session.poll()
            assert not session.sync.active and len(owner.posts) == 4
            expect(web.locator('#messages')).not_to_contain_text(first.NOTE)
            session.approve(current)
            pump(session, lambda: has(session, first.LATER) and web.locator('.response .body').count())
            groups.assert_reply(web, first.TOPIC, first.NOTE)
            assert len(owner.posts) == 5
            session.close()
        print('PASS separate offline changes, fresh comparison in reverse approval order, signed reply under original topic')
        restore.goto(base)
        first.enter(restore, '[data-act=travel-restore]')
        restore.set_input_files('#travel-file', saved)
        restore.fill('#travel-secret', key.hex())
        first.enter(restore, '#travel-review')
        expect(restore.locator('#travel-summary')).to_contain_text('1 contact · 0 groups · 5 posts')
        restore.check('#travel-confirm')
        first.enter(restore, '#travel-install')
        expect(restore.locator(first.ROOMS)).to_have_count(2)
        assert cold.public_ids(restore) == [ident, peer]
        first.open_room(restore, board)
        groups.assert_reply(restore, first.TOPIC, first.NOTE)
        expect(restore.locator('.topic h3')).to_have_count(2)
        print('PASS independent profile restored into a fresh browser with identical keys, contact, chat and board')


def single_group(host, ash, mira, base):
    groups.setup(host, ash, mira, base)
    group = groups.create(host)
    groups.join(host, ash, mira, group)
    post(host, first.TOPIC)
    for page in ash, mira:
        expect(page.locator('.topic h3')).to_have_text(first.TOPIC)
    before = cold.public_ids(mira)
    ash_id = cold.public_ids(ash)[0]
    with TemporaryDirectory() as folder:
        path = Path(folder)/'owner.crb'
        host.context.close()
        groups.show_list(ash)
        click(ash, 'settings', '#me')
        first.enter(ash, '#sheet [data-act=travel-backup]')
        ash.check('#travel-consent')
        first.enter(ash, '#travel-create')
        key = bytes.fromhex(ash.locator('#travel-key').text_content())
        ash.check('#travel-saved')
        with ash.expect_download() as download:
            first.enter(ash, '#travel-download')
        download.value.save_as(path)
        ash.goto('about:blank')
        post(mira, first.LATER)
        with patch.object(travel, 'recovery_key', return_value=key):
            data, _ = travel.read_backup(path)
            profile = Path(folder)/'private'
            live_store.install(profile, data, key)
            with live_store.unlocked(profile) as store:
                assert store.owner[1] == ash_id and before[0] not in store.people
                private = list(data[5])
                session = live.Session(store, live.Channel(ash), before[0], group)
                first.enter(mira, '#ribbon [data-act=group-connect]')
                first.enter(mira, '#sheet [data-act=group-together]:has-text("Ash")')
                code = returning(session, mira, before[0])
                session.approve(code)
                assert not session.sync.active
                first.enter(mira, '#sheet [data-act=approve]')
                pump(session, lambda: has(session, first.LATER))
                session.post(group, first.NOTE, session.contact.posts[0]['id'])
                pump(session, lambda: mira.locator('.response .body').count())
                groups.assert_reply(mira, first.TOPIC, first.NOTE)
                session.close()
                assert cold.public_ids(mira) == before
                assert before[0] not in store.people and store.data[5] == private
                groups.isolated(mira)
            with live_store.unlocked(profile) as owner:
                assert len(owner.rooms[group].posts) == 3 and len(owner.people) == 1
                assert owner.data[5] == private
    print('PASS after organizer left, Python guest synced only the selected group, with no new personal contact')


if __name__ == '__main__':
    print('Native LAN' if groups.os.getenv('NATIVE_LAN') else 'Loopback WebRTC fixture')
    groups.run(dialogue)
    groups.run(single_group)
