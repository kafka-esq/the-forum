"""Two new contacts return a card and exchange just one saved message each."""
from importlib import import_module
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from client import WEB, click, fits, post
from meet import cold, first, saved_events

cards = import_module('contact-link')
OTHER = 'I will write down the directions later.'
DRAFT = 'A different thought, still unfinished.'


def write_first(page, text=''):
    first.enter(page, '#sheet [data-act=write-first]')
    expect(page.locator('#write')).to_be_focused()
    expect(page.locator('#write')).to_have_value(text)
    expect(page.locator('#conversation-name')).to_have_text(first.HOST)


def one_message(page, text, path):
    click(page, 'more-ways', '#ribbon')
    first.enter(page, '#sheet [data-act=share-post]')
    expect(page.locator('#one-post .one-message')).to_have_text(text)
    expect(page.locator('#one-post')).to_contain_text('Only this message')
    fits(page)
    with page.expect_download() as download:
        first.enter(page, '#one-post [data-act=download]')
    download.value.save_as(path)
    assert path.read_bytes().startswith(b'CRP2.')
    page.click('#dismiss')


def receive(page, path):
    click(page, 'more-ways', '#ribbon')
    click(page, 'receive', '#sheet')
    page.set_input_files('#pick-code', path)
    expect(page.locator('#sheet-body')).to_contain_text('1 signed message')
    first.enter(page, '#sheet [data-act=import]')
    expect(page.locator('#sheet')).to_be_hidden()


def trial(engine, root, web):
    with cards.site(web, root) as (url, pin), cards.profiles(engine, root, pin) as (a, b):
        a.goto(url)
        a.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(a, first.HOST)
        first.enter(a, '#layout [data-act=card-link]')
        code = a.locator('#sheet .pair-code').inner_text()
        invite = a.locator('#outgoing').input_value()
        a.click('#dismiss')
        first.welcome(b, url, invite.split('#join=')[1])
        first.register(b, first.GUEST)
        cards.approve(b, code)
        first.enter(b, '#sheet [data-act=card-link]')
        other = b.locator('#sheet .pair-code').inner_text()
        b.context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=url.rsplit('/', 1)[0])
        click(b, 'copy', '#sheet')
        expect(b.locator('#share-status')).to_be_visible()
        returned = b.evaluate('navigator.clipboard.readText()')
        assert returned == b.locator('#outgoing').input_value() and returned.startswith(url+'#join=CRC2.')
        write_first(b)
        for page in a, b:
            page.context.set_offline(True)
        chat = b.locator(cold.CURRENT).get_attribute('data-key')
        b.fill('#write', OTHER)
        click(b, 'more-ways', '#ribbon')
        first.enter(b, '#sheet [data-act=pack]')
        expect(b.locator('#sheet [data-act=write-first]')).to_be_visible()
        expect(b.locator('#outgoing')).to_have_count(0)
        write_first(b, OTHER)
        assert saved_events(b, chat) == [0, 0]
        print('PASS returned a card on mobile and kept a draft out of an empty update')

        post(b, OTHER)
        post(b, first.HELLO)
        b.fill('#write', DRAFT)
        path = root/'hello.txt'
        one_message(b, first.HELLO, path)
        click(a, 'paste-invite')
        a.set_input_files('#pick-code', path)
        expect(a.locator('#problem')).to_contain_text('Add this contact first')
        expect(a.locator('#sheet [data-act=import]')).to_have_count(0)
        assert first.counts(a) == [1, 0] and saved_events(a, chat) == [0, 0]
        a.click('#dismiss')
        a.goto(returned)
        cards.approve(a, other)
        first.enter(a, '#sheet [data-act=close]')
        for _ in range(2):
            receive(a, path)
            expect(a.locator('#messages .bubble')).to_have_text([first.HELLO])
            assert saved_events(a, chat) == [1, 0]
        print('PASS early file refused, verified contact imported one message exactly once')

        click(a, 'post-actions', '#messages')
        first.enter(a, '#sheet [data-act=reply]')
        post(a, first.REPLY)
        answer = root/'answer.txt'
        one_message(a, first.REPLY, answer)
        receive(b, answer)
        expect(b.locator('#messages .quote')).to_have_text(first.HELLO)
        expect(b.locator('#messages')).to_contain_text(first.REPLY)
        expect(b.locator('#write')).to_have_value(DRAFT)
        assert saved_events(b, chat) == [3, 0]
        print('PASS offline reply kept its quote and left the mobile draft intact')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/first-reply.py [website/web]')
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        trial(pw.chromium, Path(temp), Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else WEB)
