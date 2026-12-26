"""A saved contact returns via a new browser tab, with another chat open."""
from functools import partial
from http.server import ThreadingHTTPServer
import os
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, click, fits, post, room
from direct import launch_options, loopback_fixture


CURRENT = '#list [data-act=open][aria-current=true]'
TOPIC = 'Bring extra water on the trail.'


def card(page):
    click(page, 'exchange')
    click(page, 'card', '#sheet')
    code = page.locator('#outgoing').input_value()
    page.click('#dismiss')
    return code


def add(page, base, code):
    page.goto(base+'#join='+code)
    click(page, 'add-card', '#sheet')
    click(page, 'close', '#sheet')
    expect(page.locator('#write')).to_be_visible()
    expect(page.locator('#conversation-name')).not_to_contain_text('Board')
    return page.locator(CURRENT).get_attribute('data-key')


def check(host, guest, other, base):
    host_card, guest_card, other_card = map(card, (host, guest, other))
    chat = add(host, base, guest_card)
    assert add(guest, base, host_card) == chat
    for page in (host, guest):
        room(page, 'Board')
    board = host.locator(CURRENT).get_attribute('data-key')
    post(host, TOPIC)
    host.fill('#write', 'Unfinished thought')
    # Navigation may persist, but names, text, and transfer codes must not.
    assert host.evaluate("""board => {
      const keys = Object.keys(localStorage).sort();
      return keys.length === 2 && keys[0] === 'cr-pocket-board-'+board &&
        localStorage[keys[0]] === 'true' && keys[1] === 'cr-pocket-last-room' &&
        JSON.parse(localStorage[keys[1]]) === board;
    }""", board)
    for page in (host, guest):
        page.context.set_offline(True)
        page.reload()
        expect(page.locator(CURRENT)).to_have_attribute('data-key', board)
        page.context.set_offline(False)
    expect(host.locator('#messages')).to_contain_text(TOPIC)
    expect(guest.locator('#write')).to_be_hidden()
    expect(guest.locator(CURRENT)).to_be_visible()
    print('PASS desktop board restored offline and narrow screen opens its list')

    # A different person with the very same display name has a separate chat.
    other_chat = add(guest, base, other_card)
    assert other_chat != chat
    # With a pending invitation for the first River, switching to the second
    # must offer an explicit choice. Never display the first person's code.
    click(guest, 'back', '#title')
    guest.locator(f'#list [data-key="{board}"]').click()
    click(guest, 'more-ways', '#ribbon')
    click(guest, 'reconnect', '#sheet')
    wrong = guest.locator('#outgoing').input_value()
    guest.keyboard.press('Escape')
    click(guest, 'back', '#title')
    guest.locator(f'#list [data-key="{other_chat}"]').click()
    click(guest, 'more-ways', '#ribbon')
    click(guest, 'reconnect', '#sheet')
    expect(guest.locator('#outgoing')).to_have_count(0)
    click(guest, 'switch-offer', '#sheet')
    assert guest.locator('#outgoing').input_value() != wrong
    click(guest, 'cancel-pair', '#sheet')
    print('PASS different contact with the same name requires a new invitation')
    click(host, 'new')
    click(host, 'invite', '#sheet')
    second = guest.context.new_page()
    second.goto(base+'#join='+host.locator('#outgoing').input_value())
    click(second, 'accept-direct', '#sheet')
    answer = second.locator('#outgoing').input_value()
    click(host, 'receive', '#sheet')
    host.fill('#input-code', answer)
    host.click('#paste button')
    click(host, 'accept-direct', '#sheet')
    for page in (host, second):
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
    code = host.locator('#matching').inner_text().split()
    assert len(code) == 5 and code == second.locator('#matching').inner_text().split()
    click(host, 'approve', '#sheet')
    click(second, 'approve', '#sheet')
    for page in (host, second):
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        expect(page.locator(CURRENT)).to_have_attribute('data-key', board)
        expect(page.locator('.topic h3')).to_have_text(TOPIC, timeout=12000)
        fits(page)
    expect(guest.locator(CURRENT)).to_have_attribute('data-key', other_chat)
    expect(guest.locator('#messages')).not_to_contain_text(TOPIC)
    print('PASS new tab opens the right board and leaves the other chat alone')

    # Posts in one tab may travel over another tab's live connection.
    click(guest, 'back', '#title')
    guest.locator(f'#list [data-key="{board}"]').click()
    expect(guest.locator('#audience')).to_contain_text('Other tabs may sync')
    expect(guest.locator('.topic h3')).to_have_text(TOPIC)
    post(guest, 'Meet at two')
    expect(host.locator('#messages')).to_contain_text('Meet at two', timeout=12000)
    print('PASS tab without a direct link warns about shared delivery through another tab')
    click(second, 'back', '#title')
    second.locator(f'#list [data-key="{chat}"]').click()
    second.reload()
    expect(second.locator(CURRENT)).to_have_attribute('data-key', chat)
    assert not second.evaluate("board => localStorage.getItem('cr-pocket-board-'+board)", board)
    host.evaluate("localStorage.setItem('cr-pocket-last-room', 'broken')")
    host.reload()
    expect(host.locator(CURRENT)).to_have_attribute('data-key', chat)
    host.add_init_script("""Object.defineProperty(window, 'localStorage', {
      get(){throw new DOMException('Storage unavailable', 'SecurityError')}
    })""")
    host.reload()
    room(host, 'Board')
    expect(host.locator('.topic h3')).to_have_text(['Meet at two', TOPIC])
    print('PASS chat choice replaces board and corrupt or blocked hints do not prevent use')


def run():
    assert (WEB/'index.html').is_file(), 'Build dist/web first with npm run build:web'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as server, \
            sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/'
        native = bool(os.getenv('NATIVE_LAN'))
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                     args=[] if native else launch_options)
        try:
            pages, errors = [], []
            for name, width in [('River', 1100), ('Robin', 320), ('River', 1100)]:
                context = browser.new_context(viewport={'width': width, 'height': 810},
                                              is_mobile=width == 320, has_touch=width == 320)
                if not native:
                    context.add_init_script(loopback_fixture)
                context.on('page', lambda p: p.on('pageerror', lambda e: errors.append(type(e).__name__)))
                page = context.new_page()
                page.goto(base)
                page.wait_for_function('navigator.serviceWorker.controller !== null')
                page.fill('#nickname', name)
                page.press('#nickname', 'Enter')
                pages.append(page)
            check(*pages, base)
            assert not errors, errors
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    run()
