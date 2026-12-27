"""Pass extracted older and newer website web/ directories, in that order.
Checks same-origin upgrades from version 2.10 onwards.

Exercise an interrupted upgrade, retry and first encrypted backup of an
existing profile. Restore into an empty, separately cached browser offline.
"""
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import click, fits, post
from direct import launch_options
from together import first
from update import App, UPDATE, shells


previous = import_module('web-upgrade')
drafts = import_module('cold-start')


def settings(page):
    if page.locator('#title [data-act=back]').is_visible():
        first.enter(page, '#title [data-act=back]')
    click(page, 'settings', '#me')


def public_card(page):
    settings(page)
    first.enter(page, '#sheet [data-act=card]')
    signed = page.locator('#outgoing').input_value()
    assert signed.startswith('CRC2.')
    first.enter(page, '#dismiss')
    return signed


def snapshot(page, chat, board, *, restored=False):
    """Compare signed public identity, room keys and exact post IDs, never private keys."""
    assert first.counts(page) == [1, 1]
    expect(page.locator(first.ROOMS)).to_have_count(2)
    card = public_card(page)
    reported = previous.SAVED if restored else previous.REPORTED
    first.open_room(page, chat)
    expect(page.locator('.bubble')).to_have_text(first.HELLO)
    expect(page.locator('#messages .copy-state')).to_have_text(reported)
    chat_id = page.locator('#messages article').get_attribute('id')
    first.open_room(page, board)
    expect(page.locator('.topic')).to_have_count(2)
    thread = page.locator('.topic').filter(has_text=first.TOPIC)
    expect(thread.locator('.response .body')).to_have_text(first.NOTE)
    expect(thread.locator('.response .row b')).to_have_text(first.GUEST)
    expect(thread.locator('.copy-state')).to_have_text(reported)
    pending = page.locator('.topic').filter(has_text=first.LATER)
    expect(pending.locator('.copy-state')).to_have_text(previous.SAVED)
    ids = page.locator('#messages article').evaluate_all('nodes=>nodes.map(n=>n.id).sort()')
    assert len(ids) == 3 and len(set(ids + [chat_id])) == 4
    return card, chat_id, ids


def backup(page, path):
    settings(page)
    first.enter(page, '#sheet [data-act=travel-backup]')
    page.check('#travel-consent')
    first.enter(page, '#travel-create')
    secret = page.locator('#travel-key').text_content().strip()
    assert re.fullmatch(r'[A-F0-9]{8}( [A-F0-9]{8}){7}', secret)
    fits(page)
    page.check('#travel-saved')
    with page.expect_download() as event:
        first.enter(page, '#travel-download')
    event.value.save_as(path)
    assert path.read_bytes().startswith(b'CRB1\n')
    return secret


def restore(browser, base, release, errors, path, secret):
    # Install a clean shell, then close the only tab before starting offline.
    clean = previous.profile(browser, 1000, errors)
    clean.goto(base)
    clean.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
    expect(clean.locator('#nickname')).to_be_visible()
    assert first.counts(clean) == [0, 0]
    context = clean.context
    context.set_offline(True)
    clean.close()
    fresh = context.new_page()
    fresh.on('pageerror', lambda e: errors.append(type(e).__name__))
    fresh.set_default_timeout(12000)
    fresh.goto(base)
    previous.offline_icons(fresh, release)
    first.enter(fresh, '[data-act=travel-restore]')
    fresh.set_input_files('#travel-file', path)
    fresh.locator('#travel-secret').fill(secret)
    first.enter(fresh, '#travel-review')
    expect(fresh.locator('#travel-summary')).to_contain_text(first.HOST)
    expect(fresh.locator('#travel-summary')).to_contain_text('1 contact · 0 groups · 4 posts')
    assert first.counts(fresh) == [0, 0]
    fresh.check('#travel-confirm')
    first.enter(fresh, '#travel-install')
    expect(fresh.locator('#sheet')).to_be_hidden()
    expect(fresh.locator(first.ROOMS)).to_have_count(2)
    fresh.reload()
    return fresh


def check(web, browser, old, new):
    prior, old_key = shells(old, 'browser')[0]
    release, new_key = shells(new, 'browser')[0]
    assert old_key != new_key
    web.sites = {'profile': (prior, False)}
    base = f'http://127.0.0.1:{web.server_port}/profile/'
    errors = []
    a, b = [previous.profile(browser, w, errors) for w in (375, 1000)]
    for page, name in ((a, first.HOST), (b, first.GUEST)):
        page.goto(base)
        page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
        first.register(page, name)
    first.enter(a, '#client [data-act=invite]:visible')
    b.goto(base+'#join='+a.locator('#outgoing').input_value())
    first.complete(a, b, True)
    post(a, first.HELLO)
    expect(b.locator('.bubble')).to_have_text(first.HELLO)
    expect(a.locator('#messages .copy-state')).to_have_text(previous.REPORTED, timeout=12000)
    chat = a.locator(first.ROOMS+'[aria-current=true]').get_attribute('data-key')
    board = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
    for page in (a, b):
        first.open_room(page, board)
    post(a, first.TOPIC)
    expect(b.locator('.topic h3')).to_have_text(first.TOPIC)
    first.enter(b, '.topic > [data-act=reply]')
    post(b, first.NOTE)
    expect(a.locator('.response .body')).to_have_text(first.NOTE)
    previous.board_copies(a, b, previous.REPORTED)
    b.context.close()
    a.context.set_offline(True)
    a.reload()
    first.open_room(a, board)
    post(a, first.LATER)
    before = snapshot(a, chat, board)
    # Test the capabilities of the supplied old build. 2.10 predates
    # backups and 2.11 predates opt-in drafts. 2.12 already has both.
    has_drafts = b'id="remember-drafts"' in prior['index.html']
    has_backup = b"'travel-backup'" in prior['index.html']
    if has_drafts:
        settings(a)
        checkbox = a.locator('#remember-drafts')
        expect(checkbox).not_to_be_checked()
        checkbox.check()
        expect(checkbox).to_be_enabled()
        first.enter(a, '#dismiss')
        first.open_room(a, board)
        first.enter(a, '.response [data-act=reply]')
        a.fill('#write', drafts.DRAFT)
        expect(a.locator('#web-draft-status')).to_contain_text('Draft saved here')
        drafts.check_draft(a)

    a.context.set_offline(False)
    web.sites['profile'] = (release, True)
    assert a.evaluate(UPDATE) == 'redundant'
    a.context.set_offline(True)
    a.reload()
    assert 'common-room-shell:'+base+':'+old_key in a.evaluate('caches.keys()')
    previous.offline_icons(a, prior)
    assert snapshot(a, chat, board) == before
    if has_drafts:
        drafts.check_draft(a)
    settings(a)
    expect(a.locator('#sheet #remember-drafts')).to_have_count(int(has_drafts))
    expect(a.locator('#sheet [data-act=travel-backup]')).to_have_count(int(has_backup))
    first.enter(a, '#dismiss')
    print('PASS interrupted installation kept the previous version usable offline with original identity, chat, board and pending post')

    a.context.set_offline(False)
    web.sites['profile'] = (release, False)
    previous.upgrade_and_open_offline(a, base, old_key, new_key)
    previous.offline_icons(a, release)
    assert snapshot(a, chat, board) == before
    if has_drafts:
        drafts.check_draft(a)
    settings(a)
    expect(a.locator('#sheet [data-act=travel-backup]')).to_have_count(1)
    if has_drafts:
        expect(a.locator('#sheet #remember-drafts')).to_be_checked()
    elif b'id="remember-drafts"' in release['index.html']:
        expect(a.locator('#sheet #remember-drafts')).not_to_be_checked()
    first.enter(a, '#dismiss')
    with TemporaryDirectory() as folder:
        path = Path(folder)/'snapshot.forum'
        secret = backup(a, path)
        a.context.close()
        print('PASS same-origin upgrade preserved copy reports and produced an encrypted backup offline')
        fresh = restore(browser, base, release, errors, path, secret)
    # Copy reports belong to the old installation. A restored browser must
    # not imply it has heard from the other peer since the move.
    assert snapshot(fresh, chat, board, restored=True) == before
    if has_drafts:
        expect(fresh.locator('#write')).to_have_value('')
        expect(fresh.locator('#replying')).to_be_hidden()
        settings(fresh)
        expect(fresh.locator('#remember-drafts')).not_to_be_checked()
        first.enter(fresh, '#dismiss')
        first.open_room(fresh, board)
        print('PASS draft and parent persisted through failed and successful upgrades and stayed out of the owner backup')
    first.enter(fresh, '.topic:has-text("'+first.TOPIC+'") > .topic-actions [data-act=reply]')
    post(fresh, first.REPLY)
    fresh.reload()
    first.open_room(fresh, board)
    thread = fresh.locator('.topic').filter(has_text=first.TOPIC)
    expect(thread.locator('.response .body')).to_have_text([first.NOTE, first.REPLY])
    expect(thread.locator('.response .row b')).to_have_text([first.GUEST, 'You'])
    assert public_card(fresh) == before[0]
    fresh.context.close()
    assert not errors, errors
    print('PASS empty offline browser restored original identity, contact and four post IDs, then kept a new reply across reload')


if __name__ == '__main__':
    # Playwright debug logs could contain recovery form values.
    os.environ.pop('PWDEBUG', None)
    os.environ.pop('DEBUG', None)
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
