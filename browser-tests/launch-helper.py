"""Exercise the extracted Linux volunteer launcher without opening the OS browser.

Run from the unpacked portable kit. A local xdg-open fixture hands the private
launch file to Chromium. No POST to a Forum site is needed for this check.
"""
from pathlib import Path
import os
import sys
from subprocess import DEVNULL, PIPE, Popen
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser):
    root = Path(__file__).resolve().parents[1]
    launcher = root/'Help-Two-People.sh'
    assert launcher.is_file() and os.access(launcher, os.X_OK), 'Run from the extracted portable kit.'
    with TemporaryDirectory(prefix="Forum volunteer test ") as folder:
        opener = Path(folder)/'xdg-open'
        opener.write_text('#!/bin/sh\nset -eu\ntest "$#" = 1\nprintf "%s" "$1" > "$TMPDIR/seen"\n')
        opener.chmod(0o700)
        seen = Path(folder)/'seen'
        env = dict(os.environ, PATH=folder+os.pathsep+os.environ['PATH'], TMPDIR=folder, HOME=folder)
        # No supplied arguments, URLs or preferences may reach the app.
        with Popen([str(launcher), '--no-browser', '--test-sites'], cwd=folder, env=env,
                   stdin=DEVNULL, stdout=PIPE, stderr=PIPE) as proc:
            try:
                until = monotonic()+8
                while not seen.exists() or not seen.stat().st_size:
                    assert monotonic()<until and proc.poll() is None, 'Missing private launch file.'
                    sleep(.03)
                raw = seen.read_text()
                uri = urlsplit(raw)
                assert uri.scheme == 'file' and not (uri.netloc or uri.query or uri.fragment)
                file = Path(unquote(uri.path))
                assert file.is_relative_to(folder) and file.name == 'Open.html'
                assert file.stat().st_mode & 0o077 == 0 and file.parent.stat().st_mode & 0o077 == 0
                assert '#setup=' in file.read_text()
                with browser.new_context() as ctx:
                    page = ctx.new_page()
                    page.goto(raw)
                    expect(page.locator('#first-site')).to_be_visible()
                    assert page.evaluate("location.hostname==='127.0.0.1'&&!location.hash&&!location.search")
                    page.fill('#first-site','http://127.0.0.1:8092')
                    page.fill('#second-site','http://127.0.0.1:8093')
                    page.click('#make-tickets')
                    expect(page.locator('#problem')).to_contain_text('HTTPS')
                    page.fill('#first-site','https://first.example')
                    page.fill('#second-site','https://second.example')
                    page.click('#make-tickets')
                    expect(page.locator('#reply-1')).to_be_visible()
                    # A clipboard denial must leave a selectable invitation.
                    page.evaluate("""() => Object.defineProperty(navigator,'clipboard',{value:undefined})""")
                    page.locator('.copy').first.click()
                    expect(page.locator('#ticket-1')).to_be_focused()
                    assert page.locator('#ticket-1').evaluate(
                        't=>t.value.length>0 && t.selectionStart===0 && t.selectionEnd===t.value.length')
                    expect(page.locator('#ticket-2')).to_be_hidden()
                    page.click('#stop')
                    expect(page.locator('#finished')).to_be_visible()
                out, err = proc.communicate(timeout=8)
                assert proc.returncode==0 and b'#setup=' not in out+err and b'FG1.' not in out+err
                assert not file.parent.exists(), 'Launch file was not removed on exit.'
                print('PASS extracted launcher, private handoff, no argument forwarding, manual copy and cleanup')
            finally:
                if proc.poll() is None:
                    proc.kill()


if __name__=='__main__':
    if not __debug__ or not sys.platform.startswith('linux'):
        raise SystemExit('Use Linux with Python assertions enabled.')
    with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
        check(browser)
