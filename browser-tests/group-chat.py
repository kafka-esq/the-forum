"""Two groups with the same name, consent, chat and a second tab."""
from groups import (DRAFT, INTRO, JOIN, PENDING, click, expect, first, fits, post,
                    run, setup)


def check_ext(host,ash,mira,base):
    private,_=setup(host,ash,mira,base)
    ash.evaluate('document.documentElement.style.setProperty("--scale","1.24")')
    for index in range(2):
        click(host,'new')
        click(host,'group-new','#sheet')
        expect(host.locator('#group-form input:checked')).to_have_count(0)
        host.fill('#group-name','💬'*40)
        for i in range(2):host.locator('#group-form input[name=contact]').nth(i).check()
        first.enter(host,'#group-form button[type=submit]')
        if index==0:
            click(host,'group-edit','#sheet')
            expect(host.locator('#group-form input:checked')).to_have_count(2)
            first.enter(host,'#group-form button[type=submit]')
        click(host,'group-create','#sheet')
        expect(host.locator(PENDING)).to_have_count(index+1)
        host.click('#dismiss')
    for p in host,ash,mira:
        expect(p.locator(PENDING)).to_have_count(2)
        labels=p.locator(PENDING+' .fill > .cut:first-child').all_text_contents()
        assert len(labels)==2 and labels[0]!=labels[1],labels
        fits(p)
    gid=host.locator(PENDING).first.get_attribute('data-key')
    other=host.locator(PENDING).last.get_attribute('data-key')
    def review_id(page,key):
        first.enter(page,PENDING+f'[data-key="{key}"]')
        fits(page)
    review_id(ash,other)
    click(ash,'group-leave','#sheet')
    click(ash,'group-leave-confirm','#sheet')
    expect(ash.locator(PENDING)).to_have_count(1)
    print('PASS duplicate titles distinguished, local decline, edit kept selections, emoji count')
    for p in ash,mira:
        review_id(p,gid)
        first.enter(p,INTRO)
    for p in ash,mira:
        expect(p.locator(JOIN)).to_be_visible()
    mira.locator('.group-roster details').first.locator('summary').click()
    first.enter(ash,JOIN)
    expect(ash.locator(JOIN)).to_have_count(0)
    expect(ash.locator('#sheet')).to_contain_text('2 of 3')
    expect(mira.locator('#sheet details[open]')).to_have_count(1)
    first.enter(mira,JOIN)
    for p in ash,mira,host:
        expect(p.locator(first.ROOMS+f'[data-key="{gid}"]')).to_have_count(1)
        if p.locator('#sheet').is_visible(): p.click('#dismiss')
        first.open_room(p,gid)
    post(mira,'New chat test')
    expect(ash.locator('#messages .bubble')).to_have_text('New chat test')
    click(ash,'post-actions','#messages')
    click(ash,'reply','#sheet')
    post(ash,'Guest reply')
    expect(mira.locator('#messages .quote')).to_have_text('New chat test')
    print('PASS review keys remained open, live chat and reply through two contacts')
    ash.fill('#write','Group draft')
    second=ash.context.new_page()
    second.goto(base)
    first.open_room(second,gid)
    click(second,'info','#title')
    click(second,'group-leave','#sheet')
    click(second,'group-leave-confirm','#sheet')
    expect(ash.locator(first.ROOMS)).to_have_count(2)
    first.open_room(ash,private)
    expect(ash.locator('#write')).to_have_value(DRAFT)
    ash.reload()
    expect(ash.locator(PENDING)).to_have_count(0)
    expect(ash.locator(first.ROOMS)).to_have_count(2)
    print('PASS cross-tab group leave, private draft preserved, decline persisted')


if __name__ == '__main__':
    run(check_ext)
