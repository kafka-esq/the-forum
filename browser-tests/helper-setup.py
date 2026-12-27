"""A new volunteer sets up two independent links from a phone-sized screen."""
from importlib import import_module

from playwright.sync_api import expect

import bridge
from client import fits, post
import groups
from groups import first
import meet
import together

ui = import_module('peer-help')
SETUP = '#helper-setup '
CONTINUE = '#helper-guide [data-act=helper-continue]'
HIDE = '#helper-guide [data-act=helper-dismiss]'


def disconnect(page):
    first.enter(page, '#title [data-act=info]')
    first.enter(page, ui.SHEET % 'disconnect')


def check(ash, host, mira, base):
    seen = [meet.observe(page, base) for page in (host, ash, mira)]
    for page, name in ((host, 'River'), (ash, 'Ash'), (mira, 'Mira')):
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)

    ui.manage(host)
    progress = host.locator(SETUP + '#helper-progress')
    expect(progress).to_contain_text('0 of 2 connected')
    first.enter(host, SETUP + '[data-act=invite]')
    ash.goto(base + '#join=' + host.locator('#outgoing').input_value())
    first.complete(host, ash, True)
    first_chat = host.locator(groups.CURRENT).get_attribute('data-key')
    expect(ash.locator(CONTINUE)).to_be_hidden()
    expect(host.locator('#guide-progress')).to_have_text('1 of 2 ready')
    first.enter(host, CONTINUE)
    expect(progress).to_contain_text('1 of 2 connected')
    host.keyboard.press('Escape')
    expect(host.locator(CONTINUE)).to_be_focused()
    first.enter(host, HIDE)
    expect(host.locator(CONTINUE)).to_be_hidden()
    expect(host.locator('#title [data-act=info]')).to_be_focused()
    card, fingerprint = ui.card(mira)
    second_chat = bridge.add(mira, ui.card(host))
    assert second_chat and first_chat and first_chat != second_chat
    ui.manage(host)
    expect(progress).to_contain_text('1 of 2 connected')
    expect(host.locator('#helper-setup')).to_contain_text('Ash')
    first.enter(host, SETUP + '[data-act=receive]')
    host.fill('#input-code', card)
    first.enter(host, '#paste button')
    expect(host.locator('#sheet .pair-code')).to_have_text(fingerprint)
    first.enter(host, ui.SHEET % 'add-card')
    expect(host.locator('#sheet-title')).to_have_text('Contact saved')
    first.enter(host, ui.SHEET % 'close')

    post(mira, groups.OTHER)
    expect(host.locator('#guide-progress')).to_have_text('1 of 2 ready')
    fits(host)
    first.enter(host, CONTINUE)
    expect(progress).to_contain_text('1 of 2 connected')
    first.enter(host, SETUP + f'[data-act=open][data-key="{second_chat}"]')
    expect(host.locator(ui.OFF)).to_be_focused()
    expect(host.locator('#sheet')).to_be_hidden()
    expect(host.locator('#conversation-name')).to_have_text('Mira')
    print('PASS invitation and verified card opened the right chat without connecting')

    sender, reader = together.start((host, mira))
    together.paste(reader, sender.locator('#outgoing').input_value())
    together.paste(sender, reader.locator('#outgoing').input_value())
    meet.approve(host, mira, second_chat, None,
                 lambda: expect(host.locator('#messages')).not_to_contain_text(groups.OTHER))
    expect(host.locator('#messages')).to_contain_text(groups.OTHER, timeout=12000)
    post(ash, groups.PRIVATE)
    first.open_room(host, first_chat)
    expect(host.locator('#messages')).to_contain_text(groups.PRIVATE, timeout=12000)
    expect(host.locator('#guide-progress')).to_have_text('Ready to choose')
    expect(mira.locator(CONTINUE)).to_be_hidden()
    first.enter(host, CONTINUE)
    expect(host.locator('#sheet [name=helper-person]')).to_have_count(2)
    for name in ('Ash', 'Mira'):
        expect(host.get_by_role('checkbox', name=name, exact=True)).to_be_checked()
    expect(host.locator(ui.SHEET % 'helper-carry')).to_be_enabled()
    expect(host.locator(ui.SHEET % 'helper-stop')).to_have_count(0)
    expect(host.locator(first.ROOMS)).to_have_count(4)
    expect(host.locator(groups.PENDING)).to_have_count(0)
    print('PASS both private links live with no offer or group created')

    host.keyboard.press('Escape')
    expect(host.locator(CONTINUE)).to_be_focused()
    disconnect(mira)
    expect(host.locator('#guide-progress')).to_have_text('1 of 2 ready', timeout=12000)
    expect(host.locator(CONTINUE)).to_be_focused()
    first.open_room(host, second_chat)
    expect(host.locator(ui.OFF)).to_be_visible(timeout=12000)
    first.enter(host, CONTINUE)
    expect(progress).to_contain_text('1 of 2 connected')
    disconnect(ash)
    expect(progress).to_contain_text('0 of 2 connected', timeout=12000)
    fits(host)
    host.keyboard.press('Escape')
    expect(host.locator('#guide-progress')).to_have_text('0 of 2 ready')
    host.reload()
    first.open_room(host, second_chat)
    expect(host.locator(CONTINUE)).to_be_hidden()
    expect(host.locator(ui.OFF)).to_be_visible()
    assert not any(seen)
    print('PASS setup shortcut tracked both disconnects, kept focus and cleared on reload')


if __name__ == '__main__':
    groups.run(check)
