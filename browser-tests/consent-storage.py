"""Membership files across isolated browser profiles. Local source fixture only."""
from http.server import ThreadingHTTPServer
import os
from threading import Thread

from playwright.sync_api import sync_playwright

from direct import rejected
from pocket import Handler


def exercise(browser, origin):
    errors = []

    def page(context=None):
        tab = (context or browser.new_context()).new_page()
        tab.on('pageerror', lambda error: errors.append(str(error)))
        tab.goto(origin)
        tab.wait_for_function('window.ready')
        return tab

    def register(name):
        tab = page()
        return tab, tab.evaluate('name=>p.register(name)', name)

    def group(tab, room):
        return tab.evaluate('room=>p.groups().find(g=>g.id===room)', room)

    def reopen(tab):
        tab.reload()
        tab.wait_for_function('window.ready')

    def backup(tab):
        return tab.evaluate("""async()=>{
            const {bytes,key}=await p.backupProfile();
            return {data:[...bytes],key};
        }""")

    def restore(snapshot):
        tab = page()
        tab.evaluate("""async({data,key})=>{
            const bytes=Uint8Array.from(data);
            await p.restoreProfile(bytes,key,await p.reviewProfile(bytes,key));
        }""", snapshot)
        return tab

    def pack(tab, room, person):
        code = tab.evaluate('a=>p.packConsent(...a)', [room, person['id']])
        assert code.startswith('CRJ2.') and code.isascii() and len(code) <= 16384
        return code

    def preview(tab, code, room, sender):
        detail = tab.evaluate('s=>p.unpackConsent(s)', code)
        assert detail['id'] == room and detail['profile'] == sender
        assert detail['name'] == title and detail['format'] == 'board'
        assert detail['changed'] is True
        assert 'state' not in detail and 'targets' not in detail and 'events' not in detail

    def apply(tab, code, room):
        detail = tab.evaluate('s=>p.importConsent(s)', code)
        assert detail['id'] == room and detail['changed'] is True

    def stale(tab, code):
        before = tab.evaluate('p.groups()')
        for method in ('unpackConsent', 'importConsent'):
            assert tab.evaluate('a=>p[a[0]](a[1])', [method, code])['changed'] is False
        assert tab.evaluate('p.groups()') == before

    host, h = register('Taylor')
    ash, a = register('Lee')
    robin, b = register('Lee')
    other, c = register('Lee')
    for guest, card in ((ash, a), (robin, b), (other, c)):
        host.evaluate('peer=>p.add(peer)', card)
        if guest != other:
            guest.evaluate('peer=>p.add(peer)', h)
    host.evaluate("peer=>p.post(peer,'chat','Private message')", a['id'])
    title = 'Entrée 🌿'
    args = [[a['id'], b['id']], title, 'board']
    room, declined = [host.evaluate('a=>p.newGroup(...a)', args) for _ in range(2)]
    assert room != declined
    offer = pack(host, room, a)
    rejected(host, 'p.packConsent(...arg)', [room, c['id']])
    for guest in robin, other:
        rejected(guest, 'p.unpackConsent(arg)', offer)
        rejected(guest, 'p.importConsent(arg)', offer)
        assert guest.evaluate('p.groups()') == []
    for bad in (offer[:-13], 'CRJ2.'+'a'*16380, host.evaluate("id=>p.pack(id)", a['id'])):
        rejected(ash, 'p.unpackConsent(arg)', bad)
        rejected(ash, 'p.importConsent(arg)', bad)
    rejected(ash, 'p.importGroup(arg)', offer)
    rejected(ash, 'p.importPack(arg)', offer)
    other_offer = pack(host, declined, a)
    preview(ash, offer, room, h)
    reopen(ash)
    assert ash.evaluate('p.groups()') == []
    print('PASS same-name contacts and boards, wrong audience, incomplete and mixed files, preview without import')

    # Interrupt the actual group row write. No in-memory or durable group
    # should survive an aborted transaction, and the same file can be retried.
    ash.evaluate("""()=>{
        const proto=IDBObjectStore.prototype, put=proto.put;
        proto.put=function(value,key){
            const result=put.call(this,value,key);
            if(this.name==='device'&&key?.[0]==='forum.group'){
                proto.put=put;
                window.aborted=true;
                this.transaction.abort();
            }
            return result;
        };
    }""")
    rejected(ash, 'p.importConsent(arg)', offer)
    assert ash.evaluate('window.aborted && !p.groups().length')
    reopen(ash)
    assert ash.evaluate('p.groups()') == []
    apply(ash, offer, room)
    stale(ash, offer)
    apply(ash, other_offer, declined)
    before_intro = backup(ash)
    assert group(ash, room)['status'] == 'offer'
    assert {p['id'] for p in group(ash, room)['profiles']} == {h['id'], a['id']}
    rejected(ash, 'p.packConsent(...arg)', [room, h['id']])
    rejected(ash, 'p.joinGroup(arg)', room)
    for proposal in room, declined:
        ash.evaluate('id=>p.introduceGroup(id)', proposal)
        apply(host, pack(ash, proposal, h), proposal)
        apply(robin, pack(host, proposal, b), proposal)
        assert {p['id'] for p in group(robin, proposal)['profiles']} == {h['id'], b['id']}
        robin.evaluate('id=>p.introduceGroup(id)', proposal)
        apply(host, pack(robin, proposal, h), proposal)
    print('PASS interrupted IndexedDB write rolled back, retry worked, first approval disclosed no other guest')

    # A file reviewed before dismissal is never permission to reopen a room.
    later = pack(host, declined, a)
    preview(ash, later, declined, h)
    tab = page(ash.context)
    tab.evaluate('id=>p.leaveGroup(id)', declined)
    rejected(ash, 'p.importConsent(arg)', later)
    tab.close()
    reopen(ash)
    rejected(ash, 'p.importConsent(arg)', other_offer)
    assert group(ash, declined) is None and group(ash, room)['status'] == 'waiting'
    roster = pack(host, room, a)
    apply(ash, roster, room)
    apply(robin, pack(host, room, b), room)
    before_join = backup(ash)
    for guest in ash, robin:
        assert group(guest, room)['status'] == 'review'
        rejected(guest, 'p.packConsent(...arg)', [room, h['id']])
        rejected(guest, "p.postGroup(arg,'Too early')", room)
        guest.evaluate('id=>p.joinGroup(id)', room)
    print('PASS dismissal in a second tab survived imports and restart, namesake room still required roster review')

    # Two tabs commit different guest approvals against the same organizer
    # profile. Deliver the final agreement even if no live links ever existed.
    tab = page(host.context)
    replies = [pack(guest, room, h) for guest in (ash, robin)]
    for local, reply in zip((host, tab), replies):
        local.evaluate('code=>{window.saved=p.importConsent(code)}', reply)
    for local in host, tab:
        assert local.evaluate('saved')['changed'] is True
    tab.close()
    reopen(host)
    assert group(host, room)['status'] == 'active'
    first = pack(host, room, a)
    host.evaluate("id=>p.postGroup(id,'A separate post'.repeat(100))", room)
    final = pack(host, room, a)
    assert len(first) == len(final)
    for guest, card in ((ash, a), (robin, b)):
        agreement = final if guest == ash else pack(host, room, card)
        apply(guest, agreement, room)
        stale(guest, agreement)
        assert group(guest, room)['status'] == 'active'
        assert guest.evaluate('r=>p.groupEvents(r)', room) == []
        assert guest.evaluate('p.contacts()') == [h]
        assert guest.evaluate('id=>p.events(id)', h['id']) == []
    stale(ash, roster)
    stale(ash, offer)
    rejected(ash, 'p.packConsent(...arg)', [room, b['id']])
    # Even a separately saved personal contact does not make a guest the organizer.
    ash.evaluate('peer=>p.add(peer)', b)
    rejected(ash, 'p.packConsent(...arg)', [room, b['id']])
    print('PASS two organizer tabs merged joins, agreement carried no history, guest contacts stayed separate')

    # A peer still holds our newer approval. The imported record cannot
    # restore it on our behalf when reopening an older snapshot.
    ash.context.close()
    old = restore(before_intro)
    rejected(old, 'p.importConsent(arg)', final)
    assert group(old, room)['status'] == 'offer'
    old.context.close()
    old = restore(before_join)
    apply(old, final, room)
    reopen(old)
    review = group(old, room)
    assert review['status'] == 'review' and a['id'] not in review['joined']
    rejected(old, "p.postGroup(arg,'Too early')", room)
    old.evaluate('id=>p.joinGroup(id)', room)
    assert group(old, room)['status'] == 'active'
    old.evaluate('id=>p.leaveGroup(id)', room)
    reopen(old)
    rejected(old, 'p.importConsent(arg)', final)
    assert group(old, room) is None and old.evaluate('p.contacts()') == [h]
    print('PASS old backups required local introduction and join, departure stayed closed after replay')

    # A file cannot create a contact. A preview cannot reserve an invitation
    # slot, even if the last slot is taken in a different tab.
    offers = []
    for _ in range(9):
        new = host.evaluate('a=>p.newGroup(...a)', [[b['id'], c['id']], title, 'board'])
        offers.append((pack(host, new, c), new))
    rejected(other, 'p.unpackConsent(arg)', offers[0][0])
    rejected(other, 'p.importConsent(arg)', offers[0][0])
    assert other.evaluate('p.contacts()') == []
    other.evaluate('peer=>p.add(peer)', h)
    for item in offers[:7]:
        apply(other, *item)
    preview(other, *offers[8], h)
    tab = page(other.context)
    apply(tab, *offers[7])
    rejected(other, 'p.importConsent(arg)', offers[8][0])
    reopen(other)
    assert len(other.evaluate('p.groups()')) == 8
    other.evaluate('r=>p.leaveGroup(r)', offers[0][1])
    apply(other, *offers[8])
    rejected(other, 'p.importConsent(arg)', offers[0][0])
    assert len(other.evaluate('p.groups()')) == 8
    assert not errors, errors
    print('PASS prior contact required and invitation limit rechecked across tabs')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            exercise(browser, 'http://127.0.0.1:' + str(server.server_port))
        finally:
            browser.close()
            server.shutdown()
