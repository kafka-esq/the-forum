"""Follow two independent websites in Chromium. Run npm run build:web first."""
from contextlib import contextmanager, ExitStack
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, fits

first = import_module('return')
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '[data-act=website-boards]'
ONE, TWO = 'Library events', 'Open studio'
TOPIC, NOTE, REPLY = 'Where will we meet?', 'East entrance at six.', 'I can open the doors.'
OTHER = 'Printmaking on Sunday'


@contextmanager
def board(title, public=True):
    with TemporaryDirectory(prefix='Forum board ') as folder:
        env = {**os.environ, 'BOARD_DATA': folder, 'BOARD_TITLE': title, 'PORT': '0',
               'BOARD_ORIGIN': '', 'BOARD_SITE': '', 'BOARD_KEYS': '',
               'BOARD_OPEN': 'yes' if public else '', 'BOARD_FOLLOW': 'yes'}
        proc = subprocess.Popen(['node', 'board/server.mjs'], env=env, cwd=ROOT,
                                stdout=subprocess.PIPE, text=True)
        try:
            line = proc.stdout.readline().strip()
            assert line.startswith('Open http://127.0.0.1:')
            yield line[5:].removesuffix('/example')
        finally:
            if proc.poll() is None:
                proc.terminate()
            proc.wait(timeout=5)
            proc.stdout.close()


def write(page, text, author=None):
    if author:
        page.fill('#name', author)
    page.fill('#message', text)
    page.click('#send')
    expect(page.locator('.copy').filter(has_text=text)).to_have_count(1)


def open_reader(page):
    first.enter(page, ENTRY)
    expect(page.locator('#boards-follow')).to_be_visible()
    fits(page)


def preview(page, address):
    if not page.locator('#boards-url').is_visible():
        first.enter(page, '#boards-follow')
    page.fill('#boards-url', address)
    first.enter(page, '#boards-preview')


def refuse(page, address):
    preview(page, address)
    expect(page.locator('#boards-error')).to_be_visible()
    expect(page.locator('#boards-confirm')).not_to_be_visible()
    fits(page)
    first.enter(page, '#boards-back')


def follow(page, address, title):
    preview(page, address)
    expect(page.locator('#boards-confirm')).to_be_visible()
    expect(page.locator('#sheet-body')).to_contain_text(title)
    fits(page)
    first.enter(page, '#boards-confirm')
    expect(page.locator('.boards-topic').filter(has_text=title)).to_have_count(1)
    fits(page)


def thread(page, text):
    card = page.locator('.boards-topic').filter(has_text=text)
    card.locator('.boards-open').click()
    expect(page.locator('.boards-post').filter(has_text=text).first).to_be_visible()
    fits(page)


def exercise(browser, base, sites):
    a, b, private = sites
    author = browser.new_page()
    author.goto(a)
    write(author, TOPIC, 'Lee')
    author.click('.reply')
    write(author, NOTE)
    author.goto(b)
    write(author, OTHER, 'Lee')
    author.goto('about:blank')

    page = browser.new_context(viewport={'width': 320, 'height': 740}, reduced_motion='reduce').new_page()
    page.context.set_default_timeout(10000)
    # A cookie does not distinguish loopback ports. Its absence on a feed
    # request must come from the reader choosing not to send credentials.
    page.context.add_cookies([{'url': a, 'name': 'test_session', 'value': 'local-only'}])
    errors, reads = [], []
    page.context.on('weberror', lambda e: errors.append(str(e.error)))
    page.on('request', lambda r: reads.append(r) if not r.url.startswith(base) else None)
    page.goto(base)
    page.wait_for_function('!!navigator.serviceWorker.controller')
    open_reader(page)
    for key in ['Close', 'Escape']:
        first.enter(page, '#boards-follow')
        page.fill('#boards-url', 'https://discarded.example.org')
        if key == 'Close':
            page.click('#dismiss')
        else:
            page.keyboard.press('Escape')
        expect(page.locator('#website-boards')).to_have_count(0)
        open_reader(page)
    # Never turn an invitation, credential or URL containing a secret into
    # an outbound request, even one with its path or fragment stripped.
    for url in [a+'/posts', a+'/?code=secret', a+'/#join=secret', a+'?', a+'#',
                a.replace('://', '://guest@'), a.replace('://', '://x:secret@'),
                'http://example.invalid', 'file:///tmp/board']:
        refuse(page, url)
    assert not reads
    refuse(page, private)
    assert any(r.url.startswith(private+'/feed') for r in reads)
    print('PASS invalid addresses stayed local, private board refused without a code prompt')

    def altered(route):
        data = author.request.get(a+'/feed').json()
        data['posts'][1]['name'] = 'Someone else'
        route.fulfill(headers={'access-control-allow-origin': '*'}, json=data)

    page.route(a+'/feed*', lambda route: route.fulfill(status=302, headers={
        'access-control-allow-origin': '*', 'location': b+'/feed?after=0'}), times=1)
    refuse(page, a)
    assert not any(r.url.startswith(b+'/') for r in reads)
    page.route(a+'/feed*', altered, times=1)
    refuse(page, a)
    expect(page.locator('.boards-topic')).to_have_count(0)
    follow(page, a+'/', ONE)
    follow(page, b, TWO)
    expect(page.locator('.boards-topic')).to_have_count(2)
    assert first.counts(page) == [0, 0]
    print('PASS rejected a changed byline, followed two public boards without creating a peer identity')

    thread(page, TOPIC)
    link = page.locator('.boards-post').filter(has_text=NOTE).locator('a.boards-reply')
    rows = author.request.get(a+'/posts').json()
    target = rows['posts'][1]['event']['id']
    expect(link).to_have_attribute('href', a+'/#reply='+rows['room']+'.'+target)
    with page.context.expect_page() as tab:
        link.click()
    popup = tab.value
    expect(popup.locator('#reply-'+target+' #message')).to_have_value('')
    assert popup.evaluate('!window.opener && !document.referrer')
    expect(popup.locator('#audience')).to_contain_text('Anyone can read')
    assert author.request.get(a+'/posts').json()['total'] == 2
    write(popup, REPLY, 'Jo')
    popup.close()
    saved = author.request.get(a+'/posts').json()['posts']
    assert len(saved) == 3 and saved[-1]['event']['parent'] == target
    assert author.request.get(b+'/posts').json()['total'] == 1
    expect(page.locator('.boards-post').filter(has_text=REPLY)).to_have_count(0)
    first.enter(page, '#boards-back')
    first.enter(page, '#boards-refresh')
    expect(page.locator('#boards-refresh')).to_be_enabled()
    thread(page, TOPIC)
    expect(page.locator('.boards-post').filter(has_text=REPLY)).to_have_count(1)
    assert first.counts(page) == [0, 0]
    print('PASS explicit public reply at the correct source, nested parent preserved on manual refresh')

    # A live site can change its board without changing origin. A second,
    # healthy board must still refresh while this first one stays pinned.
    first.enter(page, '#boards-back')
    author.goto(b)
    update = 'Bring tracing paper.'
    write(author, update)
    author.goto('about:blank')
    replacement = author.request.get(b+'/feed').json()
    page.route(a+'/feed*', lambda route: route.fulfill(
        headers={'access-control-allow-origin': '*'}, json=replacement), times=1)
    first.enter(page, '#boards-refresh')
    expect(page.locator('.boards-topic').filter(has_text=update)).to_have_count(1)
    expect(page.locator('.boards-topic').filter(has_text=TOPIC)).to_have_count(1)
    expect(page.locator('.boards-topic')).to_have_count(3)
    expect(page.locator('#boards-error')).to_contain_text(a)
    print('PASS replacement board refused while an independent board still updated')

    assert all(any(r.url.startswith(site+'/feed') for r in reads) for site in sites)
    for r in reads:
        assert r.method == 'GET' and not r.post_data
        assert any(re.fullmatch(re.escape(site)+r'/feed(?:\?after=\d+)?', r.url) for site in sites)
        headers = r.all_headers()
        # On a blocked CORS response Chromium can report an empty Referer.
        assert not headers.get('referer') and not {'authorization', 'cookie'} & headers.keys()
    # A second tab keeps its own already-verified view while the first
    # removes a board offline. Its later refresh cannot restore that board.
    stale = page.context.new_page()
    earlier = []
    stale.on('request', lambda r: earlier.append(r.url) if r.url.startswith(a+'/feed') else None)
    # Miss the removal broadcast. The preflight storage check must still hold.
    stale.add_init_script("window.BroadcastChannel=undefined")
    notified = page.context.new_page()
    notified.goto(base)
    open_reader(notified)
    expect(notified.locator('.boards-topic')).to_have_count(3)
    stale.goto(base)
    open_reader(stale)
    expect(stale.locator('.boards-topic')).to_have_count(3)
    before = len(reads)
    page.context.set_offline(True)
    page.reload()
    open_reader(page)
    expect(page.locator('.boards-topic')).to_have_count(3)
    page.select_option('#boards-filter', b)
    expect(page.locator('.boards-topic')).to_have_count(2)
    page.select_option('#boards-filter', '')
    page.fill('#boards-search', REPLY)
    expect(page.locator('.boards-topic')).to_have_count(1)
    thread(page, TOPIC)
    expect(page.locator('.boards-post').filter(has_text=REPLY)).to_have_count(1)
    first.enter(page, '#boards-back')
    first.enter(page, '#boards-manage')
    item = page.locator('.boards-subscription').filter(has_text=ONE)
    item.locator('.boards-remove').click()
    fits(page)
    first.enter(page, '#boards-forget')
    expect(page.locator('#boards-follow')).to_be_visible()
    expect(page.locator('.boards-subscription').filter(has_text=ONE)).to_have_count(0)
    page.reload()
    open_reader(page)
    expect(page.locator('.boards-topic')).to_have_count(2)
    thread(page, OTHER)
    expect(page.locator('.boards-post')).to_have_count(1)
    assert len(reads) == before
    print('PASS credential-free reads, offline restart, filter, reply search, removal and 320px layout')
    page.context.set_offline(False)
    expect(notified.locator('#website-boards')).to_have_count(0)
    first.enter(stale, '#boards-refresh')
    expect(stale.locator('#website-boards')).to_have_count(0)
    assert not earlier
    stale.reload()
    open_reader(stale)
    expect(stale.locator('.boards-topic')).to_have_count(2)
    expect(stale.locator('.boards-topic').filter(has_text=TOPIC)).to_have_count(0)
    author.close()
    assert not errors, errors
    print('PASS removal closed the other reader and a tab missing the broadcast made no request to the removed board')


def run():
    assert (WEB/'index.html').is_file(), 'Run npm run build:web first'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as site, \
            ExitStack() as stack, sync_playwright() as pw:
        Thread(target=site.serve_forever, daemon=True).start()
        stack.callback(site.shutdown)
        sources = [stack.enter_context(board(name, public)) for name, public in
                   ((ONE, True), (TWO, True), ('Invitation only', False))]
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            exercise(browser, 'http://127.0.0.1:'+str(site.server_port)+'/', sources)
        finally:
            browser.close()


if __name__ == '__main__':
    run()
