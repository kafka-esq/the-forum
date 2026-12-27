"""A late second approval may finish syncing without steering the writer's screen."""
import os
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from client import click, post, fits
import desktop
import groups
from groups import first

PARENT = 'How many copies should I print?'
DRAFT = 'Bring copies.'
REPLY = 'Bring three copies.'
GREETING = 'Hello Nico.'


def compose(writer):
    field = writer.locator('#write')
    field.fill(DRAFT)
    field.evaluate('el=>el.setSelectionRange(6, 6)')
    parent = writer.locator('#replying').get_attribute('data-target')
    assert parent
    return field, parent


def wait_for_nico(writer, nico):
    click(nico, 'invite')
    groups.review(writer, nico.locator('#outgoing').input_value())
    first.enter(writer, '#sheet [data-act=accept-direct]')
    reply = writer.locator('#outgoing').input_value()
    first.enter(nico, '#sheet [data-act=receive]')
    nico.fill('#input-code', reply)
    first.enter(nico, '#paste button')
    first.enter(nico, '#sheet [data-act=accept-direct]')
    for page in (writer, nico):
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
    code = writer.locator('#matching').inner_text()
    assert len(code.split()) == 5 and code == nico.locator('#matching').inner_text()
    first.enter(writer, '#sheet [data-act=approve]')
    expect(writer.locator('#pair-wait')).to_be_visible()
    writer.keyboard.press('Escape')
    expect(writer.locator('#sheet')).to_be_hidden()


def check(writer, nico, eli, base, *, settings=False):
    for page, name in [(writer, 'Rae'), (nico, 'Nico'), (eli, 'Eli')]:
        page.goto(base)
        first.register(page, name)
    room = groups.pair(writer, eli, base)
    post(eli, PARENT)
    expect(writer.locator('#messages .bubble')).to_have_text(PARENT)
    wait_for_nico(writer, nico)
    first.open_room(writer, room)
    first.enter(writer, '#messages [data-act=post-actions]')
    first.enter(writer, '#sheet [data-act=reply]')
    field, parent = compose(writer)
    if settings:
        first.enter(writer, '#me [aria-label=Settings]')
        writer.locator('#remember-drafts').focus()

    first.enter(nico, '#sheet [data-act=approve]')
    # Nico stayed on the waiting screen and should enter the new chat.
    expect(nico.locator('#sheet')).to_be_hidden()
    expect(nico.locator('#conversation-name')).to_have_text('Rae')
    new_room = nico.locator(groups.CURRENT).get_attribute('data-key')
    assert new_room and new_room != room
    # An actual post confirms the late link is active on the writer's side.
    post(nico, 'Do you need help?')
    preview = writer.locator(first.ROOMS + f'[data-key="{new_room}"]')
    expect(preview).to_contain_text('Do you need help?', timeout=12000)
    expect(writer.locator(groups.CURRENT)).to_have_attribute('data-key', room)
    expect(field).to_have_value(DRAFT)
    expect(writer.locator('#replying')).to_have_attribute('data-target', parent)
    if settings:
        expect(writer.get_by_role('dialog', name='Settings')).to_be_visible()
        expect(writer.locator('#remember-drafts')).to_be_focused()
        print('PASS delayed approval left the unrelated Settings sheet and its focus intact')
        return

    expect(field).to_be_focused()
    assert field.evaluate('el=>[el.selectionStart,el.selectionEnd]') == [6, 6]
    writer.keyboard.type('three ')
    writer.keyboard.press('Enter')
    expect(eli.locator('#messages .quote')).to_have_text(PARENT)
    expect(eli.locator('#messages .bubble').last).to_contain_text(REPLY)
    first.open_room(writer, new_room)
    post(writer, GREETING)
    expect(nico.locator('#messages .bubble')).to_have_text(['Do you need help?', GREETING])
    fits(writer)
    print('PASS delayed approval kept the room, reply, cursor and recipient while the new chat synced')


def imports(writer, ash, mira, base):
    private, other = groups.setup(writer, ash, mira, base)
    board = groups.create(writer)
    groups.join(writer, ash, mira, board)
    for page in (writer, ash, mira):
        page.context.set_offline(True)
        page.reload()
    for target in (private, board):
        first.open_room(ash, target)
        post(ash, 'Two updates.')
        post(ash, 'The latest update.')
        if target == board:
            code = groups.package(ash, 'River')
            approve = 'group-import'
        else:
            first.enter(ash, '#title [data-act=info]')
            first.enter(ash, '#sheet [data-act=pack]')
            code = ash.locator('#outgoing').input_value()
            first.enter(ash, '#dismiss')
            approve = 'import'

        if target == private:
            # An earlier file read must not reopen a review after dismissal.
            groups.show_list(writer)
            click(writer, 'new')
            first.enter(writer, '#sheet [data-act=receive]')
            writer.evaluate("""()=>{
                const read=File.prototype.text;
                File.prototype.text=async function(){
                    File.prototype.text=read;
                    const value=await read.call(this);
                    return new Promise(done=>window.finishRead=()=>done(value));
                };
            }""")
            writer.locator('#pick-code').set_input_files({
                'name':'update.txt', 'mimeType':'text/plain', 'buffer':code.encode('ascii')
            })
            writer.wait_for_function('!!window.finishRead')
            writer.keyboard.press('Escape')
            first.open_room(writer, other)
            field = writer.locator('#write')
            field.focus()
            writer.evaluate('window.finishRead();delete window.finishRead')
            writer.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
            expect(writer.locator('#sheet')).to_be_hidden()
            expect(field).to_be_focused()
            print('PASS closing the file picker review retired a delayed file read')
        groups.review(writer, code)
        # Hold the real commit notification after approval. The writer
        # dismisses the review and starts a reply in a different chat.
        writer.evaluate("""()=>{
            const proto=IDBObjectStore.prototype,add=proto.add;
            proto.add=function(row,key){
                if(this.name==='journal'||key?.[0]==='forum.group.history'){
                    proto.add=add;
                    const tx=this.transaction,done=tx.oncomplete;
                    tx.oncomplete=e=>window.finishImport=()=>done.call(tx,e);
                }
                return add.apply(this,arguments);
            };
        }""")
        first.enter(writer, f'#sheet [data-act={approve}]')
        writer.wait_for_function('!!window.finishImport')
        writer.keyboard.press('Escape')
        first.open_room(writer, other)
        first.enter(writer, '#messages [data-act=post-actions]')
        first.enter(writer, '#sheet [data-act=reply]')
        field, parent = compose(writer)
        writer.evaluate('window.finishImport();delete window.finishImport')
        preview = writer.locator(first.ROOMS + f'[data-key="{target}"]')
        expect(preview).to_contain_text('The latest update.')
        expect(writer.locator(groups.CURRENT)).to_have_attribute('data-key', other)
        expect(writer.locator('#replying')).to_have_attribute('data-target', parent)
        expect(field).to_be_focused()
        expect(field).to_have_value(DRAFT)
        assert field.evaluate('el=>el.selectionStart') == 6
        first.open_room(writer, target)
        expect(writer.locator('#messages')).to_contain_text('Two updates.')
    print('PASS late private and group file imports preserved the active reply in another chat')


def creation():
    with TemporaryDirectory() as home, sync_playwright() as pw, desktop.demo(home, desktop.local_ports()) as urls:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        errors = []
        sam, alice, bob = [desktop.open_tab(browser, url, errors) for url in urls]
        sam.bring_to_front()
        desktop.private_to(sam, 'Alice')
        sam.click('[data-act=new]')
        sam.fill('#new-space [name=title]', 'Print room')
        sam.evaluate("""()=>{
            const send=window.fetch,gate=new Promise(done=>window.releaseRoom=done);
            window.fetch=async function(...args){
                const response=await send.apply(this,args);
                if(args[0]==='/api/rooms')await gate;
                return response;
            };
        }""")
        with sam.expect_response('**/api/rooms') as saved:
            sam.click('#new-space button')
        assert saved.value.ok
        sam.keyboard.press('Escape')
        field = sam.locator('#write')
        field.fill('Only Alice')
        with sam.expect_response('**/api/state') as updated:
            sam.evaluate('window.releaseRoom()')
        assert updated.value.ok
        updated.value.body()
        expect(sam.locator('#list')).to_contain_text('Print room')
        sam.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        expect(sam.locator('#conversation-name')).to_have_text('Alice')
        expect(field).to_be_focused()
        sam.keyboard.type(' should see this.')
        sam.keyboard.press('Enter')
        desktop.private_to(alice, 'Sam')
        expect(alice.locator('#messages')).to_contain_text('Only Alice should see this.', timeout=12000)
        bob.locator(first.ROOMS).filter(has_text='Print room').click()
        expect(bob.locator('#messages .bubble')).to_have_count(0)
        assert not errors, errors
        browser.close()
    print('PASS creating a shared space in the background kept the private conversation private')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    groups.run(check)
    groups.run(lambda *args: check(*args, settings=True))
    groups.run(imports)
    creation()
