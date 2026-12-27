"""Test the PWA with two clean profiles while its web server is stopped.

Run after npm run build:web. The optional argument selects a Playwright
engine. Pass a second engine to test a different browser on the narrow side.
No emulated platform or network address injection. No direct link.
"""
from base64 import b64encode
from contextlib import contextmanager, ExitStack
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from client import post, fits
from meet import cold, first
import meet
import relay
import together


@contextmanager
def host(port=0):
    env = dict(os.environ, PORT=str(port), FORUM_RELAY='1', FORUM_WEB=str(meet.WEB),
               FORUM_ORIGIN='')
    with subprocess.Popen(['node', 'src/meet-server.mjs'], cwd=meet.ROOT, env=env,
                          stdout=subprocess.PIPE, text=True) as server:
        try:
            line = server.stdout.readline().strip()
            assert re.fullmatch(r'Open http://127\.0\.0\.1:\d+/', line)
            yield line.split()[1], server
        finally:
            if server.poll() is None:
                server.terminate()


@contextmanager
def profiles(engine, root, base, second=None):
    errors = []
    with ExitStack() as stack:
        pages = []
        for name, width, browser in [('one', 1200, engine), ('two', 375, second or engine)]:
            ctx = browser.launch_persistent_context(
                executable_path=os.getenv('CHROMIUM') if browser.name == 'chromium' else None,
                user_data_dir=str(root/name), viewport={'width': width, 'height': 825},
                reduced_motion='reduce')
            stack.callback(ctx.close)
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.on('pageerror', lambda e: errors.append(type(e).__name__))
            page.set_default_timeout(16000)
            pages.append(page)
        seen = [meet.observe(page, base) for page in pages]
        yield pages[0], pages[1], seen
    assert not errors, 'Browser script error.'


def tab(page, selector):
    target = page.locator(selector)
    expect(target).to_be_visible()
    for _ in range(40):
        if target.evaluate('el => el===document.activeElement'):
            page.keyboard.press('Enter')
            return
        page.keyboard.press('Tab')
    raise AssertionError('Could not reach the selected control by keyboard.')


def check_frame(page):
    # Both panes must stop at the outer curve, including the user footer.
    # Hit testing can include a clipped child. Compare painted pixels with
    # the unshadowed page margin in dark mode. Discard the screenshot locally.
    before = page.viewport_size
    try:
        page.emulate_media(color_scheme='dark')
        page.wait_for_function("document.documentElement.dataset.scheme === 'dark'")
        for width, height, rounded in [(1450, 840, True), (1449, 840, False), (1450, 839, False)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.wait_for_function("([w,h]) => innerWidth === w && innerHeight === h", arg=[width, height])
            png = page.screenshot(scale='css', animations='disabled')
            corners = page.locator('#layout').evaluate("""async (frame, png) => {
                const bytes = Uint8Array.from(atob(png), ch => ch.charCodeAt(0));
                const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
                const canvas = document.createElement('canvas');
                canvas.width = image.width;
                canvas.height = image.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(image, 0, 0);
                image.close();
                const pixel = (x,y) => ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data.join();
                const {left, right, top, bottom} = frame.getBoundingClientRect();
                const margin = pixel(1,1);
                return [left+3, right-3].flatMap(x =>
                    [top+3, bottom-3].map(y => pixel(x,y) === margin));
            }""", b64encode(png).decode('ascii'))
            assert corners == [rounded] * 4, (width, height, corners)
    finally:
        page.emulate_media(color_scheme='null')
        page.set_viewport_size(before)
    print('PASS both panes respect all four corners at the desktop breakpoint')


def round_controls(page):
    # The chat overflow action once had a 34px width and a 44px minimum
    # height. Rem-based padding could also stretch other circles.
    expect(page.locator('.post.mine .more').first).to_be_visible()
    controls = page.locator('button.icon:visible, #deliver:visible')
    sizes = controls.evaluate_all("""buttons => buttons.map(b => {
        const {width, height} = b.getBoundingClientRect();
        return [width, height, getComputedStyle(b).borderTopLeftRadius];
    })""")
    assert sizes and all(row == [44, 44, '50%'] for row in sizes), sizes


def test(engine, root, second=None):
    with host() as (base, server):
        port = int(base.rstrip('/').split(':')[-1])
        with profiles(engine, root, base, second) as (a, b, seen):
            room, board, ids, _ = relay.start(a, b, seen, base)
            check_frame(a)
            round_controls(a)
            print('PASS circular message actions and Send in the desktop conversation')
            origin = base.rstrip('/')
            for page in (a,b):
                assert page.evaluate('location.origin') == origin
                assert page.evaluate('async()=>!!(await navigator.serviceWorker.ready).active')
            first_code = relay.connect(a, b, seen, base, room, [1, 1])
            expect(b.locator('.bubble')).to_have_text(relay.OPENING, timeout=12000)
            expect(a.locator('#messages')).to_contain_text('Another copy reported', timeout=12000)
            for p in a,b:
                assert meet.saved_events(p, room) == [2,0]
            print('PASS saved cards, mutual approval and first conversation')
            server.kill()
            server.wait(timeout=10)
            for page in a,b:
                expect(page.locator(together.START)).to_be_visible(timeout=33000)
                expect(page.locator('#audience')).not_to_contain_text('Via this site')
            print('PASS abrupt host closure removed both live statuses')

    # An unavailable server, not a mocked response. A new browser process
    # and the actual local cache must let each person return and write.
    with profiles(engine, root, base, second) as (a, b, seen):
        for index,(page,text) in enumerate(((a,relay.ANSWER),(b,relay.PLAN))):
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            assert cold.public_ids(page) == (ids if not index else ids[::-1])
            first.open_room(page, room)
            post(page, text)
            assert meet.saved_events(page, room) == [3,0]
            fits(page)
        assert not any(seen)
        print('PASS two fully restarted browsers wrote separately with the server absent')

    with host(port) as (same, _), profiles(engine, root, same, second) as (a, b, seen):
        assert base == same
        for page in a,b:
            page.goto(base)
            first.open_room(page, room)
            page.evaluate("document.cookie='test=fictional; path=/'")
            assert meet.saved_events(page, room) == [3,0]
        if engine.name == 'chromium':
            # Ascertain an independent keyboard path at a narrow phone width.
            a.set_viewport_size({'width':320,'height':568})
            tab(a, together.START)
            expect(a.locator('#sheet-title')).to_be_focused()
            expect(a.get_by_role('button', name='Connect via this site', exact=True)).to_be_visible()
            assert 'traffic volume' in a.get_by_role('dialog').aria_snapshot()
            fits(a)
            a.keyboard.press('Escape')
            expect(a.locator('#sheet')).to_be_hidden()
            assert not any(seen)
        relay.connect(a,b,seen,base,room,[3,3],first_code)
        for page in a,b:
            expect(page.locator('.bubble')).to_have_count(3,timeout=12000)
            assert sorted(page.locator('.bubble').all_inner_texts()) == sorted(
                (relay.OPENING,relay.ANSWER,relay.PLAN))
            assert meet.saved_events(page,room)==[4,0]
        # The arriving post replaces every article during an open modal.
        # A keyboard user must land on the same message, not on the page.
        options = a.locator('#messages [data-act=post-actions]').last
        key = options.get_attribute('data-key')
        assert key
        original = a.locator(f'#messages [data-act=post-actions][data-key="{key}"]')
        original.press('Enter')
        expect(a.locator('#sheet')).to_be_visible()
        post(b,relay.OK)
        expect(a.locator('#messages')).to_contain_text(relay.OK,timeout=12000)
        a.keyboard.press('Escape')
        expect(a.locator('#sheet')).to_be_hidden()
        expect(original).to_be_focused()
        expect(original).to_be_in_viewport()
        print('PASS Escape returned to the same post after a live reply redrew the conversation')
        print('PASS fresh approvals, no automatic forwarding, both offline changes and live reply')


if __name__ == '__main__':
    names = sys.argv[1:] or ['chromium']
    if not __debug__ or len(names) > 2 or set(names) - {'chromium','firefox','webkit'}:
        sys.exit('Use python3 -B browser-tests/relay-host.py [chromium|firefox|webkit] [second engine]')
    with TemporaryDirectory() as directory, sync_playwright() as pw:
        engines = [getattr(pw,name) for name in names]
        for engine in engines:
            path = os.getenv('CHROMIUM') if engine.name == 'chromium' else None
            with engine.launch(executable_path=path) as browser:
                print(engine.name, browser.version)
        test(engines[0], Path(directory), engines[-1])
        if len(names) == 2:
            print('PASS mixed restart and live exchange', *names)
