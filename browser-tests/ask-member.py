"""Ask one person for an expired post. Run from the root with Chromium.

Optional arguments are the current Linux executable and a 2.5 holder executable.
Use - for the first argument to run the reader from source with an older holder.
"""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop import local_ports, open_tab, room, send
from linked import fits, peer


ROOT = Path(__file__).resolve().parents[1]
NAMES = ['Sam', 'Alice', 'Bob']
FIRST = 'We need the final captions by Thursday.'
SECOND = 'The photo essay opens the next issue.'
# The signed file for this post cannot fit into one private message.
TARGET = (FIRST + '\n').ljust(2000, 'é')
GROUP_DRAFT = 'Unsent note to the Field Notes editors'
DM_DRAFT = 'Unfinished private question for Bob'


def setup(folder):
    current = ([str(Path(sys.argv[1]).resolve())] if len(sys.argv) > 1 and sys.argv[1] != '-'
               else ['node', str(ROOT/'peer.mjs')])
    holder = [str(Path(sys.argv[2]).resolve())] if len(sys.argv) > 2 else current
    base = local_ports()
    env = {k: v for k, v in os.environ.items() if not k.startswith('FORUM_')}
    peers = [(cmd, dict(env, RELAY_HOME=str(folder/name), RELAY_WEB_PORT=str(base+i),
                        RELAY_PEER_PORT=str(base+3+i)), folder)
             for i, (cmd, name) in enumerate(zip([current, current, holder], NAMES))]

    def cli(i, *args):
        cmd, settings, cwd = peers[i]
        subprocess.run([*cmd, *args], env=settings, cwd=cwd, check=True,
                       stdout=subprocess.DEVNULL, timeout=15)

    for i, name in enumerate(NAMES):
        cli(i, 'init', name, '127.0.0.1')
    cli(0, 'invite', 'group.json', 'Alice.address.json', 'Bob.address.json')
    organizer = json.loads((folder/'group.json').read_text())['organizer']
    for i in range(3):
        cli(i, 'join', 'group.json', organizer)
    keys = [json.loads((folder/(name+'.address.json')).read_text())['id'] for name in NAMES]
    return peers, keys


def prepare(browser, folder, peers, errors):
    with ExitStack() as stack:
        urls = [stack.enter_context(peer(*p)) for p in peers]
        sam, alice, bob = [open_tab(browser, url, errors) for url in urls]
        alice.bring_to_front()
        send(alice, TARGET)
        send(alice, SECOND)
        for page in (sam, bob):
            page.bring_to_front()
            expect(page.locator('#messages')).to_contain_text(FIRST, timeout=12000)
            expect(page.locator('#messages')).to_contain_text(SECOND)
        for page in (sam, alice, bob):
            page.context.close()
    # Age only Sam's receipt of the first message on the stopped test peer.
    journal = folder/'Sam'/'device'/'events.jsonl'
    rows = [json.loads(line) for line in journal.read_text().splitlines()]
    assert len(rows) == 2
    old, = [r for r in rows if r['event']['content'] == TARGET]
    old['received'] = 1
    journal.write_text(''.join(json.dumps(r)+'\n' for r in rows))
    return old['event'], journal


def state(page, url):
    origin, token = url.split('/#key=')
    response = page.request.get(origin+'/api/state', headers={'authorization': 'Bearer '+token})
    assert response.ok
    return response.json()


def find(page, post):
    page.press('#list [data-act=saved]', 'Enter')
    page.press('#sheet [data-act=missing-posts]', 'Enter')
    page.press('#sheet [data-act=find-post][data-key="'+post+'"]', 'Enter')
    expect(page.locator('#recover-file')).to_be_visible()


def review(page, post, recipient):
    find(page, post)
    page.press('#sheet [data-act=ask-member]', 'Enter')
    option = page.locator('#sheet [data-act=choose-member][data-key="'+recipient+'"]')
    expect(option).to_contain_text('Bob')
    option.press('Enter')
    expect(page.locator('#sheet [data-act=send-request]')).to_be_visible()
    expect(page.locator('#sheet')).to_contain_text('Bob')
    fits(page)


def confirm(page, action):
    page.click('#sheet [data-act='+action+']')
    page.click('#sheet [data-act=protect-confirm]')
    expect(page.locator('#sheet')).to_be_hidden()


def network(page, label):
    page.click('#me [aria-label=Settings]')
    page.click('#sheet [data-act=online]')
    expect(page.locator('#me')).to_contain_text(label, timeout=15000)


def run(browser, folder):
    errors, writes, downloads = [], [], []
    peers, (reader, author, holder) = setup(folder)
    event, journal = prepare(browser, folder, peers, errors)
    post = event['id']
    assert event['author'] == author
    # Alice, the original author, stays offline from this point on.
    with peer(*peers[0]) as owner, peer(*peers[2]) as other:
        sam, bob = [open_tab(browser, link, errors) for link in (owner, other)]
        sam.bring_to_front()
        expect(sam.locator('#me')).to_contain_text('Connected', timeout=12000)
        network(sam, 'Offline')
        expect(sam.locator('#messages')).not_to_contain_text(FIRST)
        expect(sam.locator('#messages')).to_contain_text(SECOND)
        sam.click('#me [aria-label=Settings]')
        sam.check('#cache')
        sam.click('#dismiss')
        sam.fill('#write', GROUP_DRAFT)
        room(sam, 'dm:'+holder)
        sam.fill('#write', DM_DRAFT)
        room(sam, 'runs')
        sam.on('request', lambda req: writes.append(req.url.split('/api/')[-1])
               if req.method == 'POST' else None)

        review(sam, post, holder)
        sam.keyboard.press('Escape')
        expect(sam.locator('#sheet')).to_be_hidden()
        review(sam, post, holder)
        second = open_tab(browser, owner, errors)
        second.locator('.post').filter(has_text=SECOND).locator('[data-act=post-actions]').click()
        confirm(second, 'mute')
        sam.bring_to_front()
        expect(sam.locator('#sheet')).to_be_hidden(timeout=10000)
        expect(sam.locator('#sheet [data-act=send-request]')).to_have_count(0)
        assert not writes and not state(sam, owner)['private']['messages']
        second.bring_to_front()
        second.click('#me [aria-label=Settings]')
        second.click('#sheet [data-act=protections]')
        confirm(second, 'unmute')
        second.context.close()
        sam.bring_to_front()
        expect(sam.locator('#messages')).to_contain_text(SECOND)
        print('PASS cancelled review and a mute from another screen sent no request')

        review(sam, post, holder)
        with sam.expect_response(lambda res: res.request.method == 'POST' and '/api/' in res.url) as reply:
            sam.press('#sheet [data-act=send-request]', 'Enter')
        assert reply.value.ok
        expect(sam.locator('#sheet [data-act=send-request]')).to_have_count(0)
        if sam.locator('#sheet').is_visible():
            sam.click('#dismiss')
        snapshot = state(sam, owner)
        queued, = snapshot['private']['messages']
        assert not snapshot['online'] and queued['status'] == 'queued'
        assert queued['from'] == reader and queued['to'] == holder
        text = queued['content']
        assert post in text and 'Keep a signed copy' in text
        assert all(s not in text for s in (FIRST, SECOND, GROUP_DRAFT, DM_DRAFT))
        assert [e['content'] for e in snapshot['events']] == [SECOND]
        assert writes == ['request-post']
        find(sam, post)
        sam.press('#sheet [data-act=ask-member]', 'Enter')
        sam.fill('#member-search', 'no such member')
        expect(sam.locator('#member-list [data-act=choose-member]')).to_have_count(0)
        sam.fill('#member-search', 'bOB')
        choice = sam.locator('#member-list [data-act=choose-member]')
        expect(choice).to_have_count(1)
        choice.press('Enter')
        expect(sam.locator('#sheet')).to_contain_text('waiting for delivery')
        expect(sam.locator('#sheet [data-act=send-request]')).to_have_count(0)
        sam.click('#dismiss')
        room(sam, 'dm:'+holder)
        expect(sam.locator('#messages .post')).to_contain_text('Queued')
        expect(sam.locator('#write')).to_have_value(DM_DRAFT)
        room(sam, 'runs')
        expect(sam.locator('#write')).to_have_value(GROUP_DRAFT)
        cache = sam.evaluate('JSON.stringify(localStorage)')
        assert SECOND in cache and all(s not in cache for s in (DM_DRAFT, post, 'Keep a signed copy'))
        print('PASS one private request queued offline without replacing drafts or entering the group cache')

        bob.bring_to_front()
        bob.on('download', lambda item: downloads.append(item))
        room(bob, 'dm:'+reader)
        bob.click('#title [data-act=info]')
        confirm(bob, 'pause')
        sam.bring_to_front()
        network(sam, 'Connected')
        bob.bring_to_front()
        expect(bob.locator('#me')).to_contain_text('Connected', timeout=12000)
        assert not state(bob, other)['private']['messages']
        bob.click('#title [data-act=info]')
        confirm(bob, 'resume-mail')
        expect(bob.locator('#messages .post')).to_contain_text(post, timeout=15000)
        received, = state(bob, other)['private']['messages']
        assert received['id'] == queued['id'] and received['content'] == text
        assert not downloads
        print('PASS a pause held the request back, then one matching private message arrived')

        locate = bob.locator('#messages [data-act=locate-post]')
        if len(sys.argv) > 2:
            expect(locate).to_have_count(0)
            expect(bob.locator('#messages')).to_contain_text('Keep a signed copy')
            room(bob, 'runs')
            original = bob.locator('#messages .post').filter(has_text=FIRST)
        else:
            # A DM can contain any words. The shortcut must use our own
            # visible local post. It cannot reveal a hidden item or reply.
            def visibility(action):
                origin, token = other.split('/#key=')
                response = bob.request.post(origin+'/api/memory', headers={
                    'authorization': 'Bearer '+token, 'origin':origin
                }, data={'id':post,'action':action})
                assert response.ok
            visibility('hide')
            locate.press('Enter')
            expect(bob.locator('#sheet-title')).to_have_text('No visible copy')
            expect(bob.locator('#sheet [data-act=jump]')).to_have_count(0)
            assert not downloads and len(state(bob, other)['private']['messages']) == 1
            bob.click('#dismiss')
            visibility('restore')
            locate.press('Enter')
            expect(bob.locator('#local-result')).to_be_visible()
            visibility('hide')
            expect(bob.locator('#sheet')).to_be_hidden(timeout=10000)
            visibility('restore')
            locate.press('Enter')
            bob.press('#sheet [data-act=jump][data-key="'+post+'"]', 'Enter')
            original = bob.locator('#post-'+post)
            expect(original).to_be_focused()
        original.locator('[data-act=post-actions]').click()
        assert json.loads(bob.locator('#sheet pre.code').text_content()) == event
        bob.click('#sheet [data-act=record]')
        assert not downloads
        with bob.expect_download() as item:
            bob.click('#sheet [data-act=record-download]')
        raw = item.value.path().read_bytes()
        assert len(downloads) == 1 and len(raw) > 2000
        assert json.loads(raw) == {'format': 'the-forum.record.v1', 'event': event}
        assert len(state(bob, other)['private']['messages']) == 1
        assert not any('Keep a signed copy' in e['content'] for e in state(bob, other)['events'])
        sam.bring_to_front()
        room(sam, 'dm:'+holder)
        expect(sam.locator('#messages .post')).to_contain_text('Delivered', timeout=15000)
        expect(sam.locator('#write')).to_have_value(DM_DRAFT)
        room(sam, 'runs')
        network(sam, 'Offline')
        assert json.loads(journal.read_text())['event']['content'] == SECOND

        # Stand in for a separate, private file handoff between the two people.
        find(sam, post)
        sam.set_input_files('#recover-file', {'name':'Post.json','mimeType':'application/json','buffer':raw})
        expect(sam.locator('#sheet [data-act=confirm-recover]')).to_be_visible()
        assert json.loads(journal.read_text())['event']['content'] == SECOND
        sam.click('#sheet [data-act=confirm-recover]')
        expect(sam.locator('#recovery-status')).to_contain_text('back in your group history')
        sam.click('#sheet [data-act=jump][data-key="'+post+'"]')
        expect(sam.locator('#post-'+post)).to_have_count(1)
        expect(sam.locator('#write')).to_have_value(GROUP_DRAFT)
        restored = state(sam, owner)
        assert len(restored['private']['messages']) == 1 and restored['events'] == [event, snapshot['events'][0]]
        assert restored['via'][post] == 'file' and writes.count('recover-post') == 1
        assert 'post' not in writes and 'memory' not in writes
        assert not errors, 'Unexpected script error during private post request.'
        sam.context.close()
        bob.context.close()
        print('PASS manual lookup and file return restored just the signed original after explicit approval')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as fresh, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, Path(fresh))
        finally:
            browser.close()
