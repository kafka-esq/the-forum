"""Friends with different helpers use the same browser controls as other chats."""
from contextlib import ExitStack
from importlib import import_module
import os

from playwright.sync_api import expect

from client import fits, post
from direct import loopback_fixture
import groups
from groups import first
import meet

ui = import_module('peer-help')
SEARCH = '#ribbon [data-act=helper-search]'
PICK = ui.SHEET % 'helper-team-pick'
OK = ui.SHEET % 'helper-team-confirm'
STOP = ui.SHEET % 'helper-team-stop'
CLOSE = ui.SHEET % 'close'
TOPIC = 'Which hall can we book?'
REPLY = 'The library has a room.'


def select(page, name):
    item = page.get_by_role('checkbox', name=name)
    item.press('Space')
    expect(item).to_be_checked()


def offer(left, right, left_name, right_name):
    ui.manage(left)
    first.enter(left, ui.SHEET % 'helper-team-partner')
    left.locator(PICK).filter(has_text=right_name).press('Enter')
    expect(left.locator(OK)).to_be_disabled()
    select(left, 'Ash')
    first.enter(left, OK)
    expect(left.locator('#team-phase')).to_contain_text('Waiting for the other helper')
    ui.manage(right)
    first.enter(right, ui.SHEET % 'helper-team-requests')
    right.locator(PICK).filter(has_text=left_name).press('Enter')
    expect(right.locator(OK)).to_be_disabled()
    select(right, 'Mira')
    first.enter(right, OK)
    for helper in (left, right):
        expect(helper.locator('#team-phase')).to_contain_text('Waiting for two people')
        fits(helper)


def board_keys(page):
    return set(page.locator(first.ROOMS+'[aria-current=false]').evaluate_all(
        "els=>els.map(e=>e.dataset.key)"))


def check(river, ash, mira, base):
    errors = []
    users = (ash, mira)
    with ExitStack() as stack:
        observed = [meet.observe(page, base) for page in (river, *users)]

        def extra(name):
            context = stack.enter_context(river.context.browser.new_context())
            if not os.getenv('NATIVE_LAN'):
                context.add_init_script(loopback_fixture)
            page = context.new_page()
            page.on('pageerror', lambda exc: errors.append(type(exc).__name__))
            page.set_default_timeout(12000)
            observed.append(meet.observe(page, base))
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            first.register(page, name)
            return page

        for user in users:
            user.add_init_script("""{
                window.seeks = 0;
                const send = RTCDataChannel.prototype.send;
                RTCDataChannel.prototype.send = function(data) {
                    if (typeof data === 'string') {
                        try { if (JSON.parse(data).type === 'TWOSEEK') window.seeks++; } catch {}
                    }
                    return send.apply(this, arguments);
                };
            }""")
        legs, room = ui.setup(river, ash, mira, base)
        board, = board_keys(ash).intersection(board_keys(mira))
        first.open_room(ash, board)
        post(ash, TOPIC)
        first.open_room(ash, room)
        jo, pat, tao, sam, lea = map(extra, ('Jo', 'Pat', 'Tao', 'Sam', 'Lea'))
        helpers = (river, jo, pat, tao, sam, lea)
        original = [(river, ash, legs[0]), (river, mira, legs[1])]
        for host, guest in ((jo, river), (jo, mira), (pat, ash), (pat, tao),
                            (tao, mira), (sam, ash), (sam, lea), (lea, mira)):
            original.append((host, guest, groups.pair(host, guest, base)))
        for user in users:
            first.open_room(user, room)
        baseline = [meet.saved_events(page, room) for page in helpers]
        before = [meet.saved_events(page, room) for page in users]

        def separate():
            assert [meet.saved_events(page, room) for page in users] == before
            for i, user in enumerate(users):
                expect(user.locator('#messages .bubble')).to_have_text([ui.OFFLINE[i]])
                expect(user.locator('#write')).to_have_value(ui.DRAFTS[i])

        def seeks():
            return [user.evaluate('window.seeks') for user in users]

        offer(river, jo, 'River', 'Jo')
        offer(pat, tao, 'Pat', 'Tao')
        for user in users:
            expect(user.locator(SEARCH)).to_contain_text('2 offers')
            first.enter(user, SEARCH)
        offer(sam, lea, 'Sam', 'Lea')
        for user, name in zip(users, ('Sam', 'Jo')):
            expect(user.locator('#team-new')).to_contain_text('Another offer arrived')
            expect(user.locator('[name=team-person]')).to_have_count(2)
            first.enter(user, CLOSE)
            expect(user.locator(SEARCH)).to_contain_text('3 offers')
            first.enter(user, SEARCH)
            expect(user.locator('[name=team-person]')).to_have_count(3)
            select(user, name)
            fits(user)
        first.enter(sam, STOP)
        expect(ash.locator('#sheet-title')).to_have_text('Offer ended')
        expect(ash.locator(CLOSE)).to_be_focused()
        expect(mira.get_by_role('checkbox', name='Lea')).to_be_disabled()
        expect(mira.get_by_role('checkbox', name='Jo')).to_be_checked()
        for user in users:
            first.enter(user, CLOSE)
            first.enter(user, SEARCH)
            expect(user.locator('[name=team-person]')).to_have_count(2)
            expect(user.locator(OK)).to_be_disabled()
            user.locator('[name=team-person]').first.press('Space')
            first.enter(user, CLOSE)
        assert seeks() == [0, 0]
        separate()
        print('PASS eight profiles, late offers, withdrawal during review, focus, cancellation and no automatic search')

        for user, names in zip(users, (('River', 'Pat'), ('Tao', 'Jo'))):
            first.enter(user, SEARCH)
            for name in names:
                select(user, name)
            expect(user.locator(OK)).to_be_enabled()
        assert seeks() == [0, 0]
        first.enter(ash, OK)
        ash.wait_for_function('window.seeks === 2')
        assert seeks() == [2, 0]
        separate()
        first.enter(mira, OK)
        for user in users:
            expect(user.locator('#matching')).to_be_visible(timeout=12000)
            expect(user.locator('#relay-membership')).to_have_count(0)
            expect(user.locator('#sheet')).to_contain_text('and another helper')
        assert seeks() == [2, 2]
        meet.approve(ash, mira, room, None, separate)
        for i, user in enumerate(users):
            expect(user.locator('#messages .bubble')).to_have_count(2, timeout=12000)
            expect(user.locator('#write')).to_have_value(ui.DRAFTS[i])
        winner = (river, jo) if 'Via River' in ash.locator('#audience').inner_text() else (pat, tao)
        names = ('River', 'Jo') if winner[0] == river else ('Pat', 'Tao')
        for page, name in zip(users, names):
            expect(page.locator('#audience')).to_contain_text('Via '+name)
        for helper in helpers:
            # Closing a native dialog hides its controls but leaves them in the DOM.
            # Check the persistent management action as well as the open panel.
            expect(helper.locator('#ribbon [data-act=helper-open]')).to_have_count(int(helper in winner))
            if helper in winner:
                expect(helper.locator(STOP)).to_be_visible()
                expect(helper.locator('#team-phase')).to_contain_text('Two people found each other')
            else:
                expect(helper.locator(STOP)).to_be_hidden()
        print('PASS two independent searches, one shared comparison, no sync before both approvals')
        ui.exchange(ash, mira, ui.CARRY)
        for user in users:
            expect(user.locator('#messages .bubble')).to_have_count(4)
            first.open_room(user, board)
        expect(mira.locator('.topic h3')).to_have_text(TOPIC, timeout=12000)
        groups.reply(mira, TOPIC, REPLY)
        for user in users:
            groups.assert_reply(user, TOPIC, REPLY)
            first.open_room(user, room)
        assert baseline == [meet.saved_events(page, room) for page in helpers]
        print('PASS offline and live chat, local drafts, offline board and live reply, unchanged helper journals')
        first.enter(winner[1], CLOSE)
        first.enter(winner[1], '#ribbon [data-act=helper-open]')
        first.enter(winner[1], STOP)
        for user in users:
            expect(user.locator(ui.OFF)).to_be_visible(timeout=12000)
            expect(user.locator(SEARCH)).to_be_hidden()
        for helper in helpers:
            if helper.locator('#sheet').is_visible():
                helper.keyboard.press('Escape')
        for i, (host, guest, key) in enumerate(original):
            for page in (host, guest):
                first.open_room(page, key)
            text = f'Still connected {i}'
            post(host, text)
            expect(guest.locator('#messages')).to_contain_text(text, timeout=12000)
        assert not any(observed) and not errors, errors
        print('PASS either volunteer can end the route, all ten direct links remain usable')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable assertions.')
    groups.run(check)
