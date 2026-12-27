"""A volunteer connects two saved contacts, using only three local browsers.

Run npm run build:web, then CHROMIUM=/path/to/chromium python3 -Bu
browser-tests/peer-help.py. Uses real ordered channels over the loopback fixture.
No test group, external site, imported identities or preapproved connection.
"""
from base64 import urlsafe_b64decode
from contextlib import contextmanager, ExitStack
import json

from playwright.sync_api import expect

from client import fits, post
import groups
from groups import first
import meet

OFFLINE = ('I can bring some extra chairs.', 'I found a long table.')
DRAFTS = ('Unsent shopping list for Mira', 'Unsent shopping list for Ash')
CARRY = ('Can we start at seven?', 'Yes, seven works.')
LATER = 'The door will be open from six.'
DIRECT = ('I am on my way now.', 'See you at the entrance.')
PRIVATE = (*OFFLINE, *DRAFTS, *CARRY, LATER, *DIRECT)
ROUTE = '#ribbon [data-act=helper-route]'
OFF = '#ribbon [data-act=together]'
SHEET = '#sheet [data-act=%s]'


def plus(page):
    groups.show_list(page)
    first.enter(page, '#layout aside header [data-act=new]')


def card(page):
    plus(page)
    first.enter(page, SHEET % 'exchange')
    first.enter(page, SHEET % 'card')
    text = page.locator('#outgoing').input_value()
    assert text.startswith('CRC2.')
    check = page.locator('#sheet .pair-code').inner_text()
    page.keyboard.press('Escape')
    expect(page.locator('#sheet')).to_be_hidden()
    return text, check


def save(page, details):
    text, check = details
    plus(page)
    first.enter(page, SHEET % 'receive')
    page.fill('#input-code', text)
    first.enter(page, '#paste button')
    expect(page.locator(SHEET % 'add-card')).to_be_visible()
    assert page.locator('#sheet .pair-code').inner_text() == check
    assert first.counts(page) == [1, 1]
    first.enter(page, SHEET % 'add-card')
    # Cancel and Done share an action. Wait for the save to finish.
    expect(page.locator('#sheet-title')).to_have_text('Contact saved')
    first.enter(page, SHEET % 'close')
    expect(page.locator(OFF)).to_be_visible()
    expect(page.locator(first.ROOMS)).to_have_count(4)
    assert first.counts(page) == [1, 2]
    fits(page)
    return page.locator(groups.CURRENT).get_attribute('data-key')


def setup(host, ash, mira, base):
    # The volunteer originates both links. Observe incoming frames without
    # intercepting, mutating or replacing the native transport or its handlers.
    host.add_init_script("""{
        const proto = RTCPeerConnection.prototype, create = proto.createDataChannel;
        const received = window.incoming = [];
        proto.createDataChannel = function(...args) {
            const channel = create.apply(this, args), frames = [];
            received.push(frames);
            channel.addEventListener('message', e => frames.push(e.data));
            return channel;
        };
    }""")
    legs = groups.setup(host, ash, mira, base)
    assert host.evaluate('incoming.length') == 2
    a, b = card(ash), card(mira)
    room = save(ash, b)
    other_room = save(mira, a)
    assert room and room not in legs and other_room == room
    for i, page in enumerate((ash, mira)):
        post(page, OFFLINE[i])
        page.fill('#write', DRAFTS[i])
    for i, page in enumerate((ash, mira)):
        expect(page.locator('#messages .bubble')).to_have_text([OFFLINE[i]])
        expect(page.locator('#write')).to_have_value(DRAFTS[i])
    print('PASS offline contact cards matched, messages and unsent drafts stayed separate')
    return legs, room


def manage(host):
    if host.locator('#sheet').is_visible():
        host.keyboard.press('Escape')
    plus(host)
    first.enter(host, SHEET % 'helper-open')
    fits(host)


def offer(host, ash, mira, carrying):
    manage(host)
    people = host.locator('#sheet [name=helper-person]')
    expect(people).to_have_count(2)
    for name in ('Mira', 'Ash'):
        expect(host.get_by_role('checkbox', name=name)).to_be_checked()
    first.enter(host, SHEET % ('helper-carry' if carrying else 'helper-meet'))
    for page in ash, mira:
        expect(page.locator(ROUTE)).to_be_visible(timeout=12000)
        first.enter(page, ROUTE)
        expect(page.locator(SHEET % 'helper-use')).to_be_visible()
        expect(page.locator('#sheet')).to_contain_text('River')
        fits(page)
    # Reading the explanation must not initiate an exchange.
    assert host.evaluate("""incoming.every(frames =>
        frames.every(text => JSON.parse(text).type !== 'HELP1'))""")


def withdraw(host, ash, mira, room):
    before = [meet.saved_events(page, room) for page in (ash, mira)]
    offer(host, ash, mira, True)
    first.enter(host, SHEET % 'helper-stop')
    for page in ash, mira:
        expect(page.locator(SHEET % 'helper-use')).to_have_count(0, timeout=12000)
        expect(page.locator('#sheet [role=status]')).to_contain_text('no longer available')
        first.enter(page, SHEET % 'close')
        expect(page.locator(ROUTE)).to_be_hidden()
        expect(page.locator(OFF)).to_be_visible()
    assert [meet.saved_events(page, room) for page in (ash, mira)] == before
    print('PASS withdrawing before use invalidated both open offers without synchronization')


@contextmanager
def crossing(ash, mira):
    # Both clocks advance normally. Only shift their starting point, after
    # the original links and offer are established. Leave all real timers on.
    edge, offset = ash.evaluate("""() => {
        const now = Date.now(), edge = Math.floor(now / 300000) * 300000;
        return [edge, edge - 5000 - now];
    }""")
    changed = []
    try:
        for page in ash, mira:
            page.evaluate("""offset => {
                const original = Date.now;
                const shifted = () => original() + (Date.now === shifted ? offset : 0);
                window.restoreClock = () => { Date.now = original; delete window.restoreClock; };
                Date.now = shifted;
            }""", offset)
            changed.append(page)
        yield edge
    finally:
        for page in changed:
            page.evaluate('window.restoreClock()')


def connect(host, ash, mira, room, timers, previous=None):
    carrying = previous is None
    before = [meet.saved_events(page, room) for page in (ash, mira)]

    def separate():
        assert [meet.saved_events(page, room) for page in (ash, mira)] == before
        if carrying:
            for i, page in enumerate((ash, mira)):
                expect(page.locator('#messages .bubble')).to_have_text([OFFLINE[i]])
                expect(page.locator('#write')).to_have_value(DRAFTS[i])
        else:
            expect(mira.locator('#messages')).not_to_contain_text(LATER)

    offer(host, ash, mira, carrying)
    separate()
    count = """() => incoming[0].filter(text => {
        const f = JSON.parse(text);
        return f.type === 'HELP1' && f.n === 1 && f.i === 0;
    }).length"""
    sent = host.evaluate(count)
    # Keep clocks continuous while the encrypted link has pending reads.
    # Restoring wall time here could simulate minutes of sleep mid-call.
    edge = timers.enter_context(crossing(ash, mira))
    first.enter(ash, SHEET % 'helper-use')
    host.wait_for_function(f'before => ({count})() > before', arg=sent, timeout=5000)
    assert ash.evaluate('Date.now()') < edge, 'First hello missed the test boundary'
    expect(mira.locator(SHEET % 'helper-use')).to_be_visible()
    separate()
    mira.wait_for_function('edge => Date.now() >= edge', arg=edge)
    first.enter(mira, SHEET % 'helper-use')
    for page, name in ((ash, 'Mira'), (mira, 'Ash')):
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        expect(page.locator('#sheet-title')).to_contain_text(name)
        expect(page.locator('#sheet')).to_contain_text('Via River' if carrying else 'Introduced by River')
        expect(page.locator('#relay-membership')).to_have_count(0)
    print('PASS named', 'carry' if carrying else 'introduction', 'across a five-minute boundary')
    # Compare all five groups. Check the journal and the visible chat
    # before either approval and once again after only one approval.
    code = meet.approve(ash, mira, room, previous, separate)
    for i, page in enumerate((ash, mira)):
        expect(page.locator('#audience')).to_contain_text('Via River' if carrying else 'Connected')
        expect(page.locator('#messages')).to_contain_text(OFFLINE[1-i] if carrying else LATER,
                                                         timeout=12000)
        if carrying:
            expect(page.locator('#write')).to_have_value(DRAFTS[i])
    return code


def exchange(ash, mira, texts):
    for sender, receiver, text in ((ash, mira, texts[0]), (mira, ash, texts[1])):
        post(sender, text)
        expect(receiver.locator('#messages')).to_contain_text(text, timeout=12000)
    for page in ash, mira:
        for secret in (*DRAFTS, groups.PRIVATE, groups.OTHER, groups.DRAFT):
            expect(page.locator('#messages')).not_to_contain_text(secret)


def inspect(host, room, baseline, *, direct=False):
    # No third conversation or journal writes at the volunteer. Also
    # check both inbound channels, including the decoded opaque bytes.
    expect(host.locator(first.ROOMS)).to_have_count(4)
    assert meet.saved_events(host, room) == baseline
    forbidden = (*PRIVATE, room, 'CR2.', 'a=candidate:', 'a=ice-ufrag:')
    visible = host.locator('body').inner_text()
    assert all(text not in visible for text in PRIVATE)
    legs = host.evaluate('incoming.map(frames => frames.splice(0))')
    assert len(legs) == 2
    for frames in legs:
        part, count = '', 0
        for text in frames:
            assert all(value not in text for value in PRIVATE)
            frame = json.loads(text)
            if frame['type'] != 'HELP1':
                continue
            part += frame['data']
            if frame['i'] != frame['last']:
                continue
            row = json.loads(part)['row']
            assert set(row) == {'slot', 'side', 'data'}
            raw = urlsafe_b64decode(row['data']+'===')
            assert all(word not in part and word.encode() not in raw for word in forbidden)
            part, count = '', count+1
        assert not part
        assert count == 3 if direct else count > 3


def check(host, ash, mira, base):
    seen = [meet.observe(page, base) for page in (host, ash, mira)]
    legs, room = setup(host, ash, mira, base)
    baseline = meet.saved_events(host, room)
    withdraw(host, ash, mira, room)
    with ExitStack() as timers:
        code = connect(host, ash, mira, room, timers)
        exchange(ash, mira, CARRY)
        inspect(host, room, baseline)
        print('PASS both approvals before sync, drafts stayed local, two-way forwarding without visible plaintext')

        manage(host)
        first.enter(host, SHEET % 'helper-stop')
        for page in ash, mira:
            expect(page.locator(OFF)).to_be_visible(timeout=12000)
            expect(page.locator(ROUTE)).to_be_hidden()
    post(ash, LATER)
    # Stopping a route must leave both independent channels usable.
    if host.locator('#sheet').is_visible():
        host.keyboard.press('Escape')
    for peer, leg, text in zip((ash, mira), legs, ('Ash, still there?', 'Mira, still there?')):
        first.open_room(host, leg)
        first.open_room(peer, leg)
        expect(peer.locator('#audience')).to_contain_text('Connected')
        post(host, text)
        expect(peer.locator('#messages')).to_contain_text(text, timeout=12000)
        first.open_room(peer, room)
    expect(mira.locator('#messages')).not_to_contain_text(LATER)
    expect(ash.locator('#messages')).to_contain_text(LATER)
    print('PASS volunteer stopped forwarding, both original private links still carried messages')

    baseline = meet.saved_events(host, room)
    with ExitStack() as timers:
        connect(host, ash, mira, room, timers, code)
    inspect(host, room, baseline, direct=True)
    host.context.close()
    exchange(ash, mira, DIRECT)
    for page in ash, mira:
        expect(page.locator('#audience')).to_contain_text('Connected')
        expect(page.locator('#messages .bubble')).to_have_count(7)
        fits(page)
    assert not any(seen), 'Unexpected network request outside the local static app.'
    print('PASS direct introduction used three rounds per side, live chat survived volunteer exit')


if __name__ == '__main__':
    groups.run(check)
