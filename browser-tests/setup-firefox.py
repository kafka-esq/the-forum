"""First use of the downloaded HTML in two disposable Firefox profiles.

Run python3 -Bu browser-tests/setup-firefox.py [client.html] with Playwright Firefox.
"""
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def exercise(engine, root, url, blocked):
    # Real Firefox storage policy. Do not replace IndexedDB or the app code.
    prefs = {'network.cookie.cookieBehavior': 2, 'network.cookie.cookieBehavior.pbmode': 2} if blocked else {}
    with engine.launch_persistent_context(
            user_data_dir=str(root), firefox_user_prefs=prefs,
            viewport={'width': 1440, 'height': 768}, reduced_motion='reduce') as ctx:
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        errors = []
        page.on('pageerror', lambda err: errors.append(type(err).__name__))
        page.set_default_timeout(10000)
        page.goto(url)
        if blocked:
            # A DOM-visible message below the fold was previously easy to miss.
            alert = page.get_by_role('alert').filter(has_text=re.compile('storage', re.I))
            expect(alert).to_be_in_viewport(ratio=0.9)
            retry = page.locator('[data-act=retry-profile]')
            expect(retry).to_be_in_viewport()
            expect(retry).to_be_enabled()
            expect(page.locator('#register')).to_be_hidden()
            print('PASS Firefox refused storage, the explanation and retry were on screen')
        else:
            page.locator('#nickname').click()
            page.keyboard.type('River')
            submit = page.get_by_role('button', name='Continue', exact=True)
            expect(submit).to_be_enabled()
            submit.click()
            greeting = page.locator('.empty h2')
            expect(greeting).to_contain_text('River')
            expect(greeting).to_be_in_viewport()
            expect(page.locator('#register')).to_have_count(0)
            # A second visit must start at the greeting even if larger text
            # pushes the rest of the invitation controls below the fold.
            page.add_init_script("""document.addEventListener('DOMContentLoaded', () => {
                document.documentElement.style.fontSize = '200%';
            });""")
            for width in (810, 320):
                page.set_viewport_size({'width': width, 'height': 810})
                page.reload()
                expect(greeting).to_contain_text('River')
                expect(page.locator('html')).to_have_css('font-size', '32px')
                expect(greeting).to_be_in_viewport(ratio=0.9)
            print('PASS Firefox mouse registration, saved name and greeting at double text size')
        assert not errors, errors


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/setup-firefox.py [client.html]')
    file = Path(sys.argv[1]) if len(sys.argv) == 2 else Path(__file__).resolve().parents[1]/'Common-Room-Client.html'
    assert file.is_file()
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        for state in ('allowed', 'blocked'):
            exercise(pw.firefox, Path(temp)/state, file.resolve().as_uri(), state == 'blocked')
