"""Friends with different helpers use the same browser controls as other chats."""
from contextlib import ExitStack
from importlib import import_module
import os
import re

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
REQUESTS = ui.SHEET % 'helper-team-requests'
ENTRY = '#helper-tab [data-act=helper-open]'
TOPIC = 'Which hall can we book?'
REPLY = 'The library has a room.'


def select(page, name):
    item = page.get_by_role('checkbox', name=name)
    item.press('Space')
    expect(item).to_be_checked()


def ask(left, right_name, contact='Ash'):
    ui.manage(left)
    first.enter(left, ui.SHEET % 'helper-team-partner')
    left.locator(PICK).filter(has_text=right_name).press('Enter')
    expect(left.locator(OK)).to_be_disabled()
    select(left, contact)
    first.enter(left, OK)
    expect(left.locator('#team-phase')).to_contain_text('Waiting for the other helper')

def offer(left, right, left_name, right_name):
    if right_name == 'Jo':
        # A request may arrive while the volunteer is already choosing.
        ui.manage(right)
        choice = right.get_by_role('checkbox', name='Mira')
        choice.uncheck()
        choice.focus()
        expect(right.locator(REQUESTS)).to_be_hidden()
        ask(left, right_name)
        expect(right.locator(REQUESTS)).to_be_visible()
        expect(choice).to_be_focused()
        expect(choice).not_to_be_checked()
    else:
        ui.plus(right)
        right.locator(ENTRY).focus()
        expect(right.locator(ENTRY)).to_contain_text('Help two people connect')
        ask(left, right_name)
        expect(right.locator(ENTRY)).to_contain_text('Review help request')
        expect(right.locator(ENTRY)).to_be_focused()
        first.enter(right, ENTRY)
        expect(right.locator('#sheet-title')).to_have_text('Review help requests')
        expect(right.locator(PICK)).to_have_count(1)
        expect(right.locator('[name=helper-person]')).to_have_count(0)
        expect(right.locator(ui.SHEET % 'helper-carry')).to_have_count(0)
        if right_name == 'Tao':
            first.enter(right, ui.SHEET % 'helper-open')
            expect(right.locator(REQUESTS)).to_be_visible()
    expect(left.locator('#team-phase')).to_contain_text('Waiting for the other helper')
    if right_name in ('Jo', 'Tao'):
        first.enter(right, REQUESTS)
    right.locator(PICK).filter(has_text=left_name).press('Enter')
    expect(right.locator(OK)).to_be_disabled()
    select(right, 'Mira')
    first.enter(right, OK)
    for helper in (left, right):
        expect(helper.locator('#team-phase')).to_contain_text('Waiting for two people')
        fits(helper)


def expiry(host, ash, mira, base, view='setup'):
    observed = [meet.observe(page, base) for page in (host, ash, mira)]
    legs = groups.setup(host, ash, mira, base)
    ui.manage(ash)
    expect(ash.locator('#helper-progress')).to_contain_text('1 of 2')
    expect(ash.locator('#team-sites')).to_have_count(0)
    expect(ash.locator(REQUESTS)).to_be_hidden()
    ask(host, 'Ash', 'Mira')
    expect(ash.locator(REQUESTS)).to_be_visible()
    if view == 'shortcut':
        first.enter(ash, CLOSE)
        ui.plus(ash)
        expect(ash.locator(ENTRY)).to_contain_text('Review help request')
        ash.locator(ENTRY).focus()
    elif view == 'request':
        first.enter(ash, REQUESTS)
        first.enter(ash, PICK)
        expect(ash.locator(OK)).to_have_count(0)
        expect(ash.locator('#sheet')).to_contain_text('Connect to a friend first')
        ash.locator(ui.SHEET % 'helper-team-decline').focus()
    else:
        ash.locator(REQUESTS).focus()
    import_module('helper-wake').back_from_sleep(ash, 61000)
    if view == 'shortcut':
        expect(ash.locator(ENTRY)).to_be_focused()
        expect(ash.locator(ENTRY)).to_contain_text('Help request ended')
        first.enter(ash, ENTRY)
        expect(ash.locator('#sheet')).to_contain_text('No offer was made')
        expect(ash.locator(PICK)).to_have_count(0)
        expect(ash.locator('#helper-setup')).to_have_count(0)
    elif view == 'request':
        expect(ash.locator('#sheet-title')).to_have_text('Offer ended')
        expect(ash.locator(CLOSE)).to_be_focused()
    else:
        expect(ash.locator(REQUESTS)).to_be_hidden()
        expect(ash.locator('#sheet-title')).to_be_focused()
    expect(host.locator('#sheet-title')).to_have_text('Offer ended')
    first.enter(ash, CLOSE)
    first.open_room(ash, legs[0])
    expect(ash.locator('#write')).to_have_value(groups.DRAFT)
    assert not any(observed)
    print('PASS request expired in', view, 'without approval and preserved the draft')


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
                window.singleRequests = 0;
                const send = RTCDataChannel.prototype.send;
                RTCDataChannel.prototype.send = function(data) {
                    if (typeof data === 'string') {
                        try {
                            const kind = JSON.parse(data).type;
                            if (kind === 'TWOSEEK') window.seeks++;
                            if (kind === 'HELPSEEK' || kind === 'HELP1') window.singleRequests++;
                        } catch {}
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

        # Opposite ends of one route see different volunteers. Compare by
        # the pairs, never by treating six digits as a unique identifier.
        neighbours = (('River', 'Pat', 'Sam'), ('Jo', 'Tao', 'Lea'))

        def routes(user, names):
            expect(user.locator('#sheet label .team-route')).to_have_count(len(names))
            expect(user.locator('[name=team-person]:checked')).to_have_count(0)
            expect(user.locator(OK)).to_be_disabled()
            numbers = []
            for name in names:
                box = user.get_by_role('checkbox', name=name)
                hint = user.locator('#sheet label').filter(has=box).locator('.team-route')
                expect(hint).to_be_visible()
                expect(hint).to_have_text(re.compile(r'^Route [0-9]{3} [0-9]{3}$'))
                number = hint.text_content()
                expect(box).to_have_accessible_name(re.compile(re.escape(number)))
                numbers.append(number)
            return numbers

        offer(river, jo, 'River', 'Jo')
        first.enter(ash, '#ribbon [data-act=more-ways]')
        expect(ash.locator(ui.SHEET % 'helper-options')).to_have_text('Review 1 offer of help')
        first.enter(ash, ui.SHEET % 'helper-options')
        expect(ash.locator('[name=team-person]')).to_have_count(1)
        first_route = routes(ash, ('River',))
        first.enter(mira, SEARCH)
        assert routes(mira, ('Jo',)) == first_route
        assert seeks() == [0, 0]
        # Pat already has two independent links, to Ash and Tao. Only
        # Ash receives this unrelated single while both review the route.
        ui.manage(pat)
        first.enter(pat, ui.SHEET % 'helper-carry')
        single = ui.SHEET % 'helper-pick'
        expect(ash.locator('#team-new')).to_contain_text('Another offer arrived')
        expect(ash.locator(single)).to_have_count(0)
        expect(ash.locator('#sheet .team-route')).to_have_text(first_route[0])
        expect(mira.locator('#team-new')).to_be_empty()
        first.enter(ash, CLOSE)
        expect(ash.locator(SEARCH)).to_have_text('Find a connection · 2 offers')
        first.enter(ash, '#ribbon [data-act=more-ways]')
        expect(ash.locator(ui.SHEET % 'helper-options')).to_have_text('Review 2 offers of help')
        first.enter(ash, ui.SHEET % 'helper-options')
        expect(ash.locator(single)).to_contain_text('Pat')
        expect(ash.locator('#sheet .team-route')).to_have_text(first_route[0])
        field = ash.locator('#offer-number')
        digits = first_route[0].removeprefix('Route ')
        other = ash.locator(single+' .offer-no').inner_text().removeprefix('Offer ')
        missing = next(f'000 00{i}' for i in range(3) if f'000 00{i}' not in (digits, other))
        field.fill(missing)
        field.press('Enter')
        expect(ash.locator('#help-choices')).to_contain_text('No offer here')
        expect(ash.locator(single)).to_be_hidden()
        expect(ash.locator(OK)).to_be_hidden()
        field.fill(digits.replace(' ', ''))
        field.press('Enter')
        expect(ash.locator(OK)).to_be_disabled()
        expect(ash.locator('#sheet .team-route')).to_be_visible()
        if digits != other:
            expect(ash.locator(single)).to_be_hidden()
        select(ash, 'River')
        expect(field).to_be_disabled()
        expect(ash.locator('#offer-clear')).to_be_disabled()
        expect(ash.locator(OK)).to_be_enabled()
        expect(ash.get_by_role('checkbox', name='River')).to_be_checked()
        select_river = ash.get_by_role('checkbox', name='River')
        select_river.press('Space')
        expect(field).to_be_enabled()
        first.enter(ash, '#offer-clear')
        field.fill(other)
        expect(ash.locator(single)).to_be_visible()
        if digits != other:
            expect(ash.locator(OK)).to_be_hidden()
        fits(ash)
        first.enter(ash, single)
        expect(ash.locator(ui.SHEET % 'helper-use')).to_have_text('Connect via Pat')
        first.enter(ash, '#offer-refresh')
        expect(ash.locator(single)).to_have_count(1)
        field.fill(digits)
        first.enter(pat, ui.SHEET % 'helper-stop')
        expect(ash.locator(single)).to_be_disabled()
        expect(field).to_have_value(digits)
        expect(ash.locator('#sheet .team-route')).to_be_visible()
        expect(ash.locator('[name=team-person]:checked')).to_have_count(0)
        expect(ash.locator(OK)).to_be_disabled()
        assert seeks() == [0, 0]
        assert not any(u.evaluate('window.singleRequests') for u in users)
        separate()
        first.enter(mira, CLOSE)
        first.enter(ash, CLOSE)
        print('PASS mixed and unequal lists, local lookup, no hidden selections or connection requests')
        offer(pat, tao, 'Pat', 'Tao')
        print('PASS pending requests in both open menus and review of an available team from More ways')
        for user in users:
            expect(user.locator(SEARCH)).to_contain_text('2 offers')
            first.enter(user, SEARCH)
        shared = routes(ash, neighbours[0][:2])
        assert shared[:1] == first_route and routes(mira, neighbours[1][:2]) == shared
        order = ash.locator('#sheet .team-route').all_text_contents()
        assert order == mira.locator('#sheet .team-route').all_text_contents()
        for user in users:
            field = user.locator('#offer-number')
            field.fill(first_route[0].removeprefix('Route '))
            field.press('Enter')
            visible = user.locator('#sheet label .team-route:visible')
            expect(visible).to_have_count(shared.count(first_route[0]))
            expect(user.locator(OK)).to_be_disabled()
            first.enter(user, '#offer-clear')
        assert seeks() == [0, 0]
        offer(sam, lea, 'Sam', 'Lea')
        refreshed = []
        for user, local, name in zip(users, neighbours, ('Sam', 'Jo')):
            expect(user.locator('#team-new')).to_contain_text('Another offer arrived')
            expect(user.locator('[name=team-person]')).to_have_count(2)
            assert routes(user, local[:2]) == shared
            assert user.locator('#sheet .team-route').all_text_contents() == order
            first.enter(user, CLOSE)
            expect(user.locator(SEARCH)).to_contain_text('3 offers')
            first.enter(user, SEARCH)
            expect(user.locator('[name=team-person]')).to_have_count(3)
            refreshed.append(routes(user, local))
            select(user, name)
            expect(user.get_by_role('checkbox', name=name)).to_be_focused()
            fits(user)
        assert refreshed[0] == refreshed[1] and refreshed[0][:2] == shared
        assert ash.locator('#sheet .team-route').all_text_contents() == mira.locator('#sheet .team-route').all_text_contents()
        assert seeks() == [0, 0]
        print('PASS same route numbers beside different names, no automatic selection or requests')
        first.enter(sam, STOP)
        expect(ash.locator('#sheet-title')).to_have_text('Offer ended')
        expect(ash.locator(CLOSE)).to_be_focused()
        expect(mira.get_by_role('checkbox', name='Lea')).to_be_disabled()
        expect(mira.get_by_role('checkbox', name='Jo')).to_be_checked()
        for user, local in zip(users, neighbours):
            first.enter(user, CLOSE)
            first.enter(user, SEARCH)
            expect(user.locator('[name=team-person]')).to_have_count(2)
            assert routes(user, local[:2]) == shared
            user.locator('[name=team-person]').first.press('Space')
            expect(user.locator(OK)).to_be_enabled()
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
    groups.run(expiry)
    groups.run(lambda *args: expiry(*args, view='request'))
    groups.run(lambda *args: expiry(*args, view='shortcut'))
    groups.run(check)
