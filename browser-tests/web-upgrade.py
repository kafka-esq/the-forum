"""Pass the extracted 2.8 and 2.9 website web/ directories. No external service."""
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright

import groups
from client import post
from direct import launch_options, loopback_fixture
from together import first, start, scan, START
from update import App, UPDATE, shells


meeting = import_module('group-return')


def profile(browser, width, errors):
    ctx = browser.new_context(viewport={'width': width, 'height': 800}, reduced_motion='reduce')
    if not os.getenv('NATIVE_LAN'):
        ctx.add_init_script(loopback_fixture)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(type(e).__name__))
    page.set_default_timeout(12000)
    return page


def upgrade_and_open_offline(page, base, old_key, new_key):
    # A browser may already have started installing the fixed worker on
    # reconnect. Check the resulting controller and caches, even when the
    # updatefound event happened before the explicit update call.
    await_update = """async () => {
        const r = await navigator.serviceWorker.getRegistration();
        await r.update();
    }"""
    page.evaluate(await_update)
    prefix = 'common-room-shell:'+base+':'
    assert page.evaluate("""async ([oldKey, newKey]) => {
        const r = await navigator.serviceWorker.getRegistration();
        for(let i=0; i<240; i++){
            const keys = await caches.keys();
            if(!r.installing && !r.waiting && r.active?.state==='activated'
               && navigator.serviceWorker.controller===r.active && !keys.includes(oldKey)
               && keys.includes(newKey) && await caches.match(location.href,{cacheName:newKey}))
                return true;
            await new Promise(resolve=>setTimeout(resolve,50));
        }
        return false;
    }""", [prefix+old_key, prefix+new_key]), 'Old controller or incomplete upgrade'
    page.context.set_offline(True)
    page.reload()
    assert prefix+new_key in page.evaluate('caches.keys()')


def check(web, browser, old, new):
    prior, old_key = shells(old, 'browser')[0]
    release, new_key = shells(new, 'browser')[0]
    assert old_key != new_key
    web.sites = {'pair': (prior, False)}
    base = f'http://127.0.0.1:{web.server_port}/pair/'
    pages, errors = [], []
    for name, width in [('River', 1000), ('Robin', 375)]:
        page = profile(browser, width, errors)
        pages.append(page)
        page.goto(base)
        page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
        first.register(page, name)
    a, b = pages
    first.enter(a, '#client [data-act=invite]:visible')
    b.goto(base+'#join='+a.locator('#outgoing').input_value())
    earlier = first.complete(a, b, True)
    board = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
    for page in pages:
        first.open_room(page, board)
    post(a, 'First issue')
    expect(b.locator('.topic h3')).to_have_text('First issue')

    for page in pages:
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, board)
    post(a, 'Photo credits')
    first.enter(b, '.topic [data-act=reply]')
    post(b, 'I have the proof.')
    for page in pages:
        page.context.set_offline(False)
    web.sites['pair'] = (release, True)
    assert a.evaluate(UPDATE) == 'redundant'
    a.context.set_offline(True)
    a.reload()
    first.open_room(a, board)
    first.enter(a, '#title [data-act=info]')
    assert 'common-room-shell:'+base+':'+old_key in a.evaluate('caches.keys()')
    expect(a.locator('#sheet [data-act=group-new]')).to_be_visible()
    a.click('#dismiss')
    expect(a.locator('.topic h3')).to_have_count(2)
    a.context.set_offline(False)
    print('PASS incomplete 2.9 installation kept 2.8 usable offline with pending posts')

    web.sites['pair'] = (release, False)
    for page in pages:
        upgrade_and_open_offline(page, base, old_key, new_key)
        first.open_room(page, board)
        expect(page.locator(START)).to_be_visible()
        first.enter(page, '#title [data-act=info]')
        expect(page.locator('#sheet [data-act=group-new]')).to_be_visible()
        page.click('#dismiss')
        assert first.counts(page) == [1, 1]
    expect(a.locator('.response')).to_have_count(0)
    expect(b.locator('.response')).to_contain_text('I have the proof.')
    expect(b.locator('.topic h3')).to_have_count(1)
    for page in pages:
        page.context.set_offline(False)
    sender, reader = start(pages)
    scan(sender, reader)
    scan(reader, sender)
    for page in pages:
        expect(page.locator('#matching')).to_be_visible()
    match = sender.locator('#matching').inner_text().split()
    assert len(match) == 5 and earlier != match == reader.locator('#matching').inner_text().split()
    for page in pages:
        first.enter(page, '#sheet [data-act=approve]')
    for page in pages:
        expect(page.locator('#sheet')).to_be_hidden()
        expect(page.locator('.topic h3')).to_have_count(2)
        expect(page.locator('.topic h3').filter(has_text='Photo credits')).to_have_count(1)
        expect(page.locator('.topic').filter(has_text='First issue').locator('.response .body')).to_have_text('I have the proof.')
        assert first.counts(page) == [1, 1]
    assert not errors, errors
    print('PASS two 2.8 profiles updated in place, reloaded offline and exchanged pending edits once on 2.9')

    for page in pages:
        page.context.close()
    check_group(web, browser, prior, release, old_key, new_key)


def check_group(web, browser, prior, release, old_key, new_key):
    web.sites['group'] = (prior, False)
    base = f'http://127.0.0.1:{web.server_port}/group/'
    errors = []
    host, ash, mira = [profile(browser, width, errors) for width in (1180, 375, 900)]
    guests = (ash, mira)
    groups.setup(host, ash, mira, base)
    room = groups.create(host)
    groups.join(host, ash, mira, room)
    post(host, groups.TOPIC)
    for page in guests:
        expect(page.locator('.topic h3')).to_have_text(groups.TOPIC, timeout=12000)
        expect(page.locator(meeting.CONNECT)).to_have_count(0)
    # No further exchange with the organizer, even during the update.
    host.context.close()
    for page in guests:
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, room)
    post(ash, groups.LATER)
    groups.reply(mira, groups.TOPIC, groups.NOTE)

    def separate():
        expect(ash.locator('.topic h3')).to_have_count(2)
        expect(ash.locator('.response')).to_have_count(0)
        expect(mira.locator('.topic h3')).to_have_text(groups.TOPIC)
        groups.assert_reply(mira, groups.TOPIC, groups.NOTE)
        for page in guests:
            assert first.counts(page) == [1, 1]

    separate()
    for page in guests:
        page.context.set_offline(False)
    web.sites['group'] = (release, True)
    assert ash.evaluate(UPDATE) == 'redundant'
    ash.context.set_offline(True)
    ash.reload()
    first.open_room(ash, room)
    expect(ash.locator(meeting.CONNECT)).to_have_count(0)
    separate()
    ash.context.set_offline(False)
    web.sites['group'] = (release, False)
    choices = ((ash, 'Mira'), (mira, 'Ash'))
    for page, name in choices:
        upgrade_and_open_offline(page, base, old_key, new_key)
        first.open_room(page, room)
        expect(page.locator('#conversation-name')).to_contain_text(groups.TITLE)
        first.enter(page, meeting.CONNECT)
        expect(page.locator(meeting.CHOOSE).filter(has_text=name)).to_be_visible()
        page.click('#dismiss')
    separate()
    for page in guests:
        page.context.set_offline(False)
    meeting.confirm(*choices, room, separate, images=True)
    for page in guests:
        groups.assert_reply(page, groups.TOPIC, groups.NOTE)
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
    groups.reply(mira, groups.LATER, groups.REPLY)
    for page in guests:
        groups.assert_reply(page, groups.LATER, groups.REPLY)
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, room)
        expect(page.locator('.topic h3')).to_have_count(2)
        groups.assert_reply(page, groups.TOPIC, groups.NOTE)
        groups.assert_reply(page, groups.LATER, groups.REPLY)
        groups.isolated(page)
        assert first.counts(page) == [1, 1]
        expect(page.locator(first.ROOMS)).to_have_count(3)
    assert not errors, errors
    print('PASS 2.8 board retained after interrupted upgrade. Two guests reconnected on 2.9 without the organizer or new contacts.')


if __name__ == '__main__':
    old, new = map(Path, sys.argv[1:])
    with ThreadingHTTPServer(('127.0.0.1', 0), App) as web, sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                     args=[] if os.getenv('NATIVE_LAN') else launch_options)
        try:
            check(web, browser, old, new)
        finally:
            browser.close()
            web.shutdown()
