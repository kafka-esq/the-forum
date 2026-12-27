"""Miss the activation claim during two first visits, then reopen offline.

Run python3 -Bu browser-tests/worker-claim.py [website/web]. Only a temporary
copy of the generated worker is changed. The browser and app stay unmodified.
"""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
import sys
from tempfile import TemporaryDirectory
from threading import Event, Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, assert_offline_app
from meet import cold, first
from relay import card


def run(pw, root, web):
    staged = copytree(web, root/'site')
    worker = staged/'sw.js'
    source = worker.read_text()
    claim = 'await self.clients.claim();'
    assert claim in source, 'Check the activation fixture against the current worker'
    worker.write_text(source.replace(claim, '// Miss the initial activation claim.', 1))

    release = Event()

    class Handler(Quiet):
        def do_GET(self):
            # Neither welcome page can start under an already active worker.
            if self.path == '/sw.js' and not release.wait(20):
                return self.send_error(503)
            super().do_GET()

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(staged))) as server:
        base = f'http://127.0.0.1:{server.server_port}/'
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with cold.pair(pw, root, False) as (friend, main):
                friend.goto(base)
                first.register(friend, first.HOST)
                invitation, code = card(friend)
                guest = main.context.new_page()
                guest.set_default_timeout(12000)
                loads, errors = [], []
                guest.on('pageerror', lambda err: errors.append(type(err).__name__))
                for page in main, guest:
                    page.add_init_script("""if (location.protocol === 'http:')
                        window.startedWithoutWorker = !navigator.serviceWorker.controller;""")
                    page.on('domcontentloaded', lambda p: loads.append(p) if p.url.startswith(base) else None)
                main.goto(base)
                expect(main.locator('#nickname')).to_be_visible()
                main.fill('#nickname', 'Unsubmitted name')
                guest.on('domcontentloaded', lambda p: release.set() if p.url.startswith(base) else None)
                first.welcome(guest, base, invitation)
                main.wait_for_function('navigator.serviceWorker.controller !== null')
                assert loads.count(main) == loads.count(guest) == 1
                for page in main, guest:
                    assert page.evaluate('window.startedWithoutWorker')
                    assert page.evaluate('navigator.serviceWorker.controller.scriptURL') == base+'sw.js'
                expect(main.locator('#nickname')).to_have_value('Unsubmitted name')
                print('PASS both initially uncontrolled welcome pages recovered without reloading')

                first.register(guest, first.GUEST)
                expect(guest.locator('#sheet .pair-code')).to_have_text(code)
                assert first.counts(guest) == [1, 0]
                first.enter(guest, '#sheet [data-act=add-card]')
                expect(guest.locator('#sheet-title')).to_have_text('Contact saved')
                ids = cold.public_ids(guest)
                assert ids[1:] == cold.public_ids(friend)
                guest.close()
                assert not errors, errors
        finally:
            release.set()
            server.shutdown()

    with cold.pair(pw, root, True) as (_, main):
        response = main.goto(base)
        assert response and response.ok and response.from_service_worker
        assert_offline_app(main)
        expect(main.locator(first.ROOMS)).to_have_count(2)
        assert cold.public_ids(main) == ids and first.counts(main) == [1, 1]
        print('PASS saved profile and approved contact reopened offline after browser and server exit')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/worker-claim.py [website/web]')
    web = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else WEB
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        run(pw, Path(temp), web)
