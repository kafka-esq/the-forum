"""Tests for direct.js. In a checkout run CHROMIUM=/path/to/chromium python browser-tests/direct.py."""
import base64
import gzip
import hashlib
import json
import os
from pathlib import Path
import tempfile
from playwright.sync_api import sync_playwright

# Chromium in a sandbox without adapter enumeration can still open a real
# wildcard UDP socket. The test fixture gives only its own socket's local
# loopback address to the other context. No fake data channels or ICE servers.
# Never ship this fixture as web code. A normal browser supplies LAN candidates.
launch_options=['--allow-loopback-in-peer-connection',
                '--force-webrtc-ip-handling-policy=default_public_and_private_interfaces']
loopback_fixture=r"""
(() => {
 const Native = window.RTCPeerConnection;
 window.RTCPeerConnection = class extends Native {
   constructor(config) {
     if (!Array.isArray(config.iceServers)||config.iceServers.length)
       throw Error('Expected no ICE servers');
     super(config);
     this.loopback = [];
     this.addEventListener('icegatheringstatechange',async()=>{
       if(super.iceGatheringState!=='complete'||this.gathered)return;
       for(const [,item] of await this.getStats()){
         if(item.type==='local-candidate'&&item.protocol==='udp'&&
            ['0.0.0.0','127.0.0.1'].includes(item.address)){
           this.loopback.push(['a=candidate:'+item.foundation,1,'udp',item.priority,
                               '127.0.0.1',item.port,'typ host'].join(' ')+'\r\n');
         }
       }
       this.gathered=true;
       this.dispatchEvent(new Event('icegatheringstatechange'));
     });
   }
   get iceGatheringState(){
     return !this.gathered&&super.iceGatheringState==='complete'?'gathering':super.iceGatheringState;
   }
   get localDescription(){
     const d=super.localDescription;
     if(!d||!this.loopback.length)return d;
     const sdp=d.sdp.replace(/^a=(?:candidate:|end-of-candidates).*\r\n/gm,'')+this.loopback.join('');
     return {type:d.type,sdp};
   }
 };
})();
"""

boot = """
async name=>{
  const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const sign=async bytes=>encode(await crypto.subtle.sign('Ed25519',keys.privateKey,bytes));
  const id=encode(await crypto.subtle.exportKey('raw',keys.publicKey));
  const box=encode(crypto.getRandomValues(new Uint8Array(32)));
  const proof=await sign(new TextEncoder().encode(JSON.stringify(['common-room.box.v1',id,box])));
  window.profile={id,box,proof,name,secret:'neverShare'};
  window.frames=[];window.states=[];window.interruptions=[];
  // Keep the real sender for deterministic high-water and drain events.
  const proto=RTCPeerConnection.prototype,open=proto.createDataChannel;
  proto.createDataChannel=function(...args){
    window.transport=this;
    return window.sender=open.apply(this,args);
  };
  // Vary the route notifications, keeping the native ICE transport and
  // ordered data channel underneath. Never change the production script.
  window.route=(field,value,target=transport)=>{
    Object.defineProperty(target,field,{value,configurable:true});
    target.dispatchEvent(new Event(field.toLowerCase()+'change'));
  };
  window.observeDeadline=()=>{
    const normal=window.setTimeout;
    window.timers=[];
    window.setTimeout=(fn,ms,...args)=>{
      if(ms===45000)timers.push(fn);
      return normal(fn,ms,...args);
    };
    window.stopObserving=()=>{window.setTimeout=normal;};
  };
  window.hold=()=>Object.defineProperty(sender,'bufferedAmount',{value:1024*1024,configurable:true});
  window.release=()=>{
    delete sender.bufferedAmount;
    sender.dispatchEvent(new Event('bufferedamountlow'));
  };
  window.newDirect=scope=>createDirect({scope,sign:b=>{
    window.signedFields=JSON.parse(new TextDecoder().decode(b));
    return sign(b);
  },onFrame:f=>frames.push(f),onStatus:s=>states.push(s),onInterrupted:p=>interruptions.push(p)});
  window.link=newDirect();
}
"""

def rejected(t,expr,arg,contains=''):
    result=t.evaluate("""async ([expr,arg])=>{
      try{await Function('arg','return '+expr)(arg);return false;}
      catch(e){return String(e.message);}
    }""",[expr,arg])
    assert result and contains in result,(expr,result)

def check_code(page,code,scope=''):
    """Check the transmitted bytes separately from the fields signed locally."""
    raw=base64.urlsafe_b64decode(code[5:]+'===')
    if code.startswith('CR2.g'):
        raw=gzip.decompress(raw)
    payload,signature=json.loads(raw)
    assert len(payload)==9 and signature
    if scope:
        assert payload[0]=='common-room.direct.group.v1'
        assert scope.encode() not in raw
    else:
        assert payload[0]=='common-room.direct.v2'
    assert page.evaluate('signedFields')==payload+([scope] if scope else [])
    digest=base64.urlsafe_b64encode(hashlib.sha256(raw).digest()).decode().rstrip('=')
    return payload,digest

def group_direct(a,b,c,pair_offer,pair_reply):
    room=base64.urlsafe_b64encode(os.urandom(32)).decode().rstrip('=')
    other=base64.urlsafe_b64encode(os.urandom(32)).decode().rstrip('=')
    for bad in (None,False,0,'x',room+'='):
        rejected(c,'newDirect(arg)',bad)
    # Count actual connection attempts in the negative cases.
    c.evaluate("""()=>{
      window.started=0;
      window.RTCPeerConnection=class extends RTCPeerConnection {
        constructor(...args){super(...args);window.started++;}
      };
    }""")
    for page in a,b:
        page.evaluate('id=>{window.group=newDirect(id);window.frames=[]}',room)
    invite=a.evaluate('group.offer(profile)')
    payload,offer_digest=check_code(a,invite,room)
    assert payload[1]=='offer' and payload[3]==''
    for scope,code in (('',invite),(other,invite),(room,pair_offer)):
        rejected(c,'readDirect(arg[1],arg[0])',[scope,code])
        rejected(c,'newDirect(arg[0]).answer(arg[1],profile)',[scope,code])
    assert c.evaluate('started')==0
    assert b.evaluate('a=>readDirect(...a)',[invite,room])['type']=='offer'
    answer=b.evaluate('s=>group.answer(s,profile)',invite)
    payload,binding=check_code(b,answer,room)
    assert payload[1]=='answer' and payload[3]==offer_digest
    for scope,code in (('',answer),(other,answer),(room,pair_reply)):
        rejected(c,'readDirect(arg[1],arg[0])',[scope,code])
        c.evaluate('async id=>{window.tryLink=newDirect(id);await tryLink.offer(profile)}',scope)
        rejected(c,'tryLink.accept(arg)',code,'group')
        assert c.evaluate("tryLink.info().status==='waiting' && !tryLink.info().remote")
        c.evaluate('tryLink.close()')
    rejected(a,'group.accept(arg)',pair_reply,'group')
    a.evaluate('s=>group.accept(s)',answer)
    for page in a,b:
        page.wait_for_function("group.info().status==='connected'")
        assert page.evaluate('group.info().binding')==binding
    assert a.evaluate("group.send({topic:'Meet at noon'})")
    b.wait_for_function("frames[0]?.topic==='Meet at noon'")
    assert b.evaluate("group.send({reply:'Yes'})")
    a.wait_for_function("frames[0]?.reply==='Yes'")
    for page in a,b:
        page.evaluate('group.close()')
    print('PASS group-only WebRTC both ways, signed local scope, matching wire digests, pair and wrong-group code rejection')

def interruption(a,b):
    def connect(hold_open=False):
        invite=a.evaluate('link.offer(profile)')
        if hold_open:
            a.evaluate("route('connectionState','disconnected')")
        reply=b.evaluate('s=>link.answer(s,profile)',invite)
        a.evaluate('s=>link.accept(s)',reply)
        if hold_open:
            a.wait_for_function("sender.readyState==='open'")
            assert a.evaluate("link.info().status==='connecting'&&!link.send({premature:true})")
            a.evaluate("window.frames=[];sender.addEventListener('message',()=>window.early=true,{once:true})")
            b.wait_for_function("link.info().status==='connected'")
            assert b.evaluate("link.send({type:'READY',binding:link.info().binding})")
            a.wait_for_function('window.early')
            a.evaluate("route('connectionState','connecting')")
            assert a.evaluate("link.info().status==='connecting'&&!frames.length")
            a.evaluate("route('connectionState','connected')")
            a.wait_for_function("frames[0]?.type==='READY'&&frames[0].binding===link.info().binding")
        for page in (a,b):
            page.wait_for_function("link.info().status==='connected'")

    def ended():
        b.wait_for_function("['closed','failed'].includes(link.info().status)")

    a.evaluate('window.interruptions=[];window.states=[]')
    b.evaluate('window.frames=[]')
    connect(True)
    binding=a.evaluate('link.info().binding')
    # Both notifications may fire, repeat and recover in either order.
    assert a.evaluate("""()=>{
      observeDeadline();
      hold();
      if(!link.send({before:true}))return false;
      route('iceConnectionState','disconnected');
      route('connectionState','disconnected');
      route('iceConnectionState','disconnected');
      release();
      route('connectionState','connected');
      route('iceConnectionState','checking');
      return link.info().interrupted&&!link.send({dropped:true})&&timers.length===1;
    }""")
    assert a.evaluate('interruptions')==[True]
    assert b.evaluate('frames')==[]
    assert a.evaluate("""()=>{
      route('iceConnectionState','completed');
      route('connectionState','connected');
      timers[0]();
      return !link.info().interrupted&&link.send({after:true});
    }""")
    b.wait_for_function('frames.length===2')
    assert b.evaluate('frames')==[{'before':True},{'after':True}]
    assert a.evaluate('interruptions')==[True,False]
    assert a.evaluate("states.filter(s=>s==='connected').length") == 1
    assert a.evaluate('link.info().binding')==binding
    print('PASS simulated route interruption on real WebRTC, existing queue held and drained, new sends paused, identity unchanged')

    # Force only the real expiry handler. A timer retained from an earlier
    # interruption may neither terminate nor resume the later one.
    assert a.evaluate("""()=>{
      route('connectionState','disconnected');
      timers[0]();
      if(!link.info().interrupted||timers.length!==2)return false;
      stopObserving();
      window.oldTransport=transport;
      timers[1]();
      return link.info().status==='failed'&&!link.info().interrupted;
    }""")
    ended()
    connect()
    assert a.evaluate("""()=>{
      route('connectionState','connected',oldTransport);
      route('iceConnectionState','failed',oldTransport);
      timers[1]();
      return link.info().status==='connected'&&link.send({replacement:true});
    }""")
    b.wait_for_function("frames.at(-1)?.replacement")
    assert a.evaluate('interruptions')==[True,False,True]
    a.evaluate("route('iceConnectionState','disconnected');route('iceConnectionState','failed')")
    assert a.evaluate("link.info().status==='failed'&&!link.send({lost:true})")
    ended()
    connect()
    a.evaluate("route('connectionState','closed');route('connectionState','connected')")
    assert a.evaluate("link.info().status==='closed'&&!link.info().interrupted")
    assert a.evaluate('interruptions')==[True,False,True,True]
    ended()
    print('PASS expiry callback, stale timer and route isolation, terminal ICE failure and closed state')


def test_direct():
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        fixture=Path(folder)/'direct.html'
        code=(Path(__file__).resolve().parent.parent/'src/direct.js').read_text()
        fixture.write_text('<!doctype html><meta charset="utf-8"><script>'+code+'</script>')
        args=[] if os.getenv('NATIVE_LAN') else launch_options
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=args)
        errors=[]
        try:
            pages=[]
            for name in ('Sam','Élise Зоря','Nia'):
                ctx=browser.new_context()
                if not os.getenv('NATIVE_LAN'):ctx.add_init_script(loopback_fixture)
                page=ctx.new_page()
                page.on('pageerror',lambda ex:errors.append(str(ex)))
                page.set_default_timeout(12000)
                page.goto(fixture.as_uri())
                page.evaluate(boot,name)
                pages.append(page)
            a,b,c=pages
            assert not a.evaluate('link.send({hello:1})')
            invite=a.evaluate('link.offer(profile)')
            assert invite.startswith('CR2.g')
            check_code(a,invite)
            view=b.evaluate('s=>readDirect(s)',invite)
            assert view['type']=='offer' and view['profile']['name']=='Sam'
            assert sorted(view['profile'])==['box','id','name','proof']
            rejected(b,'readDirect(arg)',invite[:20]+'99999'+invite[25:])
            rejected(b,'readDirect(arg)','CR2.p'+'x'*65536)
            rejected(c,'link.answer(arg,profile)','garbled')
            reply=b.evaluate('s=>link.answer(s,profile)',invite)
            check_code(b,reply)
            assert a.evaluate('s=>readDirect(s)',reply)['profile']['name']=='Élise Зоря'
            c.evaluate('link.offer(profile)')
            rejected(c,'link.accept(arg)',reply,'different invitation')
            rejected(a,'link.accept(arg)',invite,'different invitation')
            assert a.evaluate('s=>link.accept(s)',reply)['name']=='Élise Зоря'
            for t in a,b:
                t.wait_for_function("link.info().status==='connected'")
            assert a.evaluate('link.info().binding')==b.evaluate('link.info().binding')
            rejected(a,'link.accept(arg)',reply)
            assert not a.evaluate("link.send({huge:'x'.repeat(50000)})")
            assert a.evaluate('Array.from({length:20},(_,i)=>link.send({index:i})).every(Boolean)')
            b.wait_for_function("frames.length===20")
            assert b.evaluate('frames')==[dict(index=i) for i in range(20)]
            assert b.evaluate("link.send({greeting:'Вітаю'})")
            a.wait_for_function("frames[0]?.greeting==='Вітаю'")
            print('PASS separate Chromium contexts, signed invitation and reply, wrong pairing, ordered messages both ways')
            # A synchronous real burst must cross 1 MiB and drain in order.
            assert a.evaluate("sender.bufferedAmountLowThreshold") == 512*1024
            assert a.evaluate("""Array.from({length:36},(_,i)=>
                link.send({burst:i,payload:'a'.repeat(35000)})).every(Boolean)""")
            b.wait_for_function('frames.length===56')
            assert b.evaluate('frames.slice(20).map(f=>f.burst)')==list(range(36))
            # Only a single notification is necessary for a whole queued batch.
            assert a.evaluate("""()=>{
                hold();
                return Array.from({length:8},(_,i)=>link.send({low:i})).every(Boolean);
            }""")
            b.wait_for_timeout(60)
            assert b.evaluate('frames.length')==56
            a.evaluate('release()')
            b.wait_for_function('frames.length===64')
            assert b.evaluate('frames.slice(56).map(f=>f.low)')==list(range(8))
            print('PASS real 1 MiB burst and ordered multi-frame retry on a single low-water event')
            assert a.evaluate("""()=>{
                hold();window.oldDrain=sender.onbufferedamountlow;
                return link.send({stale:true});
            }""")
            a.evaluate('link.close()')
            b.wait_for_function("['closed','failed'].includes(link.info().status)")
            assert not a.evaluate('link.send({hello:2})')
            # Exercise the uncompressed fallback, structure validation and expiry.
            a.evaluate('window.CompressionStream=undefined')
            new=a.evaluate('link.offer(profile)')
            assert new.startswith('CR2.p')
            rejected(a,'link.accept(arg)',reply,'different invitation')
            changed=a.evaluate("""code=>{
              const tuple=JSON.parse(atob(code.slice(5).replaceAll('-','+').replaceAll('_','/')));
              tuple[0][5]='Someone else';
              return 'CR2.p'+btoa(JSON.stringify(tuple)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
            }""",new)
            rejected(b,'readDirect(arg)',changed,'changed in transit')
            c.evaluate('window.realNow=Date.now;Date.now=()=>realNow()+16*60*1000')
            rejected(c,'readDirect(arg)',new,'expired')
            c.evaluate('Date.now=realNow')
            answer=b.evaluate('s=>link.answer(s,profile)',new)
            a.evaluate('s=>link.accept(s)',answer)
            for t in a,b:
                t.wait_for_function("link.info().status==='connected'")
            print('PASS explicit disconnect, fresh pairing, uncompressed fallback, signature and expiry checks')
            # A deferred callback from the closed link cannot write to its replacement.
            a.evaluate('oldDrain()')
            assert a.evaluate('link.send({fresh:true})')
            b.wait_for_function('frames.at(-1)?.fresh===true')
            assert b.evaluate('frames.length===65 && !frames.some(f=>f.stale)')
            # Use multibyte data to cross the byte cap before the frame-count cap.
            assert a.evaluate("""()=>{
                hold();
                const msg={payload:'💧'.repeat(10000)};
                for(let i=0;i<26;i++)if(!link.send(msg))return false;
                return !link.send(msg)&&link.info().status==='failed'&&states.at(-1)==='failed';
            }""")
            b.wait_for_function("['closed','failed'].includes(link.info().status)")
            new=a.evaluate('link.offer(profile)')
            answer=b.evaluate('s=>link.answer(s,profile)',new)
            a.evaluate('s=>link.accept(s)',answer)
            for t in a,b:t.wait_for_function("link.info().status==='connected'")
            assert a.evaluate('link.send({repaired:true})')
            b.wait_for_function('frames.at(-1)?.repaired===true')
            assert b.evaluate('frames.length===66')
            assert a.evaluate("""()=>{
                hold();
                for(let i=0;i<256;i++)if(!link.send({index:i}))return false;
                return !link.send({index:256})&&link.info().status==='failed';
            }""")
            print('PASS disconnect while stalled, stale drain isolation, bounded UTF-8 and frame-count overflow, fresh link')
            for t in pages:t.evaluate('link.close()')
            group_direct(a,b,c,invite,reply)
            interruption(a,b)
            assert not errors,errors
        finally:
            browser.close()

if __name__=='__main__':test_direct()
