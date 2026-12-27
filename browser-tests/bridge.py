"""A browser on a static origin can talk to one that cannot use WebRTC.

The two incoming legs have different transports. Only the helper is on
both. Run after npm run build:web. Everything here is on one machine.
"""
from importlib import import_module
import os
from unittest.mock import patch

from playwright.sync_api import expect

from client import fits, post
import groups
from groups import first
import meet
import relay

ui = import_module('peer-help')
SHEET = ui.SHEET


def add(page, card):
    text, check = card
    ui.plus(page)
    first.enter(page, SHEET % 'receive')
    page.fill('#input-code', text)
    first.enter(page, '#paste button')
    expect(page.locator(SHEET % 'add-card')).to_be_visible()
    assert page.locator('#sheet .pair-code').inner_text() == check
    first.enter(page, SHEET % 'add-card')
    expect(page.locator('#sheet-title')).to_have_text('Contact saved')
    first.enter(page, SHEET % 'close')
    expect(page.locator(ui.OFF)).to_be_visible()
    return page.locator(groups.CURRENT).get_attribute('data-key')


def check(host, ash, mira, static):
    with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as site:
        # Ash has only a static installation. Mira cannot open direct links.
        mira.add_init_script("""{
            window.rtcAttempts=0;
            window.RTCPeerConnection=class {
                constructor(){window.rtcAttempts++;throw Error('Unavailable');}
            };
        }""")
        observed = []
        for page, name, base in ((host, 'River', site), (ash, 'Ash', static), (mira, 'Mira', site)):
            observed.append(meet.observe(page, base))
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            first.register(page, name)
        direct = groups.pair(host, ash, static)
        river, remote = ui.card(host), ui.card(mira)
        room = add(host, remote)
        assert add(mira, river) == room
        assert not any(observed)
        host.wait_for_function('Date.now() % 300000 < 294000')
        for page in host, mira:
            first.enter(page, ui.OFF)
            first.enter(page, relay.VIA)
        meet.approve(host, mira, room, None, lambda: None)
        for page in host, mira:
            expect(page.locator('#audience')).to_contain_text('Via this site')
        target = add(mira, ui.card(ash))
        assert add(ash, remote) == target
        assert len({direct, room, target}) == 3
        print('PASS independent origins, one direct leg and one site leg, separate saved cards')

        # The helper can withdraw while one caller waits and the other is
        # still reading. Neither caller may silently start another route.
        for cancel in (True, False):
            ui.manage(host)
            first.enter(host, SHEET % 'helper-carry')
            for page in ash, mira:
                first.enter(page, ui.ROUTE)
                expect(page.locator(SHEET % 'helper-use')).to_be_visible()
            ash.wait_for_function('Date.now() % 300000 < 294000')
            first.enter(ash, SHEET % 'helper-use')
            if cancel:
                first.enter(host, SHEET % 'helper-stop')
                for page in ash, mira:
                    expect(page.locator('#sheet-title')).to_have_text(
                        'Connection ended' if page == ash else 'Offer ended')
                    expect(page.locator(ui.ROUTE)).to_have_count(0)
                    page.keyboard.press('Escape')
                print('PASS withdrawal during setup cancels both displays without switching routes')
        first.enter(mira, SHEET % 'helper-use')
        meet.approve(ash, mira, target, None, lambda: None)
        for page in ash, mira:
            expect(page.locator('#audience')).to_contain_text('Via River')
            fits(page)
        ui.exchange(ash, mira, ui.CARRY)
        def inactive(page):
            return set(page.locator(first.ROOMS+'[aria-current=false]').evaluate_all(
                "els=>els.map(e=>e.dataset.key)"))

        shared, = inactive(ash).intersection(inactive(mira))
        for page in ash, mira:
            first.open_room(page, shared)
        post(mira, 'Autumn meeting')
        expect(ash.locator('.topic h3')).to_have_text('Autumn meeting', timeout=12000)
        groups.reply(ash, 'Autumn meeting', 'The library is free.')
        groups.assert_reply(mira, 'Autumn meeting', 'The library is free.')
        assert meet.saved_events(host, room) == [0, 0]
        print('PASS cross-origin private chat and threaded board via the volunteer')
        first.enter(ash, '#title [data-act=info]')
        first.enter(ash, SHEET % 'disconnect')
        for page in ash, mira:
            expect(page.locator(ui.OFF)).to_be_visible()
        expect(host.locator(SHEET % 'helper-stop')).to_have_count(0)
        for page, key, status in ((ash, direct, 'Connected'), (mira, room, 'Via this site')):
            first.open_room(page, key)
            expect(page.locator('#audience')).to_contain_text(status)
        assert not observed[1] and mira.evaluate('window.rtcAttempts') == 0
        for requests in observed[0], observed[2]:
            assert requests and all(r.url == site + 'relay' and r.method == 'POST' for r in requests)
        print('PASS user disconnect ends only the temporary route, no new network destinations')


if __name__ == '__main__':
    groups.run(check)
