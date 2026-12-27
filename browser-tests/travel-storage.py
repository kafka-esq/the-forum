"""Exercise atomic profile installs against real browser storage with disposable keys."""
import os
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from direct import launch_options
from pocket import Handler


def exercise(browser, origin):
    errors = []

    def page(ctx=None):
        t = (ctx or browser.new_context()).new_page()
        t.on('pageerror', lambda e: errors.append(str(e)))
        t.goto(origin)
        t.wait_for_function('window.ready')
        return t

    def fixture(name):
        t, friend = page(), page()
        peer = friend.evaluate("p.register('Samira')")
        identity = t.evaluate("n=>p.register(n)", name)
        t.evaluate("""async peer=>{
            await p.add(peer);
            await p.post(peer.id,'board','Where is our meeting?');
            await p.post(peer.id,'chat','I’ll look it up.');
        }""", peer)
        item = t.evaluate("""async()=>{
            const a=await p.backupProfile(),b=await p.backupProfile();
            if(a.key===b.key||nacl.verify(a.bytes,b.bytes))throw Error('Repeated file or key');
            return {bytes:[...a.bytes],key:a.key,peer:p.contacts()[0],id:p.self().id,
              posts:p.events(p.contacts()[0].id),card:await p.makeCard()};
        }""")
        t.context.close()
        friend.context.close()
        return identity, item

    first, a = fixture('Jules')
    second, b = fixture('River')
    blank = page()
    helpers = """data=>{
        window.bytes=new Uint8Array(data.bytes);
        window.key=data.key;
        window.reject=async fn=>{
            try{await fn();}catch{return;}
            throw Error('Unexpected success');
        };
        window.review=()=>p.reviewProfile(bytes,key);
        window.install=t=>p.restoreProfile(bytes,key,t);
        window.empty=()=>new Promise((resolve,reject)=>{
            const req=indexedDB.open('common-room-pocket-v2');
            req.onsuccess=()=>{
                const db=req.result,tx=db.transaction(['device','contacts','journal']);
                const counts=Array.from(db.objectStoreNames,n=>tx.objectStore(n).count());
                tx.oncomplete=()=>{
                    db.close();
                    if(p.self()||counts.some(q=>q.result))reject(Error('Partially installed profile'));
                    else resolve();
                };
                tx.onabort=()=>reject(tx.error);
            };
            req.onerror=()=>reject(req.error);
        });
    }"""
    blank.evaluate(helpers, a)
    # Re-seal test data to exercise validation inside an authentic envelope.
    blank.evaluate("""async()=>{
        const raw=Uint8Array.from(key.match(/[0-9a-f]{2}/gi),x=>parseInt(x,16));
        const json=new TextDecoder().decode(nacl.secretbox.open(bytes.slice(29),bytes.slice(5,29),raw));
        const seal=t=>{
            const nonce=nacl.randomBytes(24),c=nacl.secretbox(new TextEncoder().encode(t),nonce,raw);
            return new Uint8Array([...bytes.slice(0,5),...nonce,...c]);
        };
        for(const change of [
            d=>d[0]='other',d=>d[2]=0,d=>d[3][0].proof=d[4][0].proof,d=>d[3][1]+='AA',
            d=>d[3][2]=d[4][0].box,d=>d[4][0].box=d[3][0].box,d=>d[4].push(d[4][0]),
            d=>d[4]=[],d=>d[5][0].content='A different place',d=>d[5].push(d[5][0]),
            d=>d[6].push([d[5][0].room,null,null,[]]),d=>d[6].push([d[3][0].id,null,null,[d[5][0]]]),
            d=>d[4]=Array(501).fill(d[4][0]),d=>d[6]=Array(501).fill([]),
            d=>d[5]=Array(20001).fill(null)
        ]){
            const data=JSON.parse(json);change(data);
            await reject(()=>p.reviewProfile(seal(JSON.stringify(data)),key));
        }
        for(const text of [' '+json,json.replace('{"id":','{"id":0,"id":')]){
            if(text===json)throw Error('Bad fixture');
            await reject(()=>p.reviewProfile(seal(text),key));
        }
        await reject(()=>p.reviewProfile(new Uint8Array(16*1024*1024+1),key));
        await empty();
    }""")
    print('PASS invalid owner, contact, room, signature, duplicate, clock, encoding and size rejected')
    blank.evaluate("""async()=>{
        const pending=review();p.cancelProfileReview();await reject(()=>pending);
        let t=await review();await reject(()=>install({...t}));await reject(()=>install(t));
        t=await review();const other=bytes.slice();other[10]^=1;
        await reject(()=>p.restoreProfile(other,key,t));await reject(()=>install(t));
        t=await review();const clock=Date.now;
        try{Date.now=()=>clock()+301000;await reject(()=>install(t));}finally{Date.now=clock;}
        await reject(()=>install(t));
        t=await review();const operation=install(t);p.cancelProfileReview();
        await reject(()=>operation);
        await empty();
        for(const action of ['abort','cancel']){
            t=await review();let triggered=false;
            const store=IDBObjectStore.prototype,add=store.add;
            store.add=function(...args){
                const req=add.apply(this,args);
                if(this.name==='journal'&&!triggered){
                    triggered=true;
                    if(action==='abort')this.transaction.abort();
                    else p.cancelProfileReview();
                }
                return req;
            };
            try{await reject(()=>install(t));}finally{store.add=add;}
            if(!triggered)throw Error('Did not reach a journal write');
            await empty();await reject(()=>install(t));
        }
        await install(await review());
    }""")
    assert blank.evaluate('p.self()') == first
    print('PASS single-use review, expiry, changed bytes, cancellation, mid-write abort, rollback and retry')
    # Both tabs review while empty. Race separate installs on a shared origin.
    x = page()
    y = page(x.context)
    for t, data in [(x, a), (y, b)]:
        t.evaluate(helpers, data)
        assert t.evaluate("async()=>{window.info=await review();return info.canRestore}")
    for t in [x, y]:
        t.evaluate("()=>{window.outcome=install(info).then(()=>true,()=>false)}")
    results = [t.evaluate('outcome') for t in (x, y)]
    assert sum(results) == 1
    winner = a if results[0] else b
    expected = first if results[0] else second
    for t in [x, y]:
        t.reload()
        t.wait_for_function('window.ready')
        assert t.evaluate('p.self()') == expected
        assert t.evaluate('p.contacts()') == [winner['peer']]
        assert t.evaluate('p.makeCard()') == winner['card']
        assert t.evaluate('id=>p.events(id)', winner['peer']['id']) == winner['posts']
    print('PASS competing restores saved exactly one intact identity and history in both tabs')

    # Once the transaction commits, a stalled or failed reload must not send
    # the owner back to the installer or suggest a second account is needed.
    app = Path(__file__).resolve().parents[1] / 'Common-Room-Client.html'
    for failure in (False, True):
        t = browser.new_page(viewport={'width': 320, 'height': 740})
        t.on('pageerror', lambda e: errors.append(str(e)))
        t.goto(app.as_uri())
        t.click('[data-act=travel-restore]')
        t.set_input_files('#travel-file', {'name': 'test.forum', 'mimeType': 'application/octet-stream',
                                           'buffer': bytes(a['bytes'])})
        t.fill('#travel-secret', a['key'])
        t.click('#travel-review')
        t.check('#travel-confirm')
        t.evaluate("""fail=>{
            const proto=IDBDatabase.prototype,start=proto.transaction;
            let wrote=false;
            proto.transaction=function(stores,mode,...rest){
                if(mode==='readwrite')wrote=true;
                if(wrote&&mode==='readonly'){
                    proto.transaction=start;
                    if(fail)throw new DOMException('Read interrupted','UnknownError');
                    const tx=start.call(this,stores,mode,...rest);
                    tx.addEventListener('complete',event=>{
                        event.stopImmediatePropagation();
                        window.resumeRead=()=>tx.oncomplete();
                    });
                    return tx;
                }
                return start.call(this,stores,mode,...rest);
            };
        }""", failure)
        t.click('#travel-install')
        expect(t.locator('#travel-reopen')).to_be_visible()
        t.keyboard.press('Escape')
        expect(t.locator('#sheet')).to_be_hidden()
        expect(t.locator('#register,#travel-file,#travel-install,#travel-secret,[data-act=travel-restore]')).to_have_count(0)
        if failure:
            expect(t.locator('#travel-status')).to_contain_text('saved on this device')
            t.click('#travel-reopen')
        else:
            t.wait_for_function('!!window.resumeRead')
            t.evaluate('resumeRead()')
        expect(t.locator('#me')).to_contain_text(first['name'])
        expect(t.locator('#list [data-act=open]')).to_have_count(2)
        t.click('#me [data-act=settings]')
        t.click('#sheet [data-act=card]')
        expect(t.locator('#outgoing')).to_have_value(a['card'])
        t.context.close()
    print('PASS delayed and failed post-commit reads kept the saved identity, with no second installation')
    assert not errors, errors


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        try:
            exercise(b, 'http://127.0.0.1:'+str(server.server_port))
        finally:
            b.close()
            server.shutdown()
