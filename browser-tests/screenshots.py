"""Recreate the docs screenshots after `npm run build` using Python Playwright and OpenSSL.

The temporary fixture starts three real peers. Its clock gives the sample posts
distinct times. The default interface, signatures, delivery, unread counts and
QR linking all come from the app. Names, key pairs and the TLS cert are local
to this run. New keys may give the avatars different colours.
"""
from contextlib import contextmanager, ExitStack
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright
from desktop import room
from linked import ROOT, LOOPBACK, fits, qr_link, test_certificate

IMAGES = ROOT/'docs'/'images'
# This fixture uses the public setup and runtime APIs. Each author posts
# through their own local API. Wait for the other peers to receive every post.
FIXTURE = r"""
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createSetup} from './src/invitations.mjs';
import {runPeer} from './src/runtime.mjs';
const {folder,ports}=JSON.parse(process.argv[1]);
const names=['Maya','Ravi','Jules'];
const peers=[],setup=names.map(n=>createSetup(join(folder,n)));
const cards=await Promise.all(setup.map((p,i)=>p.init(names[i],'127.0.0.1',ports[i])));
const invite=await setup[0].invite(cards.slice(1));
const address='127.0.0.1:'+ports[6];
const linkConfig={address,certFile:join(folder,'test.pem'),keyFile:join(folder,'key.pem'),deviceLimit:'2'};
const day=new Date();
day.setUTCHours(0,0,0,0);
let now=day.getTime()+9*3600000;
async function api(i,path,body){
  const {url,origin}=peers[i];
  const headers={authorization:'Bearer '+url.split('#key=')[1],origin,'content-type':'application/json'};
  const response=await fetch(origin+'/api/'+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
  if(!response.ok)throw Error('Fixture could not complete '+path);
  return response.json();
}
async function waitFor(predicate){
  for(let i=0;i<200;i++){
    const views=await Promise.all(peers.map((_,j)=>api(j,'state')));
    if(views.every(predicate))return views[0];
    await delay(50);
  }
  throw Error('The three peers did not converge.');
}
async function post(i,room,time,content,parent=null){
  const [h,m]=time.split(':').map(Number);
  now=day.getTime()+(h*60+m)*60000;
  await api(i,'post',{room,content,parent});
  const match=e=>e.room===room&&e.author===cards[i].id&&e.parent===parent&&e.content===content;
  const view=await waitFor(s=>s.events.some(match));
  return view.events.find(match).id;
}
try {
  for(const [i,p] of setup.entries()){
    await p.join(invite,invite.organizer);
    const {device,roster}=await p.start();
    peers.push(await runPeer({...device,roster,independent:true,webPort:ports[i+3],
      linkConfig:i===0?linkConfig:null,now:()=>now}));
  }
  await waitFor(s=>s.connected.length===2);
  const {id:chat}=await api(0,'rooms',{name:'Repair night',format:'chat'});
  await waitFor(s=>s.rooms.some(r=>r.id===chat));
  await post(1,'gear','10:08','Spare wheels up for grabs\nI found two 26-inch front wheels in the parts bin. Both spin true. Anyone need one for a build?');
  const topic=await post(2,'gear','12:34','Bike repair night this Thursday\nMeet in the courtyard at 6. Bring a bike or just come learn how to patch a tube.\nWe’ll bring the tools and a pot of coffee.');
  await post(1,'gear','12:47','Can I bring my daughter? She wants to fix her first flat.',topic);
  await post(0,'gear','12:52','Of course! I’ll save her a spot.',topic);
  await api(0,'memory',{action:'save',id:topic});
  await post(2,'runs','17:51','The side door is open.');
  await post(1,chat,'18:03','Anyone have a 15 mm wrench?');
  await post(0,chat,'18:04','Red toolbox, bottom drawer.');
  await post(2,chat,'18:06','Found it! I’ll bring it over.');
  await post(1,chat,'18:24','First flat patched. She did it all herself!');
  await post(0,chat,'18:25','That deserves a victory lap.');
  await api(0,'dm',{to:cards[1].id,content:'I’ll bring the spare tubes.'});
  await api(2,'dm',{to:cards[0].id,content:'Can you grab the sign?'});
  await waitFor(s=>s.private.messages.length===(s.me===cards[0].id?2:1));
  console.log(JSON.stringify({url:peers[0].url,origin:'https://'+address,chat}));
  for await(const chunk of process.stdin)break;
} finally {
  await Promise.all(peers.map(p=>p.close()));
}
"""


@contextmanager
def community(folder):
    with ExitStack() as stack:
        ports = []
        for _ in range(7):
            sock = stack.enter_context(socket.socket())
            sock.bind((LOOPBACK, 0))
            ports.append(sock.getsockname()[1])
    options = json.dumps(dict(folder=str(folder), ports=ports))
    with subprocess.Popen(['node', '--input-type=module', '-e', FIXTURE, options],
                          cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as proc:
        try:
            line = proc.stdout.readline()
            if not line:
                raise RuntimeError('Could not start the peer fixture.')
            yield json.loads(line)
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def capture(page, name):
    page.bring_to_front()
    page.mouse.move(1, 1)
    expect(page.locator('dialog[open], #toast:visible, canvas:visible')).to_have_count(0)
    page.evaluate('document.fonts.ready')
    fits(page)
    assert '#' not in page.url
    assert not re.search(r'https?://|#[a-z]+=|[\w-]{43}', page.locator('body').inner_text())
    path = IMAGES / (name+'.png')
    page.screenshot(path=str(path), caret='hide')
    print(path.name, page.viewport_size)


def run(browser, group):
    options = dict(locale='en-US', timezone_id='UTC', color_scheme='light', reduced_motion='reduce')
    host = browser.new_page(**options, viewport={'width': 1200, 'height': 800})
    host.goto(group['url'])
    expect(host.locator('#me')).to_contain_text('Connected')
    phone = browser.new_page(**options, viewport={'width': 384, 'height': 800}, is_mobile=True, has_touch=True)
    phone.goto(qr_link(host, group['origin']))
    phone.click('[data-act=link-request]')
    expect(phone.locator('#link-code')).to_be_visible()
    host.bring_to_front()
    expect(host.locator('#link-code')).to_have_text(phone.locator('#link-code').inner_text())
    host.click('[data-act=link-approve]')
    phone.bring_to_front()
    expect(phone.locator('#me')).to_contain_text('Maya', timeout=10000)
    expect(phone.locator('#list .badge')).to_have_text('1')
    room(host, 'gear')
    expect(host.locator('#messages .topic')).to_have_count(2)
    expect(host.locator('#messages .response')).to_have_count(2)
    capture(host, 'desktop-board')
    capture(phone, 'phone-inbox')
    room(phone, group['chat'])
    expect(phone.locator('#messages .post')).to_have_count(5)
    capture(phone, 'phone-chat')


if __name__ == '__main__':
    IMAGES.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as fresh, sync_playwright() as driver:
        folder = Path(fresh)
        _, _, pin = test_certificate(folder)
        with community(folder) as group:
            browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                             args=['--ignore-certificate-errors-spki-list='+pin])
            try:
                run(browser, group)
            finally:
                browser.close()
