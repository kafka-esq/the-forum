// Browser arguments can be visible to other users of this computer. Give the
// OS a private short-lived HTML file instead of the actual session capability.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, unlinkSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const signalPrefix = '.common-room-device.lock.open-';
const isSignal = /^\.common-room-device\.lock\.open-[a-f0-9-]{36}$/;

// The second launch can ask the profile owner to reopen its tab. The marker
// carries no data. Only the first process ever knows the owner's capability.
export async function requestWindow(home) {
  const file = join(home,signalPrefix+randomUUID());
  writeFileSync(file,'',{flag:'wx',mode:0o600});
  try {
    for (let i=0; i<25; i++) {
      await wait(50);
      if (!existsSync(file)) return true;
    }
    return false;
  } finally { rmSync(file,{force:true}); }
}

export function browserCommand(uri, platform=process.platform) {
  if (platform==='darwin') return ['/usr/bin/open',[uri]];
  if (platform==='win32') return [join(process.env.SystemRoot || 'C:\\Windows','System32','rundll32.exe'),['url.dll,FileProtocolHandler',uri]];
  return ['xdg-open',[uri]];
}

export function desktop(home,{manual=false,run=spawn,print=console.log,retry='app --no-browser'}={}) {
  let url,watcher,closed=false;
  const cleanups=new Set();
  function fallback() {
    if (manual||process.stdout.isTTY) print('Open this private link on this computer. Keep it to yourself.\n'+url);
    else print('Could not open a browser. Run the app from a terminal with '+retry+'.');
  }
  function show() {
    if (!url || closed) return;
    if (manual) return fallback();
    const current=url;
    let dir,timer;
    function cleanup(){
      clearTimeout(timer);
      cleanups.delete(cleanup);
      if (dir) {
        try { rmSync(dir,{recursive:true,force:true}); } catch {}
        dir=null;
      }
    }
    function failed(){
      if (!dir) return;
      cleanup();
      if (!closed && current===url) fallback();
    }
    try {
      dir=mkdtempSync(join(tmpdir(),'common-room-'));
      cleanups.add(cleanup);
      const path=join(dir,'Open.html');
      const page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer">'+
        '<meta http-equiv="refresh" content="0;url='+current+'"><title>The Forum</title>'+
        '<a rel="noreferrer" href="'+current+'">Open The Forum</a></html>';
      writeFileSync(path,page,{flag:'wx',mode:0o600});
      timer=setTimeout(cleanup,30000);
      timer.unref();
      const [program,args]=browserCommand(pathToFileURL(path).href);
      const child=run(program,args,{shell:false,stdio:'ignore',windowsHide:true,detached:true});
      child.once('error',failed);
      child.once('exit',code=>{ if (code!==0) failed(); });
      child.unref();
      print('Opening The Forum in your browser. Leave this window open.');
    } catch {
      if (dir) failed();
      else fallback();
    }
  }
  function present(link) {
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/#(?:key|setup)=[\w-]{43}$/.test(link) || Number(new URL(link).port)>65535)
      throw Error('Expected a private Forum link.');
    const first=!url;
    url=link;
    if (first) {
      if (!manual && home) {
        try {
          watcher=watch(home,{persistent:false},(_event,name)=>{
            if (!isSignal.test(name)) return;
            try { unlinkSync(join(home,name)); } catch { return; }
            show();
          });
          watcher.on('error',()=>watcher.close());
        } catch { /* Some filesystems do not support watching. */ }
      }
      show();
    } else {
      // The setup tab navigates to the live app itself.
      for (const clean of cleanups) clean();
      if (manual) fallback();
    }
  }
  function close(){
    closed=true;
    watcher?.close();
    for (const clean of cleanups) clean();
  }
  return {present,close};
}
