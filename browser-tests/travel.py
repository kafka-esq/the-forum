"""Move one disposable offline identity through the independent Python client.

Build with npm run build:web. On POSIX, run with Python, Playwright, libsodium
and cryptography installed. CHROMIUM may name a local Chromium executable.
"""
from functools import partial
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import pty
import re
import select
import subprocess
import sys
from tempfile import TemporaryDirectory
import termios
from threading import Thread
from time import monotonic

from playwright.sync_api import expect, sync_playwright
from client import WEB, Quiet, click, fits, post
from direct import launch_options, loopback_fixture
from interop import receive
from together import first

TRAVEL = Path(__file__).resolve().parents[1] / 'interop' / 'travel.py'
OWNER, FRIEND = 'River', 'Élise'
HELLO = 'Have you seen the new proof?'
TOPIC = 'Corrections for Thursday'
COMMENT = 'Could you change the last caption?'
REPLY = 'Yes, I changed the café name.'
AFTER = 'The caption looks good now.'
DRAFT = 'Keep this unfinished thought private.'


def no_secret(key, text):
    assert ''.join(key.split()).lower() not in ''.join(text.split()).lower()


def cli(path, key, *args, reply=None, rejected=False):
    # Only enter the recovery key through a terminal with echo disabled.
    # Keep secrets out of argument lists, inherited environment and test logs.
    master, slave = pty.openpty()
    try:
        cmd = [sys.executable, '-B', TRAVEL, path, *args]
        with subprocess.Popen(cmd, stdin=slave, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, start_new_session=True) as proc:
            try:
                output = bytearray()
                prompts = [(b'Recovery key: ', key)]
                if reply is not None:
                    prompts.append((b'Reply: ', reply))
                deadline = monotonic() + 15
                for index, (prompt, value) in enumerate(prompts):
                    while prompt not in output:
                        ready = select.select([proc.stdout], [], [], max(0, deadline - monotonic()))[0]
                        assert ready, 'Timed out waiting for terminal prompt'
                        data = os.read(proc.stdout.fileno(), 8192)
                        assert data, 'The offline client exited before prompting'
                        output.extend(data)
                    if index == 0:
                        assert not termios.tcgetattr(slave)[3] & termios.ECHO
                    os.write(master, (value+'\n').encode())
                output.extend(proc.communicate(timeout=15)[0])
            finally:
                if proc.poll() is None:
                    proc.kill()
        text = output.decode()
        assert proc.returncode == (1 if rejected else 0), 'Unexpected offline client result'
        no_secret(key, text)
        assert 'Traceback' not in text
        return text
    finally:
        os.close(master)
        os.close(slave)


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


def cleared(page, key):
    page.wait_for_function('!document.querySelector("#travel-key,#travel-secret,#travel-file")')
    # Check even hidden markup and form values after cancellation or approval.
    values = page.evaluate("""() => JSON.stringify([document.documentElement.innerHTML,
        Array.from(document.querySelectorAll('input,textarea'),el=>el.value),
        localStorage,sessionStorage,location.href,history.state])""")
    no_secret(key, values)


def dismiss(page, key):
    page.keyboard.press('Escape')
    expect(page.locator('#sheet')).to_be_hidden()
    cleared(page, key)


def backup(page, path):
    page.set_viewport_size({'width': 320, 'height': 640})

    def create():
        settings(page)
        first.enter(page, '#sheet [data-act=travel-backup]')
        expect(page.locator('#travel-create')).to_be_disabled()
        page.check('#travel-consent')
        first.enter(page, '#travel-create')
        key = page.locator('#travel-key').text_content().strip()
        assert re.fullmatch(r'[A-F0-9]{8}( [A-F0-9]{8}){7}', key)
        assert page.locator('#travel-key').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        expect(page.locator('#travel-download')).to_be_disabled()
        fits(page)
        return key

    abandoned = create()
    old_key = page.query_selector('#travel-key')
    dismiss(page, abandoned)
    assert old_key.text_content() == ''
    key = create()
    assert key != abandoned
    page.check('#travel-saved')
    with page.expect_download() as event:
        first.enter(page, '#travel-download')
    download = event.value
    assert download.suggested_filename == 'The-Forum-Profile.forum'
    download.save_as(path)
    raw = path.read_bytes()
    assert raw.startswith(b'CRB1\n')
    assert not any(s.encode() in raw for s in (OWNER, FRIEND, HELLO, TOPIC, COMMENT, DRAFT, key))
    first.enter(page, '#travel-check')
    review(page, path, key, posts=3)
    expect(page.locator('#travel-install')).to_have_count(0)
    dismiss(page, key)
    print('PASS canceled export cleared the key, fresh encrypted download checked on the original profile')
    return key


def review(page, path, key, *, posts):
    page.set_input_files('#travel-file', path)
    field = page.locator('#travel-secret')
    assert field.evaluate("el=>el.type==='password' && !!el.labels.length && el.autocomplete==='off'")
    field.fill(key)
    if posts is None:
        first.enter(page, '#travel-review')
        expect(page.locator('#problem')).to_be_visible()
        assert not page.locator('#travel-install').count()
        assert not page.locator('#travel-summary').count()
    else:
        field.press('Enter')
        expect(page.locator('#travel-summary')).to_contain_text(OWNER)
        expect(page.locator('#travel-summary')).to_contain_text(f'1 contact · 0 groups · {posts} posts')
        cleared(page, key)
        assert HELLO not in page.locator('#sheet').inner_text()
    fits(page)


def try_restore(page, path, key):
    damaged = path.with_name('damaged.forum')
    data = bytearray(path.read_bytes())
    data[-1] ^= 1
    damaged.write_bytes(data)
    wrong = ('0' if key[0] != '0' else '1') + key[1:]
    for candidate, secret in ((damaged, key), (path, wrong)):
        error = cli(candidate, secret, 'show', rejected=True)
        assert all(s not in error for s in (OWNER, FRIEND, HELLO, TOPIC, COMMENT, REPLY))
        first.enter(page, '[data-act=travel-restore]')
        review(page, candidate, secret, posts=None)
        password, picked = page.query_selector('#travel-secret'), page.query_selector('#travel-file')
        dismiss(page, secret)
        assert password.evaluate('el => !el.value') and picked.evaluate('el => !el.files.length')
        assert first.counts(page) == [0, 0]
    first.enter(page, '[data-act=travel-restore]')
    review(page, path, key, posts=4)
    expect(page.locator('#travel-install')).to_be_disabled()
    dismiss(page, key)
    page.reload()
    expect(page.locator('#nickname')).to_be_visible()
    assert first.counts(page) == [0, 0]
    print('PASS wrong key, damaged archive and canceled review kept the new browser empty offline')


def move(a, b, fresh, folder, base):
    for page, name in ((a, OWNER), (b, FRIEND)):
        first.register(page, name)
    first.enter(a, '#client [data-act=invite]:visible')
    b.goto(base+'#join='+a.locator('#outgoing').input_value())
    first.complete(a, b, True)
    post(a, HELLO)
    expect(b.locator('.bubble')).to_have_text(HELLO)
    chat = a.locator(first.ROOMS+'[aria-current=true]').get_attribute('data-key')
    board = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
    for page in (a, b):
        first.open_room(page, board)
    post(a, TOPIC)
    expect(b.locator('.topic h3')).to_have_text(TOPIC)
    first.enter(b, '.topic > [data-act=reply]')
    post(b, COMMENT)
    expect(a.locator('.response .body')).to_have_text(COMMENT)
    parent = a.locator('.response').get_attribute('id').removeprefix('post-')
    for page in (a, b, fresh):
        page.context.set_offline(True)
        page.reload()
    before = public_card(a)
    first.open_room(a, board)
    a.fill('#write', DRAFT)
    original, updated, update = folder/'before.forum', folder/'after.forum', folder/'reply.txt'
    key = backup(a, original)
    first.open_room(a, board)
    expect(a.locator('#write')).to_have_value(DRAFT)
    a.context.close()
    # Deliberately select the wrong test file on an occupied browser.
    # Real contacts should receive only the encrypted update, never a backup.
    settings(b)
    first.enter(b, '#sheet [data-act=travel-backup]')
    first.enter(b, '#travel-check')
    review(b, original, key, posts=None)
    expect(b.locator('#problem')).to_contain_text('different profile')
    dismiss(b, key)
    assert first.counts(b) == [1, 1]
    frozen = original.read_bytes()
    history = cli(original, key, 'show')
    assert f'Profile: "{OWNER}"' in history and f'Contact: "{FRIEND}"' in history
    assert f'chat | You | "{HELLO}"' in history and f'board | You | "{TOPIC}"' in history
    assert f'{parent} board reply to ' in history and f'| "{FRIEND}" | "{COMMENT}"' in history
    assert DRAFT not in history
    result = cli(original, key, 'reply', updated, '--to', parent, '--update', update, reply=REPLY)
    ident = re.search(r'Saved reply ([\w-]{43})', result)
    assert ident and frozen == original.read_bytes()
    sealed, shared = updated.read_bytes(), update.read_bytes()
    assert sealed.startswith(b'CRB1\n') and sealed[5:29] != frozen[5:29]  # fresh nonce
    assert shared.startswith(b'CRP2.') and REPLY.encode() not in shared + sealed
    assert f'{ident[1]} board reply to {parent} | You | "{REPLY}"' in cli(updated, key, 'show')
    print('PASS Python read the same conversation, signed a nested reply and preserved the original file')

    try_restore(fresh, updated, key)
    first.enter(fresh, '[data-act=travel-restore]')
    review(fresh, updated, key.lower().replace(' ', ''), posts=4)
    assert first.counts(fresh) == [0, 0]
    fresh.check('#travel-confirm')
    first.enter(fresh, '#travel-install')
    expect(fresh.locator('#sheet')).to_be_hidden()
    expect(fresh.locator(first.ROOMS)).to_have_count(2)
    cleared(fresh, key)
    fresh.reload()
    expect(fresh.locator(first.ROOMS)).to_have_count(2)
    assert public_card(fresh) == before and first.counts(fresh) == [1, 1]
    first.open_room(fresh, chat)
    expect(fresh.locator('.bubble')).to_have_text(HELLO)
    for page in (fresh, b):
        first.open_room(page, board)
        expect(page.locator('#write')).to_have_value('')
        if page == b:
            for _ in range(2):
                receive(b, update)
        expect(page.locator('.response .body')).to_have_text([COMMENT, REPLY])
        expect(page.locator('#post-'+ident[1]+' .branch-parent')).to_contain_text(COMMENT)
        fits(page)
    first.enter(fresh, '.response[data-depth="2"] [data-act=reply]')
    post(fresh, AFTER)
    click(fresh, 'info', '#title')
    click(fresh, 'pack', '#sheet')
    with fresh.expect_download() as entry:
        click(fresh, 'download', '#sheet')
    entry.value.save_as(folder/'later.txt')
    receive(b, folder/'later.txt')
    expect(b.locator('.response .body')).to_have_text([COMMENT, REPLY, AFTER])
    assert first.counts(b) == [1, 1]
    print('PASS restored offline at phone width, identical signed card and rooms, Python and browser replies accepted once')


def trial():
    assert (WEB/'index.html').is_file(), 'Run npm run build:web first'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as server, \
            sync_playwright() as pw, TemporaryDirectory() as tmp:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        pages, errors = [], []
        try:
            base = f'http://127.0.0.1:{server.server_port}/'
            for width in (1080, 1050, 320):
                ctx = browser.new_context(viewport={'width':width, 'height':790}, reduced_motion='reduce')
                ctx.add_init_script(loopback_fixture)
                page = ctx.new_page()
                page.set_default_timeout(12000)
                page.on('pageerror', lambda e: errors.append(type(e).__name__))
                page.goto(base)
                page.wait_for_function('navigator.serviceWorker.controller !== null')
                pages.append(page)
            move(*pages, Path(tmp), base)
            assert not errors, 'Unexpected error in a browser client'
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    # Playwright debug traces could include form values.
    os.environ.pop('PWDEBUG', None)
    os.environ.pop('DEBUG', None)
    trial()
