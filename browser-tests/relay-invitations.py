"""Start a board over two private site connections without WebRTC or membership files.

Run after build:web, optionally passing the extracted website's web/ directory.
Three disposable browser profiles, one local relay and no preapproved contacts.
"""
from contextlib import ExitStack
from importlib import import_module
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from client import fits, post
import groups
import meet
from meet import cold, first
from membership import add_second_browser, dismiss, pending
import relay
import together

site = import_module('relay-host')
OPTION = '#relay-membership'
CHECK = 'Is the printer ready?'
CONFIRMED = 'We can pick it up.'
HOST_POST = 'Only on the organizer’s copy'
MIRA_POST = 'First guest copy to merge.'
AFTER = 'Still here after the break.'


def connect(a, b, room, *, invitations=(True, True), group=False, previous=None):
    before = [(meet.saved_events(p, room), p.locator(groups.PENDING).count()) for p in (a, b)]

    def separate():
        assert [(meet.saved_events(p, room), p.locator(groups.PENDING).count())
                for p in (a, b)] == before

    a.wait_for_function('Date.now() % 300000 < 292000')
    for page, name in ((a, 'Mira'), (b, 'Ash')):
        first.open_room(page, room)
        if group:
            first.enter(page, '#ribbon [data-act=group-connect]')
            first.enter(page, f'#sheet [data-act=group-together]:has-text("{name}")')
        else:
            first.enter(page, together.START)
        expect(page.locator(OPTION)).to_have_count(0)
        first.enter(page, relay.VIA)
    for page, opt_in in zip((a, b), invitations):
        expect(page.locator('#matching')).to_be_visible(timeout=16000)
        option = page.locator(OPTION)
        if group:
            assert not option.count()
        else:
            # Avoid emitting a comparison code via a full-page assertion snapshot.
            assert option.is_visible() and not option.is_checked(), 'Invitation sharing must be opt-in'
            if opt_in:
                option.focus()
                page.keyboard.press('Space')
                assert option.is_checked()
        fits(page)
    code = meet.approve(a, b, room, previous, separate)
    for page in a, b:
        expect(page.locator('#audience')).to_contain_text('Via this site')
    return code


def disconnect(host, guest, room):
    for page in host, guest:
        dismiss(page)
        first.open_room(page, room)
        if 'Via this site' in page.locator('#audience').inner_text():
            first.enter(page, '#title [data-act=info]')
            first.enter(page, '#sheet [data-act=disconnect]')
        expect(page.locator(together.START)).to_be_visible()


def exchange(host, ash, mira, requests, base):
    add_second_browser(host, ash)
    left = ash.locator(groups.CURRENT).get_attribute('data-key')
    add_second_browser(host, mira)
    right = mira.locator(groups.CURRENT).get_attribute('data-key')
    assert left and right and left != right
    assert not any(requests.values())
    identities = {p: cold.public_ids(p) for p in (host, ash, mira)}
    assert [len(ids) for ids in identities.values()] == [3, 2, 2]

    # One person cannot opt in for the other. Exchange a second pair of
    # private messages after the group offer to exercise the live link.
    code = connect(host, ash, left, invitations=(True, False))
    post(host, groups.PRIVATE)
    expect(ash.locator('.bubble')).to_have_text(groups.PRIVATE, timeout=12000)
    connect(host, mira, right)
    post(mira, groups.OTHER)
    expect(host.locator('.bubble')).to_have_text(groups.OTHER, timeout=12000)
    room = groups.create(host)
    active = first.ROOMS + f'[data-key="{room}"]'
    expect(mira.locator(groups.PENDING)).to_have_count(1, timeout=12000)
    # River can reach the file fallback for Ash by keyboard, without
    # preparing or transferring a membership file during this whole trial.
    pending(host)
    routes = host.locator('#group-panel [data-act=group-contact]')
    expect(routes.filter(has_text='Ash')).to_contain_text('Chat and board only')
    expect(routes.filter(has_text='Mira')).to_contain_text('Invitations enabled')
    fallback = host.get_by_role('button', name='Invitation for Ash', exact=True)
    expect(fallback).to_be_enabled()
    for _ in range(15):
        host.keyboard.press('Tab')
        if fallback.evaluate('button => document.activeElement === button'):
            break
    expect(fallback).to_be_focused()
    expect(fallback).to_be_in_viewport()
    expect(host.locator('#outgoing')).to_have_count(0)
    dismiss(host)
    print('PASS keyboard reached the correct file fallback without opening it')
    first.open_room(host, left)
    post(host, CHECK)
    expect(ash.locator('.bubble').last).to_have_text(CHECK, timeout=12000)
    expect(ash.locator(groups.PENDING)).to_have_count(0)
    disconnect(host, ash, left)
    code = connect(host, ash, left, invitations=(False, True), previous=code)
    post(ash, CONFIRMED)
    expect(host.locator('.bubble').last).to_have_text(CONFIRMED, timeout=12000)
    expect(ash.locator(groups.PENDING)).to_have_count(0)
    expect(ash.locator(active)).to_have_count(0)
    disconnect(host, ash, left)
    code = connect(host, ash, left, previous=code)
    print('PASS either person could decline invitation sharing and keep their private chat working')

    for guest, stranger in ((ash, 'Mira'), (mira, 'Ash')):
        expect(guest.locator(groups.PENDING)).to_have_count(1, timeout=12000)
        pending(guest)
        expect(guest.locator('#sheet-title')).to_contain_text(groups.TITLE)
        expect(guest.locator('#group-panel')).not_to_contain_text(stranger)
        expect(guest.locator(groups.INTRO)).to_be_visible()
        expect(guest.locator(groups.JOIN)).to_have_count(0)
    first.enter(ash, groups.INTRO)
    expect(ash.locator(groups.INTRO)).to_have_count(0)
    expect(ash.locator('#group-panel')).not_to_contain_text('Mira')
    expect(mira.locator('#group-panel')).not_to_contain_text('Ash')
    first.enter(mira, groups.INTRO)
    for guest in ash, mira:
        expect(guest.locator(groups.JOIN)).to_be_visible(timeout=12000)
        for name in 'River', 'Ash', 'Mira':
            expect(guest.locator('.group-roster')).to_contain_text(name)
        assert first.counts(guest) == [1, 1]
        fits(guest)

    first.enter(ash, groups.JOIN)
    pending(host)
    expect(host.locator('#group-panel')).to_contain_text('2 of 3 have joined', timeout=12000)
    for page in host, ash, mira:
        expect(page.locator(active)).to_have_count(0)
    disconnect(host, ash, left)
    first.enter(mira, groups.JOIN)
    for page in host, mira:
        expect(page.locator(active)).to_have_count(1, timeout=12000)
        dismiss(page)
        first.open_room(page, room)
    expect(ash.locator(active)).to_have_count(0)
    expect(ash.locator(groups.PENDING)).to_have_count(1)
    print('PASS both introductions and both joins required, one disconnected guest remained pending')

    # The active organizer can finish membership after a fresh approval.
    # No group posts may travel over this or the uninterrupted private link.
    post(host, HOST_POST)
    post(mira, MIRA_POST)
    connect(host, ash, left, previous=code)
    expect(ash.locator(active)).to_have_count(1, timeout=12000)
    first.open_room(ash, room)
    expect(ash.locator('.topic')).to_have_count(0)
    post(ash, groups.TOPIC)
    for guest, chat in ((ash, left), (mira, right)):
        first.open_room(host, chat)
        first.open_room(guest, chat)
        post(guest, AFTER)
        expect(host.locator('.bubble').last).to_have_text(AFTER, timeout=12000)
        post(host, relay.OK)
        expect(guest.locator('.bubble').last).to_have_text(relay.OK, timeout=12000)
    for page, own in ((host, HOST_POST), (ash, groups.TOPIC), (mira, MIRA_POST)):
        first.open_room(page, room)
        expect(page.locator('.topic h3')).to_have_text([own])
        expect(page.locator(groups.PENDING)).to_have_count(0)
        assert meet.saved_events(page, room)[1] == 1
        assert cold.public_ids(page) == identities[page]
        groups.isolated(page)
    print('PASS final agreement caught up without any file transfer or private-link group post')

    private = [left, right, room, *identities[host], groups.TITLE, groups.PRIVATE, groups.OTHER,
               CHECK, CONFIRMED, AFTER, HOST_POST, MIRA_POST, groups.TOPIC, groups.NOTE, 'CRJ2.']
    relay.inspect(requests[host], base, private)
    host.context.close()
    assert host.is_closed()
    connect(ash, mira, room, group=True)
    for guest in ash, mira:
        expect(guest.locator('.topic h3')).to_have_count(2, timeout=12000)
        assert set(guest.locator('.topic h3').all_inner_texts()) == {groups.TOPIC, MIRA_POST}
    groups.reply(mira, groups.TOPIC, groups.NOTE)
    for guest, chat, expected in ((ash, left, [groups.PRIVATE, CHECK, CONFIRMED]),
                                  (mira, right, [groups.OTHER])):
        groups.assert_reply(guest, groups.TOPIC, groups.NOTE)
        groups.isolated(guest)
        expect(guest.locator('#messages')).not_to_contain_text(HOST_POST)
        assert meet.saved_events(guest, room) == [len(expected)+2, 3]
        assert cold.public_ids(guest) == identities[guest]
        first.open_room(guest, chat)
        expect(guest.locator('.bubble')).to_have_text([*expected, AFTER, relay.OK])
        relay.inspect(requests[guest], base, private)
    print('PASS guests synced the board after the organizer quit, without adding contacts or sharing pair history')


def trial(engine, root, base):
    problems, requests = [], {}
    with ExitStack() as stack:
        for name, width in (('River', 1100), ('Ash', 320), ('Mira', 930)):
            ctx = engine.launch_persistent_context(
                executable_path=os.getenv('CHROMIUM'), user_data_dir=str(root/name),
                viewport={'width': width, 'height': 820}, reduced_motion='reduce')
            stack.callback(ctx.close)
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.set_default_timeout(16000)
            page.on('pageerror', lambda e: problems.append(type(e).__name__))
            page.on('filechooser', lambda _: problems.append('file chooser'))
            page.on('download', lambda _: problems.append('download'))
            page.expose_function('unexpectedRTC', lambda: problems.append('WebRTC'))
            page.add_init_script("""window.RTCPeerConnection = window.webkitRTCPeerConnection = class {
                constructor() { unexpectedRTC(); throw Error('No WebRTC in this test'); }
            }""")
            requests[page] = meet.observe(page, base)
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            first.register(page, name)
        host, ash, mira = requests
        exchange(host, ash, mira, requests, base)
    assert not problems, problems


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/relay-invitations.py [website/web]')
    if sys.argv[1:]:
        meet.WEB = Path(sys.argv[1]).resolve(strict=True)
        if (meet.WEB.parent/'src/meet-server.mjs').is_file():
            meet.ROOT = meet.WEB.parent
    with TemporaryDirectory() as folder, site.host() as (base, _), sync_playwright() as pw:
        trial(pw.chromium, Path(folder), base)
