"""Keyboard-only setup, nested dialogs and returning to a board reply.

Run python3 -Bu browser-tests/focus.py [chromium|firefox|webkit] after build:web.
"""
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
from client import fits

CLIENT = Path(__file__).resolve().parents[1] / 'Common-Room-Client.html'


def activate(page, target, reverse=False):
    # Locator.press() would silently move focus to an unreachable target.
    expect(target).to_be_visible()
    visited = []
    for _ in range(24):
        # Only structural control names, never profile names or post text.
        focused, kind = target.evaluate('''el => {
            const active = document.activeElement;
            return [active === el, active?.dataset?.act || active?.tagName || 'none'];
        }''')
        visited.append(kind)
        if focused:
            expect(target).to_be_in_viewport()
            page.keyboard.press('Enter')
            return
        page.keyboard.press('Shift+Tab' if reverse else 'Tab')
    raise AssertionError(f'Could not reach {target} by keyboard via {visited}')


def returned(page, target):
    expect(page.locator('#sheet')).to_be_hidden()
    # Include the queued native close event and any deferred focus restoration.
    page.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
    expect(target).to_be_focused()
    expect(target).to_be_in_viewport()


def welcome(page):
    field = page.locator('#nickname')
    alert = page.locator('#error')
    for blank in ('', '   '):
        if blank:
            page.keyboard.type(blank)
            expect(alert).to_be_hidden()
        activate(page, page.get_by_role('button', name='Continue', exact=True))
        expect(alert).to_be_visible()
        expect(alert).not_to_be_empty()
        expect(alert).to_be_in_viewport()
        expect(field).to_be_focused()
        expect(field).to_be_in_viewport()
        expect(field).to_have_attribute('aria-invalid', 'true')
        assert 'error' in field.get_attribute('aria-describedby').split()
        fits(page)
    page.keyboard.type('River')
    expect(alert).to_be_hidden()
    assert field.get_attribute('aria-invalid') != 'true'
    assert 'error' not in field.get_attribute('aria-describedby').split()
    activate(page, page.locator('[data-act=demo]'))


def practice(page, narrow):
    if narrow:
        activate(page, page.locator('#title [data-act=back]'))
        current = page.locator('#list [data-act=open][aria-current=true]')
        expect(current).to_be_focused()
        expect(current).to_be_in_viewport()
    settings = page.get_by_role('button', name='Settings', exact=True)
    activate(page, settings)
    expect(page.get_by_role('dialog', name='Settings')).to_be_visible()
    activate(page, page.locator('#sheet [data-act=appearance]'))
    expect(page.get_by_role('dialog', name='Appearance')).to_be_visible()
    expect(page.locator('#sheet-title')).to_be_focused()
    fits(page)
    page.keyboard.press('Escape')
    returned(page, settings)

    activate(page, page.locator('#list [data-act=open]').filter(has_text='Weekend plans'), reverse=True)
    options = page.get_by_role('button', name='Message options', exact=True).nth(1)
    message = options.get_attribute('data-key')
    assert message
    activate(page, options)
    for action in ('Escape', 'Close', 'Reply'):
        dialog = page.get_by_role('dialog', name='Message', exact=True)
        expect(dialog).to_be_visible()
        expect(dialog.locator('[data-message-preview]')).to_have_attribute('data-message-preview', message)
        fits(page)
        if action == 'Escape':
            page.keyboard.press('Escape')
        else:
            activate(page, dialog.get_by_role('button', name=action, exact=True))
        if action != 'Reply':
            returned(page, options)
            # Reopen without tabbing or programmatically refocusing anything.
            page.keyboard.press('Enter')

    editor = page.locator('#write')
    returned(page, editor)
    parent = page.locator('#replying')
    expect(parent).to_have_attribute('data-target', 'shown:' + message)
    text = 'I can meet you there.'
    page.keyboard.type(text)
    cancel = page.get_by_role('button', name='Cancel reply', exact=True)
    activate(page, cancel, reverse=True)
    expect(page.get_by_role('dialog', name='Use your draft as a new topic?')).to_be_visible()
    fits(page)
    page.keyboard.press('Escape')
    returned(page, cancel)
    expect(editor).to_have_value(text)
    expect(parent).to_have_attribute('data-target', 'shown:' + message)
    page.keyboard.press('Enter')
    activate(page, page.get_by_role('button', name='Keep replying', exact=True))
    returned(page, editor)
    expect(editor).to_have_value(text)
    expect(parent).to_have_attribute('data-target', 'shown:' + message)

    # Choosing a different post must not silently move or send the draft.
    other = page.get_by_role('button', name='Message options', exact=True).first
    new_parent = other.get_attribute('data-key')
    assert new_parent and new_parent != message
    activate(page, other, reverse=True)
    activate(page, page.get_by_role('dialog').get_by_role('button', name='Reply', exact=True))
    expect(page.get_by_role('dialog', name='Move your reply?')).to_be_visible()
    expect(page.locator('#sheet-title')).to_be_focused()
    activate(page, page.get_by_role('button', name='Reply here instead', exact=True))
    returned(page, editor)
    expect(editor).to_have_value(text)
    expect(parent).to_have_attribute('data-target', 'shown:' + new_parent)

    activate(page, cancel, reverse=True)
    activate(page, page.get_by_role('button', name='Use as new topic', exact=True))
    returned(page, editor)
    expect(editor).to_have_value(text)
    expect(parent).to_be_hidden()
    expect(page.locator('#messages')).not_to_contain_text(text)
    page.keyboard.press('Control+Enter')
    expect(page.locator('#messages .topic h3').filter(has_text=text)).to_have_count(1)
    expect(editor).to_have_value('')
    fits(page)


def check(browser, width):
    errors = []
    with browser.new_context(viewport={'width': width, 'height': 810}, reduced_motion='reduce') as context:
        page = context.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(7000)
        page.goto(CLIENT.as_uri())
        if width == 320:
            page.evaluate("document.documentElement.style.fontSize='200%'")
            expect(page.locator('html')).to_have_css('font-size', '32px')
        welcome(page)
        practice(page, width == 320)
    assert not errors, errors
    print('PASS keyboard setup, Settings, message options and reply destination at', width)


if __name__ == '__main__':
    name = sys.argv[1] if len(sys.argv) == 2 else 'chromium'
    if not __debug__ or len(sys.argv) > 2 or name not in ('chromium', 'firefox', 'webkit'):
        sys.exit('Use python3 -Bu browser-tests/focus.py [chromium|firefox|webkit]')
    with sync_playwright() as pw:
        path = os.getenv('CHROMIUM') if name == 'chromium' else None
        with getattr(pw, name).launch(executable_path=path) as browser:
            print(name, browser.version)
            for width in (1200, 320):
                check(browser, width)
