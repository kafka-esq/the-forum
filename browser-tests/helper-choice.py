"""Two friends offer to help. One withdraws while people are deciding.

Run python3 -Bu browser-tests/helper-choice.py after npm run build:web.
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
NUMBER = re.compile(r'^Offer [0-9]{3} [0-9]{3}$')


def number(page):
    item = page.locator('#sheet .offer-no')
    expect(item).to_have_text(NUMBER)
    return item.text_content()


def no_request(page):
    assert page.evaluate('window.helperRequests === 0')
    expect(page.locator('#matching')).to_have_count(0)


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
    groups.run(check)
