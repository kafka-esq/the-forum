"""First-run storage failures and practice mode on loopback. Build dist/web first."""
import re

from playwright.sync_api import expect
from client import fits
import groups
from groups import first
from relay import card, cold

RETRY = '[data-act=retry-profile]'
RESUME = '[data-act=continue-profile]'
LEAVE = '[data-act=end-demo]:visible'


def interrupt(page, *, after_commit):
    # Keep the real database. Abort one write or interrupt the next read
    # after that write has completed, then restore normal transactions.
    page.evaluate("""after=>{
        const proto=IDBDatabase.prototype,start=proto.transaction;
        let committed=false;
        proto.transaction=function(stores,mode,...rest){
            if(committed&&mode==='readonly'){
                proto.transaction=start;
                throw new DOMException('Read interrupted','UnknownError');
            }
            const tx=start.call(this,stores,mode,...rest);
            if(mode==='readwrite'&&stores.includes('device')){
                if(after)tx.addEventListener('complete',()=>committed=true);
                else{proto.transaction=start;queueMicrotask(()=>tx.abort());}
            }
            return tx;
        };
    }""", after_commit)


def denied(friend, page, unused, base):
    friend.goto(base)
    first.register(friend, first.HOST)
    invitation, fingerprint = card(friend)
    page.set_viewport_size({'width': 320, 'height': 600})
    page.add_init_script("""{
        const db=window.indexedDB;
        Object.defineProperty(window,'indexedDB',{get(){
            if(!window.allowStorage)throw new DOMException('Storage denied','SecurityError');
            return db;
        }});
    }""")
    page.goto(base+'#join='+invitation)
    for practice in False, True:
        if practice:
            first.enter(page, '[data-act=demo]')
            first.enter(page, LEAVE)
        alert = page.locator('[role=alert]').filter(has_text=re.compile('storage', re.I))
        expect(alert).to_be_in_viewport(ratio=0.9)
        expect(page.locator('#register,[data-act=travel-restore],[data-act=paste-invite]')).to_have_count(0)
        assert page.url == base
        fits(page)
    page.evaluate('window.allowStorage=true')
    first.enter(page, RETRY)
    expect(page.locator('h1')).to_contain_text(first.HOST)
    assert first.counts(page) == [0, 0]
    interrupt(page, after_commit=False)
    page.fill('#nickname', first.GUEST)
    page.press('#nickname', 'Enter')
    expect(page.locator('#register [role=alert]')).to_be_in_viewport(ratio=0.9)
    expect(page.locator('#nickname')).to_have_value(first.GUEST)
    expect(page.locator('#register button')).to_be_enabled()
    assert first.counts(page) == [0, 0]
    first.enter(page, '#register button')
    expect(page.locator('#sheet .pair-code')).to_have_text(fingerprint)
    expect(page.locator('#sheet [data-act=add-card]')).to_be_visible()
    assert first.counts(page) == [1, 0] and page.url == base
    print('PASS storage denial, practice and aborted registration preserved the invitation for review')


def slow_save(page, base):
    page.goto(base)
    page.fill('#nickname', 'Robin')
    # An independent transaction holds the write lock until explicitly
    # released. Use real requests and a bounded fallback on test failure.
    page.evaluate("""() => new Promise((resolve,reject)=>{
        const req=indexedDB.open('common-room-pocket-v2');
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{
            const db=req.result,tx=db.transaction('device','readwrite');
            tx.oncomplete=()=>db.close();
            const end=performance.now()+15000;
            function hold(){
                if(!window.releaseSave&&performance.now()<end)
                    tx.objectStore('device').get('self').onsuccess=hold;
            }
            hold();resolve();
        };
    })""")
    button = page.locator('#register button')
    button.click()
    try:
        expect(button).to_be_disabled()
        expect(button).to_contain_text('Saving profile')
        expect(button).to_be_in_viewport()
        page.evaluate("document.getElementById('register').requestSubmit()")
        expect(button).to_contain_text('Still saving', timeout=8000)
    finally:
        page.evaluate('window.releaseSave=true')
    expect(page.locator('#me')).to_contain_text('Robin')
    assert first.counts(page) == [1, 0]
    print('PASS delayed save showed progress and a second submit created no second profile')


def saved(main, page, slow, base):
    slow_save(slow, base)
    page.goto(base)
    page.fill('#nickname', 'River')
    interrupt(page, after_commit=True)
    page.press('#nickname', 'Enter')
    expect(page.locator(RETRY)).to_be_visible()
    expect(page.locator('#client')).to_contain_text(re.compile('saved', re.I))
    expect(page.locator('#register,#layout,[data-act=travel-restore]')).to_have_count(0)
    original = cold.public_ids(page)
    first.enter(page, RETRY)
    expect(page.locator(RESUME)).to_contain_text('Continue as River')
    first.enter(page, RESUME)
    expect(page.locator('#me')).to_contain_text('River')
    assert cold.public_ids(page) == original and first.counts(page) == [1, 0]
    print('PASS interrupted read after registration kept the saved profile and required confirmation')

    main.goto(base)
    practice = main.context.new_page()
    errors = []
    practice.on('pageerror', lambda exc: errors.append(type(exc).__name__))
    practice.goto(base)
    first.enter(practice, '[data-act=demo]')
    expect(practice.locator(LEAVE)).to_be_visible()
    first.register(main, 'Mira')
    identity = cold.public_ids(main)
    practice.bring_to_front()
    first.enter(practice, LEAVE)
    expect(practice.locator(RESUME)).to_contain_text('Continue as Mira')
    expect(practice.locator('#layout')).to_have_count(0)
    first.enter(practice, RESUME)
    expect(practice.locator('#me')).to_contain_text('Mira')
    assert cold.public_ids(practice) == identity and not errors
    print('PASS leaving practice required confirmation of the profile created in a different tab')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    groups.run(denied)
    groups.run(saved)
