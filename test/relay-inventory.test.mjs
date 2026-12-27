import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {createSiteLink, relayInventory} from '../src/site-link.mjs';

const next = ({room, page}) => ({type:'NEXT', room, page});
const engineFor = rooms => ({events:room => rooms[room].map(id => ({id}))});

test('only the matching receipt advances a snapshot, including its last page and empty rooms', () => {
  const chat = Array.from({length:256}, (_, i) => String(i));
  const engine = engineFor({chat, board:[]});
  const sent = [];
  const inventory = relayInventory(frame => sent.push(frame));
  const start = () => inventory.start(engine, ['chat', 'board']);
  inventory.start(engine, []);
  assert.equal(sent.length, 0);
  start();
  assert.deepEqual(sent, [{type:'HAVE', room:'chat', ids:chat.slice(0, 128), page:1}]);
  const first = next(sent[0]);
  for (const wrong of [{type:'HAVE'}, {room:'board'}, {page:'1'}, {page:0}, {page:2}]) {
    assert.equal(inventory.next({...first, ...wrong}), false);
  }
  // Several wake events schedule just one fresh pass, after the old one finishes.
  start();
  start();
  chat.push('new');
  assert.equal(sent.length, 1);
  assert.equal(inventory.next(first), true);
  assert.equal(inventory.next(first), false);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], {type:'HAVE', room:'chat', ids:chat.slice(128, 256), page:2});
  assert.equal(inventory.next(next(sent[1])), true);
  assert.deepEqual(sent[2], {type:'HAVE', room:'board', ids:[], page:3});
  assert.equal(sent.length, 3);
  assert.equal(inventory.next(next(sent[2])), true);
  assert.equal(inventory.next(first), false);
  for (let i = 0; i < 3; i++) {
    const frame = sent[3+i];
    assert.deepEqual(frame, {type:'HAVE', room:'chat', ids:chat.slice(i*128, (i+1)*128), page:4+i});
    assert.equal(inventory.next(next(frame)), true);
  }
  assert.deepEqual(sent[6], {type:'HAVE', room:'board', ids:[], page:7});
  assert.equal(inventory.next(next(sent[6])), true);
  assert.equal(inventory.next(next(sent[6])), false);
  assert.equal(sent.length, 7);
});

test('stopping discards both the outstanding page and a scheduled refresh', () => {
  const engine = engineFor({room:Array.from({length:129}, (_, i) => String(i))});
  const sent = [];
  const inventory = relayInventory(frame => sent.push(frame));
  inventory.start(engine, ['room']);
  inventory.start(engine, ['room']);
  inventory.stop();
  assert.equal(inventory.next(next(sent[0])), false);
  inventory.start(engine, ['room']);
  assert.equal(sent.length, 1);
});

const encode = bytes => Buffer.from(bytes).toString('base64url');
function person(name) {
  const signing = nacl.sign.keyPair(), keys = nacl.box.keyPair();
  const id = encode(signing.publicKey), box = encode(keys.publicKey);
  const bytes = Buffer.from(JSON.stringify(['common-room.box.v1', id, box]));
  const proof = encode(nacl.sign.detached(bytes, signing.secretKey));
  return {profile:{id, name, box, proof}, secret:keys.secretKey};
}

// Long polls from both devices can be open at once. Match opaque slots only.
function exchangeAt(waiting) {
  return ({slot, side, data}, signal) => {
    signal.throwIfAborted();
    const other = waiting.get(slot);
    if (other) {
      assert.notEqual(other.side, side);
      other.finish(data);
      return other.data;
    }
    return new Promise((resolve, reject) => {
      const abort = () => finish();
      function finish(reply) {
        waiting.delete(slot);
        signal.removeEventListener('abort', abort);
        if (signal.aborted) reject(signal.reason);
        else resolve(reply);
      }
      waiting.set(slot, {side, data, finish});
      signal.addEventListener('abort', abort, {once:true});
    });
  };
}

test('two live site links exchange 25,000 IDs each with one outstanding page per direction',
  {timeout:30000}, async t => {
    const people = [person('River'), person('Morgan')], room = encode(nacl.randomBytes(32));
    const waiting = new Map(), exchange = exchangeAt(waiting);
    const ids = people.map((_, side) => Array.from({length:25000}, (_, i) =>
      side + i.toString(16).padStart(41, '0') + 'A'));
    const pages = Math.ceil(ids[0].length / 128);
    const offered = [0, 0], accepted = [0, 0], received = [0, 0];
    const done = Promise.withResolvers();
    const links = people.map(({profile:me, secret}, i) => createSiteLink({
      me, peer:people[1-i].profile, secret, room, nacl, exchange, signal:t.signal,
      origin:'https://friends.example', now:() => 1800000000000,
      onStatus(status) {
        if (status === 'failed') done.reject(Error('Site link failed during inventory'));
      },
      async onFrame(frame) {
        try {
          if (frame.type === 'HAVE') {
            const offset = received[i] * 128;
            assert.deepEqual(frame, {type:'HAVE', room, page:received[i]+1,
              ids:ids[1-i].slice(offset, offset+128)});
            // Acknowledge only after the simulated local work completes.
            await turn();
            received[i]++;
            assert.ok(links[i].send(next(frame)));
          } else {
            assert.deepEqual(frame, {type:'NEXT', room, page:++accepted[i]});
            assert.equal(inventories[i].next(frame), true);
            if (accepted.every(n => n === pages)) done.resolve();
          }
        } catch (error) { done.reject(error); }
      }
    }));
    const inventories = links.map((link, i) => relayInventory(frame => {
      assert.equal(offered[i], accepted[i], 'previous page still outstanding');
      offered[i]++;
      assert.ok(link.send(frame));
    }));
    t.after(() => {
      for (const inventory of inventories) inventory.stop();
      for (const link of links) link.close();
      assert.equal(waiting.size, 0);
    });
    await Promise.all(links.map(link => link.start()));
    inventories.forEach((inventory, i) => inventory.start(engineFor({[room]:ids[i]}), [room]));
    await done.promise;
    assert.deepEqual(offered, [pages, pages]);
    assert.deepEqual(received, [pages, pages]);
    for (const link of links) assert.equal(link.info().status, 'connected');
  });
