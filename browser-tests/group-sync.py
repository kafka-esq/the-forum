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

    def start(name):
        page = browser.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(origin)
        page.wait_for_function('window.ready')
        profiles[page] = page.evaluate('n=>p.register(n)', name)
        return page

    def reopen(page):
        page.reload()
        page.wait_for_function('window.ready')
        assert page.evaluate('p.self()') == profiles[page]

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

    def status(page, room):
        return page.evaluate('r=>p.groups().find(g=>g.id===r)?.status', room)

    def form(host, one, two, name):
        room = host.evaluate('a=>p.newGroup(a.slice(0,2),a[2],"board")', [key(one), key(two), name])
        packets = connect(host, one)
        offer, = [f for _, f in packets if f['type'] == 'GROUP']
        assert not offer['state']['nonce'] and key(two) not in json.dumps(offer)
        assert status(one, room) == 'offer'
        rejected(one, 'p.postGroup(arg,"too early")', room)
        rejected(one, 'p.joinGroup(arg)', room)
        one.evaluate('id=>p.introduceGroup(id)', room)
        flush(host, one)
        close(host, one)
        reopen(host)
        packets = connect(host, two)
        offered = [f for _, f in packets if f['type'] == 'GROUP' and f['state']['id'] == room]
        assert len(offered) == 1 and key(one) not in json.dumps(offered[0])
        two.evaluate('id=>p.introduceGroup(id)', room)
        flush(host, two)
        assert status(two, room) == 'review'
        two.evaluate('id=>p.joinGroup(id)', room)
        flush(host, two)
        close(host, two)
        reopen(one)
        connect(host, one)
        assert status(one, room) == 'review'
        one.evaluate('id=>p.joinGroup(id)', room)
        flush(host, one)
        assert status(one, room) == status(host, room) == 'active'
        one.evaluate('a=>p.receive(...a)', [key(host), offer])
        assert status(one, room) == 'active'
        close(host, one)
        assert status(two, room) == 'waiting'
        connect(host, two)
        assert status(two, room) == 'active'
        close(host, two)
        return room, offer

    a, b, c, d = map(start, ('River', 'Ash', 'Mira', 'Sky'))
    for guest in (b, c, d):
        save(a, guest)
    a.evaluate("id=>p.post(id,'chat','private')", key(b))
    room, offer = form(a, b, c, 'Workshop')
    assert len(b.evaluate('p.contacts()')) == 1
    print('PASS one live link at a time, hidden guests, separate introductions and joins, restart and stale invitation')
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
    code = b.evaluate('a=>p.packGroup(...a)', [room, key(c)])
    rejected(d, 'p.unpackGroup(arg)', code)
    assert c.evaluate('code=>p.importGroup(code)', code)['added'] == 1
    assert c.evaluate('code=>p.importGroup(code)', code)['added'] == 0
    print('PASS legacy and unrelated links saw no group frames, personal files stayed separate, group import was idempotent')

    # A second group has a different pair of guests. One later saves a
    # separate personal contact with the same signing key under a new name.
    extra, _ = form(a, d, c, 'Orchard')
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
    declined = a.evaluate("ids=>p.newGroup(ids,'Tomorrow','chat')", [key(b), key(d)])
    connect(a, b)
    b.evaluate('id=>p.leaveGroup(id)', declined)
    close(a, b)
    reopen(b)
    connect(a, b)
    close(a, b)
    assert status(b, declined) is None
    a.close()
    save(b, c)
    b.evaluate("""async id=>{
        for(let i=0;i<150;i++)await p.postGroup(id,'Plan '+i);
    }""", room)
    reopen(b)
    connect(b, c)
    left, right = [p.evaluate('r=>p.groupEvents(r)', room) for p in (b, c)]
    assert left == right and len(left) == 151 and post in left
    assert not c.evaluate('id=>p.events(id)', key(b))
    c.evaluate('id=>p.leaveGroup(id)', room)
    close(b, c)
    reopen(c)
    connect(b, c)
    assert status(c, room) is None and status(c, extra) == 'active'
    rejected(c, 'p.importGroup(arg)', code)
    close(b, c)
    assert not errors, errors
    print('PASS 151 posts after organizer exits, declined and left groups stay closed after reconnect and file replay')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        try:
            exercise(browser, 'http://127.0.0.1:'+str(server.server_port))
        finally:
            browser.close()
            server.shutdown()
