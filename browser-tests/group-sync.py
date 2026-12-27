"""Real browser stores, deterministic delivery over one simulated link at a time."""
from http.server import ThreadingHTTPServer
import json
import os
from threading import Thread

from playwright.sync_api import sync_playwright
from direct import launch_options, rejected
from pocket import Handler


def exercise(browser, origin):
    errors = []
    profiles = {}

    def empty():
        page = browser.new_context().new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(origin)
        page.wait_for_function('window.ready')
        return page

    def start(name):
        page = empty()
        profiles[page] = page.evaluate('n=>p.register(n)', name)
        return page

    def reopen(page):
        page.reload()
        page.wait_for_function('window.ready')
        assert page.evaluate('p.self()') == profiles[page]

    def migrate(page):
        # Compare public identities, rosters, approvals and signed histories.
        # Ignore local storage order and transient delivery state.
        state = """() => ({
            self:p.self(),
            contacts:Object.fromEntries(p.contacts().map(c=>[c.id,[c,p.events(c.id)]])),
            groups:Object.fromEntries(p.groups().map(g=>[g.id,[g,p.groupEvents(g.id)]]))
        })"""
        before = page.evaluate(state)
        backup = page.evaluate("""async () => {
            const {bytes,key}=await p.backupProfile();
            return {data:Array.from(bytes),key};
        }""")
        page.context.close()
        restored = empty()
        restored.context.set_offline(True)
        profiles[restored] = profiles.pop(page)
        summary = restored.evaluate("""async ({data,key}) => {
            const bytes=Uint8Array.from(data);
            const review=await p.reviewProfile(bytes,key);
            if(p.self()||!review.canRestore)throw Error('Expected an empty profile');
            await p.restoreProfile(bytes,key,review);
            return review;
        }""", backup)
        assert summary['id'] == before['self']['id']
        assert summary['contacts'] == len(before['contacts'])
        assert summary['groups'] == sum(g['status'] == 'active' for g, _ in before['groups'].values())
        assert summary['posts'] == sum(len(posts) for kind in ('contacts', 'groups')
                                       for _, posts in before[kind].values())
        assert restored.evaluate(state) == before
        restored.context.set_offline(False)
        reopen(restored)
        assert restored.evaluate(state) == before
        return restored

    def key(page):
        return profiles[page]['id']

    def save(x, y):
        x.evaluate('person=>p.add(person)', profiles[y])
        y.evaluate('person=>p.add(person)', profiles[x])

    def connect(x, y, modern=True):
        for page, other in ((x, y), (y, x)):
            page.evaluate("""async ([person,modern])=>{
                window.sent=[];
                window.end=await p.attachSaved(person.id,person,f=>{
                    sent.push(structuredClone(f));return true;
                },modern);
                await p.sync(person.id);
            }""", [profiles[other], modern])
        return flush(x, y)

    def flush(x, y):
        log = []
        for _ in range(80):
            before = len(log)
            for sender, target in ((x, y), (y, x)):
                frames = sender.evaluate('sent.splice(0)')
                if frames:
                    log.extend((sender, f) for f in frames)
                    target.evaluate("""async ([id,frames])=>{
                        for(const frame of frames)await p.receive(id,frame);
                    }""", [key(sender), frames])
            if len(log) == before:
                return log
        raise AssertionError('The two peers kept repeating frames')

    def close(x, y):
        for page in (x, y):
            page.evaluate('end()')

    # Keep each approved room link separate even when a pair is also live.
    def scoped(x, y, room):
        for page, other in ((x, y), (y, x)):
            assert page.evaluate("""async ([room,person])=>{
                window.scoped ??= {};
                const token=room+'.'+person.id, sent=[];
                const end=await p.attachGroup(room,person.id,person,f=>{
                    sent.push(structuredClone(f));return true;
                });
                scoped[token]?.end(); // A delayed detach must leave the replacement intact.
                scoped[token]={sent,end};
                return p.syncGroup(room,person.id);
            }""", [room, profiles[other]])

    def drain(page, other, room):
        frames = page.evaluate('token=>scoped[token].sent.splice(0)', room+'.'+key(other))
        for frame in frames:
            assert frame['room'] == room and frame['type'] in ('HAVE', 'WANT', 'EVENT')
            if frame['type'] == 'EVENT':
                assert frame['event']['room'] == room
            else:
                assert len(frame['ids']) <= (16 if frame['type'] == 'WANT' else 128)
        return frames

    def deliver(page, other, room, frames):
        assert page.evaluate("""async ([room,id,frames])=>{
            for(const frame of frames)if(!await p.receiveGroup(room,id,frame))return false;
            return true;
        }""", [room, key(other), frames])

    def catch_up(x, y, room):
        for _ in range(80):
            sent = False
            for page, other in ((x, y), (y, x)):
                frames = drain(page, other, room)
                if frames:
                    sent = True
                    deliver(other, page, room, frames)
            if not sent:
                return
        raise AssertionError('Repeated room frames after catching up')

    def disconnect(x, y, room):
        for page, other in ((x, y), (y, x)):
            page.evaluate('token=>scoped[token].end()', room+'.'+key(other))
            assert not page.evaluate('a=>p.syncGroup(...a)', [room, key(other)])

    def status(page, room):
        return page.evaluate('r=>p.groups().find(g=>g.id===r)?.status', room)

    def form(host, one, two, name):
        room = host.evaluate('a=>p.newGroup(a.slice(0,2),a[2],"board")', [key(one), key(two), name])
        packets = connect(host, one)
        offer, = [f for _, f in packets if f['type'] == 'GROUP']
        assert not offer['state']['nonce'] and key(two) not in json.dumps(offer)
        close(host, one)
        one = migrate(one)
        connect(host, one)
        assert status(one, room) == 'offer'
        rejected(one, 'p.postGroup(arg,"too early")', room)
        rejected(one, 'p.joinGroup(arg)', room)
        rejected(one, 'p.checkGroupMember(...arg)', [room, key(host), profiles[host]])
        rejected(one, 'p.attachGroup(...arg,()=>true)', [room, key(host), profiles[host]])
        one.evaluate('id=>p.introduceGroup(id)', room)
        flush(host, one)
        close(host, one)
        reopen(host)
        host = migrate(host)
        packets = connect(host, two)
        offered = [f for _, f in packets if f['type'] == 'GROUP' and f['state']['id'] == room]
        assert len(offered) == 1 and key(one) not in json.dumps(offered[0])
        two.evaluate('id=>p.introduceGroup(id)', room)
        flush(host, two)
        close(host, two)
        two = migrate(two)
        connect(host, two)
        assert status(two, room) == 'review'
        two.evaluate('id=>p.joinGroup(id)', room)
        flush(host, two)
        close(host, two)
        reopen(one)
        one = migrate(one)
        connect(host, one)
        assert status(one, room) == 'review'
        one.evaluate('id=>p.joinGroup(id)', room)
        flush(host, one)
        assert status(one, room) == status(host, room) == 'active'
        one.evaluate('a=>p.receive(...a)', [key(host), offer])
        assert status(one, room) == 'active'
        close(host, one)
        assert status(two, room) == 'waiting'
        two = migrate(two)
        connect(host, two)
        assert status(two, room) == 'active'
        close(host, two)
        return room, offer, host, one, two

    a, b, c, d = map(start, ('River', 'Ash', 'Mira', 'Sky'))
    for guest in (b, c, d):
        save(a, guest)
    a.evaluate("id=>p.post(id,'chat','private')", key(b))
    room, offer, a, b, c = form(a, b, c, 'Workshop')
    assert len(b.evaluate('p.contacts()')) == 1
    print('PASS one live link at a time, hidden guests, separate introductions and joins, restart and stale invitation')
    print('PASS offline profile moves preserve offers, private invitation lists, introductions, review and pending joins')
    post = a.evaluate("id=>p.postGroup(id,'Shared plan')", room)
    for other, modern in ((d, True), (b, False)):
        frames = connect(a, other, modern)
        assert not any(f['type'] == 'GROUP' or f.get('room') == room for _, f in frames)
        assert not a.evaluate("a=>p.receive(...a)", [key(other), dict(type='HAVE', room=room, ids=[post['id']])])
        close(a, other)
    assert d.evaluate('p.groups()') == []
    connect(a, b)
    close(a, b)
    assert b.evaluate("id=>p.groupEvents(id)", room) == [post]
    assert b.evaluate("s=>p.unpack(s)", a.evaluate("id=>p.pack(id)", key(b)))['count'] == 1
    rejected(a, 'p.packGroup(...arg)', [room, key(d)])
    for bad in ([room, post['id'], key(d)], [room, None, key(c)], [None, post['id'], key(c)],
                [room, post['id'], key(a)], [room, post['id']]):
        rejected(a, 'p.packPost(...arg)', bad)
    code = b.evaluate('a=>p.packGroup(...a)', [room, key(c)])
    rejected(d, 'p.unpackGroup(arg)', code)
    assert c.evaluate('code=>p.importGroup(code)', code)['added'] == 1
    assert c.evaluate('code=>p.importGroup(code)', code)['added'] == 0
    print('PASS legacy and unrelated links saw no group frames, personal files stayed separate, group import was idempotent')

    # A second group has a different pair of guests. One later saves a
    # separate personal contact with the same signing key under a new name.
    extra, _, a, d, c = form(a, d, c, 'Orchard')
    rejected(a, 'p.packPost(...arg)', [extra, post['id'], key(c)])
    alias = dict(profiles[c], name='A different name')
    d.evaluate('person=>p.add(person)', alias)
    reopen(d)
    assert status(d, extra) == 'active'
    d.evaluate("""async person=>{
        window.sent=[];
        window.end=await p.attachSaved(person.id,person,f=>sent.push(f),true);
        await p.sync(person.id);
    }""", alias)
    assert not d.evaluate('sent.some(f=>f.type==="GROUP")')
    assert not d.evaluate("a=>p.receive(...a)", [key(c), offer])
    d.evaluate('end()')
    print('PASS an old group reopens despite a different personal name, with no group sync on the mismatched link')
    for participant, card in ((c, alias), (c, profiles[b]), (b, profiles[b]), (d, profiles[d])):
        rejected(b, 'p.attachGroup(...arg,()=>true)', [room, key(participant), card])
    rejected(d, 'p.checkGroupMember(...arg)', [extra, key(c), alias])
    assert d.evaluate('a=>p.checkGroupMember(...a)', [extra, key(c), profiles[c]]) == profiles[c]
    connect(a, c)
    scoped(a, c, room)
    scoped(a, c, extra)
    scoped(c, d, extra)
    catch_up(a, c, room)
    catch_up(a, c, extra)
    catch_up(c, d, extra)
    personal = a.evaluate("id=>p.post(id,'chat','Private for Mira')", key(c))
    flush(a, c)
    assert not drain(a, c, room) and not drain(a, c, extra)
    assert c.evaluate("id=>p.events(id,'chat')", key(a)) == [personal]
    for frame in (offer, dict(type='GROUP', room=room, state=offer['state']),
                  dict(type='WANT', room=extra, ids=[post['id']]),
                  dict(type='HAVE', room=personal['room'], ids=[personal['id']]),
                  dict(type='EVENT', room=room, event=personal),
                  dict(type='EVENT', room=room, event=dict(post, content='Edited'))):
        assert not c.evaluate('a=>p.receiveGroup(...a)', [room, key(a), frame])
    want = dict(type='WANT', room=room, ids=[post['id']])
    assert not c.evaluate('a=>p.receiveGroup(...a)', [room, key(b), want])
    assert not drain(c, a, room)
    deliver(c, a, room, [want])
    assert drain(c, a, room) == [dict(type='EVENT', room=room, event=post)]
    assert not drain(c, a, extra) and not c.evaluate('sent.length')
    assert c.evaluate('a=>p.receive(...a)', [key(a), want])
    assert c.evaluate('sent.splice(0)') == [dict(type='EVENT', room=room, event=post)]
    assert not drain(c, a, room)
    other_post = d.evaluate("id=>p.postGroup(id,'Pick fruit')", extra)
    catch_up(c, d, extra)
    catch_up(a, c, extra)
    assert a.evaluate("id=>p.groupEvents(id)", extra) == [other_post]
    assert not drain(c, a, room)
    disconnect(a, c, extra)
    disconnect(a, c, room)
    flush(a, c)
    close(a, c)
    print('PASS two groups and a personal link in parallel, requests stay on their own channel, shared posts relay to a third member')
    declined = a.evaluate("ids=>p.newGroup(ids,'Tomorrow','chat')", [key(b), key(d)])
    connect(a, b)
    b.evaluate('id=>p.leaveGroup(id)', declined)
    close(a, b)
    reopen(b)
    b = migrate(b)
    replay = connect(a, b)
    assert any(f['type'] == 'GROUP' and f['state']['id'] == declined for _, f in replay)
    rejected(b, 'p.introduceGroup(arg)', declined)
    close(a, b)
    assert status(b, declined) is None
    a.close()
    b.evaluate("""async id=>{
        for(let i=0;i<150;i++)await p.postGroup(id,'Plan '+i);
    }""", room)
    reopen(b)
    scoped(b, c, room)
    first_batch = drain(b, c, room)
    assert [len(f['ids']) for f in first_batch] == [128, 23]
    deliver(c, b, room, first_batch)
    assert sum(len(f['ids']) for f in drain(c, b, room) if f['type'] == 'WANT') == 16
    scoped(b, c, room)  # Missed requests recovered on an independent connection.
    catch_up(b, c, room)
    deliver(c, b, room, [dict(type='EVENT', room=room, event=post)])
    left, right = [p.evaluate('r=>p.groupEvents(r)', room) for p in (b, c)]
    assert left == right and len(left) == 151 and post in left
    for page in b, c:
        assert page.evaluate("p.contacts().map(x=>x.id)") == [key(a)]
    print('PASS 151 posts on a room-only link after organizer exits, interrupted inventory, bounded requests, no personal contacts added')
    save(b, c)
    connect(b, c)
    assert not c.evaluate('id=>p.events(id)', key(b))
    c.evaluate('p.rememberDrafts(true)')
    c.evaluate("args=>p.updateDraft(...args)", [room, 'Unsent workshop reply', post['id']])
    c.evaluate("id=>p.updateDraft(id,'Unsent in the other group')", extra)
    tab = c.context.new_page()
    tab.goto(origin)
    tab.wait_for_function('window.ready')
    assert tab.evaluate('id=>p.localDraft(id)', room) == dict(text='Unsent workshop reply', parent=post['id'])
    tab.evaluate('id=>p.leaveGroup(id)', room)
    assert tab.evaluate('id=>p.localDraft(id)', room) is None
    # A reload could skip a stale row for a departed room. Check that the
    # encrypted row was actually deleted in the leave transaction.
    assert tab.evaluate("""()=>new Promise((resolve,reject)=>{
        const request=indexedDB.open('common-room-pocket-v2');
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
            const db=request.result,tx=db.transaction('device');
            const range=IDBKeyRange.bound(['forum.draft'],['forum.draft',[]]);
            const keys=tx.objectStore('device').getAllKeys(range);
            tx.oncomplete=()=>{db.close();resolve(keys.result);};
            tx.onabort=()=>reject(tx.error);
        };
    })""") == [['forum.draft', extra]]
    assert not c.evaluate('a=>p.receiveGroup(...a)', [room, key(b), want])
    assert not c.evaluate('a=>p.syncGroup(...a)', [room, key(b)])
    assert c.evaluate('id=>p.localDraft(id)', room) is None
    rejected(c, "p.updateDraft(arg,'Stale workshop reply')", room)
    assert c.evaluate('id=>p.localDraft(id)', extra) == dict(text='Unsent in the other group', parent=None)
    rejected(c, 'p.attachGroup(...arg,()=>true)', [room, key(b), profiles[b]])
    assert not drain(c, b, room)
    tab.close()
    private = b.evaluate("id=>p.post(id,'chat','Still private')", key(c))
    flush(b, c)
    assert c.evaluate("id=>p.events(id)", key(b)) == [private]
    still_live = d.evaluate("id=>p.postGroup(id,'Tomorrow?')", extra)
    catch_up(c, d, extra)
    assert still_live in c.evaluate('id=>p.groupEvents(id)', extra)
    c.evaluate('args=>p.updateDraft(...args)', [extra, 'At noon', still_live['id']])
    reply = c.evaluate("arg=>p.postGroup(arg[0],'At noon',arg[1])", [extra, still_live['id']])
    assert c.evaluate('id=>p.localDraft(id)', extra) is None
    catch_up(c, d, extra)
    disconnect(c, d, extra)
    disconnect(b, c, room)
    close(b, c)
    reopen(c)
    assert c.evaluate('id=>p.localDraft(id)', extra) is None
    c.evaluate("id=>p.updateDraft(id,'Keep on the old device')", extra)
    c = migrate(c)
    assert not c.evaluate('p.keepDrafts()') and c.evaluate('id=>p.localDraft(id)', extra) is None
    print('PASS leaving cleared only that group’s draft, a matching reply consumed its own, profile moves excluded drafts')
    replay = connect(b, c)
    assert any(f['type'] == 'GROUP' and f['state']['id'] == room for _, f in replay)
    assert status(c, room) is None and status(c, extra) == 'active'
    rejected(c, 'p.joinGroup(arg)', room)
    rejected(c, 'p.postGroup(arg,"No longer a member")', room)
    rejected(c, 'p.importGroup(arg)', code)
    close(b, c)
    assert reply['parent'] == still_live['id'] and reply in c.evaluate('id=>p.groupEvents(id)', extra)
    followup = c.evaluate("arg=>p.postGroup(arg[0],'Meet outside',arg[1])", [extra, reply['id']])
    scoped(c, d, extra)
    catch_up(c, d, extra)
    assert followup['parent'] == reply['id'] and followup in d.evaluate('id=>p.groupEvents(id)', extra)
    disconnect(c, d, extra)
    assert not errors, errors
    print('PASS cross-tab leave stops one group while other conversations continue, replay and reconnection keep dismissed groups closed')
    print('PASS moved profiles reject dismissed and left groups while a retained thread accepts and syncs new replies')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        try:
            exercise(browser, 'http://127.0.0.1:'+str(server.server_port))
        finally:
            browser.close()
            server.shutdown()
