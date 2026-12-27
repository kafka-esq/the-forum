"""Offline practice-mode renderer benchmark. No app files written.
Run python3 -B browser-tests/long-history.py [--html ./Common-Room-Client.html] [--sizes 100 500 2000]
The in-memory page exposes a harness in the same module as the practice room.
Input bypasses storage, network and cryptographic verification. Empty web profile.
"""
from pathlib import Path
from statistics import median
import argparse
import os

from playwright.sync_api import sync_playwright

HARNESS = r"""
window.testUI=(()=>{
  let buckets=null;
  // Exclusive HTML setter and inclusive renderer times, on the original code.
  const beforeHTML=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
  Object.defineProperty(Element.prototype,'innerHTML',{...beforeHTML,set(html){
    if(!buckets||this.id!=='messages')return beforeHTML.set.call(this,html);
    const t=performance.now();
    const out=beforeHTML.set.call(this,html);
    buckets.parse+=performance.now()-t;
    return out;
  }});
  const measure=(name,fn)=>function(...args){
    if(!buckets)return fn.apply(this,args);
    const t=performance.now();
    const out=fn.apply(this,args);
    buckets[name]+=performance.now()-t;
    return out;
  };
  renderPosts=measure('render',renderPosts);
  renderPost=measure('format',renderPost);
  renderList=measure('list',renderList);
  const tick=()=>new Promise(requestAnimationFrame);
  let clock0,n;
  const row=(room,i,base)=>({room,id:room+'-'+i,author:['a','b','c','you'][i%4],
    time:base+i*90000,content:'Plan '+i+' — Shall we meet tomorrow at the usual entrance? I can bring three more chairs.',
    parent:room==='board'?(i%5?room+'-'+(i-i%5):null):(i%7===6?room+'-'+(i-2):null)});
  const setup=async(count)=>{
    previewRoom();
    n={chat:count,board:count};clock0=Date.now()-count*90000;
    preview=all=[];
    for(const room of ['chat','board'])for(let i=0;i<count;i++)all.push(row(room,i,clock0));
    showThread('chat');
    await tick();await tick();
  };
  const once=async(action)=>{
    const board=action.endsWith('board'),room=board?'board':'chat';
    const old=document.querySelector('#messages > article:last-child');
    await tick();
    buckets={render:0,format:0,parse:0,list:0};
    const start=performance.now();
    if(action.startsWith('switch'))showThread(room);
    else if(action.startsWith('append')){all.push({...row(room,n[room]++,clock0),author:'a'});paint();}
    else if(action==='back')returnToList();
    else if(action.startsWith('reopen'))showThread(room);
    else paint();
    const js=performance.now()-start;
    const height=$('log').scrollHeight;
    const layout=performance.now()-start;
    const costs=buckets;buckets=null;
    await tick();
    const frame=performance.now()-start;
    const posts=$('messages').querySelectorAll('article'),shown=posts.length;
    const actual=here;
    if(shown!==n[actual]||new Set(Array.from(posts,p=>p.id)).size!==shown||
      Array.from(posts).some(p=>!p.id.startsWith('post-'+actual+'-')))throw Error('Wrong transcript');
    if(action.startsWith('append')&&!document.getElementById('post-'+actual+'-'+(shown-1)))
      throw Error('New message missing');
    return {js,layout,frame,...costs,shown,kept:+!!old?.isConnected};
  };
  return {setup,once};
})();
"""
def main():
    options=argparse.ArgumentParser()
    options.add_argument('--html',type=Path,default=Path('Common-Room-Client.html'))
    options.add_argument('--sizes',nargs='+',type=int,default=[100,500,2000])
    options.add_argument('--repeat',type=int,default=3)
    args=options.parse_args()
    if min(args.sizes)<10 or args.repeat<1:
        options.error('At least 10 messages and one run are needed.')
    text=args.html.read_text()
    errors=[]
    assert text.count('handle(boot);')==1
    text=text.replace('handle(boot);',HARNESS)
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'))
        print('Chromium',browser.version, '390x844, CPU native, median ms of',args.repeat,
              'repeats, synthetic messages in each room',flush=True)
        print('    posts action             js   layout   frame   render   format    parse     list    shown     kept',flush=True)
        for size in args.sizes:
            page=browser.new_page(viewport={'width':390,'height':844},offline=True,
                                  timezone_id='UTC',locale='en-US',service_workers='block')
            page.route('**/*', lambda r: r.abort())
            page.on('pageerror',lambda exc: errors.append(str(exc)))
            page.set_content(text)
            page.wait_for_function('!!window.testUI',timeout=3000)
            page.evaluate('(n)=>testUI.setup(n)',size)
            results={}
            for _ in range(args.repeat):
                for act in ['switch-board','append-board','switch-chat','append-chat','unchanged','back','reopen-chat']:
                    row=page.evaluate('(action)=>testUI.once(action)',act)
                    results.setdefault(act,[]).append(row)
            for act,values in results.items():
                print('%9s %-13s'%(size,act),''.join('%8.1f'%median(v[k] for v in values) for k in values[0]),flush=True)
            page.close()
        browser.close()
    if errors:raise RuntimeError(errors)
if __name__=='__main__':
    main()
