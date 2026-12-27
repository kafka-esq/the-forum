"""Abort a real append or interrupt its readback. Only disposable local profiles."""
from playwright.sync_api import expect
from client import post, fits
import groups
from groups import first
from relay import cold

RETRY = '#composer [data-act=refresh-posts]'
IMPORT = '#sheet [data-act=import]'
ORIGINAL = 'Where should we meet?'
ONCE = 'Outside at four.'
REPEATED = 'I can bring the map.'
NEXT = 'Another thought for later.'
INCOMING = 'See you outside.'


def interrupt(page, fault):
    # A clock or draft write isn't the post. Target only the append to a
    # private journal or encrypted group history. Keep normal commit semantics.
    page.evaluate("""fault=>{
        const store=IDBObjectStore.prototype,add=store.add;
        window.failures=0;
        store.add=function(row,key){
            const request=add.apply(this,arguments);
            if(this.name!=='journal'&&key?.[0]!=='forum.group.history')return request;
            store.add=add;
            const tx=this.transaction;
            if(fault==='abort'){
                request.addEventListener('success',()=>{window.failures++;tx.abort();});
            }else request.addEventListener('success',()=>{
                if(fault==='once'){
                    // Hold only the completion notification while the author types.
                    const complete=tx.oncomplete;
                    tx.oncomplete=e=>{window.finishSend=()=>complete.call(tx,e);};
                }
                const db=IDBDatabase.prototype,start=db.transaction;
                window.allowReads=()=>{db.transaction=start;};
                db.transaction=function(stores,mode){
                    if(mode==='readonly'&&stores.includes('journal')){
                        window.failures++;
                        if(fault==='once')window.allowReads();
                        throw new DOMException('Read interrupted','UnknownError');
                    }
                    return start.apply(this,arguments);
                };
            });
            return request;
        };
    }""", fault)


def send(page, room, group):
    first.open_room(page, room)
    field, button = page.locator('#write'), page.locator('#deliver')
    posts = page.locator('#messages .topic h3' if group else '#messages .mine .bubble')
    for fault, text in [('abort', ORIGINAL), ('once', ONCE), ('persistent', REPEATED)]:
        page.fill('#write', text)
        expect(page.locator('#web-draft-status')).to_have_text('Draft saved here')
        interrupt(page, fault)
        button.click()
        if fault == 'once':
            page.wait_for_function('!!window.finishSend')
            field.fill(NEXT)
            page.evaluate('window.finishSend()')
        page.wait_for_function('window.failures > 0')
        if fault == 'abort':
            expect(button).to_be_enabled()
            expect(field).to_have_value(text)
            expect(posts).to_have_count(0)
            page.reload()
            first.open_room(page, room)
            expect(field).to_have_value(text)
            expect(posts).to_have_count(0)
            button.click()
        if fault == 'persistent':
            expect(page.locator('#post-status')).to_contain_text('Saved on this device')
            expect(page.locator(RETRY)).to_be_in_viewport()
            expect(button).to_be_disabled()
            expect(field).to_have_value('')
            expect(posts).to_have_text([ONCE, ORIGINAL] if group else [ORIGINAL, ONCE])
            assert page.evaluate('window.failures') == 2
            fits(page)
            page.evaluate('window.allowReads()')
            first.enter(page, RETRY)
        expect(field).to_have_value(NEXT if fault == 'once' else '')
        expect(page.locator(RETRY)).to_be_hidden()
        expect(posts.filter(has_text=text)).to_have_count(1)
        if fault == 'once':
            expect(page.locator('#web-draft-status')).to_have_text('Draft saved here')
            page.reload()
            first.open_room(page, room)
            expect(field).to_have_value(NEXT)

    page.reload()
    first.open_room(page, room)
    expect(field).to_have_value('')
    expected = [ORIGINAL, ONCE, REPEATED]
    expect(posts).to_have_text(expected[::-1] if group else expected)
    print('PASS aborted append and transient and persistent read failures in', 'group board' if group else 'chat')


def exercise(host, ash, mira, base):
    private, _ = groups.setup(host, ash, mira, base)
    board = groups.create(host)
    groups.join(host, ash, mira, board)
    for page in host, ash, mira:
        page.context.set_offline(True)
        page.reload()
    cold.enable_drafts(ash)
    send(ash, private, False)
    send(ash, board, True)

    first.open_room(host, private)
    post(host, INCOMING)
    first.enter(host, '#title [data-act=info]')
    first.enter(host, '#sheet [data-act=pack]')
    groups.review(ash, host.locator('#outgoing').input_value())
    interrupt(ash, 'abort')
    first.enter(ash, IMPORT)
    expect(ash.locator('#problem')).to_be_visible()
    expect(ash.locator(IMPORT)).to_be_enabled()
    first.enter(ash, IMPORT)
    expect(ash.locator('#messages')).to_contain_text(INCOMING)
    ash.reload()
    first.open_room(ash, private)
    expect(ash.locator('.bubble').filter(has_text=INCOMING)).to_have_count(1)
    print('PASS an interrupted encrypted import could be retried from its original review')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    groups.run(exercise)
