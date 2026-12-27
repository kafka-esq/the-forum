"""Resume a three-person board with the site stopped and only one browser running."""
from contextlib import contextmanager
from importlib import import_module
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from client import click, fits, post
import groups
from groups import first
from meet import cold, observe
from membership import (SEND, add_second_browser, dismiss, members, pending,
                        read, repeat, review_people)
import relay

site = import_module('relay-host')


@contextmanager
def visit(engine, root, name, base, saved=None):
    errors, sockets = [], []
    with engine.launch_persistent_context(
            user_data_dir=str(root / name), reduced_motion='reduce',
            viewport={'width': 375 if name == 'Mira' else 1100, 'height': 800}) as ctx:
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.set_default_timeout(16000)
        page.on('pageerror', lambda err: errors.append(type(err).__name__))
        page.on('websocket', lambda ws: sockets.append(True))
        requests = observe(page, base)
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        if saved is None:
            first.register(page, name)
        else:
            expect(page.locator('#layout')).to_be_attached()
            assert cold.public_ids(page) == saved, 'Profile or personal contacts changed'
        yield page
        fits(page)
    assert page.is_closed() and not errors and not sockets and not requests


def send(page, peer, *, reopen=False):
    if reopen:
        page.locator('#group-files summary').first.click()
    first.enter(page, SEND + f'[data-key="{peer}"]')
    envelope = page.locator('#outgoing').input_value().encode('ascii')
    assert envelope.startswith(b'CRJ2.')
    dismiss(page)
    return envelope


def test(engine, root):
    # Install three independent browser profiles, compare personal cards,
    # and save one unapproved offer. No live channel between the guests.
    with site.host() as (base, server):
        with (visit(engine, root, 'River', base) as host,
              visit(engine, root, 'Ash', base) as ash,
              visit(engine, root, 'Mira', base) as mira):
            cards = relay.card(host), relay.card(ash)
            for page, (data, code) in zip((host, ash), reversed(cards)):
                click(page, 'paste-invite')
                page.fill('#input-code', data)
                first.enter(page, '#paste button')
                expect(page.locator('#sheet .pair-code')).to_have_text(code)
                first.enter(page, '#sheet [data-act=add-card]')
                expect(page.locator('#sheet-title')).to_contain_text('Connected with')
                dismiss(page)
            add_second_browser(host, mira)
            post(host, groups.OTHER)
            room = groups.create(host)
            people = {name: cold.public_ids(page) for name, page in
                      [('River', host), ('Ash', ash), ('Mira', mira)]}
            river, a, m = (people[name][0] for name in ('River', 'Ash', 'Mira'))
            assert people['Ash'] == [a, river] and people['Mira'] == [m, river]
            pending(host)
            offer_a = send(host, a)
            pending(host)
            offer_m = send(host, m)
            read(ash, offer_a, paste=True)
            expect(ash.locator(groups.INTRO)).to_be_visible()
    assert server.poll() is not None
    print('PASS saved an unapproved offer and closed all three browsers and the site')

    def resume(name):
        return visit(engine, root, name, base, people[name])

    with resume('Ash') as guest:
        pending(guest)
        expect(guest.locator(groups.JOIN)).to_have_count(0)
        expect(guest.locator('#group-panel')).not_to_contain_text('Mira')
        first.enter(guest, groups.INTRO)
        intro_a = send(guest, river)
    with resume('Mira') as guest:
        read(guest, offer_m, paste=True)
        first.enter(guest, groups.INTRO)
        intro_m = send(guest, river)
    with resume('River') as host:
        read(host, intro_a, paste=True)
        read(host, intro_m, paste=True)
        roster = send(host, a)
    with resume('Ash') as guest:
        read(guest, roster, paste=True)
        review_people(guest)
    with resume('Ash') as guest:
        pending(guest)
        review_people(guest)
        first.enter(guest, groups.JOIN)
        decision = send(guest, river)
    print('PASS an offline restart preserved each distinct consent decision without signing')
    with resume('River') as host:
        read(host, decision, paste=True)
        expect(host.locator(SEND)).to_have_count(1)
        roster = send(host, m)
    with resume('Mira') as guest:
        read(guest, roster, paste=True)
        review_people(guest)
        first.enter(guest, groups.JOIN)
        expect(guest.locator('#group-files')).to_have_attribute('open', '')
    # Interrupt before sharing the last signature. Recover from Members.
    with resume('Mira') as guest:
        members(guest, room)
        last = send(guest, river, reopen=True)
    with resume('River') as host:
        read(host, last, paste=True)
        expect(host.locator('#group-resend')).to_be_visible()
        final = send(host, a)
    with resume('Ash') as guest:
        read(guest, final, paste=True)
        dismiss(guest)
        first.open_room(guest, room)
        groups.isolated(guest)
        post(guest, groups.TOPIC)
        topic = groups.package(guest, 'Mira')
    with resume('Mira') as guest:
        first.open_room(guest, room)
        groups.accept(guest, topic)
        groups.reply(guest, groups.TOPIC, groups.NOTE)
        answer = groups.package(guest, 'Ash')
    with resume('Ash') as guest:
        groups.accept(guest, answer)
        groups.assert_reply(guest, groups.TOPIC, groups.NOTE)
    with resume('Ash') as guest:
        first.open_room(guest, room)
        groups.assert_reply(guest, groups.TOPIC, groups.NOTE)
        groups.isolated(guest)
        repeat(guest, offer_a)
    print('PASS recovered the last signature, finished offline and reopened a reply without the organizer')


if __name__ == '__main__':
    name = sys.argv[1] if len(sys.argv) == 2 else 'chromium'
    if not __debug__ or name not in ('chromium', 'firefox', 'webkit') or len(sys.argv) > 2:
        raise SystemExit('Use python3 -B browser-tests/consent-restart.py [chromium|firefox|webkit]')
    with TemporaryDirectory() as directory, sync_playwright() as pw:
        test(getattr(pw, name), Path(directory))
