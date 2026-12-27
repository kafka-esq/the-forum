"""Join a three-person group by encrypted files, without any live peer links.

Run after building the web app. Optionally pass website web/ and protocol
kit paths. Only disposable profiles with synthetic conversations are used.
"""
from importlib import import_module
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect
from client import assert_offline_app, click, fits, post
import groups
from groups import first
import relay

mixed = import_module('live-groups')
from live_store import create, install, unlocked
import live_groups
from mail import decode
import live_group_files as files
from pocket import Refuse, make_update, open_update, unpack
import travel

ids = mixed.trial.cold.public_ids
IMPORT = '#sheet [data-act=consent-import]'
SEND = '#sheet [data-act=group-consent]'
DOMAIN = 'common-room.pocket.group-consent.v1'


def begin(page, name, base, attempts):
    page.expose_function('unexpectedLink', lambda: attempts.append(True))
    page.add_init_script("""{
        class Unavailable {
            constructor() {
                unexpectedLink();
                throw new Error('No live connections in this trial');
            }
        }
        window.WebSocket = window.RTCPeerConnection = window.webkitRTCPeerConnection = Unavailable;
    }""")
    page.goto(base)
    page.wait_for_function('navigator.serviceWorker.controller !== null')
    page.context.set_offline(True)
    reload(page)
    first.register(page, name)
    return ids(page)[0]


def reload(page):
    response = page.reload()
    assert response and response.ok and response.from_service_worker
    assert_offline_app(page)


def dismiss(page):
    if page.locator('#sheet').is_visible():
        page.click('#dismiss')
    expect(page.locator('#sheet')).to_be_hidden()


def add_second_browser(host, guest):
    # The organizer already knows the terminal user. Exchange a second
    # pair of signed cards without connecting to that person or any relay.
    guest_card, guest_code = relay.card(guest)
    groups.show_list(host)
    click(host, 'new')
    click(host, 'exchange', '#sheet')
    click(host, 'card', '#sheet')
    host_card = host.locator('#outgoing').input_value()
    host_code = host.locator('#sheet .pair-code').inner_text()
    dismiss(host)
    groups.review(host, guest_card)
    click(guest, 'paste-invite')
    guest.fill('#input-code', host_card)
    first.enter(guest, '#paste button')
    for page, code in ((guest, host_code), (host, guest_code)):
        expect(page.locator('#sheet .pair-code')).to_have_text(code)
        first.enter(page, '#sheet [data-act=add-card]')
        expect(page.locator('#sheet-title')).to_contain_text('Connected with')
        dismiss(page)


def share(page, peer, folder, *, reopened=False):
    expect(page.locator('#group-panel')).to_be_visible()
    choice = SEND + f'[data-key="{peer}"]'
    # The very last join can unlock a group locally before anyone else
    # sees it. The sender must see the handoff immediately after approval.
    if reopened:
        page.locator('#group-files summary').first.click()
    expect(page.locator(choice)).to_be_visible()
    first.enter(page, choice)
    text = page.locator('#outgoing').input_value()
    fits(page)
    with page.expect_download() as download:
        click(page, 'download', '#sheet')
    filename = download.value.suggested_filename
    assert all(value.casefold() not in filename.casefold()
               for value in (ids(page)[0], peer, groups.TITLE, 'River', 'Ash', 'Mira'))
    dest = folder / 'envelope.txt'
    download.value.save_as(dest)
    code = dest.read_bytes()
    assert code == text.encode('ascii') and len(code) <= 16384
    body, _ = unpack(code, b'CRJ2.', DOMAIN)
    assert body[1:3] == [ids(page)[0], peer]
    dismiss(page)
    return code


def read(page, code, *, paste=False, reject=False, cancel=False):
    dismiss(page)
    if paste:
        groups.review(page, code.decode('ascii'))
    else:
        groups.show_list(page)
        click(page, 'new')
        click(page, 'receive', '#sheet')
        page.set_input_files('#pick-code', dict(name='renamed.txt', mimeType='text/plain', buffer=code))
    if reject:
        expect(page.locator('#problem')).to_be_visible()
        expect(page.locator(IMPORT)).to_have_count(0)
        dismiss(page)
        return
    expect(page.locator(IMPORT)).to_be_visible()
    expect(page.locator('#sheet')).to_contain_text(groups.TITLE)
    fits(page)
    if cancel:
        dismiss(page)
        return
    first.enter(page, IMPORT)
    expect(page.locator('#group-panel')).to_be_visible()
    fits(page)


def repeat(page, code):
    groups.review(page, code.decode('ascii'))
    expect(page.locator('#sheet-title')).to_have_text('Already up to date')
    expect(page.locator(IMPORT)).to_have_count(0)
    dismiss(page)


def pending(page):
    dismiss(page)
    groups.show_list(page)
    first.enter(page, groups.PENDING)


def members(page, room):
    dismiss(page)
    first.open_room(page, room)
    first.enter(page, '#title [data-act=info]')


def review_people(page):
    expect(page.locator(groups.JOIN)).to_be_visible()
    for name in ('Ash', 'Mira', 'River'):
        expect(page.locator('#group-panel')).to_contain_text(name)
    expect(page.locator(SEND)).to_have_count(0)
    fits(page)


def browser_host(host, mira, base, path, folder, attempts):
    river = begin(host, 'River', base, attempts)
    guest = begin(mira, 'Mira', base, attempts)
    with unlocked(path) as ash:
        terminal = ash.owner[1]
        mixed.cards(host, ash)
        post(host, groups.PRIVATE)
    add_second_browser(host, mira)
    post(host, groups.OTHER)
    room = groups.create(host)
    pending(host)
    to_ash = share(host, terminal, folder)
    pending(host)
    to_mira = share(host, guest, folder)
    assert to_ash != to_mira
    read(mira, to_ash, reject=True)
    read(mira, to_mira, cancel=True)
    reload(mira)
    expect(mira.locator(first.ROOMS)).to_have_count(2)
    expect(mira.locator(groups.PENDING)).to_have_count(0)
    read(mira, to_mira, paste=True)
    expect(mira.locator('#sheet')).not_to_contain_text('Ash')
    expect(mira.locator(groups.JOIN)).to_have_count(0)
    expect(mira.locator(SEND)).to_have_count(0)
    first.enter(mira, groups.INTRO)
    answer = share(mira, river, folder)
    read(host, answer)
    dismiss(host)
    repeat(host, answer)
    print('PASS offline cards, wrong-recipient refusal, cancelled preview and separate introduction')

    with unlocked(path) as ash:
        before = (path/'profile.crb').read_bytes()
        try:
            files.preview(ash, to_mira)
            raise AssertionError('Wrong recipient was accepted')
        except Refuse:
            pass
        review = files.preview(ash, to_ash)
        assert review['id'] == room and review['from'] == river and review['changed']
        assert not ash.data[6] and (path/'profile.crb').read_bytes() == before
        files.import_file(ash, to_ash)
        assert mixed.status(ash, room) == 'offer'
        assert len(mixed.state(ash, room)['introductions']) == 1 and not mixed.state(ash, room)['nonce']
        live_groups.decide(ash, room, 'introduce')
        intro = files.pack(ash, room, river)
    read(host, intro, paste=True)
    roster = share(host, terminal, folder)
    pending(host)
    read(mira, share(host, guest, folder))
    review_people(mira)
    first.enter(mira, groups.JOIN)
    decision = share(mira, river, folder)
    reload(host)
    read(host, decision)
    expect(host.locator('#group-panel')).to_contain_text('2 of 3 have joined')
    dismiss(host)

    with unlocked(path) as ash:
        files.import_file(ash, roster)
        assert mixed.status(ash, room) == 'review' and room not in ash.rooms
        live_groups.decide(ash, room, 'join')
        assert room not in ash.rooms
        decision = files.pack(ash, room, river)
    read(host, decision)
    final = share(host, terminal, folder)
    members(host, room)
    to_mira_final = share(host, guest, folder, reopened=True)
    read(mira, to_mira_final)
    host.context.close()
    with unlocked(path) as ash:
        files.import_file(ash, final)
        assert mixed.status(ash, room) == 'active' and not ash.posts
        before = (path/'profile.crb').read_bytes()
        for record in (final, roster, to_ash):
            assert not files.import_file(ash, record)['changed']
        assert before == (path/'profile.crb').read_bytes()
        assert list(ash.people) == [river]
    print('PASS roster review, both decisions, restart and repeated older files without rollback')

    dismiss(mira)
    first.open_room(mira, room)
    post(mira, groups.TOPIC)
    update = folder / 'posts.txt'
    update.write_text(groups.package(mira, 'Ash'))
    with unlocked(path) as ash:
        group = ash.rooms[room]
        public = decode(group.members[guest][3], 32)
        sender, records = open_update(update, terminal, {guest: public}, ash.secret, room)
        assert sender == guest and len(records) == 1 and records[0]['content'] == groups.TOPIC
        ash.add(group, records[0])
        reply = ash.write(group, room, groups.NOTE, records[0]['id'])
        packet = make_update(reply, terminal, guest, public, ash.signer, ash.secret, room)
    groups.accept(mira, packet.decode('ascii'))
    groups.assert_reply(mira, groups.TOPIC, groups.NOTE)
    groups.isolated(mira)
    assert ids(mira) == [guest, river]
    print('PASS organizer closed, guests exchanged a signed topic and reply without a personal contact')

    members(mira, room)
    first.enter(mira, '#sheet [data-act=group-leave]')
    first.enter(mira, '#sheet [data-act=group-leave-confirm]')
    expect(mira.locator('#sheet')).to_be_hidden()
    reload(mira)
    for record in to_mira, to_mira_final:
        read(mira, record, reject=True)
    assert ids(mira) == [guest, river]
    expect(mira.locator(groups.PENDING)).to_have_count(0)
    expect(mira.locator(first.ROOMS)).to_have_count(2)
    print('PASS departure survived restart and blocked the original invitation and final agreement')


def terminal_host(ash, mira, base, path, folder, attempts):
    with unlocked(path) as host:
        river = host.owner[1]
        for guest, name in ((ash, 'Ash'), (mira, 'Mira')):
            begin(guest, name, base, attempts)
            mixed.cards(guest, host)
        room = live_groups.create(host, list(host.people), groups.TITLE, 'board')
    for action, button in (('introduce', groups.INTRO), ('join', groups.JOIN)):
        for web in ash, mira:
            peer = ids(web)[0]
            with unlocked(path) as host:
                packet = files.pack(host, room, peer)
                assert room not in host.rooms
            read(web, packet)
            if action == 'join':
                review_people(web)
            else:
                expect(web.locator(groups.JOIN)).to_have_count(0)
                expect(web.locator('#sheet')).not_to_contain_text('Mira' if web is ash else 'Ash')
            first.enter(web, button)
            approved = share(web, river, folder)
            with unlocked(path) as host:
                assert files.import_file(host, approved)['changed']
            reload(web)
            # The last guest's roster already contained the other guest's
            # approval. Their local join opens the group, but the organizer
            # still needs that decision to deliver it to the first guest.
            active = action == 'join' and web is mira
            expect(web.locator(first.ROOMS)).to_have_count(3 if active else 2)
    with unlocked(path) as host:
        assert room in host.rooms and not host.posts
        for web in ash, mira:
            peer = ids(web)[0]
            final = files.pack(host, room, peer)
            if web is mira:
                repeat(web, final)
            else:
                read(web, final)
                dismiss(web)
            first.open_room(web, room)
            assert ids(web) == [peer, river]
            expect(web.locator('.topic')).to_have_count(0)
    post(ash, groups.TOPIC)
    groups.accept(mira, groups.package(ash, 'Mira'))
    expect(mira.locator('.topic h3')).to_have_text(groups.TOPIC)
    print('PASS terminal organizer and two browser guests exchanged all decisions offline')


def exercise(flow, name, left, right, unused, base):
    key = secrets.token_bytes(32)
    attempts = []
    with TemporaryDirectory() as temp, patch.object(travel, 'recovery_key', return_value=key):
        folder = Path(temp)
        path = folder / 'private'
        install(path, create(name), key)
        flow(left, right, base, path, folder, attempts)
    assert not attempts, 'Unexpected WebRTC or WebSocket attempt'


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    assert Path(files.__file__).parent == mixed.trial.root/'interop'
    groups.run(lambda *args: exercise(browser_host, 'Ash', *args))
    groups.run(lambda *args: exercise(terminal_host, 'River', *args))
