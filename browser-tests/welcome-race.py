"""An invitation in a second tab survives first registration in the original tab."""
from playwright.sync_api import expect

from client import fits
import groups
from groups import first
from relay import card, cold

CONTINUE = '[data-act=continue-profile]'
APPROVE = '#sheet [data-act=add-card]'


def check(friend, main, unused, base):
    friend.goto(base)
    first.register(friend, first.HOST)
    invitation, code = card(friend)
    friend_id, = cold.public_ids(friend)

    main.goto(base)
    expect(main.locator('#nickname')).to_be_visible()
    invited = main.context.new_page()
    errors = []
    invited.on('pageerror', lambda exc: errors.append(type(exc).__name__))
    assert invited.viewport_size['width'] == 320
    first.welcome(invited, base, invitation)
    invited.fill('#nickname', 'A different nickname')
    main.bring_to_front()
    first.register(main, 'Mira')
    identity, = cold.public_ids(main)

    # A stale form can discover the other tab's registration on focus or
    # when submitted. Neither path should continue under another name.
    invited.bring_to_front()
    try:
        expect(invited.locator(CONTINUE)).to_be_visible(timeout=1000)
    except AssertionError:
        first.enter(invited, '#register button[type=submit], #register button:not([type])')
    expect(invited.locator(CONTINUE)).to_be_visible()
    expect(invited.locator(CONTINUE)).to_contain_text('Continue as Mira')
    expect(invited.locator(APPROVE)).to_have_count(0)
    assert first.counts(invited) == [1, 0] and cold.public_ids(invited) == [identity]
    fits(invited)

    first.enter(invited, CONTINUE)
    expect(invited.locator(APPROVE)).to_have_count(1)
    expect(invited.locator('#sheet .pair-code')).to_have_text(code)
    expect(invited.locator('#sheet-title')).to_contain_text(first.HOST)
    fits(invited)
    main.bring_to_front()
    expect(main.locator('#sheet')).to_be_hidden()
    invited.bring_to_front()
    assert first.counts(main) == [1, 0]
    first.enter(invited, APPROVE)
    expect(invited.locator('#sheet-title')).to_contain_text('Connected with')
    first.enter(invited, '#sheet [data-act=close]')
    for page in main, invited:
        page.bring_to_front()
        page.reload()
        expect(page.locator(first.ROOMS)).to_have_count(2)
        expect(page.locator('#me')).to_contain_text('Mira')
        expect(page.locator('#sheet')).to_be_hidden()
        assert page.url == base and first.counts(page) == [1, 1]
        assert cold.public_ids(page) == [identity, friend_id]
        fits(page)
    assert not errors, errors
    print('PASS two welcome tabs, one profile, pending contact reviewed once by keyboard at 320px')


def no_channel(friend, main, unused, base):
    # Keep the invitation in front with no cross-tab signal. Registration
    # in the background should be discovered during the actual submit.
    friend.goto(base)
    first.register(friend, first.HOST)
    invitation, _ = card(friend)
    main.context.add_init_script('window.BroadcastChannel = undefined')
    main.goto(base)
    expect(main.locator('#nickname')).to_be_visible()
    other = main.context.new_page()
    first.welcome(other, base, invitation)
    other.fill('#nickname', 'New name')
    main.evaluate("""() => {
        document.getElementById('nickname').value = 'Mira';
        document.getElementById('register').requestSubmit();
    }""")
    expect(main.locator('#layout')).to_be_attached()
    expect(other.locator('#nickname')).to_have_value('New name')
    first.enter(other, '#register button')
    expect(other.locator(CONTINUE)).to_contain_text('Continue as Mira')
    expect(other.locator('#error')).to_be_hidden()
    first.enter(other, '[data-act=decline-invite]')
    expect(other.locator('h1')).to_have_text('Welcome back')
    first.enter(other, CONTINUE)
    expect(other.locator('#layout')).to_be_visible()
    expect(other.locator('#sheet')).to_be_hidden()
    assert cold.public_ids(other) == cold.public_ids(main)
    assert first.counts(other) == [1, 0] and other.url == base
    print('PASS conflicting registration without a tab channel, decline preserved the original identity')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    groups.run(check)
    groups.run(no_channel)
