"""Research only. Three to eight Chromium processes on one computer.

Run CHROMIUM=/path/to/chromium python3 -Bu browser-tests/volunteer.py from
a checkout with the locked dependencies and Playwright installed. Only local
files and loopback UDP are used by default. On a Linux runner with a real
adapter, --same-host also allows its exact private IPv4 addresses if the
kernel routes them through lo. No discovery, production UI or real users.
"""
from base64 import urlsafe_b64decode, urlsafe_b64encode
from contextlib import ExitStack
from ipaddress import IPv4Address
import json
import subprocess
import sys
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from direct import launch_options, loopback_fixture

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://127.0.0.1'
MODULES = ('src/meet.mjs','src/core.mjs', 'src/site-link.mjs', 'research/volunteer.mjs',
           'research/volunteer-frames.mjs','research/helper-links.mjs','research/paired-helpers.mjs','research/pair-window.mjs','research/path-choice.mjs')

# Each process creates and keeps its own private signing and box keys.
BOOT = r"""
async name => {
  const {exchangeMeeting} = await import('/src/meet.mjs');
  const {newIdentity, relayEncode, relayDecode, signPost, verifyPost} = await import('/src/core.mjs');
  const {createSiteLink} = await import('/src/site-link.mjs');
  const {openVolunteer} = await import('/research/volunteer.mjs');
  const {volunteerFrames} = await import('/research/volunteer-frames.mjs');
  const identity = await newIdentity(), {id} = identity, keys = nacl.box.keyPair();
  const key = await crypto.subtle.importKey('pkcs8', relayDecode(identity.secret), 'Ed25519', false, ['sign']);
  const sign = async bytes => relayEncode(await crypto.subtle.sign('Ed25519', key, bytes));
  const box = relayEncode(keys.publicKey);
  const proof = await sign(new TextEncoder().encode(JSON.stringify(['common-room.box.v1',id,box])));
  const me = {id, name, box, proof};
  const check = ok => { if (!ok) throw Error('Unconfirmed connection'); };
  const legs = [], audit = [], received = [];
  let gate, inner, room, paired, pathTaken, offers, held=-1, resume;
  // Exercise opposite arrival orders without sending a packet through the
  // test driver. Delay one notification inside each disposable browser.
  const release=()=>{held=-1;resume?.();resume=undefined;};
  async function prepare([role,discovery]) {
    const {pairedHelper,pairedCaller} = await import('/research/paired-helpers.mjs');
    const handles = legs.map((leg,n) => {
      const {remote,status} = leg.link.info();
      check(leg.grant.ready() && status==='connected' && !leg.signal.aborted);
      return leg.handle = Object.freeze({local:id,peer:remote.id,private:true,direct:true,
        authenticated:true,signal:leg.signal,send(frame) {
          audit.push({n,out:true,frame});
          return leg.link.send(frame);
        }});
    });
    const choices=discovery ? {contacts:handles.filter((_,n)=>n!==1)} : {contact:handles[0]};
    if (role==='choices') {
      offers=handles.map(pairedCaller);
      return;
    }
    paired = role==='caller' ? pairedCaller(handles[0]) :
      pairedHelper({...choices,bridge:handles[1],role});
  }
  // Test decisions stand in for people comparing the full binding and opting
  // in at both ends. No data frames before local approval AND remote READY.
  function approval(scope = undefined) {
    let local = false, other = false;
    return {
      approve(link, expected) {
        const {status,binding} = link.info();
        check(!local && status==='connected' && binding && binding===expected);
        check(link.send({type:'READY',binding,...(scope?{room:scope}:{})}));
        local = true;
      },
      control(link, frame) {
        if (frame.type==='READY') {
          check(!other && frame.binding===link.info().binding && frame.room===scope);
          other = true;
          return true;
        }
        check(local && other);
        return false;
      },
      remoteReady:() => other, ready:() => local && other
    };
  }

  function makeLeg(n, host) {
    const stop = new AbortController(), {signal} = stop, grant = approval();
    const pending = new Map();
    let counter = 0;
    const link = createDirect({sign,
      onInterrupted:lost => {if (lost) stop.abort();},
      onStatus:s => {if (s==='failed'||s==='closed') stop.abort();},
      onFrame(frame) {
        if (grant.control(link,frame)) return;
        if (host!==null) return check(codec.read(frame));
        if (frame.type==='PARENTCHECK') { legs[n].tested=true; return; }
        audit.push({n,out:false,frame});
        const deliver=()=>check((offers?.[n]||paired).receive(legs[n].handle,frame));
        if (offers && held===n && frame.type==='TWOMATCH') {
          check(!resume);
          return new Promise(done=>{resume=done;}).then(deliver);
        }
        deliver();
      }
    });
    const codec = host===null ? null : volunteerFrames({signal, send:link.send, stop:() => stop.abort(),
      deliver({key,row,value,failed}) {
        if (host) {
          check(gate && legs[n].handle && row);
          audit.push(row);
          // Never stall the ordered receiver while waiting for its opposite.
          gate.exchange(legs[n].handle,row,signal).then(
            value => codec.write({key,value}), () => codec.write({key,failed:true}));
        } else {
          const call = pending.get(key);
          check(call);
          if (failed) call.reject(Error('Volunteer closed'));
          else call.resolve(value);
        }
      }
    });
    async function exchange(row,request) {
      check(!host && grant.ready() && !signal.aborted && !request.aborted);
      const key = ++counter;
      const call = Promise.withResolvers();
      const cancel = () => call.reject(Error('Carrier closed'));
      pending.set(key,call);
      for (const s of [request,signal]) s.addEventListener('abort',cancel,{once:true});
      try {
        if (!codec.write({key,row})) cancel();
        return await call.promise;
      } finally {
        pending.delete(key);
        for (const s of [request,signal]) s.removeEventListener('abort',cancel);
      }
    }
    legs[n] = {link, grant, signal, exchange, pending};
  }

  function hostStart(introduce = false) {
    const links = legs.map(leg => {
      const {remote,status} = leg.link.info();
      check(leg.grant.ready() && status==='connected');
      return leg.handle = Object.freeze({local:id,peer:remote.id,private:true,
                                         authenticated:true,signal:leg.signal});
    });
    // The meeting exchange has three pairwise rounds. Only allow
    // their six requests. If one is lost, start a fresh introduction.
    gate = openVolunteer({links,approved:true,...(introduce ? {
      maxRequests:6, lifetimeMs:60000, maxWaiting:1, maxBytes:180000
    } : {})});
  }

  async function start({profile,scope,clock,introduce,allowed,order,delay}) {
    // Pin the already known contact, independently of the volunteer.
    const {profile:peer} = await directWire.checkProfile(profile);
    check(peer.id!==id && peer.id!==legs[0].link.info().remote.id);
    room = scope;
    const grant = approval(offers?undefined:room);
    const path = {me,peer,room,nacl,secret:keys.secretKey,origin:location.origin,
      now:() => clock, exchange:legs[0].exchange, signal:legs[0].signal};
    if (paired) {
      check(!introduce && paired.review());
      pathTaken = paired.accept(paired.review());
      Object.assign(path,{exchange:pathTaken.exchange,origin:pathTaken.origin,room:'',
        signal:pathTaken.signal,now:()=>pathTaken.period * 300000});
    }
    // The approval callback must inspect the same live connection in every mode.
    let link;
    const onFrame = async frame => {
      if (grant.control(link,frame)) return;
      check(frame.type==='EVENT' && frame.room===room);
      const event = await verifyPost(frame.event);
      check(event.author===peer.id && event.room===room);
      received.push(event);
    };
    if (offers) {
      const {pathChoice}=await import('/research/path-choice.mjs');
      held=delay;
      link=pathChoice({me,peer,room,nacl,secret:keys.secretKey,signal:new AbortController().signal,
        callers:order.map(i=>offers[i]),onFrame});
      const review=link.review();
      check(review.helpers.every((helper,i)=>helper===legs[order[i]].handle.peer));
      inner={link,grant,review};
      return;
    }
    link = introduce ? createDirect({sign,onFrame}) : createSiteLink({...path,onFrame});
    inner = {link,grant};
    if (introduce) {
      async function verify(code) {
        const {profile:p} = await directWire.unpack(code);
        check(p.id===peer.id && p.box===peer.box && p.proof===peer.proof);
        check(await localOnly([code,allowed]));
      }
      exchangeMeeting({...path,
        offer:()=>link.offer(me),
        async answer(code){ await verify(code); return link.answer(code,me); },
        async accept(code){ await verify(code); return link.accept(code); }
      }).then(()=>inner.introduced=true,()=>{inner.failed=true;link.close();});
      return;
    }
    link.start().catch(() => {}); // The driver checks both terminal states.
  }

  async function post({text,reply=false,count=1}) {
    if (!inner.grant.ready() || inner.link.info().status!=='connected') return false;
    const parent = reply ? received.at(-1).id : null;
    const posts = await Promise.all(Array.from({length:count},(_,i) =>
      signPost(identity,room,count===1?text:text+i,parent)));
    for (const event of posts) check(inner.link.send({type:'EVENT',room,event}));
    return posts.map(p=>p.id);
  }
  async function localOnly([code,allowed]) {
    const {sdp} = await directWire.unpack(code);
    const addresses = sdp.split('\r\n').filter(line => line.startsWith('a=candidate:'));
    return addresses.length>0 && addresses.every(line => allowed.includes(line.split(' ')[4]));
  }
  window.trial = {makeLeg,legs,me,hostStart,audit,received,start,post,localOnly,
                  prepare, get paired(){return paired;}, get offers(){return offers;}, release,
                  stopped:()=>offers?['closed','failed'].includes(inner.link.info().status):pathTaken.signal.aborted,
                  info:()=>paired?paired.info():gate.info(), get inner(){return inner;}};
  return me;
}
"""


def local_addresses():
    # Query the kernel only. Never dial a candidate to test it. Check the
    # signed offer and answer independently before either is used with ICE.
    def routes(*args):
        return json.loads(subprocess.check_output(
            ['ip', '-j', '-4', 'route', *args], stderr=subprocess.DEVNULL))

    allowed = ['127.0.0.1']
    for entry in routes('show', 'table', 'local', 'type', 'local'):
        if entry.get('type') != 'local' or '/' in entry['dst']:
            continue
        addr = IPv4Address(entry['dst'])
        if not addr.is_private or addr.is_loopback or addr.is_reserved or addr.is_unspecified:
            continue
        route = routes('get', str(addr))
        if len(route) == 1 and route[0].get('type') == 'local' and route[0].get('dev') == 'lo':
            allowed.append(str(addr))
    return allowed


def check(pw, same_host=False, introduce=False, paired=False, discovery=False, routes=0):
    allowed = local_addresses() if same_host else ['127.0.0.1']
    options = list(launch_options)
    if same_host:
        # Only disposable browsers with all web requests intercepted. A
        # hostname cannot be compared against the runner's numeric routes.
        options.append('--disable-features=WebRtcHideLocalIpsWithMdns')
    blocked, errors = [], []

    def assets(route):
        request = route.request
        path = request.url.removeprefix(ORIGIN + '/')
        if request.method == 'GET' and request.url == ORIGIN + '/':
            return route.fulfill(content_type='text/html', body='<!doctype html><title>Local trial</title>')
        if request.method == 'GET' and path in MODULES and request.url == ORIGIN + '/' + path:
            return route.fulfill(content_type='text/javascript', path=ROOT / path)
        blocked.append(True)
        route.abort()

    with ExitStack() as stack:
        pages, cards = [], []
        names = ('Ash Sample', 'Mira Sample', 'River', 'Jo') if paired else ('River', 'Robin', 'Volunteer')
        if routes:
            assert paired and not introduce and not discovery and routes in (2,3)
            names = names[:2] + tuple(f'Volunteer {n}' for n in range(2*routes))
        if discovery:
            assert paired and not introduce
            names += ('Kiran Sample',)
        for name in names:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=options)
            stack.callback(browser.close)
            context = browser.new_context(service_workers='block')
            context.route('**/*',assets)
            context.add_init_script(loopback_fixture)
            page = context.new_page()
            page.on('pageerror',lambda _: errors.append(True))
            page.set_default_timeout(12000)
            page.goto(ORIGIN)
            for path in ('node_modules/tweetnacl/nacl-fast.js','src/direct.js'):
                page.add_script_tag(path=ROOT/path)
            cards.append(page.evaluate(BOOT,name))
            pages.append(page)
        a,b,host = pages[:3]
        connections = [(0,0,2,0),(1,0,3,0),(2,1,3,1)] if paired else [(0,0,2,0),(1,0,2,1)]
        if discovery:
            # Kiran, the nonwinner, is Jo's first contact. Mira is the last.
            connections = [(0,0,2,0),(4,0,3,0),(2,1,3,1),(1,0,3,2)]
        if routes:
            connections = []
            for i in range(routes):
                left, right = 2+2*i, 3+2*i
                connections.extend([(0,i,left,0),(1,i,right,0),(left,1,right,1)])
        for x,i,y,j in connections:
            left, right = pages[x], pages[y]
            left.evaluate('([n,h])=>trial.makeLeg(n,h)',[i,None if paired else False])
            right.evaluate('([n,h])=>trial.makeLeg(n,h)',[j,None if paired else True])
            offer = left.evaluate('n=>trial.legs[n].link.offer(trial.me)',i)
            assert right.evaluate('s=>trial.localOnly(s)',[offer,allowed])
            answer = right.evaluate('([n,s])=>trial.legs[n].link.answer(s,trial.me)',[j,offer])
            assert left.evaluate('s=>trial.localOnly(s)',[answer,allowed])
            left.evaluate('([n,s])=>trial.legs[n].link.accept(s).then(()=>true)',[i,answer])
            pairs = [(left,i,cards[y]),(right,j,cards[x])]
            for page,n,other in pairs:
                page.wait_for_function("n=>trial.legs[n].link.info().status==='connected'",arg=n)
                assert page.evaluate('''([n,p])=>{const {remote}=trial.legs[n].link.info();
                    return remote.id===p.id && remote.box===p.box && remote.proof===p.proof}''',[n,other])
            binding = left.evaluate('n=>trial.legs[n].link.info().binding',i)
            assert binding and right.evaluate('([n,b])=>trial.legs[n].link.info().binding===b',[j,binding])
            for page,n,_ in pairs:
                page.evaluate('([n,b])=>{const l=trial.legs[n];l.grant.approve(l.link,b)}',[n,binding])
            for page,n,_ in pairs:
                page.wait_for_function('n=>trial.legs[n].grant.ready()',arg=n)
        if routes:
            for end in (a,b):
                end.evaluate("trial.prepare(['choices',true])")
            for left,right in zip(pages[2::2],pages[3::2]):
                left.evaluate("trial.prepare(['match',true])")
                right.evaluate("trial.prepare(['pass',true])")
                left.evaluate('trial.paired.offer()')
                right.wait_for_function('!!trial.paired.review()')
                right.evaluate('trial.paired.approve(trial.paired.review())')
            for end in (a,b):
                end.wait_for_function('trial.offers.every(c=>c.review()?.matching)')
        elif paired:
            other = pages[3]
            callers = (a,b,pages[4]) if discovery else (a,b)
            for page, role in zip(pages, ('caller','caller','match','pass','caller')):
                page.evaluate('s=>trial.prepare(s)',[role,discovery])
            host.evaluate('trial.paired.offer()')
            other.wait_for_function('!!trial.paired.review()')
            for end in callers:
                assert end.evaluate('!trial.paired.review() && !trial.audit.length')
            other.evaluate('trial.paired.approve(trial.paired.review())')
            kind = 'TWOWINDOW' if discovery else 'TWOFFER'
            for end in callers:
                end.wait_for_function('!!trial.paired.review()')
                assert end.evaluate('kind=>trial.audit.length===1 && trial.audit[0].frame.type===kind',kind)
            if discovery:
                print('PASS five Chromium processes, four private links, volunteers offered help without naming the pair')
            else:
                print('PASS four Chromium processes, exactly three signed WebRTC links and separate volunteer decisions')
        else:
            host.evaluate('x=>trial.hostStart(x)',introduce)
            print('PASS two signed same-host WebRTC legs, matching bindings and mutual approvals')
        room = urlsafe_b64encode(os.urandom(32)).decode().rstrip('=')
        clock = a.evaluate('Date.now()')
        if discovery:
            kiran = pages[4]
            # A genuine third caller has Ash's signed card and a different local conversation.
            own_room = urlsafe_b64encode(os.urandom(32)).decode().rstrip('=')
            kiran.evaluate('p=>trial.start(p)',dict(profile=cards[0],scope=own_room,clock=clock,introduce=False))
            host.wait_for_function("""trial.audit.some(r=>r.n===1 && !r.out && r.frame.type==='TWOSEEK')""")
        for i,end in enumerate((a,b)):
            if discovery and i==1:
                host.wait_for_function("""trial.audit.some(r=>r.n===0 && !r.out && r.frame.type==='TWOSEEK')""")
                assert host.evaluate("""() => {
                    const searches=trial.audit.filter(r=>r.frame.type==='TWOSEEK');
                    return searches.length===2 && searches[0].frame.slot!==searches[1].frame.slot;
                }""")
                for page in pages:
                    assert page.evaluate("""trial.audit.every(r=>!['TWO1','TWOMATCH'].includes(r.frame.type))
                        && (!trial.inner || !trial.inner.link.info().binding) && !trial.received.length""")
                print('PASS unrelated caller asked first, no encrypted hello or message before a mutual request')
            order = ([0,1],[routes-1,0 if routes==2 else 1])[i] if routes else []
            end.evaluate('p=>trial.start(p)',dict(profile=cards[1-i],scope=room,clock=clock,introduce=introduce,
                                                   allowed=allowed,order=order,delay=1-i if routes==2 else -1))
        if routes:
            for end in (a,b):
                assert end.evaluate("""trial.inner.link.info().status==='review' &&
                    trial.audit.every(r=>!r.out) && trial.inner.review.helpers.length===2""")
            for end in (a,b):
                end.evaluate('''() => {trial.inner.link.start(trial.inner.review).catch(()=>{});}''')
            if routes==2:
                for i,end in enumerate((a,b)):
                    end.wait_for_function("i=>trial.audit.some(r=>r.out && r.n===i && r.frame.type==='TWO1')",arg=i)
                    assert end.evaluate("!trial.inner.link.info().binding && !trial.received.length")
                for end in (a,b):
                    end.evaluate("trial.release()")
        for end in a,b:
            end.wait_for_function("trial.inner.link.info().status==='connected'")
        if routes:
            indices = [end.evaluate('trial.legs.findIndex(l=>l.handle.peer===trial.inner.link.info().via)') for end in (a,b)]
            chosen = indices[0]
            assert chosen>=0 and indices[1]==chosen and (routes==2 or chosen==1)
            host,other = pages[2+2*chosen:4+2*chosen]
            unused = [page for page in pages[2:] if page not in (host,other)]
            for page in unused:
                page.wait_for_function("trial.info().phase==='closed' && trial.info().waiting===0")
            before = [page.evaluate("trial.audit.filter(r=>r.out && r.frame.type==='TWO1').length") for page in unused]
            for i,end in enumerate((a,b)):
                if routes==3:
                    assert end.evaluate("n=>!trial.audit.some(r=>r.n===n && r.out && r.frame.type==='TWOSEEK')",
                                        2 if i==0 else 0)
                assert not end.evaluate("trial.inner.link.info().approved")
            print('PASS same chosen connection and all unused routes closed before comparison',
                  'after opposite arrivals' if routes==2 else 'with one common choice')
        if discovery:
            kiran.wait_for_function('trial.stopped()')
            assert kiran.evaluate("""!trial.inner.link.info().binding && !trial.inner.grant.ready() &&
                !trial.received.length && trial.audit.map(r=>r.frame.type).join() === 'TWOWINDOW,TWOSEEK,TWOSTOP'""")
            assert not kiran.evaluate("trial.post({text:'Unmatched'})")
            assert other.evaluate("""trial.audit.every(r=>r.n!==0 || r.frame.type!=='TWO1') &&
                trial.audit.some(r=>r.n===2 && r.out && r.frame.type==='TWOMATCH')""")
            print('PASS only the reciprocal pair reached comparison, the first requester left with no delivery')
        binding = a.evaluate('trial.inner.link.info().binding')
        assert binding and b.evaluate('b=>trial.inner.link.info().binding===b',binding)
        if introduce:
            for end in a,b:
                end.wait_for_function('trial.inner.introduced || trial.inner.failed')
                assert end.evaluate('trial.inner.introduced && trial.legs[0].pending.size===0')
            state = host.evaluate('trial.info()')
            assert state['requests']==6 and state['waiting']==0 and state['bytes']<=180000
            assert host.evaluate('trial.audit.length===6 && !trial.inner && !trial.received.length')
            # Stop the entire third browser before anybody approves or posts.
            host.context.browser.close()
            for end in a,b:
                end.wait_for_function('trial.legs[0].signal.aborted',timeout=45000)
                assert end.evaluate("trial.inner.link.info().status==='connected'")
            print('PASS six setup requests matched. Helper exited before approval and messages.',
                  state['bytes'], 'budgeted bytes')
        approve = 'b=>trial.inner.grant.approve(trial.inner.link,b)'
        a.evaluate(approve,binding)
        b.wait_for_function("""trial.inner.grant.remoteReady() ||
            ['closed','failed'].includes(trial.inner.link.info().status)""")
        assert b.evaluate('trial.inner.grant.remoteReady()')
        for end in a,b:
            assert not end.evaluate("trial.post({text:'Not approved'})")
        b.evaluate(approve,binding)
        for end in a,b:
            end.wait_for_function('trial.inner.grant.ready()')
            assert end.evaluate('trial.received.length===0')
        print('PASS pinned endpoint binding and both READY decisions before any post')

        note, reply = 'Bring the blue sketchbook on Thursday', 'I will bring the chalk too'
        first = a.evaluate('x=>trial.post(x)',dict(text=note))[0]
        b.wait_for_function('trial.received.length===1')
        assert b.evaluate('([id,text])=>trial.received[0].id===id && trial.received[0].content===text',[first,note])
        second = b.evaluate('x=>trial.post(x)',dict(text=reply,reply=True))[0]
        a.wait_for_function('trial.received.length===1')
        assert a.evaluate('''([id,text,parent])=>{const e=trial.received[0];
            return e.id===id && e.content===text && e.parent===parent}''',[second,reply,first])
        if introduce:
            assert not blocked and not errors
            print('PASS original contacts exchanged a signed post and reply over the independent direct link')
            return
        bulk = a.evaluate('x=>trial.post(x)',dict(text=note+'x'*1800,count=20))
        b.wait_for_function('trial.received.length===21')
        assert b.evaluate('ids=>trial.received.slice(1).every((e,i)=>e.id===ids[i])',bulk)
        host.wait_for_function('trial.info().waiting===2')
        if paired:
            other.wait_for_function('trial.info().waiting===1')
            for helper in host,other:
                assert helper.evaluate('!trial.inner && !trial.received.length && trial.info().bytes>0')
                # Inspect copies after delivery. Playwright never carries route packets between pages.
                audit = helper.evaluate('trial.audit')
                assert any(r['n']==1 and r['frame'].get('i')==1 for r in audit)
                parts = {}
                for r in audit:
                    frame = r['frame']
                    if frame['type'] != 'TWO1':
                        expected = {'type','lease'}
                        if frame['type'] in ('TWOFIND','TWOWINDOW','TWOASK','TWOFFER'):
                            expected.add('period')
                        elif frame['type'] in ('TWOSEEK','TWOPICK','TWOPICKED','TWOCOMMIT','TWODROP'):
                            expected.add('slot')
                        else:
                            assert frame['type'] in ('TWOMATCH','TWOSTOP','TWOLIVE','TWOYES')
                        assert set(frame)==expected
                        for card in cards[:2]+cards[4:]:
                            assert not set(card.values()).intersection(frame.values())
                        continue
                    assert set(frame)=={'type','lease','i','last','n','data'}
                    k = r['n'],r['out'],frame['n']
                    parts[k] = parts.get(k,'') + frame['data']
                for packet in parts.values():
                    msg = json.loads(packet)
                    if 'row' in msg:
                        assert set(msg)=={'row','key'} and set(msg['row'])=={'data','slot','side'}
                        data = msg['row']['data']
                    else:
                        assert set(msg)=={'key','value'}
                        data = msg['value']
                    if data:
                        raw = urlsafe_b64decode(data+'===')
                        for value in (note,reply,room,binding,first,second,*bulk,
                                      *(v for card in cards[:2]+cards[4:] for v in card.values())):
                            assert value not in packet and value.encode() not in raw
            print('PASS two helpers, 22 signed posts including a reply and split batch, no sample content in either trace')
            if routes:
                assert before == [page.evaluate("trial.audit.filter(r=>r.out && r.frame.type==='TWO1').length") for page in unused]
                assert all(page.evaluate('!trial.inner && !trial.received.length') for page in unused)
                assert a.evaluate('trial.received.length===1') and b.evaluate('trial.received.length===21')
                print('PASS no additional data packets on losing routes during approval and 22 signed posts')
            (host if discovery else other).evaluate('trial.paired.stop()')
            for helper in host,other:
                helper.wait_for_function("trial.info().phase==='closed' && trial.info().waiting===0")
            for end in a,b:
                end.wait_for_function("trial.stopped() && ['closed','failed'].includes(trial.inner.link.info().status)")
                assert not end.evaluate("trial.post({text:'No fallback'})")
            for page in pages:
                assert page.evaluate("""trial.legs.every(l=>!l.signal.aborted && l.grant.ready() &&
                    l.link.info().status==='connected' && l.link.send({type:'PARENTCHECK'}))""")
            for page in pages:
                page.wait_for_function('trial.legs.every(l=>l.tested)')
            assert not blocked and not errors
            if routes:
                assert before == [page.evaluate("trial.audit.filter(r=>r.out && r.frame.type==='TWO1').length") for page in unused]
                print('PASS winner stopped without fallback and',len(connections),'original links still worked both ways')
            elif discovery:
                assert kiran.evaluate('!trial.received.length && !trial.inner.grant.ready()')
                print('PASS first volunteer stopped, four original private links survived, unmatched caller remained separate')
            else:
                print('PASS second volunteer stop reached both callers and all three private links still worked both ways')
            return
        rows = host.evaluate('trial.audit')
        assert any(len(r['data'])>44000 for r in rows)
        profile_fields = [v for card in cards[:2] for v in card.values()]
        for row in rows:
            assert sorted(row)==['data','side','slot']
            payload = urlsafe_b64decode(row['data']+'===')
            for value in (note,reply,room,binding,first,second,*bulk,*profile_fields):
                assert value not in str(row) and value.encode() not in payload
        assert host.evaluate('!trial.inner && trial.received.length===0')
        print('PASS 22 signed posts, reply parent, split batch, ordered verification and opaque volunteer rows')

        host.evaluate('trial.legs[0].link.close()')
        assert host.evaluate('trial.info().closed && trial.info().waiting===0')
        for end in a,b:
            end.wait_for_function("['closed','failed'].includes(trial.inner.link.info().status)")
            assert not end.evaluate("trial.inner.link.send({type:'EVENT'})")
            assert not end.evaluate("trial.post({text:'No fallback'})")
            assert end.evaluate('trial.legs[0].pending.size===0')
        assert not blocked and not errors
        print('PASS closing one leg released both readers, stopped both endpoints and made no fallback requests')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Assertions are required')
    try:
        if sys.argv[1:] not in ([], ['--same-host']):
            raise SystemExit('Usage: volunteer.py [--same-host]')
        with sync_playwright() as playwright:
            check(playwright, same_host=bool(sys.argv[1:]), introduce=True)
            check(playwright, same_host=bool(sys.argv[1:]))
            check(playwright, same_host=bool(sys.argv[1:]), paired=True)
            check(playwright, same_host=bool(sys.argv[1:]), paired=True, discovery=True)
            for count in (2,3):
                check(playwright, same_host=bool(sys.argv[1:]), paired=True, routes=count)
    except Exception as exc:
        # Never echo Playwright arguments, a card, a binding or a signed description.
        tb = exc.__traceback__
        while tb.tb_next and tb.tb_next.tb_frame.f_code.co_filename == __file__:
            tb = tb.tb_next
        raise SystemExit(f'Local volunteer trial failed at line {tb.tb_lineno} ({type(exc).__name__})') from None
