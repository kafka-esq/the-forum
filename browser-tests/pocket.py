"""Run locally with CHROMIUM=/path/to/chromium python browser-tests/pocket.py."""
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os
import re
from playwright.sync_api import sync_playwright
from direct import launch_options, loopback_fixture, rejected

root=Path(__file__).resolve().parent.parent
read=lambda name:(root/name).read_text()
core=re.sub(r'^export\s+','',read('src/core.mjs'),flags=re.MULTILINE)
fixture=('''<!doctype html><meta charset="utf-8"><script>'''+read('node_modules/tweetnacl/nacl-fast.js')+
  '''</script><script type="module">'''+core+read('src/direct.js')+read('src/group-wire.js')+read('src/group-room.js')+read('src/travel.js')+read('src/web-drafts.js')+read('src/pocket.js')+'''
 window.changed=0;
 window.p=await openPocket({onChange:()=>window.changed++});
 window.link=createDirect({
   sign:p.sign,
   onStatus:s=>window.phase=s,
   onFrame:f=>p.receive(link.info().remote.id,f)
 });
 window.makeLink=async ()=>{
   const id=link.info().remote.id;
   window.detach=await p.attachSaved(friend,link.info().remote,f=>link.send(f));
   await p.sync(id);
 };
 window.valid=verifyPost;
 window.ready=true;
</script>''').encode()

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path!='/':
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('content-type','text/html')
        self.end_headers()
        self.wfile.write(fixture)
    def log_message(self,*args): pass

def exercise(browser,origin):
    errors=[]
    def page(ctx=None):
        if ctx is None:
            ctx=browser.new_context()
            if not os.getenv('NATIVE_LAN'):ctx.add_init_script(loopback_fixture)
        t=ctx.new_page()
        t.on('pageerror',lambda e:errors.append(str(e)))
        t.set_default_timeout(15000)
        t.goto(origin)
        t.wait_for_function('window.ready')
        return t
    def reload(t):
        t.reload()
        t.wait_for_function('window.ready')
    a,b,c=page(),page(),page()
    a2=page(a.context)
    A=a.evaluate("p.register('Nia')")
    B=b.evaluate("p.register('Élise 星')")
    C=c.evaluate("p.register('Otto')")
    for item in A,B,C: assert sorted(item)==['box','id','name','proof']
    a2.wait_for_function('p.self() !== null')
    rejected(a2,'p.register(arg)','Second','already')
    assert a2.evaluate('p.self()')==A
    cards=[t.evaluate('p.makeCard()') for t in [a,b,c]]
    assert all(card.startswith('CRC2.') for card in cards)
    rejected(a,'p.readCard(arg)',cards[0],'other person')
    rejected(a,'p.readCard(arg)',cards[1][:-8]+'xxxaabbc')
    rejected(a,'p.add(arg)',dict(B,proof=C['proof']))
    assert a.evaluate('p.contacts().length')==0
    a.evaluate("s=>p.readCard(s).then(p.add)",cards[1])
    rejected(a,'p.add(arg)',dict(B,name='Changed'),'changed')
    a2.wait_for_function('p.contacts().length===1')
    a.evaluate("s=>p.readCard(s).then(p.add)",cards[2])
    for t in a,a2:
        t.evaluate('id=>window.friend=id',B['id'])
    b.evaluate('id=>window.friend=id',A['id'])
    c.evaluate('id=>window.friend=id',A['id'])
    print('PASS independent IndexedDB identities, signed contacts, changed-card refusal and tab visibility')
    # A saved-only handshake must never create a contact or replace a pin,
    # even if the other profile is valid or has a familiar display name.
    d=page()
    D=d.evaluate("p.register('Noor')")
    a.evaluate("""()=>{
      const start=IDBDatabase.prototype.transaction;
      window.writes=0;
      IDBDatabase.prototype.transaction=function(...args){
        if(args[1]==='readwrite')writes++;
        return start.apply(this,args);
      };
      window.restoreTransactions=()=>{IDBDatabase.prototype.transaction=start;};
    }""")
    assert a.evaluate('arg=>p.checkSaved(friend,arg)',B)==B
    for expr in ['p.checkSaved(friend,arg)','p.attachSaved(friend,arg,()=>{})']:
        rejected(a,expr,C,'someone else')
        rejected(a,expr,dict(C,name=B['name']),'someone else')
        for key in ['name','box','proof']:
            rejected(a,expr,dict(B,**{key:C[key]}),'contact changed')
    for expr in ['p.checkSaved(arg.id,arg)','p.attachSaved(arg.id,arg,()=>{})']:
        rejected(a,expr,D,'Add this contact first')
    assert a.evaluate('async arg=>{const stop=await p.attachSaved(friend,arg,()=>{});stop();return writes;}',B)==0
    a.evaluate('restoreTransactions()')
    assert sorted(a.evaluate('p.contacts()'),key=lambda c:c['id'])==sorted([B,C],key=lambda c:c['id'])
    print('PASS saved-only checks and attach reject unfamiliar or mismatched contacts without writes')
    # Dexie #613 / #1398. Invalidate a real browser connection at the point
    # a write starts, as can happen after the browser suspends a tab.
    d.evaluate('id=>window.friend=id',A['id'])
    d.evaluate("s=>p.readCard(s).then(p.add)",cards[0])
    d.evaluate("""()=>{
      window.dbOpens=0;window.dropNext=true;
      const start=IDBDatabase.prototype.transaction,open=IDBFactory.prototype.open;
      IDBFactory.prototype.open=function(...args){dbOpens++;return open.apply(this,args)};
      IDBDatabase.prototype.transaction=function(...args){
        window.lastDB=this;
        if(dropNext && args[0].includes('journal') && args[1]==='readwrite'){
          dropNext=false;this.close();
        }
        return start.apply(this,args);
      };
    }""")
    sent=d.evaluate("p.post(friend,'chat','After sleep')")
    assert d.evaluate("dbOpens===1 && !dropNext")
    assert d.evaluate("p.events(friend)")==[sent] and d.evaluate("p.self()")==D
    # No retry after starting a transaction. An abort must stay visible.
    d.evaluate("""()=>{
      const start=IDBDatabase.prototype.transaction;
      window.beforeAbort=start;
      IDBDatabase.prototype.transaction=function(...args){
        const tx=start.apply(this,args);
        if(args[1]==='readwrite')tx.abort();
        return tx;
      };
    }""")
    rejected(d,"p.post(friend,'chat','Do not repeat')",None)
    assert d.evaluate("dbOpens")==1
    d.evaluate("()=>{IDBDatabase.prototype.transaction=beforeAbort;}")
    reload(d)
    assert d.evaluate("id=>p.events(id)",A['id'])==[sent] and d.evaluate("p.self()")==D
    d.evaluate('p.close()')
    rejected(d,"p.post(arg,'chat','Stay closed')",A['id'],'Reopen')
    # An old tab must never write under a changed profile.
    e=page()
    e.evaluate("p.register('Robin')")
    e.evaluate("s=>p.readCard(s).then(p.add)",cards[0])
    e.evaluate("""async id=>{
      const start=IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction=function(...args){
        IDBDatabase.prototype.transaction=start;this.close();
        return start.apply(this,args);
      };
      const db=await new Promise(ok=>indexedDB.open('common-room-pocket-v2').onsuccess=e=>ok(e.target.result));
      const tx=start.call(db,'device','readwrite');
      const store=tx.objectStore('device');
      store.get('self').onsuccess=e=>{const r=e.target.result;r.profile.id=id;store.put(r,'self');};
      await new Promise(ok=>tx.oncomplete=ok);
      db.close();
    }""",D['id'])
    rejected(e,"p.post(arg,'chat','Wrong profile')",A['id'],'profile changed')
    assert e.evaluate('id=>p.events(id)',A['id'])==[]
    print('PASS stale IndexedDB connection restored once, aborted write, deliberate close and changed profile respected')

    # A second writer may restore a different profile or contact while a tab
    # still holds a valid connection. Queue the changed record immediately
    # before the final journal transaction, after clock reservation.
    for field,error in [('archive','profile changed'),('name','contact changed'),('missing','contact changed')]:
        w=page()
        w.evaluate("p.register('Emi')")
        w.evaluate("s=>p.readCard(s).then(p.add)",cards[0])
        w.evaluate("""([field,id])=>{
          const start=IDBDatabase.prototype.transaction;
          const area=field==='archive'?'device':'contacts';
          IDBDatabase.prototype.transaction=function(...args){
            if(args[0].includes('journal')&&args[1]==='readwrite'){
              IDBDatabase.prototype.transaction=start;
              const st=start.call(this,area,'readwrite').objectStore(area);
              st.get(area==='device'?'self':id).onsuccess=e=>{
                if(field==='missing'){st.delete(id);return;}
                const row=e.target.result;
                if(area==='device'){
                  row.archive=window.btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
                    .replaceAll('+','-').replaceAll('/','_').slice(0,-1);
                  st.put(row,'self');
                }else{row.name='Different';st.put(row);}
              };
            }
            return start.apply(this,args);
          };
        }""",[field,A['id']])
        rejected(w,"p.post(arg,'chat','Keep as a draft')",A['id'],error)
        assert w.evaluate("""async()=>{
          const db=await new Promise(ok=>indexedDB.open('common-room-pocket-v2').onsuccess=e=>ok(e.target.result));
          const count=await new Promise(ok=>db.transaction('journal').objectStore('journal').count().onsuccess=e=>ok(e.target.result));
          db.close();return count;
        }""")==0
        rejected(w,"p.pack(arg)",A['id'],error)
        rejected(w,"p.attach(arg,()=>{})",A,error)
        rejected(w,"p.checkSaved(arg.id,arg)",A,error)
        rejected(w,"p.attachSaved(arg.id,arg,()=>{})",A,error)
        w.context.close()
    print('PASS active tabs refuse journal commits, export and reattachment after profile or contact drift')

    topic=a.evaluate("p.post(friend,'board','Travel plans')")
    a.evaluate("id=>p.post(friend,'board','Sunday',id)",topic['id'])
    rejected(a,"p.post(friend,'chat','Bad reply',arg)",topic['id'],'conversation')
    c_only=a.evaluate("id=>p.post(id,'chat','For Otto only')",C['id'])
    assert a.evaluate('async code=>(await valid(code)).id',topic)==topic['id']
    assert a.evaluate("p.room(friend,'board').id")!=a.evaluate("p.room(friend,'chat').id")
    packet=a.evaluate('p.pack(friend)')
    assert packet.startswith('CRP2.') and 'Travel' not in packet
    rejected(b,'p.importPack(arg)',packet,'contact')
    rejected(c,'p.importPack(arg)',packet,'different profile')
    b.evaluate("s=>p.readCard(s).then(p.add)",cards[0])
    assert b.evaluate("p.room(friend,'board').id")==topic['room']
    assert b.evaluate("s=>p.unpack(s)",packet)==dict(profile=A,count=2)
    assert b.evaluate("p.events(friend)")==[]
    rejected(b,'p.importPack(arg)',packet[:-17]+'X'*17)
    assert b.evaluate("p.events(friend)")==[]
    for added in [2,0]:
        assert b.evaluate("s=>p.importPack(s)",packet)==dict(profile=A,count=2,added=added)
    assert b.evaluate("p.events(friend,'board')[0]")==topic
    assert b.evaluate("p.events(friend,'chat')")==[]
    b.evaluate("id=>p.post(friend,'board','Count me in',id)",topic['id'])
    reverse=b.evaluate('p.pack(friend)')
    assert a.evaluate("async s=>(await p.importPack(s)).added",reverse)==1
    print('PASS verified offline transfer, wrong profile, unpaired and tampered rejection, duplicate suppression, thread replies')
    # Reserve identical timestamps across separate tabs to exercise serialized
    # timestamp allocation even when the local wall clock does not advance.
    # 310 messages span three inventory pages and exceed a single
    # data-channel receive queue. The receiver must pace its requests.
    for t in a,a2:
        t.evaluate("()=>{window.realNow=Date.now;Date.now=()=>1717190400000;window.pending=Promise.all(Array.from({length:155},()=>p.post(friend,'chat','parallel')))}")
    for t in a,a2:
        t.evaluate("pending")
        t.wait_for_function("p.events(friend,'chat').length===310")
        t.evaluate('Date.now=realNow')
    saved=a.evaluate("p.events(friend)")
    assert len(set(e['id'] for e in saved))==313
    assert a2.evaluate("p.events(friend)")==saved
    reload(a)
    a.evaluate('id=>window.friend=id',B['id'])
    assert a.evaluate("p.self()")==A and a.evaluate("p.events(friend)")==saved
    assert a.evaluate("""async()=>{
      const db=await new Promise(r=>indexedDB.open('common-room-pocket-v2').onsuccess=e=>r(e.target.result));
      const rows=await new Promise(r=>db.transaction('journal').objectStore('journal').getAll().onsuccess=e=>r(e.target.result));
      db.close();
      return !localStorage.length && rows.length===314 && rows.every(row=>
        row.nonce.length===24 && row.cipher instanceof Uint8Array &&
        !new TextDecoder().decode(row.cipher).includes('parallel') && !row.content)
    }""")
    print('PASS monotonic concurrent writes across tabs, restart, signed history and encrypted local journal')
    invite=a.evaluate("link.offer(p.self())")
    answer=b.evaluate("s=>link.answer(s,p.self())",invite)
    a.evaluate("s=>link.accept(s)",answer)
    for t in a,b:t.wait_for_function("phase==='connected'")
    for t in a,b:t.evaluate('makeLink()')
    # Both sides can start an initial sync at slightly different times.
    for t in a,b:t.evaluate("p.sync(friend)")
    b.wait_for_function("p.events(friend,'chat').length===310")
    assert b.evaluate("p.events(friend)")==saved
    assert not b.evaluate("r=>p.receive(friend,{type:'EVENT',event:r,room:r.room})",c_only)
    assert not b.evaluate("r=>p.receive(friend,{type:'EVENT',event:r,room:r.room})",dict(topic,content='changed'))
    sent=b.evaluate("p.post(friend,'chat','Back online')")
    a.wait_for_function("p.events(friend,'chat').length===311")
    assert a.evaluate("p.events(friend,'chat').at(-1)")==sent
    a2.evaluate("p.post(friend,'chat','From the other tab')")
    b.wait_for_function("p.events(friend,'chat').length===312")
    assert b.evaluate("p.events(friend)")==a.evaluate("p.events(friend)")
    a.evaluate("detach();link.close()")
    b.wait_for_function("['closed','failed'].includes(phase)")
    reload(b)
    assert b.evaluate("id=>p.events(id,'chat').length",A['id'])==312
    print('PASS real browser pairing, 310-message backlog across three inventory pages, live exchange, cross-pair and tampered frame exclusion, cross-tab relay')
    # A and C use files only. One update carries a reply whose original
    # topic will arrive much later. The other pair's messages stay separate.
    a.evaluate('id=>window.other=id',C['id'])
    c.evaluate("s=>p.readCard(s).then(p.add)",cards[0])
    for bad in [0,2,6,21,'5',None,True]:
        rejected(a,"p.pack(other,{latest:arg})",bad,'1, 5 or 20')
    rejected(a,"p.pack(other,{latset:arg})",1,'1, 5 or 20')
    root=a.evaluate("p.post(other,'board','An earlier topic')")
    a.evaluate("""async()=>{
      for(let i=0;i<21;i++)await p.post(other,i%2?'board':'chat','Update '+i);
    }""")
    last=a.evaluate("id=>p.post(other,'board','Final reply',id)",root['id'])
    authored=a.evaluate('p.events(other)')
    assert len(authored)==24 and authored[-1]==last
    for bad in ([root['room'],root['id']], [root['room'],None,C['id']],
                [root['room'],root['id'],B['id']], [root['room'],root['id'],A['id']],
                [authored[-2]['room'],root['id'],C['id']]):
        rejected(a,'p.packPost(...arg)',bad)
    single=a.evaluate('args=>p.packPost(...args)',[root['room'],root['id'],C['id']])
    assert c.evaluate('s=>p.unpack(s)',single)==dict(profile=A,count=1)
    print('PASS one earlier post only, wrong room, missing ID and wrong recipient refused')
    small=a.evaluate('p.pack(other,{latest:1})')
    assert small.startswith('CRP2.')
    assert c.evaluate('s=>p.unpack(s)',small)==dict(profile=A,count=1)
    assert c.evaluate('s=>p.importPack(s)',small)==dict(profile=A,count=1,added=1)
    assert c.evaluate('p.events(friend)')==[last] and last['parent']==root['id']
    rejected(c,'p.pack(friend,{latest:arg})',1,'Write a message')
    # Ensure C has the newest timestamp. It must still be excluded from
    # A's small updates, even if there are fewer than N messages by C.
    c.evaluate('t=>{window.realNow=Date.now;Date.now=()=>t+1000}',last['time'])
    reply=c.evaluate("p.post(friend,'chat','Thanks!')")
    c.evaluate('Date.now=realNow')
    reverse=c.evaluate('p.pack(friend,{latest:20})')
    assert a.evaluate('s=>p.importPack(s)',reverse)==dict(profile=C,count=1,added=1)
    previous=1
    for n in [1,5,20]:
        selected=a.evaluate('n=>p.pack(other,{latest:n})',n)
        assert c.evaluate('s=>p.unpack(s)',selected)==dict(profile=A,count=n)
        for added in [n-previous,0]:
            assert c.evaluate('s=>p.importPack(s)',selected)==dict(profile=A,count=n,added=added)
        assert c.evaluate('p.events(friend)')==authored[-n:]+[reply]
        previous=n
    complete=a.evaluate('p.pack(other)')
    for added in [4,0]:
        assert c.evaluate('s=>p.importPack(s)',complete)==dict(profile=A,count=25,added=added)
    assert c.evaluate('p.events(friend)')==a.evaluate('p.events(other)')==authored+[reply]
    print('PASS latest 1, 5 or 20 own posts across both rooms, replay, deferred parent and full recovery')
    assert not errors,errors

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        args=[] if os.getenv('NATIVE_LAN') else launch_options
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=args)
        try:exercise(b,'http://127.0.0.1:'+str(server.server_port))
        finally:b.close();server.shutdown()
