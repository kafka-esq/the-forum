"""Local in-session board notices. Run after npm run build and build:web.

Three isolated browser profiles exchange actual posts over loopback WebRTC.
Then two local desktop peers repeat the group board and private chat checks.
"""
from tempfile import TemporaryDirectory
import os

from playwright.sync_api import expect, sync_playwright
from client import fits, post
import desktop
import groups
from groups import first

CUE = '#board-cue button'
MARK = '#list .board-new'
UPDATE = '.topic-actions [data-act=update-topic]'


def row(page, room):
    return page.locator(first.ROOMS + f'[data-key="{room}"]')


def quiet(page):
    expect(page.locator(CUE)).to_have_count(0)
    expect(page.locator(MARK)).to_have_count(0)
    expect(page.locator('#board-cue')).to_be_empty()


def write(page):
    field = page.locator('#write')
    field.fill('I can bring bread.')
    field.evaluate('el => el.setSelectionRange(2,5)')
    return field.bounding_box()['y']


def still_writing(page, top):
    field = page.locator('#write')
    expect(field).to_have_value('I can bring bread.')
    expect(field).to_be_focused()
    assert field.evaluate('el => [el.selectionStart, el.selectionEnd]') == [2, 5]
    assert abs(field.bounding_box()['y'] - top) < 2
    expect(page.locator('#deliver')).to_be_in_viewport()


def cue(page):
    expect(page.locator('#board-cue')).to_have_attribute('role', 'status')
    notice = page.locator(CUE)
    expect(notice).to_have_accessible_name('New on your board')
    expect(notice).to_be_in_viewport()
    assert notice.bounding_box()['height'] >= 44
    fits(page)


def browser(host, ash, mira, base):
    chat, other = groups.setup(host, ash, mira, base)
    board = ash.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
    assert board and board not in (chat, other)
    first.open_room(ash, chat)
    first.open_room(host, chat)
    post(host, 'What can we bring?\nCoffee\nTea\nMilk\nFruit\nCrackers\nBread')
    expect(ash.locator('#messages')).to_contain_text('What can we bring?')
    first.open_room(host, board)
    ash.set_viewport_size({'width': 320, 'height': 420})
    quiet(ash)
    top = write(ash)
    log = ash.locator('#log')
    log.evaluate('el => el.scrollTop = el.scrollHeight')
    assert log.evaluate('el => el.scrollTop > 0')
    storage = ash.evaluate('JSON.stringify([localStorage,sessionStorage])')
    post(host, 'Thursday at six')
    expect(row(ash, board)).to_contain_text('Thursday at six', timeout=12000)
    cue(ash)
    still_writing(ash, top)
    assert log.evaluate('el => el.scrollHeight - el.scrollTop - el.clientHeight < 2')
    assert ash.evaluate('JSON.stringify([localStorage,sessionStorage])') == storage
    quiet(host)
    quiet(mira)
    ash.tap(CUE)
    expect(ash.locator('.topic h3')).to_have_text('Thursday at six')
    expect(ash.locator('#messages .topic')).to_be_focused()
    quiet(ash)

    first.open_room(ash, chat)
    expect(ash.locator('#write')).to_have_value('I can bring bread.')
    # Large type and a reply under a narrow on-screen keyboard.
    ash.locator('#messages [data-act=post-actions]').last.click()
    first.enter(ash, '#sheet [data-act=reply]')
    ash.evaluate("document.documentElement.style.setProperty('--scale','2')")
    top = write(ash)
    log.evaluate('el => el.scrollTop = 0')
    first.enter(host, UPDATE)
    post(host, 'Thursday at seven')
    cue(ash)
    still_writing(ash, top)
    expect(ash.locator('#replying')).to_contain_text('What can we bring?')
    expect(ash.locator('#messages')).not_to_contain_text('Thursday at seven')
    assert log.evaluate('el => el.scrollTop == 0')
    ash.evaluate("document.documentElement.style.removeProperty('--scale')")
    groups.show_list(ash)
    expect(row(ash, board).locator('.board-new')).to_have_text('New')
    first.open_room(ash, chat)
    cue(ash)
    first.enter(ash, CUE)
    expect(ash.locator('.topic-update h3')).to_have_text('Thursday at seven')
    expect(ash.locator('#messages .topic-update')).to_be_focused()
    quiet(ash)
    print('PASS narrow chat, new topic and author update, touch and keyboard, private selection and draft preserved')

    # The selected board can be behind the narrow conversations list.
    groups.show_list(ash)
    post(host, 'Bring a chair')
    expect(row(ash, board).locator('.board-new')).to_be_visible(timeout=12000)
    first.open_room(ash, board)
    quiet(ash)
    first.open_room(host, other)
    top = write(host)
    post(ash, 'Which entrance?')
    expect(row(host, board).locator('.board-new')).to_be_visible(timeout=12000)
    expect(host.locator(CUE)).to_have_count(0)
    expect(host.locator('#board-cue')).not_to_contain_text('Which entrance?')
    expect(host.locator(groups.CURRENT)).to_have_attribute('data-key', other)
    still_writing(host, top)
    quiet(mira)
    first.open_room(host, chat)
    cue(host)
    notice = host.locator(CUE)
    notice.focus()
    first.enter(ash, UPDATE)
    post(ash, 'Use the north entrance')
    expect(row(host, board)).to_contain_text('Use the north entrance', timeout=12000)
    expect(notice).to_be_focused()
    host.keyboard.press('Enter')
    expect(host.locator('.topic-update').filter(has_text='Use the north entrance')).to_be_focused()
    quiet(host)
    quiet(ash)
    print('PASS no cross-contact shortcut, hidden board behind list, wide keyboard focus and latest destination')

    # A post sent from a second tab of the same profile is not incoming.
    first.open_room(host, chat)
    sibling = host.context.new_page()
    sibling.goto(base)
    first.open_room(sibling, board)
    post(sibling, 'I have spare chairs')
    expect(row(host, board)).to_contain_text('I have spare chairs', timeout=12000)
    quiet(host)
    sibling.close()
    groups.reply(ash, 'Bring a chair', 'We have enough now')
    expect(row(host, board).locator('.board-new')).to_be_visible(timeout=12000)
    host.context.set_offline(True)
    host.reload()
    expect(row(host, board)).to_contain_text('We have enough now')
    quiet(host)
    first.open_room(host, board)
    expect(host.locator('#messages')).to_contain_text('We have enough now')
    quiet(host)
    print('PASS no self alerts across tabs, no historical marker on offline reload')


def local(browser, folder):
    errors = []
    with desktop.demo(folder, desktop.local_ports()) as urls:
        sam, alice = [desktop.open_tab(browser, url, errors) for url in urls[:2]]
        desktop.private_to(sam, 'Alice')
        desktop.room(alice, 'gear')
        top = write(sam)
        desktop.send(alice, 'Bring an extra mug')
        expect(row(sam, 'gear').locator('.board-new')).to_be_visible(timeout=12000)
        expect(sam.locator(CUE)).to_have_count(0)
        expect(sam.locator('#messages')).not_to_contain_text('Bring an extra mug')
        still_writing(sam, top)
        desktop.room(sam, 'gear')
        quiet(sam)
        desktop.private_to(sam, 'Alice')
        expect(sam.locator('#write')).to_have_value('I can bring bread.')
        first.enter(alice, UPDATE)
        desktop.send(alice, 'Bring two extra mugs')
        expect(row(sam, 'gear').locator('.board-new')).to_be_visible(timeout=12000)
        sam.reload()
        expect(row(sam, 'gear')).to_contain_text('Bring two extra mugs')
        quiet(sam)
        assert not errors
        print('PASS desktop group board marked separately from private chat and reset on reload')


if __name__ == '__main__':
    groups.run(browser)
    with sync_playwright() as pw, TemporaryDirectory() as folder:
        with pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as instance:
            local(instance, folder)
