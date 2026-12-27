"""Interrupted personal routes. Keep the actual ordered links and saved profiles.
Only one browser sees a changed ICE state or a wall-clock jump. No dial is mocked.
"""
from importlib import import_module

from playwright.sync_api import expect

from client import fits, post
import groups
from groups import first
import meet
from resume import ROUTES

ui = import_module('peer-help')
again = import_module('helper-return')
USE = ui.SHEET % 'helper-use'
DETAIL_ROUTE = '#contact-route [data-act=helper-route]'
CLOSE = ui.SHEET % 'close'
MORE = '#ribbon [data-act=more-ways]'
NOTICE = '#sheet #helper-options #helper-notice'
REVIEW = '#sheet #helper-options [data-act=helper-options]'


def back_from_sleep(page, ms):
    # Shift only wall time, and dispatch the wake synchronously before
    # ordinary timeout callbacks have had the opportunity to run.
    page.evaluate("""ms => {
        const previous = Date.now;
        const now = previous();
        try {
            Date.now = () => now + ms;
            window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
        } finally { Date.now = previous; }
    }""", ms)


def interruption(host, ash, mira, base):
    ash.add_init_script(ROUTES)
    observed = [meet.observe(page, base) for page in (host, ash, mira)]
    legs, room = ui.setup(host, ash, mira, base)
    before = [meet.saved_events(page, room) for page in (ash, mira)]
    ui.offer(host, ash, mira, True)
    assert ash.evaluate('outage.count()') == 1
    ash.evaluate("outage.route('connectionState','disconnected')")
    expect(ash.locator('#sheet-title')).to_have_text('Offer ended')
    expect(mira.locator(USE)).to_be_visible()
    assert again.requests(host, 'HELPSTOP') == 0
    ash.evaluate("outage.route('connectionState','connected')")
    for page in host, ash, mira:
        expect(page.locator('#sheet-title')).to_have_text('Offer ended')
        first.enter(page, CLOSE)
    assert again.requests(host, 'HELPSTOP') == 1
    assert again.requests(host, 'HELP1') == 0

    # Only the receiving side knows it is paused when River volunteers.
    ash.evaluate("outage.route('connectionState','disconnected')")
    ui.manage(host)
    first.enter(host, ui.SHEET % 'helper-carry')
    expect(mira.locator(ui.ROUTE)).to_be_visible()
    expect(ash.locator(ui.ROUTE)).to_be_hidden()
    ash.evaluate("outage.route('connectionState','connected')")
    expect(mira.locator(ui.ROUTE)).to_be_hidden()
    expect(host.locator('#sheet-title')).to_have_text('Offer ended')
    assert again.requests(host, 'HELPSTOP') == 2
    assert again.requests(host, 'HELP1') == 0
    assert ash.evaluate('outage.count()') == 1
    print('PASS one-sided interruption and an offer arriving during the pause withdrew on the original link')

    ui.offer(host, ash, mira, True)
    back_from_sleep(ash, 301000)
    for page in host, ash, mira:
        expect(page.locator('#sheet-title')).to_have_text('Offer ended')
        first.enter(page, CLOSE)
    for i, user in enumerate((ash, mira)):
        expect(user.locator(ui.ROUTE)).to_be_hidden()
        expect(user.locator('#write')).to_have_value(ui.DRAFTS[i])
    assert before == [meet.saved_events(page, room) for page in (ash, mira)]
    assert again.requests(host, 'HELP1') == 0
    for i, user in enumerate((ash, mira)):
        first.open_room(host, legs[i])
        first.open_room(user, legs[i])
        text = f'Back on the original link {i}'
        post(host, text)
        expect(user.locator('#messages')).to_contain_text(text, timeout=12000)
    assert not any(observed)
    print('PASS restoring a sleeping page cleared expired offers, preserved drafts and kept both parent links')


def details(host, ash, mira, base):
    observed = [meet.observe(page, base) for page in (host, ash, mira)]
    _, room = ui.setup(host, ash, mira, base)
    ui.manage(host)
    first.enter(host, again.REVIEW)
    first.enter(host, again.OFFER)
    for page in ash, mira:
        first.enter(page, ui.ROUTE)
        first.enter(page, USE)
    meet.approve(ash, mira, room, None, lambda: None)
    for i, page in enumerate((ash, mira)):
        expect(page.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=12000)
        first.enter(page, again.INFO)
        expect(page.locator('#contact-status')).to_contain_text('Via River')
        expect(page.locator(again.ASK)).to_be_visible()
    first.enter(ash, again.ASK)
    host.wait_for_function("incoming.flat().some(s=>JSON.parse(s).type==='HELPAGAIN')")
    first.enter(ash, again.INFO)
    expect(ash.locator('#contact-route')).to_contain_text('Waiting for the other person')
    first.enter(ash, '#sheet details summary')
    update = ash.locator(ui.SHEET % 'pack')
    update.focus()
    mira.locator(again.ASK).focus()
    back_from_sleep(ash, 21000)

    for page in ash, mira:
        expect(page.locator('#contact-status')).to_contain_text('Connection ended')
        expect(page.locator('#sheet')).not_to_contain_text('Via River')
        expect(page.locator('#sheet')).not_to_contain_text('Waiting for the other person')
        expect(page.locator(again.ASK)).to_have_count(0)
        expect(page.locator(ui.SHEET % 'disconnect')).to_have_count(0)
        expect(page.locator(DETAIL_ROUTE)).to_have_count(0)
        fits(page)
    expect(ash.locator('#sheet details')).to_have_attribute('open', '')
    expect(update).to_be_focused()
    expect(mira.locator('#contact-status')).to_be_focused()
    assert again.requests(host, 'HELPAGAIN') == 1
    expect(host.locator('#sheet-title')).to_have_text('Offer ended')
    print('PASS wake cancelled a single return request, details updated in place and focus stayed safe')

    count = again.requests(host, 'HELP1')
    ui.manage(host)
    first.enter(host, ui.SHEET % 'helper-carry')
    for page in ash, mira:
        expect(page.locator(DETAIL_ROUTE)).to_be_visible()
    expect(ash.locator('#sheet details')).to_have_attribute('open', '')
    expect(update).to_be_focused()
    first.enter(mira, DETAIL_ROUTE)
    expect(mira.locator(USE)).to_be_visible()
    assert again.requests(host, 'HELP1') == count
    first.enter(host, again.STOP)
    expect(ash.locator(DETAIL_ROUTE)).to_have_count(0)
    expect(mira.locator('#sheet-title')).to_have_text('Offer ended')
    first.enter(ash, '#dismiss')
    first.enter(mira, CLOSE)
    for i, page in enumerate((ash, mira)):
        expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
        expect(page.locator('#messages .bubble')).to_have_count(2)
    assert not any(observed)
    print('PASS available helpers refreshed inside details without sending requests, drafts stayed local')


def discovery(host, ash, mira, base):
    # Both people look for help before River offers it. These are existing
    # private links. Inspect the volunteer's incoming frames and watch for
    # new WebRTC connections or requests to a server during local reviews.
    users = (ash, mira)
    for page in users:
        page.add_init_script(ROUTES)
    observed = [meet.observe(page, base) for page in (host, *users)]
    _, room = ui.setup(host, ash, mira, base)
    before = [meet.saved_events(page, room) for page in users]
    ash.evaluate("document.documentElement.style.fontSize = '150%'")

    def separate():
        assert before == [meet.saved_events(page, room) for page in users]
        for i, page in enumerate(users):
            expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
            expect(page.locator('#messages .bubble')).to_have_text([ui.OFFLINE[i]])

    def requests():
        return host.evaluate("""incoming.flat().filter(text =>
            ['HELP1','HELPSEEK','TWOFIND','TWOSEEK','TWO1'].includes(JSON.parse(text).type)).length""")

    def passive(count):
        separate()
        assert not any(observed)
        assert requests() == count
        for page in users:
            assert page.evaluate('outage.count()') == 1
            expect(page.locator('#matching')).to_have_count(0)

    def waiting(page):
        expect(page.locator(NOTICE)).to_be_visible()
        expect(page.locator(NOTICE)).to_have_attribute('role', 'status')
        expect(page.locator(REVIEW)).to_be_hidden()
        fits(page)

    def volunteer():
        ui.manage(host)
        first.enter(host, ui.SHEET % 'helper-carry')
        for page in users:
            expect(page.locator(REVIEW)).to_be_visible(timeout=12000)
            expect(page.locator(REVIEW)).to_have_text('Review 1 offer of help')
            fits(page)

    for page in users:
        first.enter(page, MORE)
        waiting(page)
        page.locator(ui.SHEET % 'share-post').focus()
    preview = ash.locator('#sheet [data-message-preview]').element_handle()
    send = ash.locator(ui.SHEET % 'share-post')
    initial_y = send.bounding_box()['y']
    volunteer()
    assert abs(initial_y - send.bounding_box()['y']) < 1
    for page in users:
        expect(page.locator(ui.SHEET % 'share-post')).to_be_focused()
    ash.locator(REVIEW).focus()
    first.enter(host, again.STOP)
    for page in users:
        waiting(page)
    expect(ash.locator(NOTICE)).to_be_focused()
    expect(mira.locator(ui.SHEET % 'share-post')).to_be_focused()
    assert preview.evaluate('el => el.isConnected')
    passive(0)
    ash.keyboard.press('Escape')
    expect(ash.locator('#sheet')).to_be_hidden()
    expect(ash.locator(MORE)).to_be_focused()
    print('PASS offer arrived and ended in More ways, kept the pinned preview and restored keyboard focus')

    first.enter(ash, MORE)
    volunteer()
    first.enter(ash, REVIEW)
    expect(ash.locator(USE)).to_have_text('Connect via River')
    first.enter(ash, CLOSE)
    expect(ash.locator(MORE)).to_be_focused()
    passive(0)

    # Only Ash chooses to start. River stops before Mira joins. Keep both
    # the resulting failure screen and Mira's original More ways open.
    first.enter(ash, MORE)
    first.enter(ash, REVIEW)
    first.enter(ash, USE)
    host.wait_for_function("incoming.flat().some(s=>JSON.parse(s).type==='HELP1')")
    first.enter(host, again.STOP)
    expect(ash.locator('#sheet-title')).to_have_text('Connection ended')
    for page in users:
        waiting(page)
    count = requests()
    assert count > 0
    update = ash.locator(ui.SHEET % 'pack')
    update.focus()
    volunteer()
    expect(update).to_be_focused()
    expect(mira.locator(ui.SHEET % 'share-post')).to_be_focused()
    passive(count)
    for page in users:
        first.enter(page, REVIEW)
        expect(page.locator(USE)).to_have_text('Connect via River')
        expect(page.locator('#sheet .offer-no')).to_have_text(host.locator('#help-ticket').inner_text())
        fits(page)
    passive(count)
    print('PASS fresh offer after a failed connection, no automatic requests on arrival, review or cancellation')

    for page in users:
        first.enter(page, USE)
    meet.approve(ash, mira, room, None, separate)
    for i, page in enumerate(users):
        expect(page.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=12000)
        expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
    assert requests() > count and not any(observed)
    print('PASS both friends approved before offline catch-up, unsent drafts stayed private')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable assertions.')
    groups.run(interruption)
    groups.run(details)
    groups.run(discovery)
