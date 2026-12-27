"""Rehearse an update and a conversation between two trusted trial checkouts.

Build the web client in each checkout first. Run this file with the previous
and updated project roots as arguments. Requires Python Playwright and Chromium.
Local test sites, fictional users, no access to an everyday browser profile.
"""
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

if not __debug__ or len(sys.argv) != 3:
    raise SystemExit("Run with assertions enabled and paths to two trusted trial checkouts, old then new.")
before, after = (Path(arg).resolve(strict=True) for arg in sys.argv[1:])
if before == after or not all((root / 'dist/web/index.html').is_file() for root in (before, after)):
    raise SystemExit("Provide two different checkouts after running npm run build:web in each.")

sys.path.insert(0, str(after / 'browser-tests'))
import bridge
import guest
import groups
import meet
import relay
from client import assert_offline_app, post
from guest import first, ui, SHEET, USE
from update import App, UPDATE, shells

cold = import_module('cold-start')
upgrade = import_module('web-upgrade')
older, newer = (root / 'dist/web' for root in (before, after))


def install(pw, root):
    previous, old_key = shells(older, 'browser')[0]
    current, new_key = shells(newer, 'browser')[0]
    assert old_key != new_key, "The two web builds have the same cache key."
    text = 'The hall opens at four.'
    draft = 'Can you arrive a few minutes early?'
    with ThreadingHTTPServer(('127.0.0.1', 0), App) as web:
        web.sites = {'trial': (previous, False)}
        base = f'http://127.0.0.1:{web.server_port}/trial/'
        prefix = 'common-room-shell:' + base + ':'
        Thread(target=web.serve_forever, daemon=True).start()
        try:
            with cold.pair(pw, root, False) as pages:
                a, b = pages
                for page in pages:
                    page.goto(base)
                    page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
                first.register(a, first.HOST)
                first.enter(a, '#client [data-act=invite]:visible')
                b.evaluate("code=>{location.hash='join='+code}", cold.invitation(a))
                expect(b.locator('#client h1')).to_contain_text(first.HOST)
                first.register(b, first.GUEST)
                first.complete(a, b, True)
                identities = [cold.public_ids(p) for p in pages]
                room = a.locator(cold.CURRENT).get_attribute('data-key')
                post(a, text)
                expect(b.locator('#messages')).to_contain_text(text)
                cold.enable_drafts(a)
                a.fill('#write', draft)
                # The update fixture returns 503 for a required icon.
                web.sites['trial'] = (current, True)
                assert a.evaluate(UPDATE) == 'redundant'
                a.context.set_offline(True)
                a.reload()
                first.open_room(a, room)
                expect(a.locator('#write')).to_have_value(draft)
                assert prefix + old_key in a.evaluate('caches.keys()')
                assert_offline_app(a)
                print('PASS the previous version and draft remained available after a failed update')
                a.context.set_offline(False)
                web.sites['trial'] = (current, False)
                for page, identity in zip(pages, identities):
                    upgrade.upgrade_and_open_offline(page, base, old_key, new_key)
                    first.open_room(page, room)
                    assert cold.public_ids(page) == identity
                    expect(page.locator('#messages .bubble')).to_have_text([text])
                    expect(page.locator('#write')).to_have_value(draft if page == a else '')
                    upgrade.offline_icons(page, current)
                print('PASS both profiles updated in place with offline assets verified')
        finally:
            web.shutdown()

    with cold.pair(pw, root, True) as pages:
        for page, identity in zip(pages, identities):
            response = page.goto(base)
            assert response.ok and response.from_service_worker
            assert prefix + new_key in page.evaluate('caches.keys()')
            first.open_room(page, room)
            assert cold.public_ids(page) == identity
            expect(page.locator('#messages .bubble')).to_have_text([text])
            expect(page.locator('#write')).to_have_value(draft if page == pages[0] else '')
        print('PASS host closed, both browsers reopened offline, same contacts, one post each, one private draft')


def conversation(pw, root):
    with (patch.dict(os.environ, FORUM_RELAY='1', NATIVE_LAN='1'),
          patch.object(meet, 'WEB', older), meet.service() as old,
          patch.object(meet, 'WEB', newer), meet.service() as new,
          cold.pair(pw, root, False) as pages,
          pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as other):
        ash, mira = pages
        alt = other.new_page()
        sites = (old, new, new)
        observed, errors = [], []
        for page, site, name in zip((ash, mira, alt), sites, ('Ash', 'Mira', 'Ash')):
            observed.append(meet.observe(page, site))
            page.on('pageerror', lambda e: errors.append(type(e).__name__))
            page.goto(site)
            page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
            first.register(page, name)
        cards = [ui.card(p) for p in (ash, mira, alt)]
        room = bridge.add(ash, cards[1])
        assert bridge.add(mira, cards[0]) == room
        post(ash, ui.OFFLINE[0])
        post(mira, ui.OFFLINE[1])
        other_room = bridge.add(mira, cards[2])
        assert other_room != room
        note, draft = 'Private notes for the other Ash.', 'Different friend, different draft'
        post(mira, note)
        mira.fill('#write', draft)

        def separate():
            # The first count covers the whole local journal across contacts.
            assert [meet.saved_events(p, room) for p in pages] == [[1, 0], [2, 0]]
            expect(mira.locator('#messages .bubble')).to_have_text([ui.OFFLINE[1]])

        with guest.volunteer(sites[:2]) as (send, receive):
            tickets = receive('Invite 1', 'Invite 2')
            first.enter(ash, '#ribbon [data-act=more-ways]')
            first.enter(ash, SHEET % 'guest-open')
            ash.fill('#guest-ticket', tickets[0])
            ui.plus(mira)
            first.enter(mira, SHEET % 'receive')
            mira.fill('#input-code', tickets[1])
            first.enter(mira, '#paste button')
            choices = mira.locator('.guest-chat')
            expect(choices).to_have_count(2)
            assert set(mira.locator('.guest-chat .sub').all_text_contents()) == {cards[0][1], cards[2][1]}
            choices.filter(has=mira.locator('.sub', has_text=cards[0][1])).press('Enter')
            expect(mira.locator('#guest-ticket')).to_have_value(tickets[1])
            assert mira.locator(groups.CURRENT).get_attribute('data-key') == room
            replies = []
            for page in pages:
                first.enter(page, SHEET % 'guest-prepare')
                replies.append(page.input_value('#guest-reply'))
            assert not any(observed)
            separate()
            print('PASS same names, distinct codes, correct chat selected and no relay requests')
            for i, page in enumerate(pages):
                first.enter(page, SHEET % 'guest-start')
                send(str(i + 1) + ' ' + replies[i])
            codes = receive('Compare 1', 'Compare 2')
            for page, code in zip(pages, codes):
                expect(page.locator('#guest-code')).to_be_visible(timeout=15000)
                assert page.locator('#guest-code').inner_text().split() == code.split()
                first.enter(page, SHEET % 'guest-approve')
            send('carry')
            number, = receive('Carrying')
            for page in pages:
                expect(page.locator('#guest-number')).to_be_visible(timeout=15000)
                assert ''.join(page.locator('#guest-number').inner_text().split()) == number
                first.enter(page, USE)
            meet.approve(ash, mira, room, None, separate)
            for i, page in enumerate(pages):
                expect(page.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=15000)
            ui.exchange(ash, mira, ui.CARRY)
            send('stop')
            for page in pages:
                expect(page.locator(ui.OFF)).to_be_visible(timeout=15000)
            assert [meet.saved_events(p, room) for p in pages] == [[4, 0], [5, 0]]
            first.open_room(mira, other_room)
            expect(mira.locator('#write')).to_have_value(draft)
            expect(mira.locator('#messages .bubble')).to_have_text([note])
            assert not observed[2] and not errors
            for requests, site in zip(observed[:2], sites[:2]):
                relay.inspect(requests, site, (*tickets, *replies, *ui.PRIVATE, note, draft))
            print('PASS two-way exchange across trial versions, unrelated post and draft stayed separate')


if __name__ == '__main__':
    with TemporaryDirectory() as folder, sync_playwright() as driver:
        install(driver, Path(folder) / 'upgrade')
        conversation(driver, Path(folder) / 'two-sites')
