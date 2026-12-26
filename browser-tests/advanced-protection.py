"""Check advanced personal controls in separate tabs against disposable peers."""
import os
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop import demo, local_ports, open_tab, room, send


TOPIC = 'Meet at the old workshop'
DRAFT = 'Is this still happening?'
PERSONAL = 'Our private plans'
ANOTHER = 'The north gate is open'


def view(context, url, errors):
    page = context.new_page()
    page.set_default_timeout(10000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url.replace('/#', '/advanced.html#'))
    expect(page.locator('#my-feed')).to_be_visible()
    return page


def board(page):
    page.click('[data-room=gear]')
    expect(page.locator('#feed')).to_contain_text(TOPIC)


def mute(page):
    page.click('#feed [data-details]')
    page.click('#modbody [data-memory=mute]')
    expect(page.locator('#feed')).not_to_contain_text(TOPIC)


def unmute(page):
    page.click('#my-feed')
    page.click('#feed-nav [data-view=muted]')
    page.click('#feed [data-memory=unmute]')
    expect(page.locator('[data-memory=unmute]')).to_have_count(0)
    board(page)


def protected(page):
    expect(page.locator('#feed')).not_to_contain_text(TOPIC)
    expect(page.locator('#replying')).to_contain_text('Reply unavailable')
    expect(page.locator('#message')).to_have_value(DRAFT)
    expect(page.locator('#send')).to_be_disabled()
    expect(page.locator('#modal')).to_be_hidden()
    assert TOPIC not in page.content()


def run(browser, home):
    errors = []
    requests = []
    with demo(home, local_ports()) as urls:
        alice = open_tab(browser, urls[1], errors)
        send(alice, ANOTHER)
        room(alice, 'gear')
        send(alice, TOPIC)
        context = browser.new_context(viewport={'width': 1280, 'height': 810})
        first = view(context, urls[0], errors)
        first.on('request', lambda req: requests.append('post') if req.url.endswith('/api/post') else None)
        first.click('#about')
        first.check('#keep-offline')
        board(first)
        first.click('#feed [data-reply]')
        first.fill('#message', DRAFT)
        first.click('#feed [data-details]')
        expect(first.locator('.eventtext')).to_contain_text(TOPIC)
        second = view(context, urls[0], errors)
        board(second)
        mute(second)
        protected(first)
        first.press('#message', 'Control+Enter')
        first.evaluate("document.getElementById('composer').requestSubmit()")
        expect(first.locator('#toast')).to_contain_text('Choose another reply')
        assert not requests
        first.reload()
        first.click('[data-room=gear]')
        protected(first)
        first.click('[data-room=runs]')
        expect(first.locator('#feed')).to_contain_text(ANOTHER)
        first.click('[data-room=gear]')
        unmute(second)
        expect(first.locator('#replying')).to_contain_text(TOPIC)
        expect(first.locator('#send')).to_be_enabled()
        expect(first.locator('#message')).to_have_value(DRAFT)
        print('PASS mute closes a signed post and guards an unfinished reply through refresh, reload and undo')

        # Pause one tab's API access while its sibling can still save a
        # filtered browser copy. No server request should send the draft.
        first.route('**/api/state', lambda route: route.abort())
        expect(first.locator('#offline')).to_contain_text('Offline copy')
        mute(second)
        protected(first)
        assert TOPIC not in first.evaluate('JSON.stringify(localStorage)')
        unmute(second)
        expect(first.locator('#replying')).to_contain_text(TOPIC)
        expect(first.locator('#send')).to_be_disabled()
        second.click('#about')
        second.uncheck('#keep-offline')
        expect(first.locator('#loading')).to_contain_text('No offline copy')
        expect(first.locator('#app')).to_be_hidden()
        assert TOPIC not in first.content()
        assert not requests
        first.unroute('**/api/state')
        expect(first.locator('#my-feed')).to_be_visible()
        print('PASS an offline tab respects a mute, undo and offline opt-out in a live tab')

        for page in [first, second]:
            page.get_by_role('button', name='Private message Alice').click()
        first.fill('#dm-message', PERSONAL)
        first.click('#private-label')
        expect(first.locator('#pause-form')).to_be_visible()
        second.click('#private-label')
        second.click('#pause-submit')
        expect(first.locator('#pause-form')).to_have_count(0)
        expect(first.locator('#private-label')).to_have_text('Resume mail')
        expect(first.locator('#dm-message')).to_have_value(PERSONAL)
        expect(first.locator('#composer')).to_be_hidden()
        assert PERSONAL not in first.evaluate('JSON.stringify(localStorage)')
        first.click('#private-label')
        expect(first.locator('#pause-form')).to_contain_text('seven days')
        first.click('#pause-submit')
        expect(second.locator('#private-label')).to_have_text('Pause mail')
        expect(first.locator('#dm-message')).to_have_value(PERSONAL)
        print('PASS a second tab can pause and resume without a stale prompt or a public draft')

        board(first)
        board(second)
        mute(second)
        expect(first.locator('#feed')).not_to_contain_text(TOPIC)
        # Inspect every DOM insertion, including transient paints.
        first.evaluate("""target=>{
          window.reshown=false;
          new MutationObserver(records=>{
            if(records.some(r=>[...r.addedNodes].some(n=>n.textContent.includes(target))))window.reshown=true;
          }).observe(document.getElementById('feed'),{childList:true,subtree:true});
          location.hash='key=expired';
        }""", TOPIC)
        expect(first.locator('#loading')).to_contain_text('locked')
        expect(first.locator('#app')).to_be_hidden()
        assert not first.evaluate('window.reshown')
        assert PERSONAL not in first.content() and TOPIC not in first.content()
        assert not requests
        assert not errors, errors
        context.close()
        alice.context.close()
        print('PASS changing access never repaints hidden posts or private mail while locking')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as home, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, home)
        finally:
            browser.close()
