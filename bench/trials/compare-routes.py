"""Two people with disjoint contacts find one shared route from the screen.

Run against the trusted volunteer checkout described in README.md. Uses its
browser fixtures, nine isolated Chromium contexts and fictional names.
"""
from argparse import ArgumentParser
from contextlib import ExitStack
from importlib import import_module
import os
from pathlib import Path
import re
import sys
from time import monotonic

from playwright.sync_api import expect

if not __debug__:
    raise SystemExit("Run with assertions enabled.")
parser = ArgumentParser(description=__doc__)
parser.add_argument("checkout", type=Path, help="trusted volunteer checkout")
parser.add_argument("--timing", choices=("normal", "slow", "late"), default="normal")
args = parser.parse_args()
root = args.checkout.resolve(strict=True)
if not (root / 'dist/web/index.html').is_file() or not (root / 'browser-tests/helper-search.py').is_file():
    raise SystemExit("Run npm run build:web in the volunteer checkout first.")
sys.path.insert(0, str(root / 'browser-tests'))
import groups
import meet
from client import fits, post
from direct import loopback_fixture
from groups import first

search = import_module('helper-search')
ui = search.ui
# Every link between a volunteer and a caller originates at the volunteer.
# Count incoming attempts there without retaining their contents.
COUNT = """{
    const proto = RTCPeerConnection.prototype, create = proto.createDataChannel;
    window.receivedAttempts = 0;
    window.forwarded = 0;
    window.callerLinks = 0;
    proto.createDataChannel = function(...args) {
        const channel = create.apply(this, args);
        const bridge = window.volunteerLink;
        if (!bridge) window.callerLinks++;
        channel.addEventListener('message', event => {
            try {
                if (JSON.parse(event.data).type === 'TWOSEEK') {
                    if (bridge) window.forwarded++;
                    else window.receivedAttempts++;
                }
            } catch {}
        });
        return channel;
    };
}"""


def offer(left, right, left_name, right_name, caller, other):
    search.ask(left, right_name, caller)
    ui.plus(right)
    expect(right.locator(search.ENTRY)).to_contain_text('Review help request')
    first.enter(right, search.ENTRY)
    right.locator(search.PICK).filter(has_text=left_name).press('Enter')
    search.select(right, other)
    first.enter(right, search.OK)
    for volunteer in left, right:
        expect(volunteer.locator('#team-phase')).to_contain_text('Waiting for two people')


def review(page, count):
    expect(page.locator(search.SEARCH)).to_contain_text(f'{count} offer')
    first.enter(page, search.SEARCH)
    boxes = page.locator('[name=team-person]')
    expect(boxes).to_have_count(count)
    expect(page.locator(search.OK)).to_be_disabled()
    fits(page)
    numbers = []
    for box in boxes.all():
        box.focus()
        expect(box).to_be_focused()
        expect(box).to_be_in_viewport()
        expect(box).not_to_be_checked()
        number = box.evaluate("el => el.labels[0].querySelector('.team-route').textContent")
        assert re.fullmatch(r'Route [0-9]{3} [0-9]{3}', number)
        expect(box).to_have_accessible_name(re.compile(re.escape(number)))
        numbers.append(number)
    return numbers


# Apply the same delay to every outgoing text frame after selection. This
# models waiting at each hop, without changing the app's clocks or deadlines.
DELAY = """() => {
    const proto = RTCDataChannel.prototype, send = proto.send;
    proto.send = function(value) {
        if (typeof value !== 'string') return send.call(this, value);
        setTimeout(() => {
            if (this.readyState === 'open') send.call(this, value);
        }, 150);
    };
}"""


def check(river, ash, mira, base):
    with ExitStack() as stack:
        errors = []

        def extra():
            ctx = stack.enter_context(river.context.browser.new_context())
            if not os.getenv('NATIVE_LAN'):
                ctx.add_init_script(loopback_fixture)
            page = ctx.new_page()
            page.set_default_timeout(12000)
            page.on('pageerror', lambda error: errors.append(type(error).__name__))
            return page

        jo, pat, tao, sam, lea, kai = (extra() for _ in range(6))
        volunteers = (river, jo, pat, tao, sam, lea)
        callers = (ash, mira)
        others = (*volunteers, kai)
        all_pages = (*others, *callers)
        observed = [meet.observe(page, base) for page in all_pages]
        for page, name in zip(all_pages, ('River', 'Jo', 'Pat', 'Tao', 'Sam', 'Lea', 'Kai', 'Ash', 'Mira')):
            if page in volunteers:
                page.add_init_script(COUNT)
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            first.register(page, name)

        def attempts():
            return [p.evaluate('window.receivedAttempts') for p in volunteers]

        for host, guest in ((pat, ash), (lea, mira)):
            groups.pair(host, guest, base)
            post(host, 'Can I help?')
            expect(guest.locator('#messages')).to_contain_text('Can I help?')
        a, b = ui.card(ash), ui.card(mira)
        room = ui.save(ash, b)
        assert room and room == ui.save(mira, a)
        for i, page in enumerate(callers):
            post(page, ui.OFFLINE[i])
            page.fill('#write', ui.DRAFTS[i])
        for host, guest in ((pat, tao), (tao, kai), (sam, lea), (sam, kai),
                            (river, ash), (jo, mira), (river, jo)):
            # The partner forwards a seek to the matching volunteer. Keep it
            # separate from the attempts initiated by callers on their links.
            host.evaluate('bridge => { window.volunteerLink = bridge }', guest in volunteers)
            groups.pair(host, guest, base)
        assert all(page.evaluate('window.callerLinks === 1') for page in volunteers)
        for page in callers:
            first.open_room(page, room)
            page.set_viewport_size({'width': 320, 'height': 640})
            page.evaluate("document.documentElement.style.fontSize='200%'")
        before = [meet.saved_events(page, room) for page in all_pages]

        def separate():
            assert before == [meet.saved_events(page, room) for page in all_pages]
            for i, page in enumerate(callers):
                expect(page.locator('#messages .bubble')).to_have_text([ui.OFFLINE[i]])
                expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])

        # Neither route links these friends. Only Kai sees the other ends.
        offer(pat, tao, 'Pat', 'Tao', 'Ash', 'Kai')
        offer(sam, lea, 'Sam', 'Lea', 'Kai', 'Mira')
        left, right = [review(page, 1) for page in callers]
        assert left != right, 'Unrelated routes have the same number. Stop and request fresh offers.'
        for page in callers:
            first.enter(page, search.CLOSE)
        separate()
        assert attempts() == [0] * 6
        print('PASS unrelated lists, no shared number, zero attempts at six volunteers')

        search.offer(river, jo, 'River', 'Jo')
        lists = [review(page, 2) for page in callers]
        shared = [n for n in lists[0] if all(items.count(n) == 1 for items in lists)]
        assert len(shared) == 1, 'Ambiguous numbers. Stop and request fresh offers.'
        for page in callers:
            search.select(page, shared[0])
            expect(page.locator('[name=team-person]:checked')).to_have_count(1)
        assert attempts() == [0] * 6
        separate()
        print('PASS unique common number, 320px at 200% text, keyboard selection, zero attempts')
        if args.timing != 'normal':
            for page in all_pages:
                page.evaluate(DELAY)
        start = monotonic()
        first.enter(ash, search.OK)
        if args.timing != 'normal':
            ash.wait_for_timeout(12500 if args.timing == 'slow' else 18900)
        first.enter(mira, search.OK)
        second = monotonic()
        if args.timing == 'late':
            # Both people acted inside 20 seconds, but the request and
            # confirmation still need time to cross all three links.
            for page in callers:
                expect(page.locator('#sheet-title')).to_have_text('Connection ended', timeout=25000)
                expect(page.locator('#matching')).to_be_hidden()
                expect(page.locator(ui.SHEET % 'pack')).to_be_visible()
                expect(page.locator(ui.SHEET % 'helper-options')).to_contain_text('1 offer')
                fits(page)
            separate()
            assert attempts() == [1, 1, 0, 0, 0, 0], attempts()
            for page in callers:
                first.enter(page, ui.SHEET % 'helper-options')
                expect(page.locator('[name=team-person]')).to_have_count(1)
                expect(page.locator(search.OK)).to_be_disabled()
                first.enter(page, search.CLOSE)
            assert attempts() == [1, 1, 0, 0, 0, 0]
            separate()
            assert not errors and not any(observed), errors
            print('PASS both attempts ended, private drafts intact, file available, no automatic retry')
            return
        for page in callers:
            expect(page.locator('#matching')).to_be_visible(timeout=22000)
        shown = monotonic()
        print(f'Both codes visible in {shown-start:.2f}s, {shown-second:.2f}s after the second choice')
        meet.approve(ash, mira, room, None, separate)
        approved = monotonic()
        for i, page in enumerate(callers):
            expect(page.locator('#messages .bubble')).to_have_count(2, timeout=12000)
            expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
            expect(page.locator('#audience')).to_contain_text('Via ' + ('River', 'Jo')[i])
        ui.exchange(ash, mira, ui.CARRY)
        print(f'Catch-up and exchange after approval in {monotonic()-approved:.2f}s')
        assert [v.evaluate('window.forwarded') for v in volunteers] == [1, 0, 0, 0, 0, 0]
        assert attempts() == [1, 1, 0, 0, 0, 0], attempts()
        print('PASS two approvals, offline posts and live replies, two caller attempts plus one forwarded seek')
        first.enter(jo, search.STOP)
        for page in callers:
            expect(page.locator(ui.OFF)).to_be_visible(timeout=12000)
        assert attempts() == [1, 1, 0, 0, 0, 0], attempts()
        assert [v.evaluate('window.forwarded') for v in volunteers] == [1, 0, 0, 0, 0, 0]
        assert before[:len(others)] == [meet.saved_events(page, room) for page in others]
        assert not errors and not any(observed), errors
        print('PASS stopping the route sent no fallback requests and left other journals unchanged')


groups.run(check)
