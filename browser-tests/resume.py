"""Temporary interruptions on an approved browser link. Build dist/web first.

CHROMIUM=/path/to/chromium python3 -B browser-tests/resume.py
"""
from functools import partial
from http.server import ThreadingHTTPServer
import os
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, click, fits, post
from direct import launch_options, loopback_fixture
from groups import CURRENT, first


# Keep the real ordered channels, signatures and local databases. Change
# only the route notifications. For the missed-inventory cases, withhold a
# single outbound frame before it reaches the underlying data channel.
ROUTES = """
(() => {
  const Native = window.RTCPeerConnection, peers = [];
  window.RTCPeerConnection = class extends Native {
    constructor(...args){super(...args);peers.push(this);}
  };
  const send = RTCDataChannel.prototype.send;
  const test = window.outage = {
    drop: '', requests: 0, scope: '', outOfScope: false,
    count: () => peers.length,
    route(field, value) {
      const pc = peers.at(-1);
      Object.defineProperty(pc, field, {value, configurable:true});
      pc.dispatchEvent(new Event(field.toLowerCase()+'change'));
    },
    hidden(value) {
      Object.defineProperty(document, 'hidden', {value, configurable:true});
      Object.defineProperty(document, 'visibilityState',
        {value:value?'hidden':'visible', configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    }
  };
  RTCDataChannel.prototype.send = function(data) {
    const {type,room} = JSON.parse(data);
    if(test.scope && room!==test.scope)test.outOfScope=true;
    if(type==='RESYNC')test.requests++;
    if(test.drop && type===test.drop){test.drop='';return;}
    return send.call(this,data);
  };
})();
"""

# Install only on the paired UI test. The sender keeps the actual READY
# binding and a previously successful request for the first chat post.
# Replaying that request after control frames provides an ordered barrier.
CONTROLS = """
legacy => {
  const send = RTCDataChannel.prototype.send;
  const probe = window.probe = {inventories:0, events:0, announcements:0, omitted:false};
  let request;
  RTCDataChannel.prototype.send = function(data) {
    const frame = JSON.parse(data);
    if(frame.type==='READY'){
      if(legacy && frame.resume===1){
        delete frame.resume;
        data=JSON.stringify(frame);
        probe.omitted=true;
      }
      this.addEventListener('message', e=>{
        const {type}=JSON.parse(e.data);
        if(type==='EVENT')probe.events++;
        if(type==='HAVE')probe.announcements++;
      });
      probe.batch = kinds=>{
        const before=probe.events, binding=frame.binding;
        for(const kind of kinds){
          const control={type:'RESYNC',binding};
          if(kind==='group')control.room='A'.repeat(43);
          if(kind==='binding')control.binding=(binding[0]==='A'?'B':'A')+binding.slice(1);
          send.call(this,JSON.stringify(control));
        }
        send.call(this,request);
        return before;
      };
    }
    if(frame.type==='WANT' && !request)request=data;
    // Only the board is empty after the first chat post. It gets exactly
    // one HAVE per inventory and none from replaying an existing post.
    if(frame.type==='HAVE' && !frame.ids.length)probe.inventories++;
    return send.call(this,data);
  };
}
"""

SAVED = 'Saved here'
COPIED = 'Another copy reported'
FIRST = 'The proof is ready.'
LEFT = 'Page two needs a correction.'
RIGHT = 'I can pick it up today.'
LATE = 'I have the last page.'
MISSED = 'Do we still need a cover?'
WAKE = 'The cover is already printed.'
DRAFT = 'Waiting for confirmation'


def status(page, text):
    expect(page.locator('#audience')).to_contain_text(text, timeout=12000)
    expect(page.locator('#sheet')).to_be_hidden()
    fits(page)


def copy_status(page, text, label):
    mine = page.locator('#messages .post.mine').filter(has_text=text)
    expect(mine.locator('.copy-state')).to_have_text(label, timeout=12000)


def history(pages, chat, texts):
    for page in pages:
        status(page, 'Connected')
        expect(page.locator(CURRENT)).to_have_attribute('data-key', chat)
        expect(page.locator('#messages .bubble')).to_have_text(texts, timeout=12000)
        assert page.evaluate('outage.count()') == 1
        assert first.counts(page) == [1, 1]


def approve(a, b, base, legacy=False):
    first.enter(a, '#client [data-act=invite]:visible')
    b.goto(base+'#join='+a.locator('#outgoing').input_value())
    first.enter(b, '#sheet [data-act=accept-direct]')
    first.enter(a, '#sheet [data-act=receive]')
    a.fill('#input-code', b.locator('#outgoing').input_value())
    first.enter(a, '#paste button')
    first.enter(a, '#sheet [data-act=accept-direct]')
    for page in a, b:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
    code = a.locator('#matching').inner_text().split()
    assert len(code) == 5 and code == b.locator('#matching').inner_text().split()
    a.evaluate(CONTROLS, False)
    b.evaluate(CONTROLS, legacy)
    a.evaluate("outage.route('connectionState','disconnected')")
    expect(a.locator('#sheet-title')).to_contain_text('Reconnecting…')
    expect(a.locator('#matching')).to_be_hidden()
    expect(a.locator('#sheet [data-act=approve]')).to_be_hidden()
    # A remote approval while waiting must neither finish nor restart it.
    first.enter(b, '#sheet [data-act=approve]')
    a.evaluate("outage.route('connectionState','connected')")
    expect(a.locator('#matching')).to_be_visible()
    assert a.locator('#matching').inner_text().split() == code
    assert first.counts(a) == first.counts(b) == [1, 0]
    first.enter(a, '#sheet [data-act=approve]')
    for page in a, b:
        status(page, 'Connected')
    print('PASS interrupted comparison restored the original code and still required both approvals')
    return a.locator(CURRENT).get_attribute('data-key')


def controls(a, b):
    def batch(kinds=()):
        before = b.evaluate('kinds=>probe.batch(kinds)', kinds)
        b.wait_for_function('before=>probe.events>before', arg=before)

    # Freeze only the receiver's timers. A response to the trailing WANT
    # proves every preceding frame was processed on the ordered channel.
    # A second barrier after advancing time also drains queued Pocket work.
    a.clock.pause_at(a.evaluate('Date.now()')/1000+2)
    try:
        a.clock.run_for(6000)
        batch()
        inventories = a.evaluate('probe.inventories')
        sent = a.evaluate('outage.requests')
        batch(['binding', 'group'])
        a.clock.run_for(6000)
        batch()
        assert a.evaluate('probe.inventories') == inventories
        batch(['valid'] * 24)
        a.clock.run_for(1)
        batch()
        assert a.evaluate('probe.inventories') == inventories+1
        batch(['valid'] * 24)
        a.clock.run_for(4900)
        batch()
        assert a.evaluate('probe.inventories') == inventories+1
        a.clock.run_for(6000)
        batch()
        assert a.evaluate('probe.inventories') == inventories+2
        assert a.evaluate('outage.requests') == sent
    finally:
        a.clock.resume()
    print('PASS wrong room and binding ignored, request bursts coalesced with one trailing inventory and no echo')


def exercise(a, b, base, legacy=False):
    pages = (a, b)
    if not legacy:
        a.clock.install()
    for page, name in zip(pages, ('River', 'Ash')):
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
    chat = approve(a, b, base, legacy)
    assert chat
    post(a, FIRST)
    history(pages, chat, [FIRST])
    copy_status(a, FIRST, COPIED)
    if legacy:
        assert b.evaluate('probe.omitted')
        a.evaluate("outage.route('connectionState','disconnected')")
        status(a, 'Reconnecting…')
        post(a, LEFT)
        before = a.evaluate('probe.announcements')
        post(b, RIGHT)
        a.wait_for_function('before=>probe.announcements>before', arg=before)
        expect(a.locator('#messages')).not_to_contain_text(RIGHT)
        expect(b.locator('#messages')).not_to_contain_text(LEFT)
        a.evaluate("outage.route('connectionState','connected')")
        history(pages, chat, [FIRST, LEFT, RIGHT])
        copy_status(a, LEFT, COPIED)
        assert a.evaluate('outage.requests') == 0
        print('PASS a peer omitting resume on READY received ordinary inventory without RESYNC')
        return

    # Distinct event sources and a staggered return. Both people can keep
    # writing. A half-restored route must not be shown as connected.
    a.evaluate("outage.route('connectionState','disconnected')")
    b.evaluate("outage.route('iceConnectionState','disconnected')")
    for page in pages:
        status(page, 'Reconnecting…')
    post(a, LEFT)
    post(b, RIGHT)
    for page, own, other in ((a, LEFT, RIGHT), (b, RIGHT, LEFT)):
        copy_status(page, own, SAVED)
        expect(page.locator('#messages')).not_to_contain_text(other)
    b.fill('#write', DRAFT)
    a.evaluate("outage.route('connectionState','connected')")
    status(a, 'Connected')
    b.evaluate("outage.route('iceConnectionState','checking')")
    status(b, 'Reconnecting…')
    b.evaluate("outage.route('iceConnectionState','completed')")
    history(pages, chat, [FIRST, LEFT, RIGHT])
    expect(b.locator('#write')).to_have_value(DRAFT)
    for page, own in ((a, LEFT), (b, RIGHT)):
        copy_status(page, own, COPIED)
    print('PASS two interrupted browsers saved posts, caught up once, kept a draft and reported copies')

    # Only one browser gets a route-change event. Its peer has no local
    # reason to repeat a missed announcement, so both inventories matter.
    a.evaluate("outage.route('iceConnectionState','disconnected')")
    status(a, 'Reconnecting…')
    status(b, 'Connected')
    post(a, LATE)
    b.evaluate("outage.drop='HAVE'")
    post(b, MISSED)
    b.wait_for_function('!outage.drop')
    expect(a.locator('#messages')).not_to_contain_text(MISSED)
    expect(b.locator('#messages')).not_to_contain_text(LATE)
    before = a.evaluate('outage.requests')
    a.evaluate("outage.route('iceConnectionState','connected')")
    history(pages, chat, [FIRST, LEFT, RIGHT, LATE, MISSED])
    assert a.evaluate('outage.requests') > before
    print('PASS a one-sided interruption repaired both directions without another invitation')

    # The browser went into the background without an ICE notification.
    # Consume one request to leave a real outstanding inventory entry.
    b.evaluate("outage.hidden(true);outage.drop='WANT'")
    post(a, WAKE)
    b.wait_for_function('!outage.drop')
    expect(b.locator('#messages')).not_to_contain_text(WAKE)
    b.evaluate('outage.hidden(false)')
    history(pages, chat, [FIRST, LEFT, RIGHT, LATE, MISSED, WAKE])
    copy_status(a, WAKE, COPIED)
    print('PASS returning to a visible tab repaired an unanswered request before its normal expiry')
    controls(a, b)
    history(pages, chat, [FIRST, LEFT, RIGHT, LATE, MISSED, WAKE])

    # Explicit disconnect wins, including over later visibility and route
    # notifications. Neither profile should initiate another negotiation.
    a.evaluate("outage.route('connectionState','disconnected')")
    status(a, 'Reconnecting…')
    click(a, 'info', '#title')
    click(a, 'disconnect', '#sheet')
    for page in pages:
        status(page, 'No link here')
        page.evaluate("""()=>{
          outage.route('connectionState','connected');
          outage.hidden(true);outage.hidden(false);
          window.dispatchEvent(new Event('online'));
        }""")
    post(a, 'Keep this here.')
    copy_status(a, 'Keep this here.', SAVED)
    expect(b.locator('#messages')).not_to_contain_text('Keep this here.')
    for page in pages:
        status(page, 'No link here')
        assert page.evaluate('outage.count()') == 1
    print('PASS disconnect during recovery stayed closed after network and visibility notifications')


def run():
    assert (WEB/'index.html').is_file(), 'Build dist/web first with npm run build:web'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as server, \
            sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        native = bool(os.getenv('NATIVE_LAN'))
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[] if native else launch_options)
        errors = []
        try:
            for legacy in False, True:
                pages = []
                for width in (1180, 375):
                    context = browser.new_context(viewport={'width': width, 'height': 820},
                                                  is_mobile=width < 700, has_touch=width < 700)
                    context.add_init_script(('' if native else loopback_fixture) + ROUTES)
                    page = context.new_page()
                    page.set_default_timeout(12000)
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    pages.append(page)
                exercise(*pages, f'http://127.0.0.1:{server.server_port}/', legacy)
                for page in pages:
                    page.context.close()
            assert not errors, errors
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    run()
