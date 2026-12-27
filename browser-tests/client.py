"""Full v2 client trial. Build dist/web first with npm run build:web."""
from functools import partial
from urllib.parse import parse_qs, urlsplit
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import threading
import tempfile

from direct import launch_options, loopback_fixture
from playwright.sync_api import Error as BrowserError, sync_playwright, expect

WEB = Path(__file__).resolve().parents[1] / 'dist' / 'web'


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def assert_offline_app(page):
    url = page.url.split('#', 1)[0].split('?', 1)[0]
    assert page.evaluate('!!navigator.serviceWorker.controller')
    # A freshly launched persistent Chromium profile can report onLine even
    # when networking is disabled. Verify the actual block in another tab.
    # The worker handles only exact asset URLs, so this query must bypass it.
    probe = page.context.new_page()
    try:
        probe.goto(url + '?offline-probe=1', timeout=5000)
    except BrowserError as error:
        if 'net::ERR_INTERNET_DISCONNECTED' not in str(error):
            raise
    else:
        raise AssertionError('The offline context could reach the site.')
    finally:
        probe.close()


def click(t,name,scope=''):
    t.locator(scope+' [data-act="'+name+'"]:visible').first.click()


def fits(t):
    assert t.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    if t.locator('#sheet').is_visible():
        assert t.locator('#sheet').evaluate("el=>el.scrollWidth<=el.clientWidth+1")


def keyboard_action(t,action):
    btn=t.locator('#sheet [data-act="'+action+'"]')
    expect(btn).to_be_visible()
    btn.focus()
    expect(btn).to_be_focused()
    btn.press('Enter')
    expect(t.locator('#handoff')).to_be_visible()
    assert t.locator('#handoff').evaluate('el=>el.scrollWidth<=el.clientWidth+1')


def handoff_image(t,kind):
    code=t.locator('#outgoing').input_value()
    assert code.startswith('CRC2.' if kind=='card' else 'CR2.')
    assert len(code.encode('ascii'))<=1500
    # Inspect a draft only. The test neither invokes a mail app nor sends.
    keyboard_action(t,'email')
    anchor=t.locator('#handoff-email')
    expect(anchor).to_be_visible()
    url=urlsplit(anchor.get_attribute('href'))
    assert url.scheme=='mailto' and not url.path
    assert code in parse_qs(url.query)['body'][0]
    t.click('#handoff-close')
    keyboard_action(t,'show-qr')
    canvas=t.locator('#handoff canvas')
    expect(canvas).to_be_visible()
    images=[]
    for i in range(int(canvas.get_attribute('data-total'))):
        if i:
            t.click('#handoff-next')
        images.append({'name':kind+str(i)+'.png','mimeType':'image/png',
                       'buffer':canvas.screenshot(animations='disabled')})
    t.click('#handoff-close')
    expect(t.locator('#handoff')).to_be_hidden()
    return images


def read_image(t,images):
    keyboard_action(t,'scan-qr')
    for i,png in enumerate(images):
        t.set_input_files('#handoff-file',png)
        if i+1<len(images):
            expect(t.locator('#handoff-status')).to_contain_text(f'Read {i+1} of')
    expect(t.locator('#handoff')).to_be_hidden()
    fits(t)


def check_card(a,b):
    click(a,'exchange')
    click(a,'card','#sheet')
    expect(a.locator('#sheet-title')).to_have_text('My contact card')
    fingerprint=a.locator('#sheet .pair-code').inner_text()
    png=handoff_image(a,'card')
    a.click('#dismiss')
    click(b,'paste-invite')
    read_image(b,png)
    expect(b.locator('#sheet-title')).to_have_text('Add River?')
    expect(b.locator('#sheet .pair-code')).to_have_text(fingerprint)
    click(b,'close','#sheet')
    assert not b.locator('[data-act="open"]').count()
    print('PASS contact QR roundtrip and email draft, cancelling preserves an empty contact list')


def pair(a,b):
    click(a,'invite')
    code=a.locator('#outgoing').input_value()
    assert code.startswith('CR2.')
    invitation=handoff_image(a,'invitation')
    # Both text and a scanned PNG must lead to the same explicit review.
    click(b,'paste-invite')
    b.fill('#input-code',code)
    b.click('#paste button')
    expect(b.locator('#sheet-title')).to_have_text('Connect with River?')
    click(b,'close','#sheet')
    click(b,'paste-invite')
    read_image(b,invitation)
    expect(b.locator('#sheet-title')).to_have_text('Connect with River?')
    assert not b.locator('[data-act="open"]').count()
    click(b,'accept-direct')
    answer=handoff_image(b,'reply')
    click(a,'receive','#sheet')
    read_image(a,answer)
    expect(a.locator('#sheet-title')).to_have_text('Reply from Robin')
    assert not a.locator('[data-act="open"]').count()
    click(a,'accept-direct')
    for t in [a,b]:
        t.wait_for_selector('#matching')
        fits(t)
    code=a.locator('#matching').inner_text()
    assert code==b.locator('#matching').inner_text() and len(code.split())==5
    click(a,'approve')
    expect(b.locator('#matching')).to_be_visible()
    assert not a.locator('[data-act="open"]').count()
    click(b,'approve')
    for t in [a,b]:
        t.wait_for_selector('#write')
        expect(t.locator('#audience')).to_have_text('Connected · Encrypted between your devices')
        expect(t.locator('#write')).to_have_attribute('aria-describedby','conversation-name audience send-hint')
        fits(t)
    print('PASS two private browser profiles, signed offer and answer, matching safety code and two approvals')


def post(t,text):
    t.fill('#write',text)
    t.click('#deliver')
    expect(t.locator('#write')).to_have_value('')
    expect(t.locator('#messages')).to_contain_text(text)


def room(t,name):
    if t.locator('#title [data-act="back"]').is_visible():
        click(t,'back')
    t.locator('#list [data-act="open"]').filter(has_text=name).first.click()


def check():
    assert (WEB/'index.html').exists(), 'Build dist/web first with npm run build:web'
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(WEB))) as web, sync_playwright() as pw:
        threading.Thread(target=web.serve_forever,daemon=True).start()
        url='http://127.0.0.1:'+str(web.server_port)+'/'
        native=bool(os.getenv('NATIVE_LAN'))
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=[] if native else launch_options)
        errors=[]
        pages=[]
        try:
            for width,name in [(1240,'River'),(390,'Robin')]:
                ctx=browser.new_context(viewport={'width':width,'height':830},is_mobile=width<700,has_touch=width<700)
                if not native:
                    ctx.add_init_script(loopback_fixture)
                t=ctx.new_page()
                pages.append(t)
                t.on('pageerror',lambda ex:errors.append(str(ex)))
                t.set_default_timeout(10000)
                t.goto(url)
                t.wait_for_selector('#nickname')
                t.wait_for_function('navigator.serviceWorker.controller!==null')
                fits(t)
                click(t,'appearance')
                t.select_option('[data-pref="scheme"]','dark')
                t.click('[data-key="lake"]')
                t.select_option('[data-pref="scale"]','1.12')
                t.select_option('[data-pref="density"]','compact')
                t.select_option('[data-pref="appearance"]','plain')
                fits(t)
                click(t,'close','#sheet')
                t.reload()
                t.wait_for_selector('#nickname')
                expect(t.locator('html')).to_have_attribute('data-scheme','dark')
                expect(t.locator('html')).to_have_attribute('data-density','compact')
                expect(t.locator('html')).to_have_attribute('data-accent','lake')
                expect(t.locator('.scenery').first).to_be_hidden()
                if width>700:
                    click(t,'appearance')
                    t.select_option('[data-pref="scheme"]','light')
                    click(t,'close','#sheet')
                    expect(t.locator('html')).to_have_attribute('data-scheme','light')
                t.fill('#nickname',name)
                t.click('#register button')
                t.wait_for_selector('#layout')
                fits(t)
            a,b=pages
            print('PASS mobile and desktop registration, light/dark, Lake, large text, compact spacing and plain layout after reload')
            check_card(a,b)
            pair(a,b)
            post(a,'The bridge is open.')
            expect(b.locator('#messages')).to_contain_text('The bridge is open.')
            click(b,'post-actions','#messages')
            click(b,'reply','#sheet')
            post(b,'See you at ten.')
            expect(a.locator('#messages .quote')).to_contain_text('The bridge is open.')
            expect(a.locator('#messages')).to_contain_text('See you at ten.')
            for t in pages:
                room(t,'Board')
                expect(t.locator('#audience')).to_contain_text('Encrypted between your devices')
            post(a,'Route for Saturday')
            expect(b.locator('.topic')).to_contain_text('Route for Saturday')
            click(b,'reply','.topic')
            post(b,'The short trail.')
            expect(a.locator('.topic .response')).to_contain_text('The short trail.')
            # Add a sibling before replying to the first branch. Both peers
            # must locate the exact parent independently of arrival order.
            a.locator('.topic > .topic-actions [data-act=reply]').click()
            post(a,'The north trail.')
            expect(b.locator('.response')).to_have_count(2)
            b.locator('.response').first.locator('[data-act=reply]').click()
            post(b,'Which entrance?')
            branches=['The short trail.', 'Which entrance?', 'The north trail.']
            for t in pages:
                expect(t.locator('.response .body')).to_have_text(branches)
                expect(t.locator('.response[data-depth="2"] .branch-parent')).to_contain_text(branches[0])
                t.locator('.branch-parent').click()
                expect(t.locator('.response').first).to_be_focused()
                fits(t)
            if os.getenv('FORUM_BRANCH_SCREENSHOT')=='1':
                expect(b.locator('.topic .copy-state')).to_have_text(['Another copy reported']*2)
                b.locator('#conversation-name').click()
                path=Path(__file__).resolve().parents[1]/'docs'/'images'/'reply-branches.png'
                b.locator('.topic').screenshot(path=str(path), animations='disabled',caret='hide')
            print('PASS chat quote, two branches, reply to a reply and parent navigation on live WebRTC')
            for t in pages:
                t.context.set_offline(True)
                t.reload()
                t.wait_for_selector('#layout')
                room(t,'Board')
                expect(t.locator('#audience')).to_have_text('No link here · Other tabs may sync')
                click(t,'more-ways','#ribbon')
                expect(t.locator('#sheet')).to_contain_text('encrypted file')
                t.click('#dismiss')
                expect(t.locator('.response .body')).to_have_text(branches)
                room(t,'River' if t==b else 'Robin')
                expect(t.locator('#messages')).to_contain_text('See you at ten.')
                assert t.evaluate("""async ()=> (await Promise.all((await caches.keys()).map(async k=>
                (await (await caches.open(k)).keys()).every(x=>!x.url.includes('/api/'))))).every(Boolean)""")
                assert 'See you at ten.' not in t.evaluate('JSON.stringify(localStorage)')
            print('PASS offline service-worker reload of both apps, histories restored, no private chat in localStorage')
            post(a,'A message without Wi-Fi')
            click(a,'info','#title')
            expect(a.locator('#sheet-body')).to_contain_text('show both public IDs')
            click(a,'pack','#sheet')
            expect(a.locator('#sheet-body')).to_contain_text('encrypted between your two profiles')
            expect(a.locator('#outgoing')).to_be_attached()
            assert not a.locator('#sheet [data-act="email"],#sheet [data-act="show-qr"]').count()
            with tempfile.TemporaryDirectory() as tmp:
                with a.expect_download() as event:
                    click(a,'download','#sheet')
                package=Path(tmp)/'Update.txt'
                event.value.save_as(package)
                text=package.read_text()
                assert text.startswith('CRP2.') and 'A message without Wi-Fi' not in text
                for _ in range(2):
                    click(b,'info','#title')
                    click(b,'receive','#sheet')
                    b.set_input_files('#pick-code',package)
                    click(b,'import','#sheet')
                    expect(b.locator('#messages .bubble').filter(has_text='A message without Wi-Fi')).to_have_count(1)
            a.click('#dismiss')
            post(a,'Meet at the footbridge.')
            click(a,'info','#title')
            click(a,'pack','#sheet')
            a.click('#narrow-options summary')
            click(a,'small-update','#sheet')
            expect(a.locator('#sheet-title')).to_have_text('Small update')
            expect(a.locator('#sheet-body')).to_contain_text('both public IDs')
            assert not a.locator('#sheet [data-act="email"],#sheet [data-act="show-qr"]').count()
            parts=a.locator('#outgoing').input_value().splitlines()
            assert all(p.startswith('R2.') and len(p)<=160 for p in parts)
            assert len(parts)>2
            click(b,'info','#title')
            click(b,'receive','#sheet')
            b.fill('#input-code','\n'.join(parts[1:][::-1]+[parts[1],parts[0][:-1]+'!']))
            b.click('#paste button')
            expect(b.locator('#sheet-body')).to_contain_text('Missing 1')
            expect(b.locator('#messages')).not_to_contain_text('Meet at the footbridge.')
            b.fill('#input-code',parts[0])
            b.click('#paste button')
            expect(b.locator('#sheet-body')).to_contain_text('1 signed message')
            click(b,'import','#sheet')
            expect(b.locator('#messages .bubble').filter(has_text='Meet at the footbridge.')).to_have_count(1)
            print('PASS one-message sealed update, missing first fragment, reorder, duplicate, corruption, recovery',len(parts),'fragments',sum(len(p)+1 for p in parts),'bytes with LF')
            # Export only the user's own verifiable posts, never their peer's text.
            import json
            a.click('#dismiss')
            click(a,'settings','#me')
            click(a,'export','#sheet')
            with tempfile.TemporaryDirectory() as tmp:
                with a.expect_download() as event:
                    click(a,'export-now','#sheet')
                f=Path(tmp)/'own.json'
                event.value.save_as(f)
                report=json.loads(f.read_text())
                assert report['format']=='common-room.posts.v1'
                assert len(report['events'])==5
                assert 'Which entrance?' not in f.read_text()
                assert all(e['author']==report['author'] and set(e)=={'id','author','room','time','content','parent','signature'} for e in report['events'])
                assert 'The short trail.' not in f.read_text()
                print('PASS author-only export with signed records and no other person’s text')
            b.set_viewport_size({'width':320,'height':710})
            fits(b)
            assert not errors,errors
            print('PASS encrypted file download, import and duplicate suppression with both devices offline')
        except Exception:
            for t in pages:
                print('Visible state:',t.locator('#sheet-title').text_content() if t.locator('#sheet').is_visible() else 'no sheet')
                for selector in ['#problem','#error','#toast']:
                    if t.locator(selector).is_visible():
                        print(selector,t.locator(selector).inner_text())
            print('Browser errors',errors)
            raise
        finally:
            browser.close()
            web.shutdown()


if __name__=='__main__':
    check()
