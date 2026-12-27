"""Restart offline and choose a different volunteer after the first leaves.

Run npm run build:web then python3 -Bu browser-tests/helper-restart.py.
Only local, disposable Chromium profiles. No storage injection or fake peers.
"""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, assert_offline_app, fits, post
from direct import launch_options, loopback_fixture
import groups
from groups import first
from meet import approve, cold, observe, saved_events

ui = import_module('peer-help')
CHANGES = ('The north entrance is closed.', 'I left the keys at reception.')
REPLIES = ('I will go around to the east.', 'See you out front.')


@contextmanager
def helper(pw, folder, offline=False):
    errors = []
    native = bool(os.getenv('NATIVE_LAN'))
    with pw.chromium.launch_persistent_context(
            user_data_dir=str(folder), executable_path=os.getenv('CHROMIUM'),
            viewport={'width': 1060, 'height': 800}, offline=offline,
            args=[] if native else launch_options, reduced_motion='reduce') as context:
        if not native:
            context.add_init_script(loopback_fixture)
        page = context.pages[0] if context.pages else context.new_page()
        page.on('pageerror', lambda error: errors.append(type(error).__name__))
        page.set_default_timeout(15000)
        yield page
    assert page.is_closed() and not errors


def reopen(page, url, ids):
    response = page.goto(url)
    assert response and response.ok and response.from_service_worker
    assert_offline_app(page)
    expect(page.locator('#layout')).to_be_attached()
    assert cold.public_ids(page) == ids, 'Saved identity or contacts changed'
    expect(page.locator('#sheet')).to_be_hidden()
    expect(page.locator(ui.ROUTE)).to_have_count(0)


def history(page, *notes):
    # Independent offline messages can arrive in either order.
    expected = (*ui.OFFLINE, *ui.CARRY, *notes)
    lines = page.locator('#messages .bubble')
    expect(lines).to_have_count(len(expected), timeout=15000)
    assert sorted(lines.all_text_contents()) == sorted(expected), 'Missing, repeated or unrelated text'
    fits(page)


def event_ids(page):
    return page.locator('#messages article.post').evaluate_all("posts => posts.map(p => p.id).sort()")


def trial(pw, root):
    observed = []
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as site:
        url = f'http://127.0.0.1:{site.server_port}/'
        Thread(target=site.serve_forever, daemon=True).start()
        try:
            # Jo has installed the client but has no contacts and knows
            # nothing about this pair when the website goes away.
            with helper(pw, root/'jo') as jo:
                observed.append(observe(jo, url))
                jo.goto(url)
                jo.wait_for_function('navigator.serviceWorker.controller !== null')
                first.register(jo, 'Jo')
                jo_id = cold.public_ids(jo)
                assert len(jo_id) == 1

            with cold.pair(pw, root, False) as (ash, mira):
                with helper(pw, root/'river') as river:
                    observed += [observe(p, url) for p in (river, ash, mira)]
                    _, room = ui.setup(river, ash, mira, url)
                    code = ui.connect(river, ash, mira, room)
                    ui.exchange(ash, mira, ui.CARRY)
                    ids = [cold.public_ids(p) for p in (ash, mira)]
                    for p in ash, mira:
                        history(p)
                # River closes the browser without choosing Stop helping.
                for p in ash, mira:
                    expect(p.locator(ui.OFF)).to_be_visible(timeout=45000)
                    expect(p.locator(ui.ROUTE)).to_have_count(0)
                    history(p)
        finally:
            site.shutdown()
    print('PASS first helper exited during use, both people retained the conversation')

    with cold.pair(pw, root, True) as pair:
        for i, page in enumerate(pair):
            observed.append(observe(page, url))
            reopen(page, url, ids[i])
            first.open_room(page, room)
            history(page)
            post(page, CHANGES[i])
            history(page, CHANGES[i])
    print('PASS both browsers reopened from disk with the site down and saved separate changes')

    with cold.pair(pw, root, True) as (ash, mira), helper(pw, root/'jo', True) as jo:
        observed += [observe(p, url) for p in (jo, ash, mira)]
        reopen(jo, url, jo_id)
        jo.context.set_offline(False)
        for i, page in enumerate((ash, mira)):
            reopen(page, url, ids[i])
            first.open_room(page, room)
            history(page, CHANGES[i])
            # Only the local transport returns. The web host stays closed.
            page.context.set_offline(False)
            groups.pair(jo, page, url)
            first.open_room(page, room)
            history(page, CHANGES[i])
        ui.manage(jo)
        expect(jo.locator('#sheet [name=helper-person]:checked')).to_have_count(2)
        first.enter(jo, ui.SHEET % 'helper-carry')
        for page in ash, mira:
            first.enter(page, ui.ROUTE)
            expect(page.locator(ui.SHEET % 'helper-use')).to_have_text('Connect via Jo')
        ash.wait_for_function('Date.now() % 300000 < 294000')
        for page in ash, mira:
            first.enter(page, ui.SHEET % 'helper-use')

        def still_separate():
            for i, page in enumerate((ash, mira)):
                history(page, CHANGES[i])

        approve(ash, mira, room, code, still_separate)
        for page in ash, mira:
            expect(page.locator('#audience')).to_contain_text('Via Jo')
            history(page, *CHANGES)
        ui.exchange(ash, mira, REPLIES)
        final_ids = [cold.public_ids(page) for page in (ash, mira)]
        events = event_ids(ash)
        assert len(set(events)) == 8 and all(e.startswith('post-') for e in events)
        assert events == event_ids(mira), 'Different posts on the two devices'
        assert saved_events(jo, room) == [0, 0]
        first.enter(jo, ui.SHEET % 'helper-stop')
        for page in ash, mira:
            expect(page.locator(ui.OFF)).to_be_visible(timeout=15000)
            history(page, *CHANGES, *REPLIES)
    print('PASS a different helper, fresh approval on both sides and two-way catch-up without the site')

    with cold.pair(pw, root, True) as pair:
        for i, page in enumerate(pair):
            observed.append(observe(page, url))
            reopen(page, url, final_ids[i])
            first.open_room(page, room)
            history(page, *CHANGES, *REPLIES)
            assert events == event_ids(page), 'A saved post changed across restart'
    assert not any(observed), 'Unexpected request outside the local application'
    print('PASS all eight messages survived another offline restart exactly once per person')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable Python assertions for this test.')
    with TemporaryDirectory() as folder, sync_playwright() as playwright:
        trial(playwright, Path(folder))
