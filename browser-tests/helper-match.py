"""Three contacts choose independently through one volunteer in Chromium.

Run npm run build:web then CHROMIUM=/path/to/chromium python3 -Bu
browser-tests/helper-match.py. Four disposable contexts, real ordered data
channels and a local static app. No public site or private test credentials.
"""
from importlib import import_module
import os

from playwright.sync_api import expect

import bridge
from client import fits, post
from direct import loopback_fixture
import groups
from groups import first
import meet

ui = import_module('peer-help')
SHEET = ui.SHEET
USE, STOP = SHEET % 'helper-use', SHEET % 'helper-stop'
WINDOW, ALLOW = SHEET % 'helper-window', SHEET % 'helper-allow'
OTHER = 'Has the address changed?'
DRAFT = 'Unsent note about the side gate'
SMALL = {'width': 320, 'height': 640}


def prepare(host, ash, mira, kiran, base):
    legs, room = ui.setup(host, ash, mira, base)
    kiran.goto(base)
    kiran.wait_for_function('navigator.serviceWorker.controller !== null')
    first.register(kiran, 'Kiran')
    third = groups.pair(host, kiran, base)
    # Both have each other's cards. A card alone cannot select a route.
    a, k = ui.card(ash), ui.card(kiran)
    other = bridge.add(kiran, a)
    saved = bridge.add(ash, k)
    assert other and other == saved and room != other
    post(kiran, OTHER)
    kiran.fill('#write', DRAFT)
    first.open_room(ash, room)
    for i, page in enumerate((ash, mira)):
        expect(page.locator('#messages .bubble')).to_have_text([ui.OFFLINE[i]])
        expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
    for page in (ash, mira, kiran):
        expect(page.locator(ui.OFF)).to_be_visible()
        expect(page.locator(ui.ROUTE)).to_be_hidden()
    host.set_viewport_size(SMALL)
    ash.set_viewport_size(SMALL)
    print('PASS four separate profiles, three live links and two offline conversations')
    return (*legs, third), room, other


def offer(host, callers):
    ui.manage(host)
    expect(host.locator('#sheet [name=helper-person]')).to_have_count(3)
    expect(host.locator('#sheet [name=helper-person]:checked')).to_have_count(0)
    names = ('Ash', 'Mira', 'Kiran')
    for name in names[:2]:
        host.get_by_role('checkbox', name=name, exact=True).check()
    expect(host.locator(WINDOW)).to_be_hidden()
    for action in ('helper-meet', 'helper-carry'):
        expect(host.locator(SHEET % action)).to_be_enabled()
    host.get_by_role('checkbox', name=names[2], exact=True).check()
    expect(host.locator(WINDOW)).to_be_enabled()
    for action in ('helper-meet', 'helper-carry'):
        expect(host.locator(SHEET % action)).to_be_disabled()
    first.enter(host, WINDOW)
    expect(host.locator(ALLOW)).to_be_enabled()
    assert sorted(host.locator('#sheet li').all_inner_texts()) == sorted(names)
    fits(host)
    # Reviewing the terms must not advertise an offer.
    for page in callers:
        expect(page.locator(ui.ROUTE)).to_have_count(0)
    first.enter(host, ALLOW)
    expect(host.locator(STOP)).to_be_enabled()
    fits(host)
    label = host.locator('#sheet .offer-no').text_content()
    assert label.startswith('Offer ')
    status = host.locator('#help-waiting')
    expect(status).to_have_attribute('role', 'status')
    expect(status).to_contain_text('Waiting')
    waiting = status.element_handle()
    host.locator(STOP).focus()
    for page, target, hidden in zip(callers, ('Mira', 'Ash', 'Ash'), ('Kiran', 'Kiran', 'Mira')):
        expect(page.locator(ui.ROUTE)).to_be_visible(timeout=12000)
        first.enter(page, ui.ROUTE)
        expect(page.locator(USE)).to_be_enabled()
        expect(page.locator('#sheet-title')).to_contain_text(target)
        expect(page.locator('#sheet')).to_contain_text('River')
        expect(page.locator('#sheet')).to_contain_text('20 seconds')
        expect(page.locator('#sheet .offer-no')).to_have_text(label)
        expect(page.locator('#sheet')).not_to_contain_text(hidden)
        fits(page)
    # The passive listener from peer-help observes each of the three real
    # inbound channels. Just reviewing an offer cannot send a request.
    assert host.evaluate("""incoming.length === 3 && incoming.every(leg =>
        leg.every(text => !JSON.parse(text).type.startsWith('HELP')))""")
    return waiting


def pending(host, page, index, waiting):
    first.enter(page, USE)
    # Wait for the request to actually arrive before inspecting the panel.
    host.wait_for_function("""i => incoming[i].some(text =>
        JSON.parse(text).type === 'HELPSEEK')""", arg=index)
    # No recipient ID, direction or message bytes in an unmatched request.
    assert host.evaluate("""() => incoming.every(leg => {
        const help = leg.map(text => JSON.parse(text)).filter(f => f.type.startsWith('HELP'));
        return help.length <= 1 && help.every(f => f.type === 'HELPSEEK' &&
            Object.keys(f).sort().join() === 'lease,slot,type');
    })""")
    expect(page.locator('#matching')).to_have_count(0)
    expect(host.locator(STOP)).to_be_enabled()
    expect(page.locator('#sheet .offer-no')).to_have_text(host.locator('#sheet .offer-no').text_content())
    assert waiting.evaluate('node => node.isConnected')
    expect(host.locator('#help-waiting')).to_contain_text('Waiting')
    assert not any(name in waiting.inner_text() for name in ('Ash', 'Mira', 'Kiran'))


def idle(page):
    expect(page.locator(ui.ROUTE)).to_have_count(0, timeout=12000)
    expect(page.locator('#matching, #sheet [data-act=approve]')).to_have_count(0)
    if page.locator('#sheet').is_visible():
        page.keyboard.press('Escape')
    expect(page.locator(ui.OFF)).to_be_visible()


def trial(host, ash, mira, kiran, base):
    legs, room, other = prepare(host, ash, mira, kiran, base)
    callers = ash, mira, kiran
    histories = [meet.saved_events(p, room) for p in (host, *callers)]

    def separate():
        assert [meet.saved_events(p, room) for p in (host, *callers)] == histories
        for page, note, draft in zip(callers, (*ui.OFFLINE, OTHER), (*ui.DRAFTS, DRAFT)):
            expect(page.locator('#messages .bubble')).to_have_text([note])
            expect(page.locator('#write')).to_have_value(draft)

    # Stop with one request in flight and two people reviewing the offer.
    waiting = offer(host, callers)
    pending(host, ash, 0, waiting)
    first.enter(host, STOP)
    for page in callers:
        expect(page.locator('#sheet-title')).to_have_text(
            'Connection ended' if page == ash else 'Offer ended', timeout=12000)
        idle(page)
    separate()
    host.evaluate("""() => {
        window.retired = incoming[0].map(text => JSON.parse(text)).find(f => f.type === 'HELPSEEK');
        incoming.forEach(leg => leg.length = 0);
    }""")
    print('PASS review, separate consent, withdrawal while waiting and no sync')

    # Deliberately place the two callers on opposite sides of a five-minute
    # boundary during the hello. Both must use the selected offer period.
    waiting = offer(host, callers)
    edge = ash.evaluate('Math.round(Date.now()/300000)*300000')
    for page, offset in ((ash, -1), (mira, 1)):
        page.evaluate('''start => {
            const saved = window.realClock = Date.now, delta = start - saved();
            Date.now = () => saved() + delta;
        }''', edge + offset * 5000)
    pending(host, kiran, 2, waiting)
    pending(host, ash, 0, waiting)
    assert ash.evaluate('Date.now()') < edge < mira.evaluate('Date.now()')
    expect(mira.locator(USE)).to_be_enabled()
    separate()
    first.enter(mira, USE)
    for page, name in ((ash, 'Mira'), (mira, 'Ash')):
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        expect(page.locator('#sheet-title')).to_contain_text(name)
        expect(page.locator('#sheet')).not_to_contain_text('Kiran')
    # The original management panel must follow the result without reopening.
    expect(host.locator(STOP)).to_be_focused()
    assert waiting.evaluate('node => node.isConnected')
    expect(host.locator('#help-waiting')).to_contain_text('Ash')
    expect(host.locator('#help-waiting')).to_contain_text('Mira')
    expect(host.locator('#help-waiting')).not_to_contain_text('Kiran')
    fits(host)
    # The fresh offer must use a different label and slot for the same
    # pair. The third caller never gets to send an encrypted hello.
    assert host.evaluate("""() => {
        const legs = incoming.map(leg => leg.map(text => JSON.parse(text)));
        const [a, b, c] = legs.map(leg => leg.find(f => f.type === 'HELPSEEK'));
        return a.lease !== retired.lease && a.slot !== retired.slot &&
            a.lease === b.lease && a.lease === c.lease &&
            a.slot === b.slot && a.slot !== c.slot &&
            legs[2].every(f => f.type !== 'HELP1');
    }""")
    expect(kiran.locator('#sheet-title')).to_have_text('Connection ended', timeout=12000)
    expect(kiran.locator('#sheet')).not_to_contain_text('Mira')
    idle(kiran)
    meet.approve(ash, mira, room, None, separate)
    for i, page in enumerate((ash, mira)):
        expect(page.locator('#audience')).to_contain_text('Via River')
        expect(page.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=12000)
        expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
    print('PASS only the mutual pair reached comparison and both approvals gated history')

    ui.exchange(ash, mira, ui.CARRY)
    for page in ash, mira:
        expect(page.locator('#messages .bubble')).to_have_count(4)
        expect(page.locator('#messages')).not_to_contain_text(OTHER)
    for page, before in ((host, histories[0]), (kiran, histories[3])):
        assert meet.saved_events(page, room) == before
        visible = page.locator('body').inner_text()
        assert all(value not in visible for value in ui.PRIVATE)
    expect(kiran.locator('#messages .bubble')).to_have_text([OTHER])
    expect(kiran.locator('#write')).to_have_value(DRAFT)
    print('PASS messages travelled both ways, volunteer and unmatched caller stayed separate')

    first.enter(host, STOP)
    for page in callers:
        idle(page)
    # Restoring the original wall clock is safe after the link has closed.
    for page in ash, mira:
        page.evaluate('Date.now = window.realClock')
    post(ash, ui.LATER)
    for page, leg, text in zip(callers, legs, ('First link', 'Second link', 'Third link')):
        first.open_room(host, leg)
        first.open_room(page, leg)
        post(host, text)
        expect(page.locator('#messages')).to_contain_text(text, timeout=12000)
    first.open_room(mira, room)
    expect(mira.locator('#messages')).not_to_contain_text(ui.LATER)
    first.open_room(ash, other)
    expect(ash.locator('#messages .bubble')).to_have_count(0)
    print('PASS stop ended forwarding and all three original links stayed usable')


def check(host, ash, mira, base):
    errors = []
    with host.context.browser.new_context(viewport=SMALL, is_mobile=True, has_touch=True,
                                          reduced_motion='reduce') as context:
        if not os.getenv('NATIVE_LAN'):
            context.add_init_script(loopback_fixture)
        kiran = context.new_page()
        kiran.on('pageerror', lambda error: errors.append(type(error).__name__))
        kiran.set_default_timeout(12000)
        seen = [meet.observe(page, base) for page in (host, ash, mira, kiran)]
        trial(host, ash, mira, kiran, base)
        assert not errors
        assert not any(seen), 'Unexpected network request outside the local static app.'


if __name__ == '__main__':
    groups.run(check)
