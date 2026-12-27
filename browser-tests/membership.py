"""Shared browser controls for offline group setup. No terminal dependencies."""
from playwright.sync_api import expect
from client import click, fits
import groups
from groups import first
import relay

IMPORT = '#sheet [data-act=consent-import]'
SEND = '#sheet [data-act=group-consent]'


def dismiss(page):
    if page.locator('#sheet').is_visible():
        page.click('#dismiss')
    expect(page.locator('#sheet')).to_be_hidden()


def add_second_browser(host, guest):
    # The organizer already knows one guest. Exchange a second
    # pair of signed cards without connecting to that person or any relay.
    guest_card, guest_code = relay.card(guest)
    groups.show_list(host)
    click(host, 'new')
    click(host, 'exchange', '#sheet')
    click(host, 'card', '#sheet')
    host_card = host.locator('#outgoing').input_value()
    host_code = host.locator('#sheet .pair-code').inner_text()
    dismiss(host)
    groups.review(host, guest_card)
    click(guest, 'paste-invite')
    guest.fill('#input-code', host_card)
    first.enter(guest, '#paste button')
    for page, code in ((guest, host_code), (host, guest_code)):
        expect(page.locator('#sheet .pair-code')).to_have_text(code)
        first.enter(page, '#sheet [data-act=add-card]')
        expect(page.locator('#sheet-title')).to_contain_text('Connected with')
        dismiss(page)


def read(page, code, *, paste=False, reject=False, cancel=False):
    dismiss(page)
    if paste:
        groups.review(page, code.decode('ascii'))
    else:
        groups.show_list(page)
        click(page, 'new')
        click(page, 'receive', '#sheet')
        page.set_input_files('#pick-code', dict(name='renamed.txt', mimeType='text/plain', buffer=code))
    if reject:
        expect(page.locator('#problem')).to_be_visible()
        expect(page.locator(IMPORT)).to_have_count(0)
        dismiss(page)
        return
    expect(page.locator(IMPORT)).to_be_visible()
    expect(page.locator('#sheet')).to_contain_text(groups.TITLE)
    fits(page)
    if cancel:
        dismiss(page)
        return
    first.enter(page, IMPORT)
    expect(page.locator('#group-panel')).to_be_visible()
    fits(page)


def repeat(page, code):
    groups.review(page, code.decode('ascii'))
    expect(page.locator('#sheet-title')).to_have_text('Already up to date')
    expect(page.locator(IMPORT)).to_have_count(0)
    dismiss(page)


def pending(page):
    dismiss(page)
    groups.show_list(page)
    first.enter(page, groups.PENDING)


def members(page, room):
    dismiss(page)
    first.open_room(page, room)
    first.enter(page, '#title [data-act=info]')


def review_people(page):
    expect(page.locator(groups.JOIN)).to_be_visible()
    for name in ('Ash', 'Mira', 'River'):
        expect(page.locator('#group-panel')).to_contain_text(name)
    expect(page.locator(SEND)).to_have_count(0)
    fits(page)
