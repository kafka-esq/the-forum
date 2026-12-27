"""Run from the source root with an optional path to a compiled Common Room executable."""
from contextlib import contextmanager, ExitStack
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright, expect


def local_ports():
    """Choose six unused contiguous loopback ports without involving user profiles."""
    with ExitStack() as sockets:
        for _ in range(32):
            try:
                first = sockets.enter_context(socket.socket())
                first.bind(('127.0.0.1', 0))
                base = first.getsockname()[1]
                if base > 65529:
                    continue
                for n in range(1, 6):
                    sockets.enter_context(socket.socket()).bind(('127.0.0.1', base + n))
                return base
            except OSError:
                sockets.close()
        raise RuntimeError('Cannot reserve demo ports.')


@contextmanager
def demo(home, port):
    cmd = [str(Path(sys.argv[1]).resolve())] if len(sys.argv) > 1 else ['node', 'peer.mjs']
    env = dict(os.environ, RELAY_HOME=home, RELAY_WEB_PORT=str(port), RELAY_PEER_PORT=str(port + 3))
    with subprocess.Popen([*cmd, 'demo'], env=env, stdout=subprocess.PIPE, text=True) as process:
        try:
            urls = []
            while len(urls) < 3:
                line = process.stdout.readline()
                if not line:
                    raise RuntimeError('Demo stopped during startup.')
                match = re.search(r'http://127\.0\.0\.1:\d+/#key=[\w-]+', line)
                if match:
                    urls.append(match[0])
            yield urls
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)


def open_tab(browser, url, errors):
    page = browser.new_context(viewport={'width': 1280, 'height': 820}).new_page()
    page.set_default_timeout(9000)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(url)
    page.wait_for_selector('#write')
    assert '#' not in page.url
    return page


def send(page, text):
    page.fill('#write', text)
    page.click('#deliver')
    expect(page.locator('#write')).to_have_value('')
    expect(page.locator('#messages')).to_contain_text(text.splitlines()[0])


def room(page, key):
    page.click('#list [data-act=open][data-key="' + key + '"]')


def private_to(page, name):
    page.locator('#list [data-act=open][data-key^="dm:"]').filter(has_text=name).click()


def check_private_cache(page, secret, dm, draft):
    data = page.evaluate('JSON.stringify(localStorage)')
    assert all(value not in data for value in [secret, dm, draft, '"private"', 'dm:'])
    assert 'Windbreak' in data and 'Willow path' in data
    paths = page.evaluate('''async()=>{
      const paths=[];
      for(const key of await caches.keys()) {
        for(const r of await (await caches.open(key)).keys())paths.push(new URL(r.url).pathname);
      }
      return paths;
    }''')
    assert '/' in paths and '/advanced.html' in paths
    assert all('/api/' not in path for path in paths)


def run(browser, home):
    errors = []
    port = local_ports()
    dm, draft = 'Only Alice sees the lantern', 'Private draft about tea'
    with demo(home, port) as urls:
        sam, alice, bob = [open_tab(browser, url, errors) for url in urls]
        sam.bring_to_front()
        # Subscribe directly. Polling a JavaScript string can trigger a
        # CSP violation in Chromium even when the worker is already active.
        sam.evaluate("""async () => {
            const sw = navigator.serviceWorker;
            if (sw.controller) return;
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(Error('No controlling worker')), 9000);
                sw.addEventListener('controllerchange', () => {
                    clearTimeout(timer);
                    if (sw.controller) resolve();
                    else reject(Error('Worker lost control'));
                }, {once:true});
            });
        }""")
        assert sam.evaluate('!localStorage.length')
        sam.click('#me [data-act=appearance]')
        sam.click('[data-act=accent][data-key=lake]')
        for field, choice in [('scheme', 'dark'), ('scale', '1.12'), ('density', 'compact'), ('appearance', 'plain')]:
            sam.select_option('[data-pref=' + field + ']', choice)
        sam.click('#sheet [data-act=close]')
        sam.reload()
        expect(sam.locator('#write')).to_be_visible()
        for field, choice in [('accent', 'lake'), ('scheme', 'dark'), ('density', 'compact'), ('appearance', 'plain')]:
            expect(sam.locator('html')).to_have_attribute('data-' + field, choice)
        expect(sam.locator('.scenery')).to_be_hidden()
        assert sam.evaluate("document.documentElement.style.getPropertyValue('--scale')==='1.12'")
        assert alice.evaluate("!localStorage.getItem('cr-appearance')")
        print('PASS custom appearance persisted locally across reload')

        expect(sam.locator('#audience')).to_have_text('All 3 group members can read this')
        expect(sam.locator('#write')).to_have_attribute('aria-describedby', 'conversation-name audience send-hint')
        sam.click('#title [data-act=info]')
        expect(sam.locator('#sheet-body')).to_contain_text('Each link between devices is encrypted')
        sam.click('#dismiss')
        send(sam, 'Windbreak at the trailhead')
        assert 'Windbreak' not in sam.evaluate('JSON.stringify(localStorage)')
        alice.bring_to_front()
        expect(alice.locator('#messages')).to_contain_text('Windbreak')
        alice.click('#messages [data-act=post-actions]')
        alice.click('#sheet [data-act=save]')
        expect(alice.locator('#list [data-act=saved]')).to_contain_text('1 saved')
        room(alice, 'gear')
        alice.click('#list [data-act=saved]')
        alice.click('#sheet [data-act=jump]')
        expect(alice.locator('#messages')).to_contain_text('Windbreak')
        expect(alice.locator('#messages .post')).to_be_focused()
        room(alice, 'gear')
        send(alice, 'Willow path\nThe bridge is open.')
        sam.bring_to_front()
        room(sam, 'gear')
        expect(sam.locator('.topic h3')).to_have_text('Willow path')
        sam.click('.topic [data-act=reply]')
        expect(sam.locator('#audience')).to_have_text('All 3 group members can read this')
        expect(sam.locator('#replying')).to_contain_text('Willow path')
        send(sam, 'Thanks for checking.')
        expect(sam.locator('.topic .response')).to_contain_text('Thanks for checking.')
        alice.bring_to_front()
        expect(alice.locator('.topic .response')).to_contain_text('Thanks for checking.')
        sam.bring_to_front()
        sam.fill('#search', 'windbreak')
        sam.click('.search-result')
        expect(sam.locator('#messages .post')).to_be_focused()
        sam.fill('#search', '')
        print('PASS chat propagation, saved jump, board topic and reply, search')

        sam.click('#me [aria-label=Settings]')
        sam.check('#cache')
        sam.click('#dismiss')
        sam.fill('#write', 'Unsent group draft')
        private_to(sam, 'Alice')
        expect(sam.locator('#audience')).to_have_text('Private · End-to-end encrypted')
        sam.click('#title [data-act=info]')
        expect(sam.locator('#sheet-body')).to_contain_text('Approved mailboxes can see both IDs')
        expect(sam.locator('#sheet-body')).to_contain_text('They cannot read the text')
        sam.click('#dismiss')
        send(sam, dm)
        sam.fill('#write', draft)
        alice.bring_to_front()
        expect(alice.locator('#list .badge')).to_have_text('1')
        private_to(alice, 'Sam')
        expect(alice.locator('#messages')).to_contain_text(dm)
        expect(alice.locator('#list .badge')).to_have_count(0)
        bob.bring_to_front()
        expect(bob.locator('#messages')).to_contain_text('Windbreak')
        assert dm not in bob.locator('body').inner_text()
        sam.bring_to_front()
        expect(sam.locator('#messages .post-info')).to_contain_text('Delivered')
        secret = urls[0].split('#key=')[1]
        check_private_cache(sam, secret, dm, draft)
        print('PASS opt-in storage, private delivery and unread marker, no private text or credential in persistent browser cache')
        alice.context.close()
        bob.context.close()

    expect(sam.locator('#dm-retry')).to_be_visible(timeout=10000)
    expect(sam.locator('#write')).to_have_count(0)
    assert dm not in sam.content() and draft not in sam.content()
    sam.get_by_role('button', name='Read saved group rooms').click()
    expect(sam.locator('#me')).to_contain_text('Offline copy', timeout=10000)
    expect(sam.locator('#audience')).to_contain_text('Saved group copy')
    expect(sam.locator('#messages')).to_contain_text('Windbreak')
    expect(sam.locator('#write')).to_have_value('Unsent group draft')
    assert dm not in sam.content() and draft not in sam.content()
    assert not sam.locator('#list [data-key^="dm:"]').count()
    expect(sam.locator('#deliver')).to_be_disabled()
    sam.fill('#write', 'After the outage')
    sam.reload()
    sam.wait_for_selector('#write, [data-act=offline-copy]')
    if sam.locator('[data-act=offline-copy]').is_visible():
        sam.click('[data-act=offline-copy]')
    expect(sam.locator('#write')).to_have_value('After the outage')
    expect(sam.locator('#deliver')).to_be_disabled()
    check_private_cache(sam, secret, dm, draft)
    print('PASS offline reload, no stale direct messages, draft recovery without auto-send')

    with demo(home, port) as urls:
        sam.goto(urls[0])
        expect(sam.locator('#write')).to_have_value('After the outage')
        expect(sam.locator('#deliver')).to_be_enabled()
        expect(sam.locator('#audience')).to_have_text('All 3 group members can read this')
        assert '#' not in sam.url
        expect(sam.locator('#messages .post')).to_have_count(1)
        sam.click('#deliver')
        expect(sam.locator('#messages .post')).to_have_count(2)
        expect(sam.locator('#messages')).to_contain_text('After the outage')
        sam.click('#me [aria-label=Settings]')
        sam.uncheck('#cache')
        sam.click('#dismiss')
        assert sam.evaluate("Object.keys(localStorage).every(k=>k==='cr-appearance')")
        print('PASS new session authorization, explicit send and shared storage opt-out')
    assert not errors, errors


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as fresh, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, fresh)
        finally:
            browser.close()
