"""Optional drafts in real Chromium storage, using disposable browser profiles."""
from http.server import ThreadingHTTPServer
import os
from threading import Thread

from playwright.sync_api import sync_playwright
from direct import launch_options, rejected
from pocket import Handler


def exercise(browser, origin):
    errors = []

    def page(ctx=None, sleeping=False):
        tab = (ctx or browser.new_context()).new_page()
        tab.on('pageerror', lambda error: errors.append(str(error)))
        if sleeping:
            # A suspended tab might not receive the cross-tab invalidation.
            tab.add_init_script("""window.BroadcastChannel=undefined;
                document.addEventListener('visibilitychange',e=>e.stopImmediatePropagation(),true)""")
        tab.goto(origin)
        tab.wait_for_function('window.ready')
        return tab

    def reload(tab):
        tab.reload()
        tab.wait_for_function('window.ready')

    def draft(tab, room):
        return tab.evaluate('id=>p.localDraft(id)', room)

    def edit(tab, room, text, parent=None):
        tab.evaluate('args=>p.updateDraft(...args)', [room, text, parent])

    def stored(tab):
        # Use the disposable owner's local key to check the actual sealed
        # values separately from whatever the application holds in memory.
        return tab.evaluate("""async()=>{
            const db=await new Promise((resolve,reject)=>{
                const req=indexedDB.open('common-room-pocket-v2');
                req.onsuccess=()=>resolve(req.result);
                req.onerror=()=>reject(req.error);
            });
            const tx=db.transaction('device'),s=tx.objectStore('device');
            const owner=s.get('self'),consent=s.get('forum.drafts.v1'),all=s.getAll();
            const drafts=s.getAll(IDBKeyRange.bound(['forum.draft'],['forum.draft',[]]));
            await new Promise((resolve,reject)=>{
                tx.oncomplete=resolve;
                tx.onabort=()=>reject(tx.error);
            });
            db.close();
            const raw=owner.result.archive.replaceAll('-','+').replaceAll('_','/');
            const key=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
            const entries={};
            for(const row of drafts.result){
                if(Object.keys(row).sort().join()!=='cipher,nonce,room'||row.nonce.length!==24)
                    throw Error('Unexpected draft fields');
                const bytes=nacl.secretbox.open(row.cipher,row.nonce,key);
                if(!bytes)throw Error('Draft failed to open');
                const [tag,id,room,text,parent]=JSON.parse(new TextDecoder().decode(bytes));
                bytes.fill(0);
                if(tag!=='forum.drafts.v1'||id!==p.self().id||room!==row.room)
                    throw Error('Wrong draft owner or room');
                if(JSON.stringify([all.result,localStorage,sessionStorage]).includes(text))
                    throw Error('Unsealed draft text found');
                entries[room]={text,parent};
            }
            key.fill(0);
            return [!!consent.result,entries];
        }""")

    a, b, c = page(), page(), page()
    owner = a.evaluate("p.register('River')")
    peer = b.evaluate("p.register('Jules')")
    other = c.evaluate("p.register('Noor')")
    b.evaluate('person=>p.add(person)', owner)
    for person in (peer, other):
        a.evaluate('person=>p.add(person)', person)
    chat, board, second = a.evaluate("""([first,other])=>[
        p.room(first,'chat').id,p.room(first,'board').id,p.room(other,'chat').id]
    """, [peer['id'], other['id']])
    topic = a.evaluate("id=>p.post(id,'board','Meeting time?')", peer['id'])
    assert not a.evaluate('p.keepDrafts()')
    rejected(a, "p.updateDraft(arg,'Do not keep this')", chat)
    assert stored(a) == [False, {}]
    a.evaluate('p.rememberDrafts(true)')
    samples = {
        chat: dict(text='Still writing this private message', parent=None),
        board: dict(text='  Let’s try 7 pm. 🌙  ', parent=topic['id']),
        second: dict(text='An unrelated conversation', parent=None),
    }
    for room, item in samples.items():
        edit(a, room, **item)
    rejected(a, "p.updateDraft(arg,'x'.repeat(2001))", board)
    rejected(a, "p.updateDraft('missing','unknown room')", None)
    assert stored(a) == [True, samples]
    reload(a)
    assert a.evaluate('p.keepDrafts()')
    for room, item in samples.items():
        assert draft(a, room) == item
    print('PASS initially off, sealed per contact and room, reply target and exact text survived reopen')

    # Open the actual owner file independently of the restore code. A
    # reader silently dropping an exported draft would not prove exclusion.
    backup = a.evaluate("""async words=>{
        const {bytes,key}=await p.backupProfile();
        const raw=Uint8Array.from(key.match(/[A-F0-9]{2}/g),h=>parseInt(h,16));
        const clear=nacl.secretbox.open(bytes.slice(29),bytes.slice(5,29),raw);
        if(!clear)throw Error('Unreadable test backup');
        const text=new TextDecoder().decode(clear);
        clear.fill(0);raw.fill(0);
        if(words.some(s=>text.includes(s))||text.includes('forum.draft'))
            throw Error('Draft state appeared in an owner backup');
        return {bytes:[...bytes],key};
    }""", [item['text'].strip() for item in samples.values()])
    fresh = page()
    fresh.evaluate("""async data=>{
        const bytes=new Uint8Array(data.bytes),info=await p.reviewProfile(bytes,data.key);
        await p.restoreProfile(bytes,data.key,info);
    }""", backup)
    assert fresh.evaluate('p.self()') == owner
    assert fresh.evaluate('id=>p.events(id)', peer['id']) == [topic]
    assert stored(fresh) == [False, {}]
    fresh.context.close()
    pack = a.evaluate('id=>p.pack(id)', peer['id'])
    assert b.evaluate('code=>p.importPack(code)', pack)['added'] == 1
    assert b.evaluate('id=>p.events(id)', owner['id']) == [topic]
    # The same words received from someone else never consume my draft.
    b.evaluate("args=>p.post(...args)", [owner['id'], 'chat', samples[chat]['text']])
    a.evaluate('code=>p.importPack(code)', b.evaluate('id=>p.pack(id)', owner['id']))
    assert stored(a) == [True, samples]
    print('PASS no drafts in message exchange or authenticated owner backup, incoming text leaves draft intact')

    # Interrupt the append inside the actual IndexedDB transaction after
    # the draft delete has already been requested.
    args = [peer['id'], 'board', samples[board]['text'].strip(), topic['id']]
    assert a.evaluate("""async args=>{
        const proto=IDBObjectStore.prototype,add=proto.add;
        let aborted=false;
        proto.add=function(...values){
            const request=add.apply(this,values);
            if(this.name==='journal'){aborted=true;this.transaction.abort();}
            return request;
        };
        try{await p.post(...args);return false;}
        catch{return aborted;}
        finally{proto.add=add;}
    }""", args)
    assert draft(a, board) == samples[board]
    assert stored(a) == [True, samples]
    reload(a)
    assert a.evaluate("id=>p.events(id,'board')", peer['id']) == [topic]
    a.evaluate("args=>p.post(...args)", args[:-1])  # Same words, different parent.
    assert draft(a, board) == samples[board]
    a.evaluate("args=>p.post(...args)", args)
    del samples[board]
    assert draft(a, board) is None and stored(a) == [True, samples]
    print('PASS aborted post kept its draft, only the matching local reply consumed it')

    stale = page(a.context, sleeping=True)
    watching = page(a.context)
    previous = samples[chat]['text']
    assert draft(stale, chat) == samples[chat]
    samples[chat] = dict(text='Edited in the newer tab', parent=None)
    edit(a, chat, **samples[chat])
    watching.wait_for_function("id=>p.staleDraft(id)", arg=chat)
    assert draft(watching, chat)['text'] == previous
    watching.close()
    rejected(stale, "p.updateDraft(arg,'Stale edit')", chat)
    rejected(stale, "p.updateDraft(arg,'')", chat)
    stale.evaluate("args=>p.post(...args)", [peer['id'], 'chat', previous])
    assert stored(a) == [True, samples]
    reload(a)
    assert draft(a, chat) == samples[chat]
    edit(a, second, '')
    del samples[second]
    assert stored(a) == [True, samples]
    print('PASS a stale tab could neither overwrite, clear nor consume a newer draft by posting an older one')

    # Use the board with no draft, so only the consent token can detect the
    # off/on cycle. An old empty revision would otherwise still match.
    awake = page(a.context)
    assert awake.evaluate('p.keepDrafts()') and stale.evaluate('p.keepDrafts()')
    a.evaluate('p.rememberDrafts(false)')
    awake.wait_for_function('!p.keepDrafts()')
    assert draft(awake, chat) is None and draft(a, chat) is None
    assert stored(a) == [False, {}]
    rejected(stale, "p.updateDraft(arg,'After opt-out')", board)
    a.evaluate('p.rememberDrafts(true)')
    rejected(stale, "p.updateDraft(arg,'Before re-enabling')", board)
    assert stored(a) == [True, {}]
    assert a.evaluate("""async id=>{
        const off=p.rememberDrafts(false),on=p.rememberDrafts(true);
        const late=p.updateDraft(id,'Queued before consent changed');
        return (await Promise.allSettled([off,on,late])).map(r=>r.status);
    }""", board) == ['fulfilled', 'fulfilled', 'rejected']
    a.evaluate('p.rememberDrafts(false)')
    reload(stale)
    assert not stale.evaluate('p.keepDrafts()') and stored(stale) == [False, {}]
    assert not errors, errors
    print('PASS opt-out removed every saved draft, stale and queued edits blocked even after re-enabling')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        try:
            exercise(browser, 'http://127.0.0.1:'+str(server.server_port))
        finally:
            browser.close()
            server.shutdown()
