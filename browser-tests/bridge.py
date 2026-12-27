"""A browser on a static origin can talk to one that cannot use WebRTC.

The two incoming legs have different transports. Only the helper is on
both. Run after npm run build:web. Everything here is on one machine.
Pass --mixed for four profiles and a first mutual match across Chromium
and Firefox. Pass --mixed webkit for a phone-width WebKit endpoint.
Install the two Playwright browser engines required for each trial.
"""
from argparse import ArgumentParser
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, fits, post
from direct import launch_options, loopback_fixture
import groups
from groups import first
import meet
import relay

ui = import_module('peer-help')
SHEET = ui.SHEET


def add(page, card, *, keep_open=False):
    text, check = card
    ui.plus(page)
    first.enter(page, SHEET % 'receive')
    page.fill('#input-code', text)
    first.enter(page, '#paste button')
    expect(page.locator(SHEET % 'add-card')).to_be_visible()
    assert page.locator('#sheet .pair-code').inner_text() == check
    first.enter(page, SHEET % 'add-card')
    expect(page.locator('#sheet-title')).to_have_text('Contact saved')
    if keep_open:
        expect(page.locator(SHEET % 'first-live')).to_have_text('Connect via this site')
    else:
        first.enter(page, SHEET % 'close')
        expect(page.locator(ui.OFF)).to_be_visible()
    return page.locator(groups.CURRENT).get_attribute('data-key')


def check(host, ash, mira, static, kiran=None):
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
        if kiran:
            extra = meet.observe(kiran, static)
            kiran.goto(static)
            kiran.wait_for_function('navigator.serviceWorker.controller !== null')
            first.register(kiran, 'Kiran')
            third = groups.pair(host, kiran, static)
        river, remote = ui.card(host), ui.card(mira)
        room = add(host, remote, keep_open=kiran is None)
        assert add(mira, river, keep_open=kiran is None) == room
        assert not any(observed)
        host.wait_for_function('Date.now() % 300000 < 294000')
        if kiran:
            for page in host, mira:
                first.enter(page, ui.OFF)
                first.enter(page, relay.VIA)
        else:
            # River's existing direct link to Ash stays open while River
            # and Mira choose the site separately on their saved cards.
            with host.expect_request(site + 'relay'):
                first.enter(host, SHEET % 'first-live')
            expect(host.locator('#relay-wait')).to_be_visible()
            expect(mira.locator('#sheet-title')).to_have_text('Contact saved')
            assert not observed[1] and not observed[2]
            first.enter(mira, SHEET % 'first-live')
        meet.approve(host, mira, room, None, lambda: None)
        for page in host, mira:
            expect(page.locator('#audience')).to_contain_text('Via this site')
        local = ui.card(ash)
        target = add(mira, local)
        if kiran:
            add(kiran, local)
        assert add(ash, remote) == target
        assert len({direct, room, target}) == 3
        if not kiran:
            for page in ash, mira:
                expect(page.locator(ui.ROUTE)).to_have_count(0)
            print('PASS both people chose the site from their cards without volunteering River')
        print('PASS independent origins, direct and site links, separate saved cards')

        # The helper can withdraw while one caller waits and the other is
        # still reading. Neither caller may silently start another route.
        for cancel in (True, False):
            ui.manage(host)
            if kiran:
                for name in ('Ash', 'Mira', 'Kiran'):
                    host.get_by_role('checkbox', name=name, exact=True).check()
                first.enter(host, SHEET % 'helper-window')
                first.enter(host, SHEET % 'helper-allow')
                expect(kiran.locator(ui.ROUTE)).to_be_visible()
            else:
                first.enter(host, SHEET % 'helper-carry')
            for page in ash, mira:
                first.enter(page, ui.ROUTE)
                expect(page.locator(SHEET % 'helper-use')).to_be_visible()
            ash.wait_for_function('Date.now() % 300000 < 294000')
            if kiran and not cancel:
                # The first request is not reciprocal. Only Ash and Mira
                # will ask for each other, across the two different legs.
                first.enter(kiran, ui.ROUTE)
                first.enter(kiran, SHEET % 'helper-use')
                expect(kiran.locator(SHEET % 'cancel-pair')).to_be_visible()
            first.enter(ash, SHEET % 'helper-use')
            if cancel:
                first.enter(host, SHEET % 'helper-stop')
                for page in ash, mira:
                    expect(page.locator('#sheet-title')).to_have_text(
                        'Connection ended' if page == ash else 'Offer ended')
                    expect(page.locator(ui.ROUTE)).to_have_count(0)
                    page.keyboard.press('Escape')
                if kiran:
                    expect(kiran.locator(ui.ROUTE)).to_have_count(0)
                print('PASS withdrawal during setup cancels both displays without switching routes')
        first.enter(mira, SHEET % 'helper-use')
        meet.approve(ash, mira, target, None, lambda: None)
        for page in ash, mira:
            expect(page.locator('#audience')).to_contain_text('Via River')
            fits(page)
        if kiran:
            waiting = host.locator('#help-waiting')
            for name in ('Ash', 'Mira'):
                expect(waiting).to_contain_text(name)
            expect(waiting).not_to_contain_text('Kiran')
            expect(kiran.locator('#sheet-title')).to_have_text('Connection ended')
            expect(kiran.locator('#matching')).to_have_count(0)
            expect(kiran.locator('#sheet')).not_to_contain_text('Mira')
            kiran.keyboard.press('Escape')
            print('PASS first mutual pair via Chromium WebRTC and',
                  mira.context.browser.browser_type.name, 'site relay')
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
        assert meet.saved_events(host, shared) == [0, 0]
        print('PASS cross-origin private chat and threaded board via the volunteer')
        first.enter(ash, '#title [data-act=info]')
        first.enter(ash, SHEET % 'disconnect')
        for page in ash, mira:
            expect(page.locator(ui.OFF)).to_be_visible()
        expect(host.locator(SHEET % 'helper-stop')).to_have_count(0)
        for page, key, status in ((ash, direct, 'Connected'), (mira, room, 'Via this site')):
            first.open_room(page, key)
            expect(page.locator('#audience')).to_contain_text(status)
        if kiran:
            assert meet.saved_events(kiran, shared) == [0, 0] and not extra
            first.open_room(kiran, third)
            expect(kiran.locator('#audience')).to_contain_text('Connected')
        assert not observed[1] and mira.evaluate('window.rtcAttempts') == 0
        for requests in observed[0], observed[2]:
            assert requests and all(r.url == site + 'relay' and r.method == 'POST' for r in requests)
        print('PASS user disconnect ends only the temporary route, no new network destinations')


def mixed(engine):
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as web, \
            sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        try:
            options = {'firefox_user_prefs': {'media.peerconnection.enabled': False}} if engine == 'firefox' else {}
            remote_width = 375 if engine == 'webkit' else 900
            with pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options) as chrome, \
                    getattr(pw, engine).launch(**options) as remote:
                pages, errors = [], []
                for browser, width in ((chrome, 1180), (chrome, 320), (remote, remote_width), (chrome, 320)):
                    context = browser.new_context(viewport={'width': width, 'height': 820},
                                                  reduced_motion='reduce', has_touch=width < 480,
                                                  **({'is_mobile': True} if width < 480 else {}))
                    if browser is chrome:
                        context.add_init_script(loopback_fixture)
                    page = context.new_page()
                    page.set_default_timeout(14000)
                    page.on('pageerror', lambda exc: errors.append(type(exc).__name__))
                    pages.append(page)
                check(*pages[:3], f'http://127.0.0.1:{web.server_port}/', kiran=pages[3])
                assert not errors, errors
        finally:
            web.shutdown()


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable Python assertions for this test.')
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--mixed', nargs='?', const='firefox', choices=('firefox', 'webkit'),
                        help='Try a three-contact offer with a second browser engine.')
    engine = parser.parse_args().mixed
    if engine:
        mixed(engine)
    else:
        groups.run(check)
