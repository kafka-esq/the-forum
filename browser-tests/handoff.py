"""Run after node build.mjs. Uses a canvas camera and a local file, never a real camera or mail app."""
import base64
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from direct import launch_options

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=launch_options)
    page=browser.new_page(viewport={'width':320,'height':700})
    page.set_default_timeout(7000)
    page.goto((Path(__file__).resolve().parents[1]/'Common-Room-Client.html').as_uri())
    page.evaluate("""()=>{
      window.seen=[];
      window.scan=()=>handoff.scan(text=>seen.push(text));
      window.take=async data=>{
        await handoff.show(data,'card');
        const c=document.querySelector('#handoff canvas');
        if(!c.width||c.hidden)throw Error('No QR image');
        window.source=c;
        const image=c.toDataURL('image/png').split(',')[1];
        document.querySelector('#handoff-close').click();
        return image;
      };
      window.cameras=0;
      const mock={getUserMedia:async options=>{
        if(options.audio!==false)throw Error('Unexpected audio');
        cameras++;window.live=source.captureStream(8);
        const id=setInterval(()=>{
          if(!live.active){clearInterval(id);return;}
          const ctx=source.getContext('2d');
          ctx.fillStyle='white';ctx.fillRect(0,0,1,1);
        },125);
        return live;
      }};
      Object.defineProperty(navigator,'mediaDevices',{value:mock,configurable:true});
    }""")
    def upload(png):
        page.set_input_files('#handoff-file',{'name':'qr.png','mimeType':'image/png','buffer':base64.b64decode(png)})
    raw='CRC2.'+'AbCdEf1-_'*53
    page.evaluate('take',raw)
    page.evaluate('scan')
    assert page.evaluate('cameras')==0
    page.click('#handoff-camera')
    page.wait_for_function('seen.length === 1')
    assert page.evaluate('seen')==[raw] and page.evaluate("live.getTracks()[0].readyState==='ended'")
    print('PASS camera starts on request, reads a canvas video stream, then stops the track')
    bad=page.evaluate('take','https://example.invalid/ordinary-link')
    page.evaluate('scan')
    upload(bad)
    page.wait_for_function("document.getElementById('handoff-status').textContent.includes('could not')")
    assert page.url.startswith('file:') and page.evaluate('seen.length')==1
    page.keyboard.press('Escape')
    value='{"name":"Élise 星","members":["'+'tF-83_b'*435+'"]}'
    def multipart(v):
        return page.evaluate("""async v=>{
          await handoff.show(v,'invitation');
          const c=document.querySelector('#handoff canvas'),list=[];
          for(let i=0;i<Number(c.dataset.total);i++){
            if(i)document.querySelector('#handoff-next').click();
            list.push(c.toDataURL().split(',')[1]);
          }
          document.querySelector('#handoff-close').click();
          return list;
        }""",v)
    parts=multipart(value)
    assert len(parts)>1
    other=multipart(value.replace('Élise','Sam'))
    page.evaluate('scan')
    upload(parts[-1])
    page.wait_for_function("document.getElementById('handoff-status').textContent.includes('Read 1 of')")
    upload(other[0])
    page.wait_for_function("document.getElementById('handoff-status').textContent.includes('another invitation')")
    for i,p in enumerate(parts[::-1]):
        upload(p)
        if i+1<len(parts):
            page.wait_for_function("n=>document.getElementById('handoff-status').textContent.includes('Read '+n+' of')",arg=i+1)
    page.wait_for_function('seen.length===2')
    assert page.evaluate('seen[1]')==value
    print('PASS rejected unrelated link, then recovered exact Unicode invitation from reversed, repeated and mixed images')
    page.evaluate("v=>handoff.email(v,'invitation')",value)
    assert page.locator('#handoff-save').is_visible()
    assert page.locator('#handoff-email').get_attribute('href').startswith('mailto:?')
    assert 'tF-83_b' not in page.locator('#handoff-email').get_attribute('href')
    assert page.evaluate("async()=>await (await fetch(document.getElementById('handoff-save').href)).text()")==value
    page.click('#handoff-close')
    print('PASS long invitation stays out of the email URL and the suggested attachment matches the original')
    browser.close()
