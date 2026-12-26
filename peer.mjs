#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { resolve, join } from 'node:path';
import { newIdentity } from './src/core.mjs';
import { loadKeys, verifyCard } from './src/private.mjs';
import { runPeer } from './src/runtime.mjs';

const home = resolve(process.env.RELAY_HOME || join(import.meta.dirname, '.relay'));
const ui = Number(process.env.RELAY_WEB_PORT ?? 4101);
const tcp = Number(process.env.RELAY_PEER_PORT ?? 4201);
const [action, ...args] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
function save(file, data, exclusive = false) {
  const out = exclusive ? file : file + '.new';
  writeFileSync(out, JSON.stringify(data, null, 2) + '\n', { flag: exclusive ? 'wx' : 'w', mode: 0o600, flush: true });
  if (!exclusive) renameSync(out, file);
}
function checkCard(card) {
  const { id, name, host, port, box, proof } = card;
  verifyCard(card);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Choose a valid TCP port.');
  if (typeof host !== 'string' || !isIPv4(host) || host === '0.0.0.0') throw Error('Provide a specific local IPv4 address.');
  if (typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,31}$/u.test(name))
    throw Error('Use a 1–32 character name with letters, numbers, spaces, hyphens or underscores.');
  const key = typeof id === 'string' && Buffer.from(id, 'base64url');
  if (!key || key.length !== 32 || key.toString('base64url') !== id || Object.keys(card).length !== 6)
    throw Error('Expected a v0.2 public peer card.');
  return { id, name, host, port, box, proof };
}
function checkRoster(cards) {
  if (cards.length < 2) throw Error('Supply at least one other peer card.');
  for (const field of [p => p.id, p => p.box, p => p.name.toLowerCase(), p => p.host + ':' + p.port]) {
    if (new Set(cards.map(field)).size !== cards.length) throw Error('Each peer needs a distinct keys, name and address/port.');
  }
}

async function loadDevice(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, 'identity.json');
  if (!existsSync(path) && (existsSync(join(dir, 'private-keys.json')) || existsSync(join(dir, 'events.jsonl')) || existsSync(join(dir, 'governance.jsonl')) || existsSync(join(dir, 'card.json'))))
    throw Error('Identity missing. Restore the key file for ' + dir + ' from your own backup.');
  if (!existsSync(path)) save(path, await newIdentity(), true);
  const identity = read(path);
  return { dir, identity, keys: loadKeys(dir, identity) };
}

const running = [];
async function serve(device, roster, webPort) {
  const instance = await runPeer({ ...device, roster, webPort, demo: action === 'demo' });
  running.push(instance);
  const self = roster.find(p => p.id === device.identity.id);
  console.log(self.name + '  ' + instance.url + '  (peer ' + self.host + ':' + self.port + ')');
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Use Node.js 22 or newer.');
  if (!Number.isInteger(ui) || ui < 1 || ui + (action === 'mesh' ? 11 : action === 'demo' ? 2 : 0) > 65535) throw Error('Invalid RELAY_WEB_PORT.');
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
  const dir = join(home, 'device');
  const mePath = join(dir, 'card.json');
  const friendsPath = join(dir, 'contacts.json');
  if (action === 'init' && args.length === 2) {
    const [name, host] = args;
    if (existsSync(mePath) && read(mePath).name !== name) throw Error('This data directory already belongs to another participant.');
    const { identity, keys } = await loadDevice(dir);
    const card = checkCard({ id: identity.id, box: keys.box, proof: keys.proof, name, host, port: tcp });
    const output = resolve(name + '.peer.json');
    if (existsSync(output) && read(output).id !== identity.id) throw Error('A card for another identity already exists here.');
    save(mePath, card);
    save(output, card);
    console.log('Share only ' + output + '\nPublic key  ' + card.id);
    return;
  }
  if (action === 'start') {
    if (!existsSync(mePath) || !existsSync(join(dir, 'identity.json'))) throw Error('Initialize a device first with node peer.mjs init NAME ADDRESS.');
    const device = await loadDevice(dir);
    const self = checkCard(read(mePath));
    if (self.id !== device.identity.id || self.box !== device.keys.box) throw Error('The device identity does not match its public card.');
    const pinned = existsSync(friendsPath) ? read(friendsPath) : [];
    const contacts = args.length ? args.map(path => checkCard(read(path))) : pinned.map(checkCard);
    if (!contacts.length) throw Error('Provide the other participants’ public .peer.json files on first start.');
    const roster = [self, ...contacts];
    checkRoster(roster);
    if (pinned.length && (contacts.length !== pinned.length ||
        pinned.some(p => !contacts.some(c => c.id === p.id && c.name === p.name && (!p.box || p.box === c.box))))) {
      throw Error('This prototype has fixed membership. Use the previously accepted peer cards.');
    }
    if (args.length) save(friendsPath, contacts);
    console.log('Trusted LAN only. Room posts and routing metadata are public. Keep the full browser link private.');
    await serve(device, roster, ui);
    return;
  }
  console.log('Usage\n  node peer.mjs demo\n  node peer.mjs mesh\n  node peer.mjs init NAME LOCAL_IPV4\n  node peer.mjs start [OTHER.peer.json ...]');
  if (action && !['--help', '-h', 'help'].includes(action)) process.exitCode = 1;
}

async function stop() { await Promise.allSettled(running.map(peer => peer.close())); }
try {
  await main();
  if (running.length) {
    console.log('Press Ctrl+C to stop. History and keys stay in ' + home);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  }
} catch (e) {
  console.error(e.message);
  await stop();
  process.exitCode = 1;
}
