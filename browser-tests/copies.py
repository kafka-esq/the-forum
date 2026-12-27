"""Evidence of another copy. Real Pocket profiles, controlled frame delivery.

Run with CHROMIUM=/path/to/chromium python3 -B browser-tests/copies.py.
The queues let us interrupt after a write and before its inventory arrives.
"""
from http.server import ThreadingHTTPServer
import os
from threading import Thread

from playwright.sync_api import sync_playwright
from direct import launch_options, rejected
from pocket import Handler


def exercise(browser, origin):
    profiles, errors = {}, []

    def open_tab(context):
        page = context.new_page()
        page.set_default_timeout(10000)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(origin)
        page.wait_for_function('window.ready')
        return page

    def start(name):
        page = open_tab(browser.new_context())
        profiles[page] = page.evaluate('name=>p.register(name)', name)
        return page

    def key(page):
        return profiles[page]['id']

    def reload(page):
        page.reload()
        page.wait_for_function('window.ready')
        assert page.evaluate('p.self()') == profiles[page]

    def has(page, post):
        return page.evaluate('''post=>{
            const result=p.hasCopy(post.room,post.id);
            if(typeof result!=='boolean')throw Error('Expected a synchronous copy status');
            return result;
        }''', post)

    def report(post):
        return dict(type='HAVE', room=post['room'], ids=[post['id']])

    def fail_write(page, store):
        # Abort the actual transaction before any data can be committed.
        page.evaluate('''store=>{
            const start=IDBDatabase.prototype.transaction;
            IDBDatabase.prototype.transaction=function(...args){
                const tx=start.apply(this,args);
                if(args[1]==='readwrite'&&args[0].includes(store)){
                    IDBDatabase.prototype.transaction=start;
                    tx.abort();
                }
                return tx;
            };
        }''', store)

    def attach(x, y, room=None, drop=False):
        for page, peer in ((x, y), (y, x)):
            page.evaluate("""async ([peer,room,drop])=>{
                window.outbox=[];
                const send=frame=>{outbox.push(structuredClone(frame));return !drop;};
                window.end=room?await p.attachGroup(room,peer.id,peer,send):
                    await p.attachSaved(peer.id,peer,send,true);
                window.sync=()=>room?p.syncGroup(room,peer.id):p.sync(peer.id);
                window.receive=frame=>room?p.receiveGroup(room,peer.id,frame):p.receive(peer.id,frame);
            }""", [profiles[peer], room, drop])

    def drain(page):
        return page.evaluate('outbox.splice(0)')

    def detach(x, y):
        for page in x, y:
            page.evaluate('end()')

    def deliver(target, frames):
        target.evaluate("""async frames=>{
            for(const f of frames)await receive(f);
        }""", frames)

    def flush(x, y):
        for _ in range(20):
            count = 0
            for sender, target in ((x, y), (y, x)):
                frames = drain(sender)
                count += len(frames)
                if frames:
                    deliver(target, frames)
            if not count:
                return
        raise AssertionError('Inventory exchange did not settle')

    def meet(x, y, room=None):
        attach(x, y, room)
        for page in x, y:
            page.evaluate('sync()')
        flush(x, y)

    a, b, c = map(start, ('Jules', 'Maya', 'Ravi'))
    for guest in b, c:
        a.evaluate('person=>p.add(person)', profiles[guest])
        guest.evaluate('person=>p.add(person)', profiles[a])

    # A valid post ID in a rejected batch, another room or an unopened
    # connection cannot be evidence. WANT asks for a copy. It offers none.
    attach(a, b, drop=True)
    first = a.evaluate("id=>p.post(id,'chat','Are the proofs ready?')", key(b))
    assert report(first) in drain(a)
    assert not has(a, first)
    detach(a, b)
    assert not a.evaluate('args=>p.receive(...args)', [key(b), report(first)])
    attach(a, c)
    deliver(a, [report(first)])
    detach(a, c)
    attach(a, b)
    board = a.evaluate("id=>p.room(id,'board').id", key(b))
    for frame in (dict(type='READY'), dict(report(first), room=board),
                  dict(report(first), ids=[first['id'], 'invalid']),
                  dict(report(first), ids=[first['id']] * 129),
                  dict(report(first), type='WANT')):
        deliver(a, [frame])
        assert not has(a, first)
    event = dict(type='EVENT', room=first['room'], event=first)
    assert drain(a) == [event]

    fail_write(b, 'journal')
    rejected(b, 'receive(arg)', event)
    assert not drain(b)
    assert b.evaluate('id=>p.events(id)', key(a)) == []
    assert not has(a, first)
    print('PASS failed send, detached or wrong contact, wrong room, malformed and oversized inventories, WANT and aborted receive')

    other_tab = open_tab(a.context)
    deliver(b, [event])
    assert b.evaluate('id=>p.events(id)', key(a)) == [first]
    reports = drain(b)
    assert reports == [report(first)] and not has(a, first)
    assert not has(b, first)
    # Losing the optional local report must never imply success, lose the
    # original post, or prevent a later inventory from supplying evidence.
    fail_write(a, 'device')
    deliver(a, reports)
    assert not has(a, first) and not has(other_tab, first)
    assert a.evaluate('id=>p.events(id)', key(b)) == [first]
    deliver(a, reports)
    assert has(a, first)
    other_tab.wait_for_function('e=>p.hasCopy(e.room,e.id)', arg=first)
    assert not a.evaluate('args=>p.hasCopy(...args)', [board, first['id']])
    deliver(a, reports)
    assert not drain(a)
    other_tab.close()

    # A recipient may have the post but never echo the inventory, as on
    # an older client. Only the next synchronization settles the question.
    next_post = a.evaluate("id=>p.post(id,'board','Friday deadline')", key(b))
    for sender, target in ((a, b), (b, a), (a, b)):
        deliver(target, drain(sender))
    assert b.evaluate("id=>p.events(id,'board')", key(a)) == [next_post]
    drain(b)
    detach(a, b)
    for page in a, b:
        reload(page)
    assert has(a, first) and not has(a, next_post)
    meet(a, b)
    assert has(a, next_post) and not has(b, next_post)
    detach(a, b)
    print('PASS post-commit report, aborted report and retry, duplicate, cross-tab update, restart and catch-up')

    # An older sender publishes one inventory and answers WANT. It won't
    # send a new inventory just because the receiving tab becomes visible.
    backlog = a.evaluate('''id=>Promise.all(Array.from({length:40},
        (_,i)=>p.post(id,'chat','Revision '+i)))''', key(b))
    attach(a, b)
    a.evaluate('sync()')
    deliver(b, drain(a))
    deliver(a, drain(b))
    batch = drain(a)
    assert len(batch) == 16 and all(f['type'] == 'EVENT' for f in batch)
    deliver(b, batch[:8])
    # Lose the rest of these replies and the requests for replacements.
    # Sixteen are now in flight and sixteen are still waiting for a turn.
    drain(b)
    b.evaluate('id=>p.sync(id,true)', key(a))
    flush(b, a)
    assert b.evaluate("id=>p.events(id,'chat')", key(a)) == [first, *backlog]
    assert a.evaluate('posts=>posts.every(e=>p.hasCopy(e.room,e.id))', backlog)
    detach(a, b)
    print('PASS one-sided wake recovered 40 posts from one inventory after 8 arrived and 16 requests stalled')

    topic = a.evaluate("id=>p.post(id,'board','Final version')", key(b))
    export = a.evaluate('id=>p.pack(id)', key(b))
    assert not has(a, topic)
    assert b.evaluate('s=>p.importPack(s)', export)['added'] == 1
    reply = b.evaluate("a=>p.post(a[0],'board','Ready',a[1])", [key(a), topic['id']])
    rejected(b, 'p.receive(...arg)', [key(c), report(reply)])
    assert not has(b, reply)
    small = b.evaluate('id=>p.pack(id,{latest:1})', key(a))
    assert a.evaluate('s=>p.importPack(s)', small)['added'] == 1
    assert not has(a, topic) and not has(a, reply)
    full = b.evaluate('id=>p.pack(id)', key(a))
    a.evaluate('s=>p.unpack(s)', full)
    rejected(a, 'p.importPack(arg)', full[:-8])
    assert not has(a, topic)
    for _ in range(2):
        assert a.evaluate('s=>p.importPack(s)', full)['added'] == 0
        assert has(a, topic) and not has(a, reply)
    reload(a)
    assert has(a, topic)
    print('PASS export, partial reply, preview and damaged file gave no credit, approved duplicate-only return persisted')

    group = a.evaluate("ids=>p.newGroup(ids,'Field Notes','board')", [key(b), key(c)])
    for guest, decisions in ((b, ['introduceGroup']), (c, ['introduceGroup', 'joinGroup']),
                             (b, ['joinGroup']), (c, [])):
        meet(a, guest)
        for action in decisions:
            guest.evaluate('a=>p[a[0]](a[1])', [action, group])
            flush(a, guest)
        detach(a, guest)
    for page in a, b, c:
        assert page.evaluate('p.groups()[0].status') == 'active'
    # An approved personal route can carry group traffic, too. Its inventory
    # can acknowledge a group post only inside that group.
    meet(a, b)
    notice = a.evaluate("room=>p.postGroup(room,'First issue')", group)
    assert not has(a, notice)
    flush(a, b)
    assert has(a, notice) and not has(b, notice)
    # Simulate a sleeping tab missing the departure notification. Before
    # visibility refreshes it, a group request arrives on a personal link.
    writer = open_tab(a.context)
    writer.evaluate('''room=>{
        BroadcastChannel.prototype.postMessage=()=>{};
        return p.leaveGroup(room);
    }''', group)
    assert writer.evaluate('p.groups().length') == 0
    assert a.evaluate('p.groups().length') == 1
    assert not a.evaluate('f=>receive(f)', dict(report(notice), type='WANT'))
    assert not drain(a) and not has(a, notice)
    deliver(a, [dict(report(first), type='WANT')])
    assert drain(a) == [event]
    writer.close()
    print('PASS missed departure broadcast blocked stale group reads and kept the personal link usable')
    detach(a, b)
    a.close()
    meet(b, c, group)
    private = b.evaluate("id=>p.post(id,'chat','For Jules only')", key(a))
    assert not drain(b)
    deliver(b, [report(private), dict(report(private), room=group),
                dict(report(private), type='WANT'), dict(report(private), room=group, type='WANT')])
    assert not has(b, private)
    # A valid-looking unknown ID in a group inventory can solicit only
    # group traffic, even if that ID exists in a private conversation.
    assert all(f['type'] == 'WANT' and f['room'] == group for f in drain(b))
    root = b.evaluate("room=>p.postGroup(room,'Issue 12')", group)
    deliver(b, [dict(report(root), ids=[root['id'], 'invalid'])])
    assert not has(b, root)
    deliver(c, drain(b))
    deliver(b, drain(c))
    events = drain(b)
    assert events == [dict(type='EVENT', room=group, event=root)]
    fail_write(c, 'device')
    rejected(c, 'receive(arg)', events[0])
    assert not drain(c)
    deliver(c, events)
    flush(b, c)
    assert has(b, root) and not has(c, root)
    answer = c.evaluate("a=>p.postGroup(a[0],'Print on Friday',a[1])", [group, root['id']])
    flush(b, c)
    assert has(c, answer) and not has(b, answer)
    assert not has(b, private)
    detach(b, c)
    assert all(page.evaluate('p.contacts().length') == 1 for page in (b, c))
    print('PASS scoped guest connection, author-only reports on a topic and reply, no private link or private report')

    later = c.evaluate("id=>p.postGroup(id,'Proofs approved')", group)
    packet = c.evaluate('a=>p.packGroup(...a)', [group, key(b)])
    assert b.evaluate('s=>p.importGroup(s)', packet)['added'] == 1
    returned = b.evaluate('a=>p.packGroup(...a)', [group, key(c)])
    c.evaluate('s=>p.unpackGroup(s)', returned)
    assert not has(c, later)
    assert c.evaluate('s=>p.importGroup(s)', returned)['added'] == 0
    reload(c)
    assert has(c, later) and has(c, answer) and not has(c, root)
    meet(b, c, group)
    tab = open_tab(c.context)
    tab.evaluate('room=>p.leaveGroup(room)', group)
    c.wait_for_function('p.groups().length===0')
    assert not c.evaluate('f=>receive(f)', report(later))
    assert not has(c, later)
    rejected(c, 'p.importGroup(arg)', returned)
    reload(c)
    assert not has(c, later)
    assert has(b, root) and not has(b, private)
    assert not errors, errors
    print('PASS approved group file, cross-tab departure, delayed report, file replay and restart')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        try:
            exercise(browser, 'http://127.0.0.1:'+str(server.server_port))
        finally:
            browser.close()
            server.shutdown()
