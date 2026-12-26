"""Tests for direct.js. In a checkout run CHROMIUM=/path/to/chromium python browser-tests/direct.py."""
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
  window.frames=[];window.states=[];
  // Keep the real sender for deterministic high-water and drain events.
  const proto=RTCPeerConnection.prototype,open=proto.createDataChannel;
  proto.createDataChannel=function(...args){return window.sender=open.apply(this,args);};
  window.hold=()=>Object.defineProperty(sender,'bufferedAmount',{value:1024*1024,configurable:true});
  window.release=()=>{
    delete sender.bufferedAmount;
    sender.dispatchEvent(new Event('bufferedamountlow'));
  };
  window.link=createDirect({sign,onFrame:f=>frames.push(f),onStatus:s=>states.push(s)});
}
"""

def rejected(t,expr,arg,contains=''):
    result=t.evaluate("""async ([expr,arg])=>{
      try{await Function('arg','return '+expr)(arg);return false;}
      catch(e){return String(e.message);}
    }""",[expr,arg])
    assert result and contains in result,(expr,result)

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
            view=b.evaluate('s=>readDirect(s)',invite)
            assert view['type']=='offer' and view['profile']['name']=='Sam'
            assert sorted(view['profile'])==['box','id','name','proof']
            rejected(b,'readDirect(arg)',invite[:20]+'99999'+invite[25:])
            rejected(b,'readDirect(arg)','CR2.p'+'x'*65536)
            rejected(c,'link.answer(arg,profile)','garbled')
            reply=b.evaluate('s=>link.answer(s,profile)',invite)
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
            assert not errors,errors
        finally:
            browser.close()

if __name__=='__main__':test_direct()
