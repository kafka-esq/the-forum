"""Pass extracted 2.9.0 and 2.10.0 website web/ directories in that order.

Tests same-scope worker installation and offline assets, not OS launcher updates.
"""
from hashlib import sha256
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
ICONS = {'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180}
SAVED, REPORTED = 'Saved here', 'Another copy reported'


def offline_icons(page, files):
    # Resolve the app's actual links and ask the controlling worker for each
    # image. A new cache name alone cannot show which bytes the app serves.
    icons = page.evaluate("""async () => {
        if (navigator.onLine || !navigator.serviceWorker.controller) throw Error('Expected offline app');
        const link = rel => document.querySelector('link[rel="'+rel+'"]').href;
        const manifest = await fetch(link('manifest'), {cache:'no-store'});
        const {icons} = await manifest.json();
        const entry = (size, purpose) => {
            const icon = icons.find(i=>i.sizes===size+'x'+size && i.purpose===purpose);
            return new URL(icon.src, manifest.url).href;
        };
        const small = entry(192, 'any'), large = entry(512, 'any');
        if (link('icon')!==small || entry(512, 'maskable')!==large) throw Error('Wrong icon links');
        const result = {};
        for (const url of [small, large, link('apple-touch-icon')]) {
            const response = await fetch(url, {cache:'no-store'});
            if (!response.ok || !url.startsWith(location.href)) throw Error('Missing local icon');
            const blob = await response.blob(), image = await createImageBitmap(blob);
            const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
            const digest = Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('');
            result[url.slice(location.href.length)] = [image.width, image.height, digest];
            image.close();
        }
        return result;
    }""")
    assert icons == {name: [size, size, sha256(files[name]).hexdigest()]
                     for name, size in ICONS.items()}, 'Stale or incorrect offline icons'


def board_copies(author, responder, state, topics=1, replies=1):
    for page, kind, count in ((author, '.topic', topics), (responder, '.response', replies)):
        expect(page.locator(kind+' > .row .copy-state')).to_have_text([state]*count, timeout=12000)
        expect(page.locator('#messages .copy-state')).to_have_count(count)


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
    for icon in ICONS:
        assert prior[icon] != release[icon], f'{icon} did not change in the release'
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
    expect(a.locator('#messages .copy-state')).to_have_count(0)
    offline_icons(a, prior)
    a.context.set_offline(False)
    print('PASS incomplete 2.10.0 installation kept 2.9.0 usable offline with pending posts and original icons')

    web.sites['pair'] = (release, False)
    for page in pages:
        upgrade_and_open_offline(page, base, old_key, new_key)
        offline_icons(page, release)
        first.open_room(page, board)
        expect(page.locator(START)).to_be_visible()
        first.enter(page, '#title [data-act=info]')
        expect(page.locator('#sheet [data-act=group-new]')).to_be_visible()
        page.click('#dismiss')
        assert first.counts(page) == [1, 1]
    expect(a.locator('.response')).to_have_count(0)
    expect(b.locator('.response')).to_contain_text('I have the proof.')
    expect(b.locator('.topic h3')).to_have_count(1)
    # Even the first topic, already on both 2.9.0 profiles, has no local
    # evidence until the other profile next offers its inventory.
    board_copies(a, b, SAVED, topics=2)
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
    board_copies(a, b, REPORTED, topics=2)
    assert not errors, errors
    print('PASS two 2.9.0 profiles reopened offline on 2.10.0 with refreshed icons and local-only evidence, then exchanged edits and copy reports')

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
        expect(page.locator(meeting.CONNECT)).to_be_visible()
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
    expect(ash.locator(meeting.CONNECT)).to_be_visible()
    expect(ash.locator('#messages .copy-state')).to_have_count(0)
    offline_icons(ash, prior)
    separate()
    ash.context.set_offline(False)
    web.sites['group'] = (release, False)
    choices = ((ash, 'Mira'), (mira, 'Ash'))
    for page, name in choices:
        upgrade_and_open_offline(page, base, old_key, new_key)
        offline_icons(page, release)
        first.open_room(page, room)
        expect(page.locator('#conversation-name')).to_contain_text(groups.TITLE)
        first.enter(page, meeting.CONNECT)
        expect(page.locator(meeting.CHOOSE).filter(has_text=name)).to_be_visible()
        page.click('#dismiss')
    separate()
    board_copies(ash, mira, SAVED)
    for page in guests:
        page.context.set_offline(False)
    meeting.confirm(*choices, room, separate, images=True)
    for page in guests:
        groups.assert_reply(page, groups.TOPIC, groups.NOTE)
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
    board_copies(ash, mira, REPORTED)
    groups.reply(mira, groups.LATER, groups.REPLY)
    board_copies(ash, mira, REPORTED, replies=2)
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
    board_copies(ash, mira, REPORTED, replies=2)
    assert not errors, errors
    print('PASS 2.9.0 board survived a failed upgrade. Two guests reconnected on 2.10.0 without the organizer and retained copy reports offline.')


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
