"""Run npm run build:web, then python3 -Bu browser-tests/help-window.py.

Two local test sites, two Forum profiles and an isolated volunteer window.
Use CHROMIUM to override the Playwright executable. No external services.
"""
from contextlib import contextmanager
from functools import partial
import os
from pathlib import Path
from queue import Empty, Queue
import re
from subprocess import DEVNULL, PIPE, Popen
from tempfile import TemporaryDirectory
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import Error, expect, sync_playwright

import guest
from client import fits
from meet import ROOT, cold, first, service


def clean(page):
    assert page.evaluate("""async () => !(
        window.unexpectedCredentials || location.hash || location.search ||
        localStorage.length || sessionStorage.length ||
        (await indexedDB.databases()).length || (await caches.keys()).length ||
        (await navigator.serviceWorker.getRegistrations()).length
    )"""), 'Unexpected helper storage or setup link left in the address bar.'
    assert not page.context.cookies()
    text = page.evaluate("""() => document.body.innerText + Array.from(
        document.querySelectorAll('input,textarea'), el => el.value).join(' ')""")
    assert all(value not in text for value in (*guest.ui.PRIVATE, guest.TOPIC, guest.REPLY))
    fits(page)


@contextmanager
def window(browser, sites):
    # Do not log the capability, invitations, replies or comparison codes.
    startup = Queue()
    with browser.new_context(viewport={'width': 320, 'height': 568}, reduced_motion='reduce') as ctx, \
            Popen(['node', 'research/help-window.mjs', '--no-browser', '--test-sites'],
                  cwd=ROOT, stdin=DEVNULL, stdout=PIPE, stderr=DEVNULL, text=True) as proc:
        def read():
            for line in proc.stdout:
                if re.fullmatch(r'http://127\.0\.0\.1:\d+/#setup=[\w-]{43}', line.strip()):
                    startup.put(line.strip())
            startup.put(None)

        reader = Thread(target=read, daemon=True)
        reader.start()
        try:
            try:
                link = startup.get(timeout=12)
            except Empty:
                raise TimeoutError('Volunteer window failed to start.') from None
            assert link, 'Volunteer process exited before launch.'
            base, launch = link.split('#setup=')
            errors, posted = [], []
            page = ctx.new_page()
            page.set_default_timeout(15000)
            page.on('pageerror', lambda _: errors.append('script'))
            page.on('websocket', lambda _: errors.append('socket'))
            page.add_init_script("""{
                const send = window.fetch;
                window.fetch = function(input, options) {
                    if ((options?.credentials ?? input?.credentials) !== 'omit')
                        window.unexpectedCredentials = true;
                    return send.apply(this, arguments);
                };
            }""")

            def observe(request):
                if request.method == 'GET' and request.url == base and not posted:
                    return
                posted.append(request)

            ctx.on('request', observe)
            try:
                with page.expect_response(lambda r: r.url == base+'control') as claim:
                    page.goto(link)
                assert claim.value.status == 200
                result = claim.value.json()
                assert set(result) == {'token'} and re.fullmatch(r'[\w-]{43}', result['token'])
                assert result['token'] != launch
            except Error:
                raise RuntimeError('Could not open the private volunteer window.') from None
            page.evaluate("document.documentElement.style.fontSize='200%'")
            expect(page.locator('#stop')).to_be_visible()
            clean(page)
            for field, site in zip(('#first-site', '#second-site'), sites):
                page.fill(field, site.rstrip('/'))
            first.enter(page, '#make-tickets')
            for n in (1, 2):
                field = page.locator(f'#ticket-{n}')
                expect(field).to_be_hidden()
                more = page.locator('#seats summary').nth(n-1)
                more.press('Enter')
                expect(field).to_be_visible()
                assert field.evaluate('el => el.readOnly && el.value.startsWith("FG1.")')
                more.press('Enter')
                expect(field).to_be_hidden()
            clean(page)
            yield page, posted
            assert proc.wait(timeout=18) == 0, 'Volunteer did not stop cleanly.'
            assert not errors and len(posted) > 1, 'Unexpected helper traffic or script failure.'
            assert posted[0].post_data_json == {'action': 'claim'}
            hidden = (launch, result['token'], *guest.ui.PRIVATE, guest.TOPIC, guest.REPLY)
            for i, req in enumerate(posted):
                assert req.method == 'POST' and req.url == base+'control'
                assert req.headers.get('authorization') == 'Bearer '+(result['token'] if i else launch)
                assert req.headers.get('content-type') == 'application/json'
                assert 'cookie' not in req.headers
                assert all(value not in req.post_data for value in hidden)
        finally:
            if proc.poll() is None:
                proc.kill()
            reader.join(timeout=3)


@contextmanager
def volunteer(browser, sites):
    # Same interface as guest.volunteer. The two callers use the original
    # guest.check unchanged, including both independent code comparisons.
    with window(browser, sites) as (page, posted):
        def receive(*labels):
            values = []
            for label in labels:
                kind, _, seat = label.partition(' ')
                if kind == 'Invite':
                    values.append(page.input_value('#ticket-'+seat))
                elif kind == 'Compare':
                    page.wait_for_function(r'''id => {
                        const code = document.getElementById(id)?.innerText.trim();
                        return /^[A-F0-9]{4}(?:\s+[A-F0-9]{4}){4}$/.test(code);
                    }''', arg='code-'+seat)
                    values.append(page.inner_text('#code-'+seat).strip())
                else:
                    assert label == 'Carrying'
                    page.wait_for_function('''() =>
                        /^[0-9]{6}$/.test(document.getElementById('offer-number')?.innerText.trim())''')
                    expect(page.locator('#stop')).to_be_visible()
                    values.append(page.inner_text('#offer-number').strip())
            clean(page)
            return values

        def send(command):
            if command == 'stop':
                first.enter(page, '#stop')
                expect(page.locator('#finished')).to_be_visible()
                clean(page)
                return
            if command == 'carry':
                carry = page.locator('#carry')
                one, two = (page.locator('#match-'+s) for s in '12')
                assert not one.is_checked() and not two.is_checked()
                expect(carry).to_be_disabled()
                one.check()
                expect(carry).to_be_disabled()
                two.check()
                expect(carry).to_be_enabled()
                one.uncheck()
                expect(carry).to_be_disabled()
                one.check()
                first.enter(page, '#carry')
                print('PASS two explicit and revocable helper comparisons before carrying')
                return

            seat, reply = command.split(' ', 1)
            assert seat in ('1', '2') and reply.startswith('FGR1.')
            if seat == '1':
                page.fill('#reply-2', reply)
                first.enter(page, '#connect-2')
                expect(page.locator('#problem')).to_be_visible()
                assert all(reply not in (req.post_data or '') for req in posted), 'Swapped reply left the helper page.'
                expect(page.locator('#reply-2')).to_be_editable()
                page.fill('#reply-2', 'FGR1.')
                other = page.query_selector('#reply-2')
            else:
                other = page.query_selector('#code-1')
            page.fill('#reply-'+seat, reply)
            first.enter(page, '#connect-'+seat)
            if seat == '1':
                page.focus('#reply-2')
            receive('Compare '+seat)
            assert other.evaluate('el => el.isConnected'), 'The other seat was replaced.'
            if seat == '1':
                assert other.input_value() == 'FGR1.'
                expect(page.locator('#reply-2')).to_be_focused()
                print('PASS wrong seat rejected locally, second reply and focus preserved')
        yield send, receive


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable Python assertions for this test.')
    with patch.dict(os.environ, FORUM_RELAY='1', NATIVE_LAN='1'), \
            service() as left, service() as right, TemporaryDirectory() as folder, \
            sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as helper:
        assert left != right
        with cold.pair(pw, Path(folder), False) as users, \
                patch.object(guest, 'volunteer', partial(volunteer, helper)):
            guest.check(users, (left, right))
        with window(helper, (left, right)) as (page, _):
            page.close()
        print('PASS closing the helper window with pending invitations stops the process')
