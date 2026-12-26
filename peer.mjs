#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { checkCard, checkEndpoint, checkRoster, createSetup, loadDevice, publicCard, save } from './src/invitations.mjs';
import { runPeer } from './src/runtime.mjs';
import { createRecovery } from './src/recovery.mjs';
import { runBackup } from './src/backup.mjs';
import { lockDevice } from './src/device-lock.mjs';
import { runSetup } from './src/setup.mjs';
import { desktop, requestWindow } from './src/launch.mjs';

const home = resolve(process.env.RELAY_HOME || join(import.meta.dirname, '.relay'));
const ui = Number(process.env.RELAY_WEB_PORT ?? 4101);
const tcp = Number(process.env.RELAY_PEER_PORT ?? 4201);
const [action, ...args] = process.argv.slice(2);
const setup = createSetup(home);
const recovery = createRecovery(home,setup);
const app = action==='app';
const manual = args.includes('--no-browser');
const window = app ? desktop(home,{manual}) : null;

function read(file, limit = 4096) {
  const info = statSync(file);
  if (!info.isFile() || info.size > limit) throw Error('Choose a regular file of at most '+limit+' bytes.');
  try { return JSON.parse(readFileSync(file,'utf8')); }
  catch { throw Error('Cannot read this JSON file.'); }
}
function show({organizer,cards}) {
  console.log('Organizer key  '+organizer+'\nParticipants  '+cards.length);
  for (const p of cards) console.log(p.name+'  '+p.host+':'+p.port+'  '+p.id);
  console.log('Confirm the organizer key and roster through a separate trusted channel.');
}

const running = [];
async function serve(device, roster, webPort) {
  const instance = await runPeer({ ...device, roster, webPort, demo: action === 'demo',
    linkConfig: ['start','app','setup'].includes(action) ? {
      address:process.env.FORUM_LINK_ADDRESS,certFile:process.env.FORUM_LINK_CERT,
      keyFile:process.env.FORUM_LINK_KEY,deviceLimit:process.env.FORUM_DEVICE_LIMIT
    } : null,
    independent: app || action === 'start' || action === 'setup',
    offline: app ? args.includes('--offline') : action==='start' && args[0]==='--offline',
    prepareBackup: app ? recovery.prepare : undefined,
    quit: app ? stop : undefined });
  running.push(instance);
  const self = roster.find(p => p.id === device.identity.id);
  if (app) window.present(instance.url);
  else console.log(self.name + '  ' + instance.url + '  (peer ' + self.host + ':' + self.port + ')');
  return instance;
}

async function main() {
  if (['backup','restore'].includes(action) && args.length===1)
    return runBackup({action,home,file:args[0]});
  if (!Number.isInteger(ui) || ui < 1 || ui + (action === 'mesh' ? 11 : action === 'demo' ? 2 : 0) > 65535) throw Error('Invalid RELAY_WEB_PORT.');
  if (app) {
    if (args.some(a=>!['--setup','--no-browser','--offline'].includes(a)))
      throw Error('Try app, app --setup, app --offline or app --no-browser.');
    if (!args.includes('--setup') && !recovery.pending() && setup.current().contacts.length) {
      const {device,roster}=await setup.start();
      await serve(device,roster,ui);
      return;
    }
  }
  if (app || action==='setup' && !args.length) {
    // A desktop window can be closed before the wizard has handed off
    // to the live peer. Discard any remaining launch files on that path.
    function cancelSetup(){window.close();process.exit(0);}
    if(app){
      process.once('SIGTERM',cancelSetup);
      process.once('SIGINT',cancelSetup);
    }
    try{
      return await runSetup({setup,tcp,webPort:ui,recovery,onReady:window?.present,open:async()=>{
        const {device,roster}=await setup.start();
        const peer=await serve(device,roster,ui);
        try{recovery.opened();}catch{console.warn('The next launch may ask you to review this profile again.');}
        return peer;
      }});
    }finally{
      if(app){
        process.off('SIGTERM',cancelSetup);
        process.off('SIGINT',cancelSetup);
      }
    }
  }
  if (['mesh','demo'].includes(action) && !args.length) {
    console.log('Keep the full links private. Each link opens one peer’s inbox.');
    const names = ['Sam', 'Alice', 'Bob'];
    if (action === 'mesh') names.push('Cara','Dan','Eli','Fatima','Grace','Hugo','Iris','Jules','Kai');
    const devices = await Promise.all(names.map(n => loadDevice(join(home, action, n))));
    const roster = devices.map(({ identity, keys }, i) => checkCard({
      id: identity.id, box: keys.box, proof: keys.proof, name: names[i], host: '127.0.0.1', port: tcp + i
    }));
    checkRoster(roster);
    for (const [i, device] of devices.entries()) await serve(device, roster, ui + i);
    return;
  }
  if (action === 'init' && args.length === 2) {
    const [name, host] = args;
    checkEndpoint({name,host,port:tcp});
    const output = resolve(name+'.peer.json'), signed = resolve(name+'.address.json');
    const {self} = setup.current();
    for (const path of [output,signed]) {
      if (existsSync(path) && (!self || read(path)?.id !== self.id))
        throw Error('A card for another identity already exists here.');
    }
    const card = await setup.init(name,host,tcp);
    save(output,publicCard(card));
    save(signed,card);
    console.log('Signed card  '+signed+'\nLegacy card  '+output+'\nPublic key  '+card.id);
    return;
  }
  if (action === 'invite' && args.length>=2) {
    const invitation = await setup.invite(args.slice(1).map(path=>read(path)));
    if (Buffer.byteLength(JSON.stringify(invitation,null,2)+'\n') > 4*1024*1024) throw Error('Invitation exceeds 4 MiB.');
    save(args[0],invitation,true);
    show(invitation);
    console.log('Invitation saved. Everyone, including the organizer, should inspect and join.');
    return;
  }
  if ((action==='inspect' && args.length===1) || (action==='join' && args.length===2)) {
    const input = read(args[0],4*1024*1024);
    const invite = setup.inspect(input);
    if (action==='join') {
      await setup.join(invite,args[1]);
      console.log('Group pinned. Run start to connect.');
    } else show(invite);
    return;
  }
  if (action==='address' && args.length===1) {
    const card = await setup.address(read(args[0]));
    console.log('Updated '+card.name+' to '+card.host+':'+card.port+'. Run start to connect.');
    return;
  }
  if (action === 'start') {
    const cards=args[0]==='--offline'?args.slice(1):args;
    const {device,roster} = await setup.start(cards.map(path=>read(path)));
    console.log('Trusted networks only. Keep the full browser link private.');
    await serve(device,roster,ui);
    return;
  }
  console.log(`Usage
  node peer.mjs app [--setup] [--offline] [--no-browser]
  node peer.mjs demo
  node peer.mjs mesh
  node peer.mjs setup
  node peer.mjs backup FILE
  node peer.mjs restore FILE
  node peer.mjs init NAME LOCAL_IPV4
  node peer.mjs invite FILE OTHER.address.json ...
  node peer.mjs inspect FILE
  node peer.mjs join FILE ORGANIZER_PUBLIC_KEY
  node peer.mjs address OTHER.address.json
  node peer.mjs start [--offline] [OTHER.peer.json ...]`);
  if (action && !['--help', '-h', 'help'].includes(action)) process.exitCode = 1;
}

let release,stopping=false;
async function stop() {
  if (stopping) return;
  stopping=true;
  window?.close();
  await Promise.allSettled(running.map(peer => peer.close()));
  await release?.();
}
async function launch() {
  if (app || ['init','start','setup','invite','inspect','join','address','backup','restore','mesh','demo'].includes(action)) {
    try {
      release=await lockDevice(home,['mesh','demo'].includes(action)?action:'device');
    } catch (e) {
      if (!app || e.code!=='ERR_DEVICE_BUSY') throw e;
      if (args.length || !await requestWindow(home)) throw Error('The Forum is already running. Stop it before changing how it starts.');
      console.log('Opening the running copy of The Forum.');
      return;
    }
  }
  await main();
  if (running.length) {
    console.log(app ? 'Use Quit in The Forum or press Ctrl+C here to stop.' : 'Press Ctrl+C to stop. History and keys stay in ' + home);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } else await stop();
}

try {
  await launch();
} catch (e) {
  console.error(app && e.code==='EADDRINUSE' ?
    'The connection is already in use. Close any other copy of The Forum and try again.' : e.message);
  await stop();
  process.exitCode = 1;
}
