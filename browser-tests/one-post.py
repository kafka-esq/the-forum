"""One signed message to one existing recipient. Real Chromium stores, simulated LAN addresses."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect

import groups as g
from client import click, fits, post, room
from groups import first

PLAN = 'Can we use the upstairs room?'
YES = 'The reading room is available.'
OTHER = 'Who can bring a projector?'
NOTE = 'Please use the side door.'
DETAIL = 'The door opens at six.'


def choose(page, text, recipient=None):
    # Select by rendered content, never by latest or author.
    record = page.locator('#messages article').filter(has_text=text).last
    record.locator('[data-act=post-actions]').first.click()
    first.enter(page, '#sheet [data-act=share-post]')
    if recipient:
        expect(page.locator('#one-people button')).to_have_count(2)
        expect(page.locator('#one-post')).to_contain_text('All three members')
        fits(page)
        action = page.locator('#one-people button').filter(has_text=recipient)
        action.focus()
        action.press('Enter')
    expect(page.locator('#one-post .one-message')).to_have_text(text)
    expect(page.locator('#one-post')).to_contain_text('Only this message')
    expect(page.locator('#sheet-title')).to_have_text('Encrypted for '+(recipient or 'River'))
    fits(page)
    return page.locator('#outgoing').input_value()


def saved(page, text, recipient=None):
    code = choose(page, text, recipient)
    assert code.startswith('CRG2.' if recipient else 'CRP2.')
    assert all(t not in code for t in [PLAN, YES, OTHER, NOTE, DETAIL, g.DRAFT])
    with TemporaryDirectory() as tmp:
        with page.expect_download() as download:
            first.enter(page, '#one-post [data-act=download]')
        path = Path(tmp)/'update.txt'
        download.value.save_as(path)
        assert path.read_bytes() == code.encode('ascii')
    page.click('#dismiss')
    expect(page.locator('#outgoing')).to_have_count(0)
    return code


def exercise(host, ash, mira, base):
    private, _ = g.setup(host, ash, mira, base)
    group = g.create(host)
    g.join(host, ash, mira, group)
    for page in host, ash, mira:
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, group)
    first.open_room(ash, private)
    room(ash, 'River · Board')
    expect(ash.locator('#conversation-name')).to_have_text('River · Board')
    post(ash, PLAN)
    post(ash, OTHER)
    ash.fill('#write', g.DRAFT)
    code = saved(ash, PLAN)
    for _ in range(2):
        first.open_room(host, private)
        g.review(host, code)
        expect(host.locator('#sheet-body')).to_contain_text('1 signed message')
        first.enter(host, '#sheet [data-act=import]')
        expect(host.locator('.topic h3')).to_have_text(PLAN)
        expect(host.locator('.topic')).to_be_focused()
        expect(host.locator('#messages')).not_to_contain_text(g.DRAFT)
    g.review(mira, code)
    expect(mira.locator('#problem')).to_be_visible()
    expect(mira.locator('#sheet [data-act=import]')).to_have_count(0)
    mira.click('#dismiss')
    host.context.close()
    print('PASS saved exactly one older board topic, replay reopened that post, third person refused')

    first.open_room(ash, group)
    post(ash, PLAN)
    g.reply(ash, PLAN, YES)
    post(ash, OTHER)
    if os.getenv('FORUM_SINGLE_SCREENSHOT') == '1':
        ash.set_viewport_size({'width': 390, 'height': 830})
    reply = saved(ash, YES, 'Mira')
    expect(ash.locator('.copy-state')).to_have_text(['Saved here']*3)
    for _ in range(2):
        g.accept(mira, reply)
        expect(mira.locator('.topic h3')).to_have_text(YES)
        expect(mira.locator('.topic')).to_contain_text('Earlier post unavailable')
    g.accept(mira, saved(ash, PLAN, 'Mira'))
    g.assert_reply(mira, PLAN, YES)
    expect(mira.locator('.topic')).to_have_count(1)
    expect(mira.locator('#messages')).not_to_contain_text(OTHER)
    g.accept(mira, reply)
    expect(mira.locator('.response')).to_be_focused()
    mira.reload()
    first.open_room(mira, group)
    g.assert_reply(mira, PLAN, YES)
    assert first.counts(ash) == first.counts(mira) == [1, 1]
    print('PASS two guests without a private link, reply before parent, duplicate delivery, focus and reload')

    post(ash, NOTE)
    g.reply(ash, NOTE, DETAIL)
    ash.locator('.response').filter(has_text=DETAIL).locator('[data-act=post-actions]').click()
    first.enter(ash, '#sheet [data-act=share-post]')
    if os.getenv('FORUM_SINGLE_SCREENSHOT') == '1':
        expect(ash.locator('#toast')).to_be_hidden()
        expect(ash.locator('#one-post')).not_to_contain_text(g.DRAFT)
        path = Path(__file__).resolve().parents[1]/'docs'/'images'/'one-post.png'
        ash.screenshot(path=str(path), animations='disabled', caret='hide')
        ash.set_viewport_size({'width': 320, 'height': 820})
    # Delay the real packing operation until Cancel has closed its panel.
    ash.evaluate("""()=>{
        const original=crypto.subtle.sign.bind(crypto.subtle);
        crypto.subtle.sign=async(...args)=>{
          crypto.subtle.sign=original;
          const result=await original(...args);
          await new Promise(resolve=>{window.resumePacking=resolve});
          return result;
        };
    }""")
    ash.locator('#one-people button').filter(has_text='Mira').click()
    ash.wait_for_function('typeof window.resumePacking==="function"')
    ash.keyboard.press('Escape')
    expect(ash.locator('#sheet')).to_be_hidden()
    ash.evaluate('resumePacking()')
    # Resume the delayed completion and let the queued callbacks run.
    ash.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    expect(ash.locator('#sheet')).to_be_hidden()
    expect(ash.locator('#outgoing')).to_have_count(0)
    choose(ash, DETAIL, 'Mira')
    other = ash.context.new_page()
    other.goto(base)
    first.open_room(other, group)
    first.enter(other, '#title [data-act=info]')
    first.enter(other, '#sheet [data-act=group-leave]')
    first.enter(other, '#sheet [data-act=group-leave-confirm]')
    expect(ash.locator('#sheet')).to_be_hidden()
    expect(ash.locator('#outgoing')).to_have_count(0)
    expect(ash.locator('#sheet-body')).not_to_contain_text(DETAIL)
    print('PASS cancelled pack stayed dismissed, leaving elsewhere retired a prepared file and preview')


if __name__ == '__main__':
    g.run(exercise)
