"""Run from the source root with Python Playwright, OpenSSL and optionally a packaged executable."""
from base64 import b64encode
from contextlib import contextmanager, ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright
from desktop import local_ports, open_tab, private_to, room, send

ROOT = Path(__file__).resolve().parents[1]
LOOPBACK = '127.0.0.1'


def test_certificate(folder):
    """Allow exactly this test server key in a fresh browser. Do not change OS trust."""
    cert, key = folder/'test.pem', folder/'key.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt',
                    'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1',
                    '-subj', '/CN='+LOOPBACK, '-addext', 'subjectAltName=IP:'+LOOPBACK,
                    '-keyout', key, '-out', cert], check=True, capture_output=True)
    pem = subprocess.check_output(['openssl', 'x509', '-in', cert, '-pubkey', '-noout'])
    der = subprocess.check_output(['openssl', 'pkey', '-pubin', '-outform', 'DER'], input=pem)
    pin = b64encode(sha256(der).digest()).decode()
    return cert, key, pin


@contextmanager
def peer(cmd, env, folder):
    with subprocess.Popen([*cmd, 'start'], cwd=folder, env=env, stdout=subprocess.PIPE,
                          text=True) as proc:
        try:
            for line in proc.stdout:
                match = re.search(r'http://127\.0\.0\.1:\d+/#key=[\w-]{43}', line)
                if match:
                    yield match[0]
                    return
            raise RuntimeError('Peer stopped before opening a control window.')
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=10)


def setup(folder, cert, key):
    base = local_ports()
    env = {k: v for k, v in os.environ.items() if not k.startswith('FORUM_')}
    cmd = [str(Path(sys.argv[1]).resolve())] if len(sys.argv) > 1 else ['node', str(ROOT/'peer.mjs')]
    peers = [dict(env, RELAY_HOME=str(folder/name), RELAY_WEB_PORT=str(base+i),
                  RELAY_PEER_PORT=str(base+2+i)) for i, name in enumerate(['Ivy', 'Rowan'])]
    address = LOOPBACK+':'+str(base+4)
    peers[0].update(FORUM_LINK_ADDRESS=address, FORUM_LINK_CERT=str(cert),
                    FORUM_LINK_KEY=str(key), FORUM_DEVICE_LIMIT='2')

    def cli(index, *args):
        subprocess.run([*cmd, *args], cwd=folder, env=peers[index], check=True,
                       stdout=subprocess.DEVNULL, timeout=15)
    cli(0, 'init', 'Ivy', LOOPBACK)
    cli(1, 'init', 'Rowan', LOOPBACK)
    cli(0, 'invite', 'group.invite.json', 'Rowan.address.json')
    organizer = json.loads((folder/'group.invite.json').read_text())['organizer']
    for i in range(2):
        cli(i, 'join', 'group.invite.json', organizer)
    return cmd, peers, 'https://'+address, organizer


def devices(host):
    host.bring_to_front()
    if host.locator('#sheet').is_visible():
        host.click('#dismiss')
    host.click('#me [aria-label=Settings]')
    host.click('[data-act=devices]')


def fits(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for dialog in page.locator('dialog[open]').all():
        assert dialog.evaluate('el=>el.scrollWidth<=el.clientWidth')


def qr_link(host, origin):
    devices(host)
    host.click('[data-act=link-new]')
    canvas = host.locator('canvas#link-qr, #link-qr canvas')
    expect(canvas).to_be_visible()
    host.locator('details').filter(has=host.locator('#link-url')).locator('summary').click()
    expect(host.locator('#link-url')).not_to_be_editable()
    url = host.locator('#link-url').input_value()
    assert re.fullmatch(re.escape(origin)+r'/#link=[\w-]{43}', url)
    # The host only needs a QR encoder. Use the repository's local decoder
    # as a stand-in for the phone camera and read the rendered PNG itself.
    if not host.evaluate("typeof window.jsQR === 'function'"):
        host.add_script_tag(path=str(ROOT/'node_modules/jsqr/dist/jsQR.js'))
    decoded = canvas.evaluate("""async el => {
      const image = new Image();
      image.src = el.toDataURL('image/png');
      await image.decode();
      const canvas = document.createElement('canvas');
      const w = canvas.width = image.naturalWidth, h = canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      return window.jsQR(ctx.getImageData(0,0,w,h).data,w,h)?.data;
    }""")
    assert decoded == url
    return decoded


def verify_storage(phone, forbidden, active):
    # Do not put any capability into test output. None belongs in a persistent
    # copy, a service-worker entry, navigation history or a query string.
    assert phone.evaluate(r"""async ({forbidden,active}) => {
      const values = Object.values(sessionStorage);
      const tokens = values.filter(v=>/^[\w-]{43}$/.test(v));
      if (values.length !== Number(active) || tokens.length !== Number(active) || forbidden.some(f=>values.includes(f))) return false;
      const persistent = JSON.stringify([localStorage,history.state,location.href]);
      if ([...forbidden,...tokens].some(s=>persistent.includes(s))) return false;
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          const url = new URL(req.url);
          if (url.hash || url.search || url.pathname.startsWith('/api/') || req.headers.has('authorization'))
            return false;
        }
      }
      return true;
    }""", {'forbidden': forbidden, 'active': active})


def confirm_protection(page, action):
    page.click(f'#sheet [data-act={action}]')
    expect(page.locator('#sheet-body')).to_contain_text('Rowan')
    fits(page)
    page.click('#sheet [data-act=protect-confirm]')
    expect(page.locator('#sheet')).to_be_hidden()


def linked_mute(host, phone, other, reply):
    # A phone and the original computer share one account. Their composers
    # are separate. The phone's choice must also reach a draft already open.
    draft = 'Unfinished reply on the computer'
    host.bring_to_front()
    host.locator('.post').filter(has_text=reply).locator('[data-act=post-actions]').click()
    host.click('#sheet [data-act=reply]')
    host.fill('#write', draft)
    expect(host.locator('#replying')).to_contain_text(reply)
    phone.bring_to_front()
    phone.locator('.post').filter(has_text=reply).locator('[data-act=post-actions]').click()
    confirm_protection(phone, 'mute')
    expect(phone.locator('#messages')).not_to_contain_text(reply)
    host.bring_to_front()
    expect(host.locator('#replying')).to_contain_text('Reply unavailable')
    expect(host.locator('#replying')).not_to_contain_text(reply)
    expect(host.locator('#messages')).not_to_contain_text(reply)
    expect(host.locator('#write')).to_have_value(draft)
    expect(host.locator('#deliver')).to_be_disabled()
    host.press('#write', 'Enter')
    expect(host.locator('#write')).to_have_value(draft)
    other.bring_to_front()
    expect(other.locator('#messages')).to_contain_text(reply)
    expect(other.locator('#messages')).not_to_contain_text(draft)

    host.bring_to_front()
    host.click('#me [aria-label=Settings]')
    host.click('#sheet [data-act=protections]')
    confirm_protection(host, 'unmute')
    expect(host.locator('#messages')).to_contain_text(reply)
    expect(host.locator('#replying')).to_contain_text(reply)
    expect(host.locator('#write')).to_have_value(draft)
    expect(host.locator('#deliver')).to_be_enabled()
    host.click('#replying [data-act=cancel-reply]')
    host.click('#sheet [data-act=change-reply]')
    host.fill('#write', '')
    phone.bring_to_front()
    expect(phone.locator('#messages')).to_contain_text(reply)
    expect(phone.locator('#messages')).not_to_contain_text(draft)
    print('PASS linked mute blocks a stale desktop reply and owner undo restores both views and the draft')


def linked_pause(host, phone, other, dm):
    pending = 'Private update while paused'
    phone.click('#title [data-act=info]')
    confirm_protection(phone, 'pause')
    expect(phone.locator('#audience')).to_contain_text('Incoming mail paused')
    other.bring_to_front()
    send(other, pending)
    host.bring_to_front()
    private_to(host, 'Rowan')
    expect(host.locator('#audience')).to_contain_text('Incoming mail paused')
    expect(host.locator('#messages')).to_contain_text(dm)
    expect(host.locator('#messages')).not_to_contain_text(pending)
    host.click('#title [data-act=info]')
    confirm_protection(host, 'resume-mail')
    expect(host.locator('#messages')).to_contain_text(pending, timeout=15000)
    expect(host.locator('.post').filter(has_text=pending)).to_have_count(1)
    phone.bring_to_front()
    expect(phone.locator('#audience')).not_to_contain_text('Incoming mail paused')
    expect(phone.locator('#messages')).to_contain_text(pending)
    expect(phone.locator('.post').filter(has_text=pending)).to_have_count(1)
    print('PASS linked pause keeps older messages and desktop resume delivers pending mail on both screens')
    return pending


def run(browser, folder, cert, key):
    cmd, peers, origin, organizer = setup(folder, cert, key)
    errors = []
    with ExitStack() as stack:
        host_url, other_url = [stack.enter_context(peer(cmd, env, folder)) for env in peers]
        host, other = [open_tab(browser, url, errors) for url in [host_url, other_url]]
        phone = browser.new_page(viewport={'width': 375, 'height': 812},
                                 is_mobile=True, has_touch=True)
        phone.set_default_timeout(10000)
        phone.on('pageerror', lambda e: errors.append(str(e)))
        url = qr_link(host, origin)
        forbidden = [url.split('#link=')[1], host_url.split('#key=')[1]]
        # Review the real QR image in the standalone client. An unrelated
        # private-network service or lookalike hostname must never open.
        phone.goto((ROOT/'Common-Room-Client.html').as_uri())
        phone.click('[data-act=link-peer]')
        for wrong in [url.replace('https:', 'http:'), url.replace('127.0.0.1','127.0.0.1.example.test'),
                      url.replace('127.0.0.1','8.8.8.8'), url.replace('/#link=', '/extra#link=')]:
            phone.fill('#private-url',wrong)
            phone.click('#paste-link button')
            expect(phone.locator('#problem')).to_be_visible()
            expect(phone.locator('#open-device')).to_have_count(0)
        photo = host.locator('#link-qr').screenshot()
        phone.click('[data-act=scan-link]')
        phone.set_input_files('#handoff-file',{'name':'local.png','mimeType':'image/png','buffer':photo})
        expect(phone.locator('#open-device')).to_be_visible()
        assert phone.locator('#open-device').get_attribute('href') == url
        assert phone.url.startswith('file:')
        fits(phone)
        with phone.expect_popup() as opened:
            phone.click('#open-device')
        phone=opened.value
        phone.set_default_timeout(10000)
        phone.on('pageerror', lambda e: errors.append(str(e)))
        expect(phone.locator('[data-act=link-request]')).to_be_visible()
        assert phone.url == origin+'/'
        fits(phone)
        phone.click('[data-act=link-request]')
        expect(phone.locator('#link-code')).to_be_visible()
        code = ''.join(phone.locator('#link-code').inner_text().split())
        assert re.fullmatch(r'\d{6}', code)
        fits(phone)
        expect(phone.locator('#layout')).to_have_count(0)
        verify_storage(phone, forbidden, False)
        host.bring_to_front()
        expect(host.locator('#link-code')).to_be_visible(timeout=10000)
        assert ''.join(host.locator('#link-code').inner_text().split()) == code
        host.click('[data-act=link-approve]')
        phone.bring_to_front()
        expect(phone.locator('#me')).to_contain_text('Ivy', timeout=10000)
        assert phone.url == origin+'/'
        verify_storage(phone, forbidden, True)
        fits(phone)
        print('PASS disposable HTTPS key pin, QR image, matching code, approval and tab-only access')

        # The second client must reuse Ivy's signing identity. Confirm the
        # author on a different peer using the signed post that arrived there.
        room(phone, 'runs')
        expect(phone.locator('#audience')).to_contain_text('2 group members')
        mobile_text = 'From the linked phone'
        send(phone, mobile_text)
        other.bring_to_front()
        expect(other.locator('#messages')).to_contain_text(mobile_text, timeout=12000)
        other.locator('.post').filter(has_text=mobile_text).locator('[data-act=post-actions]').click()
        event = json.loads(other.locator('#sheet pre').text_content())
        assert event['author'] == organizer and event['content'] == mobile_text
        other.click('#dismiss')
        reply = 'Reply from a second peer'
        send(other, reply)
        host.bring_to_front()
        if host.locator('#sheet').is_visible():
            host.click('#dismiss')
        expect(host.locator('#messages .mine')).to_contain_text(mobile_text)
        expect(host.locator('#messages')).to_contain_text(reply)
        phone.bring_to_front()
        expect(phone.locator('#messages')).to_contain_text(reply)
        fits(phone)
        print('PASS two live peers and one linked client share a two-member room and one signing identity')

        linked_mute(host, phone, other, reply)
        phone.fill('#write','Unsent during interruption')
        phone.context.set_offline(True)
        try:
            expect(phone.locator('#link-retry')).to_be_visible(timeout=11000)
            expect(phone.locator('#layout')).to_have_count(0)
            verify_storage(phone, forbidden, True)
        finally:
            phone.context.set_offline(False)
        expect(phone.locator('#layout')).to_be_visible(timeout=12000)
        expect(phone.locator('#write')).to_have_value('Unsent during interruption')
        phone.fill('#write','')
        print('PASS interrupted connection hides messages and restores the draft and existing session')

        other.bring_to_front()
        private_to(other, 'Ivy')
        dm = 'Only Ivy and Rowan see this'
        send(other, dm)
        phone.bring_to_front()
        phone.click('#title [data-act=back]')
        private_to(phone, 'Rowan')
        expect(phone.locator('#messages')).to_contain_text(dm, timeout=10000)
        pending = linked_pause(host, phone, other, dm)
        forbidden.append(pending)
        phone.click('#title [data-act=info]')
        phone.click('#sheet [data-act=settings]')
        phone.check('#cache')
        phone.click('#dismiss')
        phone.fill('#write', 'Personal draft')
        phone.context.set_offline(True)
        try:
            expect(phone.locator('#link-retry')).to_be_visible(timeout=11000)
            expect(phone.locator('#layout')).to_have_count(0)
            verify_storage(phone, [*forbidden, dm, 'Personal draft'], True)
        finally:
            phone.context.set_offline(False)
        expect(phone.locator('#audience')).to_contain_text('Private', timeout=12000)
        expect(phone.locator('#write')).to_have_value('Personal draft')
        print('PASS an outage never switches a private composer into an offline group draft')
        send(phone, 'Private reply from Ivy')
        other.bring_to_front()
        expect(other.locator('#messages')).to_contain_text('Private reply from Ivy')
        phone.bring_to_front()
        phone.click('#title [data-act=back]')
        phone.click('#advanced')
        expect(phone.locator('#members .current')).to_contain_text('Ivy')
        expect(phone.locator('#feed')).to_contain_text(mobile_text)
        expect(phone.locator('#mailbox')).to_be_visible()
        phone.click('#governance')
        expect(phone.locator('#roomname')).to_contain_text('Governance')
        phone.get_by_role('button', name='Private message Rowan').click()
        phone.fill('#dm-message', 'Second personal draft')
        phone.context.set_offline(True)
        try:
            expect(phone.locator('#loading')).to_contain_text('Reconnecting', timeout=11000)
            expect(phone.locator('#app')).to_be_hidden()
            assert dm not in phone.content()
            verify_storage(phone, [*forbidden, dm, 'Second personal draft'], True)
        finally:
            phone.context.set_offline(False)
        expect(phone.locator('#dm-message')).to_have_value('Second personal draft', timeout=12000)
        expect(phone.locator('#dm-message')).to_be_visible()
        expect(phone.locator('#composer')).to_be_hidden()
        print('PASS advanced private reply stays private and resumes in the same conversation')
        phone.click('#simple')
        expect(phone.locator('#me')).to_contain_text('Ivy')
        private_to(phone, 'Rowan')
        expect(phone.locator('#messages')).to_contain_text(dm)
        verify_storage(phone, [*forbidden, dm], True)
        print('PASS private mail in both directions and continued access to governance and mailbox controls')

        devices(host)
        expect(host.locator('[data-act=link-new]')).to_have_count(0)
        host.click('[data-act=link-revoke]')
        expect(host.locator('[data-act=link-new]')).to_be_visible()
        phone.bring_to_front()
        expect(phone.locator('#locked-linked')).to_be_visible(timeout=10000)
        assert all(text not in phone.content() for text in [dm, pending, mobile_text])
        verify_storage(phone, [*forbidden, dm], False)
        expect(phone.locator('#layout')).to_have_count(0)
        phone.reload()
        expect(phone.locator('#locked-linked')).to_be_visible()
        expect(phone.locator('#layout')).to_have_count(0)
        verify_storage(phone, [*forbidden, dm], False)
        host.bring_to_front()
        host.click('#dismiss')
        private_to(host, 'Rowan')
        expect(host.locator('#messages')).to_contain_text(dm)
        phone.goto(origin+'/advanced.html')
        expect(phone.locator('#loading')).to_contain_text('Scan a new device code')
        expect(phone.locator('#unlock-peer')).to_be_hidden()
        assert not errors, 'Unexpected script error while linking a client.'
        print('PASS revocation clears the phone and its tab credential while host access remains independent')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as fresh, sync_playwright() as driver:
        folder = Path(fresh)
        cert, key, pin = test_certificate(folder)
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                         args=['--ignore-certificate-errors-spki-list='+pin])
        try:
            run(browser, folder, cert, key)
        finally:
            browser.close()
