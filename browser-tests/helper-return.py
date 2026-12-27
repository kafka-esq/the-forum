"""One helper decision, two separate private conversations with the same people."""
from importlib import import_module

from playwright.sync_api import expect

from client import fits, post
import groups
from groups import first
import meet

ui = import_module('peer-help')
REVIEW = ui.SHEET % 'helper-repeat'
OFFER = ui.SHEET % 'helper-repeat-confirm'
STOP = ui.SHEET % 'helper-stop'
ASK = ui.SHEET % 'helper-again'
INFO = '#title [data-act=info]'


def requests(host, kind):
    return host.evaluate("""kind => incoming.flat().filter(text => JSON.parse(text).type === kind).length""", kind)


def check(host, ash, mira, base):
    users = (ash, mira)
    seen = [meet.observe(page, base) for page in (host, *users)]
    legs, room = ui.setup(host, ash, mira, base)
    baseline = meet.saved_events(host, room)
    host.set_viewport_size({'width': 320, 'height': 640})
    host.evaluate("document.documentElement.style.fontSize = '150%'")
    ui.manage(host)
    first.enter(host, REVIEW)
    for name in ('Ash', 'Mira'):
        expect(host.locator('#sheet')).to_contain_text(name)
    fits(host)
    first.enter(host, ui.SHEET % 'close')
    for page in users:
        expect(page.locator(ui.ROUTE)).to_be_hidden()
    ui.manage(host)
    first.enter(host, REVIEW)
    first.enter(host, OFFER)
    expect(host.locator('#help-waiting')).to_contain_text('Offer 1 of 2')
    fits(host)
    first.enter(host, ui.SHEET % 'close')
    first.open_room(host, legs[0])
    first.enter(host, '#ribbon [data-act=helper-open]')
    expect(host.locator(STOP)).to_be_visible()
    host.locator(STOP).focus()

    def contact(previous=None):
        before = [meet.saved_events(page, room) for page in users]

        def separate():
            assert [meet.saved_events(page, room) for page in users] == before
            if previous:
                expect(mira.locator('#messages')).not_to_contain_text(ui.LATER)

        for page in users:
            first.enter(page, ui.ROUTE)
            expect(page.locator('#sheet')).to_contain_text('Final offer' if previous else 'ask to come back')
            expect(page.locator('#sheet .offer-no')).to_have_text(host.locator('#help-ticket').inner_text())
            fits(page)
        if not previous:
            assert requests(host, 'HELP1') == 0
        separate()
        for page in users:
            first.enter(page, ui.SHEET % 'helper-use')
        return meet.approve(ash, mira, room, previous, separate)

    code = contact()
    for i, user in enumerate(users):
        expect(user.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=12000)
        expect(user.locator('#write')).to_have_value(ui.DRAFTS[i])
    ui.exchange(ash, mira, ui.CARRY)
    for user in users:
        first.enter(user, INFO)
        expect(user.locator(ASK)).to_be_visible()
        fits(user)
    first.enter(ash, ASK)
    host.wait_for_function("incoming.flat().some(s=>JSON.parse(s).type==='HELPAGAIN')")
    expect(host.locator('#help-waiting')).to_contain_text('Offer 1 of 2')
    expect(mira.locator(ASK)).to_be_visible()
    expect(ash.locator('#audience')).to_contain_text('Via River')
    first.enter(mira, ASK)
    expect(host.locator('#help-waiting')).to_contain_text('Offer 2 of 2')
    expect(host.locator(STOP)).to_be_focused()
    for user in users:
        expect(user.locator(ui.ROUTE)).to_be_visible(timeout=12000)
    assert requests(host, 'HELPAGAIN') == 2
    print('PASS first offer, narrow screen, one request left the link intact, both requested one return')

    post(ash, ui.LATER)
    mira.fill('#write', 'Still drafting')
    contact(code)
    expect(mira.locator('#messages')).to_contain_text(ui.LATER, timeout=12000)
    expect(mira.locator('#write')).to_have_value('Still drafting')
    for user in users:
        expect(user.locator('#messages .bubble')).to_have_count(5)
        first.enter(user, INFO)
        expect(user.locator(ASK)).to_have_count(0)
        first.enter(user, '#dismiss')
    assert meet.saved_events(host, room) == baseline
    print('PASS fresh comparison and both approvals before catch-up, draft intact, no third offer')

    first.enter(host, STOP)
    for user in users:
        expect(user.locator(ui.OFF)).to_be_visible(timeout=12000)
        expect(user.locator(ui.ROUTE)).to_be_hidden()
    for i, (user, leg) in enumerate(zip(users, legs)):
        first.open_room(host, leg)
        first.open_room(user, leg)
        text = f'Original link {i}'
        post(host, text)
        expect(user.locator('#messages')).to_contain_text(text, timeout=12000)
    assert not any(seen)
    print('PASS one stop control throughout, original conversations still work')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable assertions.')
    groups.run(check)
