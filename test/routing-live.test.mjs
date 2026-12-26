import assert from 'node:assert/strict';
import { createPrivateKey } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { createPeer, newIdentity } from '../src/core.mjs';
import { createPlan, ROTATE } from '../src/routing.mjs';
import { createTransport } from '../src/transport.mjs';

const group = 'live-routing-test';

async function until(check, description) {
  const deadline = Date.now() + 15000;
  while (!check()) {
    assert(Date.now() < deadline, 'Timed out waiting for ' + description);
    await pause(30);
  }
}

// Check the actual graph, including both endpoints of each TCP connection.
// A minimum degree alone would let several disjoint rings pass this check.
function joined(peers) {
  const active = new Map(peers.map(p => [p.id, p]));
  const seen = new Set([peers[0].id]);
  for (const id of seen) {
    for (const neighbour of active.get(id).links) {
      if (!active.get(neighbour)?.links.has(id)) return false;
      seen.add(neighbour);
    }
  }
  return seen.size === peers.length;
}

async function network(t, count) {
  const reserved = [], nodes = [], errors = [];
  t.after(async () => {
    for (const server of reserved) if (server.listening) server.close();
    await Promise.all(nodes.map(n => n.transport.stop()));
    assert.deepEqual(errors, []);
  });
  const identities = await Promise.all(Array.from({length:count}, () => newIdentity()));
  identities.sort((a,b) => a.id < b.id ? -1 : 1);
  const peers = await Promise.all(identities.map(async ({id}) => {
    const server = createServer();
    reserved.push(server);
    server.listen(0, '127.0.0.1');
    await once(server,'listening');
    return {id,host:'127.0.0.1',port:server.address().port};
  }));
  const rooms = [{id:'runs', members:peers.map(p=>p.id)}];
  for (const identity of identities) {
    const links = new Set(), sessions = new Set(), receipts = [];
    const onError = e => errors.push(e);
    const engine = await createPeer({
      identity, rooms, onError,
      neighbours: () => links,
      onEvent(event, source) { receipts.push({id:event.id, source}); },
      send(to,frame) { return links.has(to) && transport.send(to,frame); }
    });
    const privateKey = createPrivateKey({
      key:Buffer.from(identity.secret,'base64url'), format:'der', type:'pkcs8'
    });
    const transport = createTransport({
      id:identity.id, privateKey, peers, group, onError,
      onStatus(id,up) {
        if (up) sessions.add(id);
        else sessions.delete(id);
      },
      onNeighbour(id,up) {
        if (!up) return links.delete(id);
        links.add(id);
        return engine.sync(id);
      },
      onMessage:(id,frame)=>links.has(id) && engine.receive(id,frame)
    });
    nodes.push({id:identity.id, links, sessions, receipts, engine, transport});
  }
  await Promise.all(reserved.map(server=>new Promise(ok=>server.close(ok))));
  return nodes;
}

test('16 real TCP peers gossip across sparse links, repair after churn and merge offline replies',
  {timeout:60000}, async t => {
    const all = await network(t,16);
    const start = async peers => {
      await Promise.all(peers.map(p=>p.transport.start()));
      await until(()=>joined(peers), 'connected overlay of '+peers.length+' peers');
    };
    const stop = peers => Promise.all(peers.map(p=>p.transport.stop()));
    const copied = (peers,event) => until(
      ()=>peers.every(p=>p.receipts.some(r=>r.id===event.id)), 'all peers to receive '+event.content
    );
    await start(all);
    const links = () => all.reduce((sum,n)=>sum+n.links.size,0)/2;
    await until(()=>joined(all) && links() <= 2*all.length && all.every(p=>p.links.size>=2),
      'sparse connected neighbourhoods');
    t.diagnostic(links()+' authenticated links for 16 nodes (full mesh would use 120)');
    const author = all[0];
    const question = await author.engine.post('runs','River path today?');
    await copied(all,question);
    assert(all.some(p=>p.id!==author.id && p.receipts[0].source!==author.id),
      'at least one recipient must receive the signed event indirectly');

    // Request a temporary connection from the larger ID. Pick an unrelated
    // peer even if the shortcut ring rotates during the check.
    const last = all.at(-1);
    const plan = createPlan(all.map(n=>n.id),group);
    const now = Date.now();
    const rings = [...plan.rings(now),...plan.rings(now+ROTATE)];
    const remote = all.find(n=>n!==last && !last.sessions.has(n.id) &&
      rings.every(r=>r.get(last.id)!==n.id && r.get(n.id)!==last.id));
    assert(remote,'the mesh should leave non-neighbours available');
    last.transport.request(remote.id);
    await until(()=>last.sessions.has(remote.id) && remote.sessions.has(last.id),'on-demand direct session');
    assert(!last.links.has(remote.id) && !remote.links.has(last.id),'private session cannot add a public neighbour');

    // The two halves are never online at once until the final recovery.
    // Alternating positions remove both immediate ring neighbours per node.
    const a = all.filter((_,i)=>i%2===0), b = all.filter((_,i)=>i%2===1);
    await stop(b);
    await until(()=>joined(a),'repair after every other peer disconnects');
    const east = await a[1].engine.post('runs','East entrance open.',question.id);
    await copied(a,east);
    await stop(a);
    await start(b);
    assert(b.every(p=>p.receipts.length===1));
    const west = await b[2].engine.post('runs','West entrance closed.',question.id);
    await copied(b,west);
    assert(a.every(p=>p.receipts.length===2));

    await Promise.all(a.map(n=>n.transport.start()));
    await until(()=>joined(all),'all peers rejoining');
    await Promise.all([copied(b,east),copied(a,west)]);
    const expected = [question,east,west].sort((x,y)=>x.time-y.time || (x.id<y.id?-1:1));
    for (const p of all) {
      assert.deepEqual(p.engine.events(),expected);
      assert.equal(p.receipts.length,3,'repeat arrivals must not append duplicate events');
    }
  });

test('a new private call can reach a just-started peer during public retry backoff', async t => {
  // In a pair the smaller signing ID initiates the public link. Its first
  // call fails while the other listener is absent, starting a 1.5 s backoff.
  const [first,second] = await network(t,2);
  await first.transport.start();
  await pause(120);
  await second.transport.start();
  first.transport.request(second.id);
  const deadline = Date.now()+750;
  while (!first.sessions.has(second.id) && Date.now()<deadline) await pause(10);
  assert(first.sessions.has(second.id),'the private call should connect before mailbox fallback');
});
