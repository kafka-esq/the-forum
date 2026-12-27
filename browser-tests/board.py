"""Run with python browser-tests/board.py from the source directory."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import expect, sync_playwright


class Host(BaseHTTPRequestHandler):
    def do_GET(self):
        page = ('<!doctype html><title>Embedded discussion</title>'
                '<style>body{margin:0}iframe{display:block;width:100%;height:98vh;border:0}</style>'
                f'<iframe src="{self.server.board}/?theme=dark&accent=ffdd44" title="Test board"></iframe>')
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(page.encode())

    def log_message(self, *args):
        pass


def run():
    with tempfile.TemporaryDirectory(prefix='Common Room board ') as root, sync_playwright() as p:
        site = ThreadingHTTPServer(('127.0.0.1', 0), Host)
        origin = f'http://127.0.0.1:{site.server_port}'
        threading.Thread(target=site.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        process = None
        data = Path(root)

        def launch(port='0', public=False, follow=False):
            nonlocal process
            process = subprocess.Popen(['node', 'board/server.mjs'], stdout=subprocess.PIPE, text=True,
                                       env={**os.environ, 'BOARD_DATA': root, 'PORT': port, 'BOARD_SITE': origin,
                                            'BOARD_KEYS': '', 'BOARD_FOLLOW': 'yes' if follow else '',
                                            'BOARD_OPEN': 'yes' if public else '', 'BOARD_ORIGIN': '', 'BOARD_TITLE': 'The river'})
            url = process.stdout.readline().strip()
            assert url.startswith('Open http://127.0.0.1:')
            return url[5:].removesuffix('/example')

        errors, requests = [], []

        def new(width):
            t = browser.new_context(viewport={'width': width, 'height': 850}).new_page()
            t.set_default_timeout(6000)
            t.on('pageerror', lambda e: errors.append(str(e)))
            t.on('request', lambda r: requests.append(r.url + ' ' + (r.post_data or '')))
            return t

        def unlock(t):
            expect(t.locator('#welcome')).to_be_visible()
            t.locator('#code').fill(code)
            t.locator('#access button').click()
            expect(t.locator('#room')).to_be_visible()
            expect(t.locator('#title')).to_have_text('The river')
            expect(t.locator('#message')).to_have_attribute('aria-describedby', 'audience')
            expect(t.locator('#composer #audience')).to_contain_text('site operator and anyone with the board code')

        def post(t, text, name=''):
            if name:
                t.locator('#name').fill(name)
            t.locator('#message').fill(text)
            t.locator('#send').click()
            expect(t.locator('.copy').filter(has_text=text)).to_have_count(1)

        def rejected_link(fragment, explanation):
            page = new(320)
            page.goto(server+'/#reply='+fragment)
            expect(page.locator('#error')).to_contain_text(explanation)
            expect(page.locator('#visit')).to_be_visible()
            for item in ['#composer', '#welcome', '#follow']:
                expect(page.locator(item)).to_be_hidden()
            assert page.evaluate('location.hash') == ''
            return page

        try:
            server = site.board = launch()
            code = json.loads((data/'board.json').read_text())['pass']
            desktop, mobile = new(1100), new(320)
            desktop.goto(server+'/example')
            example = desktop.frame_locator('#demo')
            example.locator('#code').fill('invalid')
            example.locator('#access button').click()
            expect(example.locator('#error')).to_contain_text('didn’t work')
            unlock(example)
            injection = '<img src=x onerror="alert(1)">'
            post(example, injection, 'River')
            expect(example.locator('img')).to_have_count(0)
            expect(example.locator('.badge')).to_have_text('You')
            mobile.goto(origin)
            phone = mobile.frame_locator('iframe')
            unlock(phone)
            expect(phone.locator('html')).to_have_attribute('data-theme', 'dark')
            assert phone.locator('#send').evaluate('e=>getComputedStyle(e).backgroundColor') == 'rgb(255, 221, 68)'
            assert phone.locator('#send').evaluate('e=>getComputedStyle(e).color') == 'rgb(0, 0, 0)'
            expect(phone.locator('.badge')).not_to_have_text('You')
            phone.locator('#message').fill('Secret unfinished draft')
            phone.locator('.reply').first.click()
            expect(phone.locator('#composer #audience')).to_be_visible()
            expect(phone.locator('#composer #audience')).to_contain_text('site operator')
            phone.locator('#message').fill('Draft reply during refresh')
            post(example, 'Another topic while you type')
            phone.locator('#refresh').click()
            expect(phone.locator('.copy').filter(has_text='Another topic while you type')).to_have_count(1)
            expect(phone.locator('.slot #message')).to_have_value('Draft reply during refresh')
            expect(phone.locator('.slot #audience')).to_contain_text('site operator')
            post(phone, 'The west picnic tables.', 'Willow')
            expect(phone.locator('#message')).to_have_value('Secret unfinished draft')
            example.locator('#refresh').click()
            expect(example.locator('.children .copy')).to_have_text('The west picnic tables.')
            example.locator('.thread').first.locator('article').first.locator('.reply').click()
            post(example, 'Check the east gate as well.')
            example.locator('.children .reply').first.click()
            post(example, 'See you there.')
            phone.locator('#refresh').click()
            expect(phone.locator('.nested .quote')).to_contain_text('Willow')
            expect(phone.locator('.children .copy')).to_have_text([
                'The west picnic tables.', 'See you there.', 'Check the east gate as well.'])
            for frame in [phone, example]:
                assert frame.locator('body').evaluate('b=>b.scrollWidth <= innerWidth')
                frame.locator('.who button').first.click()
                expect(frame.locator('#details code')).to_be_visible()
                assert frame.locator('#dialog').evaluate('e=>e.scrollWidth<=e.clientWidth')
                frame.locator('#close').click()
            assert all(code not in r and 'Secret unfinished draft' not in r and '"secret"' not in r for r in requests)
            assert phone.locator('body').evaluate('e=>!JSON.stringify(localStorage).includes("Secret unfinished draft")')
            print('PASS invitation, signed topic, cross-origin embed, dark accent, private draft, reply chain and 320px layout')

            process.terminate()
            process.wait(timeout=5)
            assert launch(server.rsplit(':', 1)[1]) == server
            desktop.reload()
            unlock(example)
            expect(example.locator('.copy')).to_have_count(5)
            expect(example.locator('.badge').first).to_have_text('You')
            desktop.locator('.embed summary').click()
            desktop.select_option('#theme', 'dark')
            desktop.locator('#options button').click()
            expect(desktop.locator('#snippet')).to_contain_text('theme=dark')
            expect(example.locator('#welcome')).to_be_visible()
            assert code not in desktop.locator('#snippet').inner_text()
            print('PASS server restart, consistent author key, reload requires code and embed settings')

            def altered(route):
                res = route.fetch()
                obj = res.json()
                if 'posts' in obj:
                    obj['posts'][0]['name'] = 'Wrong person'
                route.fulfill(response=res, json=obj)

            reader = new(390)
            reader.route('**/posts?after=*', altered)
            reader.goto(server)
            reader.fill('#code', code)
            reader.click('#access button')
            expect(reader.locator('#error')).to_contain_text('Could not verify')
            expect(reader.locator('article')).to_have_count(0)
            assert not errors
            print('PASS client refuses a modified author name before display')

            room = json.loads((data/'board.json').read_text())['room']
            def journal():
                return [json.loads(line)['event'] for line in (data/'topics.jsonl').read_text().splitlines()]
            nested = next(event['id'] for event in journal() if event['content']=='See you there.')
            fragment = room+'.'+nested
            private = rejected_link(fragment, 'invitation code')
            private.click('#visit')
            unlock(private)
            expect(private.locator('#top #composer')).to_be_visible()
            expect(private.locator('#follow')).to_be_hidden()
            private.close()

            # A policy change can expose a board even if nobody adds a post.
            viewer = new(390)
            viewer.goto(server)
            unlock(viewer)
            viewer.fill('#message', 'Draft across a change in audience')
            process.terminate()
            process.wait(timeout=5)
            assert launch(server.rsplit(':', 1)[1], public=True) == server
            # A half-verified update must not change the audience of text
            # typed under the still-visible invitation-only notice.
            def broken_public(route):
                res = route.fetch()
                obj = res.json()
                assert obj['publicAccess']
                obj['posts'] = [{'event': {}}]
                obj['next'] += 1
                obj['total'] = obj['next']
                route.fulfill(response=res, json=obj)
            viewer.route('**/posts?after=*', broken_public, times=1)
            viewer.click('#refresh')
            expect(viewer.locator('#error')).to_contain_text('Could not verify')
            expect(viewer.locator('#summary')).to_contain_text('Invitation only')
            viewer.fill('#message','')
            viewer.fill('#message', 'Draft across a change in audience')
            viewer.fill('#name','Holly')
            viewer.click('#send')
            expect(viewer.locator('#summary')).to_contain_text('Public')
            expect(viewer.locator('#failed')).to_contain_text('audience changed')
            expect(viewer.locator('.copy').filter(has_text='Draft across a change')).to_have_count(0)
            expect(viewer.locator('#audience')).to_contain_text('Anyone can read your post')
            expect(viewer.locator('#audience')).to_contain_text('site operator')
            expect(viewer.locator('#message')).to_have_value('Draft across a change in audience')
            assert not errors
            viewer.click('#send')
            expect(viewer.locator('#dialog')).to_be_visible()
            viewer.click('#close')
            expect(viewer.locator('#message')).to_have_value('Draft across a change in audience')
            viewer.click('#send')
            viewer.get_by_role('button',name='Post publicly').click()
            expect(viewer.locator('.copy').filter(has_text='Draft across a change')).to_have_count(1)
            assert not errors
            print('PASS reply survives refresh, wider audience requires review and explicit public confirmation')
            rejected_link(fragment, 'no longer accepts links').close()
            expect(viewer.locator('#follow')).to_be_hidden()

            # Leave the original nested reply outside the compact preview and
            # push its thread past both the visible list and the first API page.
            viewer.evaluate('''async ([room,parent])=>{
                const {newIdentity,signPost,relayEncode,relayDecode}=await import('/core.mjs');
                const author=await newIdentity(),name='Morgan';
                const key=await crypto.subtle.importKey('pkcs8',relayDecode(author.secret),'Ed25519',false,['sign']);
                for(let n=0;n<96;n++){
                    const event=await signPost(author,room,'Update '+n,n<2?parent:null);
                    const bytes=new TextEncoder().encode(JSON.stringify(['common-room.byline.v1',room,event.id,name]));
                    const proof=relayEncode(await crypto.subtle.sign('Ed25519',key,bytes));
                    const response=await fetch('/posts',{method:'POST',body:JSON.stringify({event,name,proof}),
                        headers:{'content-type':'application/json','X-Forum-Audience':'public'}});
                    if(!response.ok)throw Error('Unable to prepare an older thread.');
                }
            }''', [room, journal()[0]['id']])
            assert len(journal()) > 100
            process.terminate()
            process.wait(timeout=5)
            assert launch(server.rsplit(':',1)[1], public=True, follow=True) == server
            before = journal()
            rejected_link('truncated', 'incomplete').close()
            rejected_link('board-'+'X'*32+'.'+nested, 'different board').close()
            rejected_link(room+'.'+'A'*43, 'missing').close()
            rejected_link(fragment+'&content=surprise', 'incomplete').close()
            print('PASS unavailable, unlisted, malformed, missing or wrong-board targets never opened a composer')

            tampered = new(390)
            tampered.route('**/posts?after=100', altered)
            tampered.goto(server+'/#reply='+fragment)
            expect(tampered.locator('#error')).to_contain_text('Could not verify')
            expect(tampered.locator('#composer')).to_be_hidden()
            expect(tampered.locator('#follow')).to_be_hidden()
            tampered.unroute('**/posts?after=100', altered)
            tampered.click('#retry')
            expect(tampered.locator('#reply-'+nested+' #composer')).to_be_visible()
            tampered.close()

            fresh = new(320)
            fresh.goto(server+'/#reply='+fragment)
            expect(fresh.locator('.nested #reply-'+nested+' #message')).to_be_focused()
            assert fresh.evaluate('location.hash') == ''
            expect(fresh.locator('#message')).to_have_value('')
            expect(fresh.locator('#message')).to_have_attribute('aria-describedby','target audience')
            expect(fresh.locator('#target')).to_have_text('Replying to River')
            expect(fresh.locator('#audience')).to_contain_text('Anyone can read')
            expect(fresh.locator('#send')).to_be_disabled()
            assert fresh.evaluate('localStorage.length') == 0
            # Exercise clipboard and manual selection without touching the system clipboard.
            fresh.evaluate('''()=>Object.defineProperty(navigator,'clipboard',{value:{
                writeText:async text=>{if(window.copied)throw Error('Unavailable');window.copied=text;}
            }})''')
            fresh.get_by_role('button', name='Follow this board').click()
            expect(fresh.locator('#details code')).to_have_text(server)
            expect(fresh.locator('#details')).to_contain_text('Website boards')
            expect(fresh.locator('#details')).to_contain_text('Follow a board')
            assert fresh.locator('#dialog').evaluate('e=>e.scrollWidth<=e.clientWidth')
            assert fresh.locator('body').evaluate('b=>b.scrollWidth <= innerWidth')
            fresh.get_by_role('button',name='Copy board address').click()
            expect(fresh.locator('#details button')).to_have_text('Copied')
            assert fresh.evaluate('window.copied') == server
            fresh.click('#close')
            fresh.click('#follow')
            fresh.click('#details button')
            expect(fresh.locator('#details button')).to_contain_text('copy manually')
            assert fresh.evaluate('getSelection().toString()') == server
            fresh.click('#close')
            assert journal() == before
            post(fresh, 'Bring the updated list.', 'June')
            assert len(journal()) == len(before)+1
            assert journal()[-1]['parent'] == nested
            assert journal()[-1]['room'] == room
            assert not errors, errors
            print('PASS a verified link focused the old nested reply, copied just the origin and posted only after confirmation')
        finally:
            browser.close()
            if process and process.poll() is None:
                process.terminate()
                process.wait(timeout=5)
            site.shutdown()
            site.server_close()


if __name__ == '__main__':
    run()
