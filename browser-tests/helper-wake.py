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


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable assertions.')
    groups.run(interruption)
    groups.run(details)
