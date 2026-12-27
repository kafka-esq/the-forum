"""Run with Playwright and Chromium. Optional argument: packaged Linux executable."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from desktop import local_ports, open_tab, private_to, room, send
from linked import LOOPBACK, ROOT, peer


def fixture(folder):
    port = local_ports()
    cmd = [str(Path(sys.argv[1]).resolve())] if len(sys.argv) > 1 else ['node', str(ROOT/'peer.mjs')]
    clean = {k: v for k, v in os.environ.items() if not k.startswith('FORUM_')}
    ivy, ash = [dict(clean, RELAY_HOME=str(folder/name), RELAY_WEB_PORT=str(port+i),
                     RELAY_PEER_PORT=str(port+2+i)) for i, name in enumerate(['Ivy', 'Ash'])]

    def cli(env, *args):
        subprocess.run([*cmd, *args], cwd=folder, env=env, check=True, timeout=15,
                       stdout=subprocess.DEVNULL)

    cli(ivy, 'init', 'Ivy', LOOPBACK)
    cli(ash, 'init', 'Ash', LOOPBACK)
    cli(ivy, 'invite', 'group.json', 'Ash.address.json')
    organizer = json.loads((folder/'group.json').read_text())['organizer']
    for env in [ivy, ash]:
        cli(env, 'join', 'group.json', organizer)
    return cmd, ivy, ash, organizer


@contextmanager
def app(cmd, folder, env, *, live=False):
    with subprocess.Popen([*cmd, 'app', '--no-browser'], cwd=folder, env=env,
                          stdout=subprocess.PIPE, text=True) as proc:
        try:
            for line in proc.stdout:
                match = re.fullmatch(r'http://127\.0\.0\.1:\d+/#(key|setup)=[\w-]{43}', line.strip())
                if match:
                    if (match[1] == 'key') != live:
                        raise RuntimeError('Expected the live peer.' if live else 'Expected offline setup.')
                    yield match[0], proc
                    return
            raise RuntimeError('The app did not open.')
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=10)


@contextmanager
def wizard(browser, cmd, folder, env, errors):
    with app(cmd, folder, env) as (url, _):
        context = browser.new_context(viewport={'width': 320, 'height': 760})
        try:
            page = context.new_page()
            page.set_default_timeout(12000)
            page.on('pageerror', lambda e: errors.append(str(e)))
            requests = []
            page.on('request', lambda req: requests.append(urlsplit(req.url)))
            page.goto(url)
            page.wait_for_selector('#open, #name, #backup-passphrase')
            yield page, requests
        finally:
            context.close()


def check_view(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert page.locator('#view').evaluate('v=>v.scrollWidth<=v.clientWidth')
    for field in page.locator('#view input[type="password"]').all():
        assert field.evaluate('el=>el.labels.length>0 && el.labels[0].textContent.trim().length>0')


def check_local(page, requests, phrase):
    assert all(r.hostname == LOOPBACK and not r.query and not r.fragment for r in requests)
    assert '#' not in page.url
    assert page.evaluate('!localStorage.length && !sessionStorage.length && !history.state')
    assert phrase not in page.content()


def install(page, requests, phrase, folder, target, *, drop_reply=False):
    endpoint = page.url + 'setup/restore'
    assert urlsplit(endpoint).hostname == LOOPBACK
    assert not target.exists()
    committed = []

    def lose_reply(route):
        # Let the real local server finish writing the profile, then withhold
        # the reply from the browser. Never retry the installation.
        response = route.fetch(max_redirects=0)
        committed.append((route.request.method, response.status, response.json().get('reviewRestore')))
        route.abort('connectionreset')

    page.check('#restore-confirm')
    if drop_reply:
        page.route(endpoint, lose_reply, times=1)
        with page.expect_event('requestfailed', predicate=lambda req: req.url == endpoint):
            page.press('#restore-install', 'Enter')
        assert committed == [('POST', 200, True)]
    else:
        with page.expect_response(endpoint) as reply:
            page.press('#restore-install', 'Enter')
        assert reply.value.status == 200
    expect(page.locator('#open')).to_be_visible(timeout=12000)
    expect(page.locator('#step')).to_have_text('Offline')
    expect(page.locator('#view')).to_contain_text('Profile restored')
    expect(page.locator('#restore-backup')).to_have_count(0)
    check_local(page, requests, phrase)
    assert sum(r.path == '/setup/restore' for r in requests) == 1
    assert all(r.path == '/' or r.path.startswith('/setup') for r in requests)
    assert all(r.port == urlsplit(page.url).port for r in requests)
    for name in ['identity.json', 'card.json', 'contacts.json', 'events.jsonl', 'mail.enc']:
        assert (target/name).read_bytes() == (folder/'Ivy'/'device'/name).read_bytes(), name

    page.once('dialog', lambda dialog: dialog.accept())
    page.click('#quit')
    expect(page.locator('body')).to_have_attribute('data-page', 'done')


def run(browser, folder):
    cmd, ivy, ash, signer = fixture(folder)
    errors = []
    shared, private = 'The next issue of Field Notes is ready.', 'A note for Ash before the move.'
    phrase = '  café ' + secrets.token_urlsafe(24) + '  '
    with app(cmd, folder, ivy, live=True) as (url, proc):
        owner = open_tab(browser, url, errors)
        send(owner, shared)
        private_to(owner, 'Ash')
        send(owner, private)
        owner.click('#me [aria-label=Settings]')
        owner.locator('[data-act=backup-help]').filter(has_text='Back up or move').click()
        owner.locator('[data-act=backup-next]').filter(has_text='Quit for backup').click()
        assert proc.wait(timeout=10) == 0
        owner.context.close()

    archive = folder/'portable copy.crbackup'
    with wizard(browser, cmd, folder, ivy, errors) as (page, requests):
        expect(page.locator('#backup-passphrase')).to_be_visible()
        expect(page.locator('#restore-backup')).to_have_count(0)
        print('PASS Settings → Quit for backup → ordinary relaunch opens the offline backup form')
        downloads = []
        page.on('download', lambda file: downloads.append(file))
        page.fill('#backup-passphrase', phrase)
        page.fill('#backup-repeat', phrase.strip())
        page.press('#backup-download', 'Enter')
        expect(page.locator('#error')).to_contain_text('match')
        expect(page.locator('#backup-passphrase')).to_have_value('')
        expect(page.locator('#backup-repeat')).to_have_value('')
        assert not downloads and not any(r.path == '/setup/backup' for r in requests)
        print('PASS mismatched passphrases clear both fields without requesting a backup')
        page.fill('#backup-passphrase', phrase)
        page.fill('#backup-repeat', phrase)
        check_view(page)
        with page.expect_download(timeout=15000) as transfer:
            page.press('#backup-download', 'Enter')
        assert transfer.value.suggested_filename.endswith('.crbackup')
        assert len(downloads) == 1
        transfer.value.save_as(archive)
        expect(page.locator('#backup-done')).to_be_visible()
        check_view(page)
        check_local(page, requests, phrase)
        contents = archive.read_bytes()
        assert contents.startswith(b'Common Room backup v1\n')
        assert all(value.encode() not in contents for value in (phrase, signer, shared, private))
        page.click('#check-backup')
        page.set_input_files('#restore-file', archive)
        page.fill('#restore-passphrase', phrase)
        page.click('#restore-preview')
        expect(page.locator('#backup-match')).to_be_visible(timeout=12000)
        expect(page.locator('#restore-install')).to_have_count(0)
        check_local(page, requests, phrase)
        print('PASS keyboard backup download and verification on a narrow screen without installing a copy')

    new_home = folder/'Replacement'
    target = new_home/'device'
    replacement = dict(ivy, RELAY_HOME=str(new_home))
    # A new browser context and fresh data home prevent the original cache
    # or credentials from making the replacement appear to work.
    with wizard(browser, cmd, folder, replacement, errors) as (page, requests):
        expect(page.locator('#backup-device')).to_have_count(0)
        page.press('#restore-backup', 'Enter')
        page.set_input_files('#restore-file', archive)
        page.fill('#restore-passphrase', phrase.strip())
        check_view(page)
        page.press('#restore-preview', 'Enter')
        expect(page.locator('#error')).to_contain_text(re.compile('passphrase', re.I), timeout=12000)
        expect(page.locator('#restore-passphrase')).to_have_value('')
        assert not target.exists()

        for cancel in [True, False]:
            if page.locator('#restore-backup').is_visible():
                page.click('#restore-backup')
            page.set_input_files('#restore-file', archive)
            page.fill('#restore-passphrase', phrase)
            page.press('#restore-preview', 'Enter')
            expect(page.locator('#restore-owner')).to_contain_text('Ivy', timeout=12000)
            expect(page.locator('#restore-members')).to_contain_text('2')
            expect(page.locator('#restore-id')).to_contain_text(signer)
            expect(page.locator('#restore-install')).to_be_disabled()
            check_view(page)
            check_local(page, requests, phrase)
            assert not target.exists()
            if cancel:
                page.click('#back')
                expect(page.locator('#restore-owner')).not_to_be_visible()
                assert not target.exists()
                print('PASS wrong phrase, review of the signed identity and cancellation leave the home fresh')

        install(page, requests, phrase, folder, target)

    lost_home = folder/'LostReply'
    with wizard(browser, cmd, folder, dict(ivy, RELAY_HOME=str(lost_home)), errors) as (page, requests):
        page.click('#restore-backup')
        page.set_input_files('#restore-file', archive)
        page.fill('#restore-passphrase', phrase)
        page.click('#restore-preview')
        expect(page.locator('#restore-id')).to_contain_text(signer, timeout=12000)
        install(page, requests, phrase, folder, lost_home/'device', drop_reply=True)
        print('PASS a lost restore reply still shows the installed profile offline, without a second restore')

    with wizard(browser, cmd, folder, replacement, errors) as (page, requests):
        expect(page.locator('#open')).to_be_visible()
        expect(page.locator('#step')).to_have_text('Offline')
        print('PASS the restored account stays offline across quit and relaunch')
        # Only start Ash after the user has confirmed the move. Nothing should
        # reach Ash until the replacement owner explicitly opens the group.
        with peer(cmd, ash, folder) as ash_url:
            other = open_tab(browser, ash_url, errors)
            private_to(other, 'Ivy')
            expect(other.locator('#messages')).not_to_contain_text(private)
            page.click('#open')
            expect(page.locator('#me')).to_contain_text('Ivy', timeout=12000)
            room(page, 'runs')
            expect(page.locator('#messages')).to_contain_text(shared)
            expect(other.locator('#messages')).to_contain_text(private, timeout=15000)
            expect(other.locator('#messages .post')).to_have_count(1)
            other.context.close()
        assert not errors, 'Unexpected page error during recovery.'
        print('PASS original membership and history restored, pending private mail arrived once after Open')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as root, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, Path(root))
        finally:
            browser.close()
