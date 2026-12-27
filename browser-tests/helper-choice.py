"""Two friends offer to help. One withdraws while people are deciding.

Run python3 -Bu browser-tests/helper-choice.py after npm run build:web.
Pass --unequal to look up one common offer in two different lists.
Four fictional profiles, four ordered direct links and one local app.
"""
from importlib import import_module
import os
import re
import sys

from playwright.sync_api import expect

from client import fits
from direct import loopback_fixture
import groups
from groups import first
import meet

ui = import_module('peer-help')
PICK = ui.SHEET % 'helper-pick'
USE = ui.SHEET % 'helper-use'
STOP = ui.SHEET % 'helper-stop'
SAME = '--same-name' in sys.argv[1:]
UNEQUAL = '--unequal' in sys.argv[1:]
NUMBER = re.compile(r'^Offer [0-9]{3} [0-9]{3}$')


def number(page):
    item = page.locator('#sheet .offer-no')
    expect(item).to_have_text(NUMBER)
    return item.text_content()


def no_request(page):
    assert page.evaluate('window.helperRequests === 0')
    expect(page.locator('#matching')).to_have_count(0)


def unequal(river, ash, mira, jo, room):
    users = (ash, mira)
    before = [meet.saved_events(p, room) for p in users]
    _, fingerprint = ui.card(river)
    rows = ash.locator(PICK)
    visible = ash.locator(PICK + ':visible')
    field = ash.locator('#offer-number')

    def separate():
        assert before == [meet.saved_events(p, room) for p in users]

    def offer_jo():
        ui.manage(jo)
        expect(jo.locator('#sheet [name=helper-person]:checked')).to_have_count(2)
        first.enter(jo, ui.SHEET % 'helper-carry')

    offer_jo()
    for retry in (False, True):
        # Ash alone has Jo's offer. Keep its review open as River arrives.
        expect(ash.locator(ui.ROUTE)).to_have_text('Find a connection · 1 offer')
        first.enter(ash, ui.ROUTE)
        expect(ash.locator(USE)).to_have_text('Connect via Jo')
        expect(mira.locator(ui.ROUTE)).to_have_count(0)
        ui.manage(river)
        expect(river.locator('#sheet [name=helper-person]')).to_have_count(3)
        for name in ('Ash', 'Mira'):
            river.get_by_role('checkbox', name=name, exact=True).check()
        expect(river.get_by_role('checkbox', name='Jo', exact=True)).not_to_be_checked()
        first.enter(river, ui.SHEET % 'helper-carry')
        first.enter(mira, ui.ROUTE)
        expect(mira.locator(USE)).to_have_text('Connect via River')
        ticket = number(mira)
        assert ticket == number(river)
        expect(ash.locator('#offer-refresh')).to_be_visible()
        expect(ash.locator(USE)).to_have_text('Connect via Jo')
        expect(rows).to_have_count(0)
        first.enter(ash, '#offer-refresh')
        expect(visible).to_have_count(2)
        expect(ash.locator('#sheet-body')).to_contain_text('shorter list')
        expect(field).to_have_attribute('inputmode', 'numeric')
        expect(ash.locator('#help-choices')).to_have_attribute('role', 'status')
        if not retry:
            ash.evaluate("document.documentElement.style.fontSize = '150%'")
            unavailable = next(f'{n:06d}' for n in range(3)
                               if f'Offer 000 00{n}' not in (ticket, number(jo)))
            for partial in ('12345', '12x456', unavailable):
                field.fill(partial)
                field.press('Enter')
                expect(visible).to_have_count(0)
                expect(rows).to_have_count(2)
                if partial == unavailable:
                    expect(ash.locator('#help-choices')).to_contain_text('No offer here')
                no_request(ash)
                fits(ash)
                first.enter(ash, '#offer-clear')
                expect(field).to_be_focused()
                expect(field).to_have_value('')
                expect(visible).to_have_count(2)
        else:
            # A replacement must not take over the old button under a finger.
            old = rows.filter(has_text='Jo')
            first.enter(jo, STOP)
            expect(old).to_be_disabled()
            offer_jo()
            expect(ash.locator('#offer-refresh')).to_be_visible()
            expect(old).to_be_disabled()
            first.enter(ash, '#offer-refresh')
            expect(old).to_be_enabled()
        # Numbers can collide. Select by the helper's identity even then.
        matches = 1 + int(number(jo) == ticket)
        digits = ticket.removeprefix('Offer ')
        field.focus()
        ash.keyboard.type(digits if retry else digits.replace(' ', ''))
        field.press('Enter')
        expect(visible).to_have_count(matches)
        # A fitting page can still hide the first digits inside the field
        # when the Clear button appears. Measure the full number with a space.
        if retry:
            for size in (150, 200, 240):
                ash.evaluate("n => document.documentElement.style.fontSize = n + '%'", size)
                fits(ash)
                widths = field.evaluate("el => [el.clientWidth, el.scrollWidth, el.scrollLeft]")
                assert widths[0] > 0 and widths[1] <= widths[0] + 1 and abs(widths[2]) <= 1, (size, widths)
            first.enter(ash, '#offer-clear')
            expect(field).to_be_focused()
            expect(visible).to_have_count(2)
            ash.evaluate("document.documentElement.style.removeProperty('font-size')")
            field.fill(digits)
            expect(visible).to_have_count(matches)
        expect(ash.locator(USE)).to_have_count(0)
        fits(ash)
        visible.filter(has_text='River').press('Enter')
        for user in users:
            expect(user.locator(USE)).to_have_text('Connect via River')
            expect(user.locator('#helper-fingerprint')).to_have_text(fingerprint)
            assert number(user) == ticket
            no_request(user)
            fits(user)
        if not retry:
            ash.evaluate("document.documentElement.style.removeProperty('font-size')")
            first.enter(river, STOP)
            for user in users:
                expect(user.locator('#sheet-title')).to_have_text('Offer ended')
                expect(user.locator(USE)).to_have_count(0)
                no_request(user)
                first.enter(user, ui.SHEET % 'close')
            print('PASS unequal offers, manual number entry, withdrawal without substitution')

    first.enter(ash, USE)
    no_request(mira)
    separate()
    first.enter(mira, USE)
    meet.approve(ash, mira, room, None, separate)
    for user in users:
        expect(user.locator('#audience')).to_contain_text('Via River')
        assert user.evaluate('window.helperRequests > 0')
    ui.exchange(ash, mira, ui.CARRY)
    print('PASS explicit refresh, matching fingerprint, separate comparison and two-way delivery')


def check(river, ash, mira, base):
    errors = []
    with river.context.browser.new_context() as context:
        if not os.getenv('NATIVE_LAN'):
            context.add_init_script(loopback_fixture)
        jo = context.new_page()
        jo.on('pageerror', lambda exc: errors.append(type(exc).__name__))
        jo.set_default_timeout(12000)
        observed = [meet.observe(page, base) for page in (river, ash, mira, jo)]
        for user in (ash, mira):
            user.add_init_script("""{
                window.helperRequests = 0;
                const send = RTCDataChannel.prototype.send;
                RTCDataChannel.prototype.send = function(data) {
                    if (typeof data === 'string') {
                        try {
                            const kind = JSON.parse(data).type;
                            if (kind === 'HELPSEEK' || kind === 'HELP1') window.helperRequests++;
                        } catch {}
                    }
                    return send.apply(this, arguments);
                };
            }""")
        _, room = ui.setup(river, ash, mira, base)
        jo.goto(base)
        jo.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(jo, 'River' if SAME else 'Jo')
        if UNEQUAL:
            groups.pair(jo, ash, base)
            groups.pair(jo, river, base)
            first.open_room(ash, room)
            ash.set_viewport_size({'width': 320, 'height': 640})
            unequal(river, ash, mira, jo, room)
            assert not errors and not any(observed)
            return
        for user in (ash, mira):
            groups.pair(jo, user, base)
            first.open_room(user, room)
        ash.set_viewport_size({'width': 320, 'height': 640})
        if SAME:
            ash.evaluate("document.documentElement.style.fontSize = '150%'")

        def open_offers():
            for helper in (river, jo):
                ui.manage(helper)
                expect(helper.locator('#sheet [name=helper-person]:checked')).to_have_count(2)
                first.enter(helper, ui.SHEET % 'helper-carry')
            for user in (ash, mira):
                # If only one offer has arrived, back out without requesting it.
                for _ in range(3):
                    first.enter(user, ui.ROUTE)
                    if user.locator(PICK).count():
                        break
                    first.enter(user, ui.SHEET % 'close')
                expect(user.locator(PICK)).to_have_count(2)
                expect(user.locator('#help-choices')).to_contain_text('same helper and offer number')
                rows = user.locator(PICK)
                for row in rows.all():
                    expect(row).to_be_enabled()
                    expect(row.locator('.offer-no')).to_have_text(NUMBER)
                    expect(row).to_have_accessible_name(re.compile(r'Offer [0-9]{3} [0-9]{3}'))
                    assert row.evaluate("el => el.scrollWidth <= el.clientWidth+1")
                assert sorted(rows.locator('.offer-no').all_text_contents()) == sorted(map(number, (river, jo)))
                if SAME:
                    expect(rows.filter(has_text='River')).to_have_count(2)
                    assert len(set(rows.all_inner_texts())) == 2
                else:
                    for name in ('River', 'Jo'):
                        expect(rows.filter(has_text=name)).to_have_count(1)
                no_request(user)
                fits(user)
            assert ash.locator(PICK+' .offer-no').all_text_contents() == mira.locator(PICK+' .offer-no').all_text_contents()

        open_offers()
        for helper in (river, jo):
            first.enter(helper, STOP)
        for user in (ash, mira):
            expect(user.locator('#sheet-title')).to_have_text('Offer ended')
            expect(user.locator(PICK)).to_have_count(0)
            first.enter(user, ui.SHEET % 'close')
            expect(user.locator(ui.ROUTE)).to_have_count(0)
        print('PASS withdrawing both offers left no usable choices')
        if SAME:
            for user in (ash, mira):
                no_request(user)
            assert not errors and not any(observed)
            print('PASS same-name helpers, matching order and accessible offer numbers at 320px with larger text')
            return

        open_offers()
        print('PASS two helpers offered the same pair a route')

        ash.locator(PICK).filter(has_text='River').press('Enter')
        expect(ash.locator(USE)).to_have_text('Connect via River')
        assert number(ash) == number(river)
        no_request(ash)
        old = mira.locator(PICK).filter(has_text='River')
        other = mira.locator(PICK).filter(has_text='Jo')
        old.focus()
        before = [meet.saved_events(p, room) for p in (ash, mira)]
        first.enter(river, STOP)
        expect(ash.locator('#sheet-title')).to_have_text('Offer ended')
        expect(old).to_be_disabled()
        expect(old).to_contain_text('Offer ended')
        expect(mira.locator('#sheet [role=status]')).to_contain_text('Choose another')
        expect(mira.locator(ui.SHEET % 'close')).to_be_focused()
        expect(other).to_be_enabled()
        fits(mira)
        print('PASS withdrawal during review and selection, focus moved to Cancel')

        other.press('Enter')
        first.enter(ash, ui.SHEET % 'close')
        first.enter(ash, ui.ROUTE)
        ash.wait_for_function('Date.now() % 300000 < 294000')
        for user in (ash, mira):
            expect(user.locator(USE)).to_have_text('Connect via Jo')
            assert number(user) == number(jo)
            no_request(user)
            expect(user.locator('#matching')).to_have_count(0)
        for user in (ash, mira):
            first.enter(user, USE)

        def separate():
            assert before == [meet.saved_events(p, room) for p in (ash, mira)]

        meet.approve(ash, mira, room, None, separate)
        for user in (ash, mira):
            expect(user.locator('#audience')).to_contain_text('Via Jo')
        ui.exchange(ash, mira, ui.CARRY)
        assert not errors and not any(observed)
        for user in (ash, mira):
            assert user.evaluate('window.helperRequests > 0')
        print('PASS explicit second choice, new comparison and two-way delivery')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable Python assertions for this test.')
    if SAME and UNEQUAL:
        raise SystemExit('Choose either --same-name or --unequal.')
    groups.run(check)
