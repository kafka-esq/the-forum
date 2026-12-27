"""One volunteer uses a separate Forum profile on each of two private sites.

Run npm run build:web, then python3 -Bu browser-tests/team-sites.py.
The volunteer opens both origins in one Chromium context. Only those two
tabs can use WebRTC. Each caller uses only their own site's relay.
The servers and all four profiles are on one machine. With NATIVE_LAN=1
the two tabs use Chromium's own WebRTC candidates without the test fixture.
"""
from importlib import import_module
import os
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import bridge
from client import fits, post
from direct import launch_options, loopback_fixture
import groups
from groups import first
import meet
import relay

team = import_module('helper-search')
ui = import_module('peer-help')
PARTNER = ui.SHEET % 'helper-team-partner'


def site_link(helper, caller, site, seen):
    cards = ui.card(helper), ui.card(caller)
    room = bridge.add(helper, cards[1], keep_open=True)
    assert bridge.add(caller, cards[0], keep_open=True) == room
    assert not seen[helper] and not seen[caller]
    helper.wait_for_function('Date.now() % 300000 < 294000')
    with helper.expect_request(site + 'relay'):
        first.enter(helper, ui.SHEET % 'first-live')
    assert not seen[caller]
    first.enter(caller, ui.SHEET % 'first-live')
    meet.approve(helper, caller, room, None, lambda: None)
    for page in helper, caller:
        expect(page.locator('#audience')).to_contain_text('Via this site')
    return room


def offer(left, right, ash, mira):
    ui.manage(left)
    first.enter(left, PARTNER)
    # Ash is an approved personal contact but the middle leg must be direct.
    expect(left.locator(team.PICK)).to_have_count(1)
    expect(left.locator(team.PICK)).to_contain_text('Jo')
    first.enter(left, team.PICK)
    team.select(left, 'Ash')
    first.enter(left, team.OK)
    ui.plus(right)
    expect(right.locator(team.ENTRY)).to_contain_text('Review help request')
    for page in ash, mira:
        expect(page.locator(team.SEARCH)).to_have_count(0)
    first.enter(right, team.ENTRY)
    first.enter(right, team.PICK)
    team.select(right, 'Mira')
    first.enter(right, team.OK)
    for helper in left, right:
        expect(helper.locator('#team-phase')).to_contain_text('Waiting for two people')
        fits(helper)
    for page, name in ((ash, 'River'), (mira, 'Jo')):
        first.enter(page, team.SEARCH)
        expect(page.locator(team.OK)).to_be_disabled()
        team.select(page, name)
        fits(page)
    route = ash.locator('#sheet .team-route').inner_text()
    assert route and route == mira.locator('#sheet .team-route').inner_text()


def scenario(helpers, a, b, sites, withdraw):
    left, right = helpers.new_page(), helpers.new_page()
    ash, mira = a.new_page(), b.new_page()
    users = ash, mira
    errors, seen = [], {}
    profiles = ((left, 'River', sites[0]), (right, 'Jo', sites[1]),
                (ash, 'Ash', sites[0]), (mira, 'Mira', sites[1]))
    for page, name, site in profiles:
        page.on('pageerror', lambda exc: errors.append(type(exc).__name__))
        page.set_default_timeout(14000)
        seen[page] = meet.observe(page, site)
        if page in users:
            page.add_init_script("""{
                window.rtcAttempts = 0;
                window.RTCPeerConnection = window.webkitRTCPeerConnection = class {
                    constructor() { window.rtcAttempts++; throw Error('Unavailable'); }
                };
            }""")
        page.goto(site)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
    # Opening the guide on a fresh profile should leave the network idle.
    ui.manage(left)
    expect(left.locator('#helper-progress')).to_contain_text('0 of 2')
    first.enter(left, '#team-sites summary')
    expect(left.locator('#team-sites ol')).to_contain_text('Work with another helper')
    fits(left)
    assert not any(seen.values())
    first.enter(left, team.CLOSE)
    print('PASS keyboard guide opened before the first connection without any relay request')
    middle = groups.pair(left, right, sites[1])
    local = site_link(left, ash, sites[0], seen)
    remote = site_link(right, mira, sites[1], seen)
    cards = ui.card(ash), ui.card(mira)
    room = bridge.add(ash, cards[1])
    assert room == bridge.add(mira, cards[0])
    assert len({middle, local, remote, room}) == 4
    for i, user in enumerate(users):
        post(user, ui.OFFLINE[i])
        user.fill('#write', ui.DRAFTS[i])

    def separate():
        for i, user in enumerate(users):
            assert meet.saved_events(user, room) == [1, 0]
            expect(user.locator('#messages .bubble')).to_have_text([ui.OFFLINE[i]])
            expect(user.locator('#write')).to_have_value(ui.DRAFTS[i])

    offer(left, right, ash, mira)
    first.enter(ash, team.OK)
    expect(ash.locator(meet.CANCEL)).to_be_visible()
    separate()
    if withdraw:
        first.enter(left, team.STOP)
        for page, title in ((ash, 'Connection ended'), (mira, 'Offer ended')):
            expect(page.locator('#sheet-title')).to_have_text(title, timeout=12000)
            page.keyboard.press('Escape')
        separate()
        print('PASS withdrawal while one person waits, no saved posts exchanged')
    else:
        first.enter(mira, team.OK)
        meet.approve(ash, mira, room, None, separate)
        for i, user in enumerate(users):
            expect(user.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=12000)
            expect(user.locator('#write')).to_have_value(ui.DRAFTS[i])
        ui.exchange(ash, mira, ui.CARRY)
        # A carried conversation cannot become a leg for a further offer.
        for user in users:
            ui.manage(user)
            expect(user.locator('#helper-progress')).to_contain_text('1 of 2')
            expect(user.locator('#helper-setup [data-key="' + room + '"]')).to_contain_text(
                'This connection can’t carry an offer')
            expect(user.locator(PARTNER)).to_be_hidden()
            first.enter(user, team.CLOSE)
            first.open_room(user, room)
        print('PASS independent site relays, both approvals before sync, live replies and no chaining')
        first.enter(right, team.STOP)

    for page in users:
        expect(page.locator(ui.OFF)).to_be_visible(timeout=12000)
        expect(page.locator(team.SEARCH)).to_be_hidden()
        assert page.evaluate('window.rtcAttempts') == 0
    for helper in left, right:
        expect(helper.locator('#ribbon [data-act=helper-open]')).to_have_count(0)
        assert meet.saved_events(helper, room) == [0, 0]
        if helper.locator('#sheet').is_visible():
            helper.keyboard.press('Escape')
    for i, (sender, recipient, key) in enumerate(((ash, left, local), (left, right, middle),
                                                  (right, mira, remote))):
        for page in sender, recipient:
            first.open_room(page, key)
        text = f'Original conversation {i} still open'
        post(sender, text)
        expect(recipient.locator('#messages')).to_contain_text(text, timeout=12000)
    for page, _, site in profiles:
        relay.inspect(seen[page], site, (*ui.PRIVATE, room))
    assert not errors, errors
    print('PASS both tabs and both callers used only their own relay, all three original links still work')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable assertions.')
    native = os.environ.get('NATIVE_LAN') == '1'
    with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as site_a, meet.service() as site_b, \
            sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                                       args=[] if native else launch_options) as browser:
        assert site_a != site_b
        for cancel in True, False:
            with browser.new_context() as tabs, \
                    browser.new_context(viewport={'width': 320, 'height': 820}, is_mobile=True) as first_user, \
                    browser.new_context(viewport={'width': 390, 'height': 820}, is_mobile=True) as second_user:
                if not native:
                    tabs.add_init_script(loopback_fixture)
                scenario(tabs, first_user, second_user, (site_a, site_b), cancel)
        print('PASS both scenarios with', 'standard Chromium WebRTC' if native else 'loopback candidates')
