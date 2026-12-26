#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { checkCard, checkEndpoint, checkRoster, createSetup, loadDevice, publicCard, save } from './src/invitations.mjs';
import { runPeer } from './src/runtime.mjs';
import { runBackup } from './src/backup.mjs';
import { lockDevice } from './src/device-lock.mjs';
import { runSetup } from './src/setup.mjs';

const home = resolve(process.env.RELAY_HOME || join(import.meta.dirname, '.relay'));
const ui = Number(process.env.RELAY_WEB_PORT ?? 4101);
const tcp = Number(process.env.RELAY_PEER_PORT ?? 4201);
const [action, ...args] = process.argv.slice(2);
const setup = createSetup(home);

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
  const instance = await runPeer({ ...device, roster, webPort, demo: action === 'demo', independent: action === 'start' || action === 'setup', offline:action==='start' && args[0]==='--offline' });
  running.push(instance);
  const self = roster.find(p => p.id === device.identity.id);
  console.log(self.name + '  ' + instance.url + '  (peer ' + self.host + ':' + self.port + ')');
  return instance;
}

async function main() {
  if (['backup','restore'].includes(action) && args.length===1)
    return runBackup({action,home,file:args[0]});
  if (!Number.isInteger(ui) || ui < 1 || ui + (action === 'mesh' ? 11 : action === 'demo' ? 2 : 0) > 65535) throw Error('Invalid RELAY_WEB_PORT.');
  if (action==='setup' && !args.length) {
    return runSetup({setup,tcp,webPort:ui,open:async()=>{
      const {device,roster}=await setup.start();
      return serve(device,roster,ui);
    }});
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

let release;
async function stop() {
  await Promise.allSettled(running.map(peer => peer.close()));
  await release?.();
}
try {
  if (['init','start','setup','invite','inspect','join','address','backup','restore','mesh','demo'].includes(action))
    release=await lockDevice(home,['mesh','demo'].includes(action)?action:'device');
  await main();
  if (running.length) {
    console.log('Press Ctrl+C to stop. History and keys stay in ' + home);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } else await release?.();
} catch (e) {
  console.error(e.message);
  await stop();
  process.exitCode = 1;
}
