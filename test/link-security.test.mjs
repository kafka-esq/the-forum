// Check the public transport contract with a second implementation of the
// client preamble. Keys and listeners live only inside this loopback fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { createHash, generateKeyPairSync, X509Certificate } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createTransport, peerCertificate } from '../src/transport.mjs';

const host = '127.0.0.1';
const group = 'closed beta test';
const scope = createHash('sha256').update(JSON.stringify(['common-room.link.v1',group])).digest('base64url');
const line = body => JSON.stringify(body)+'\n';
function peer() {
  const {publicKey,privateKey} = generateKeyPairSync('ed25519');
  return {id:publicKey.export({format:'jwk'}).x, publicKey, privateKey};
}
async function until(check) {
  const end = Date.now()+4000;
  while (!check()) {
    assert(Date.now()<end, 'timed out waiting for the loopback fixture');
    await delay(10);
  }
}

async function fixture(t,receive) {
  const [a,b] = [peer(),peer()].sort((a,b)=>a.id < b.id ? -1 : 1);
  const reservation = net.createServer().listen(0,host);
  await once(reservation,'listening');
  const port = reservation.address().port;
  await new Promise(done=>reservation.close(done));
  const peers = [{id:a.id,port:1},{id:b.id,port}];
  const errors=[], messages=[], status=[];
  const server = createTransport({...b,group,peers,
    onStatus:(who,up)=>status.push([who,up]),
    onError:error=>errors.push(error),
    onMessage:async (who,data)=>{
      if (receive) await receive(data);
      messages.push([who,data]);
    }
  });
  await server.start();
  t.after(async ()=>{
    await server.stop();
    assert.deepEqual(errors,[]);
  });
  function connect(identity=a, protocol='common-room/1') {
    const options = identity && {
      cert:peerCertificate(identity.privateKey),
      key:identity.privateKey.export({type:'pkcs8',format:'pem'})
    };
    const socket = tls.connect({host,port,...options,ALPNProtocols:[protocol],
      minVersion:'TLSv1.3',rejectUnauthorized:false});
    socket.on('error',()=>{});
    let output = '';
    socket.on('data',bytes=>{ output += bytes.toString(); });
    t.after(()=>socket.destroy());
    return {socket,output:()=>output};
  }
  const hello = line(['hello',a.id,b.id,scope]);
  return {a,b,connect,messages,status,hello};
}

test('the TLS wrapper carries exactly the pinned identity without another key',()=>{
  const {publicKey,privateKey} = peer();
  const certificate = new X509Certificate(peerCertificate(privateKey));
  assert(certificate.publicKey.equals(publicKey));
  assert(certificate.checkPrivateKey(privateKey));
  assert(certificate.verify(publicKey));
  assert(!certificate.ca);
});

test('only a pinned peer with the agreed ALPN and the same scope opens a link',async t=>{
  const {a,b,connect,messages,status,hello} = await fixture(t);
  for (const [identity,protocol,preamble] of [
    [null,undefined,hello],
    [peer(),undefined,hello],
    [a,'other-protocol',hello],
    [a,undefined,line(['hello',a.id,b.id,'another group'])],
    [a,undefined,line(['hello',b.id,a.id,scope])],
    [a,undefined,'x'.repeat(1024)]
  ]) {
    const {socket,output} = connect(identity,protocol);
    socket.once('secureConnect',()=>socket.write(preamble));
    await until(()=>socket.closed);
    assert.equal(output(),'');
    assert.deepEqual(status,[]);
    assert.deepEqual(messages,[]);
  }

  const {socket,output} = connect();
  await once(socket,'secureConnect');
  assert.equal(socket.getProtocol(),'TLSv1.3');
  assert.equal(socket.alpnProtocol,'common-room/1');
  assert(socket.getPeerX509Certificate().publicKey.equals(b.publicKey));
  socket.write(hello.slice(0,10));
  socket.write(hello.slice(10));
  await until(()=>status.length===1 && output().includes('\n'));
  assert.deepEqual(status,[[a.id,true]]);
  assert.deepEqual(JSON.parse(output().split('\n')[0]),['hello',b.id,a.id,scope]);
  const frame = line(['data',1,{type:'EVENT',test:'signed room post'}]);
  socket.write(frame+frame);
  await until(()=>status.length===2);
  assert.deepEqual(status.at(-1),[a.id,false]);
  assert.deepEqual(messages,[[a.id,{type:'EVENT',test:'signed room post'}]]);
});

test('queued frames wait for their handler, and overlong records close only their own link',async t=>{
  let release, active=0, peak=0;
  const gate = new Promise(resolve=>{release=resolve;});
  const {a,connect,messages,status,hello} = await fixture(t,async data=>{
    peak=Math.max(peak,++active);
    if (data===1) await gate;
    active--;
  });
  const {socket} = connect();
  await once(socket,'secureConnect');
  socket.write(hello+line(['data',1,1])+line(['data',2,2]));
  await until(()=>active===1);
  assert.deepEqual(messages,[]);
  release();
  await until(()=>messages.length===2);
  assert.equal(peak,1);
  assert.deepEqual(messages,[[a.id,1],[a.id,2]]);
  socket.write(line(['data',3,'x'.repeat(1024*1024)]));
  await until(()=>status.length===2);
  assert.equal(messages.length,2);

  const next = connect().socket;
  await once(next,'secureConnect');
  next.write(hello+line(['data',1,3]));
  await until(()=>messages.length===3);
  assert.deepEqual(messages.at(-1),[a.id,3]);
});

test('dialling a roster endpoint checks the exact expected key before sending a preamble',async t=>{
  const [other,local,expected] = [peer(),peer(),peer()].sort((a,b)=>a.id < b.id ? -1 : 1);
  const reservation = net.createServer().listen(0,host);
  await once(reservation,'listening');
  const port = reservation.address().port;
  const status=[];
  let closed=false, received=0;
  const atOldAddress = tls.createServer({
    minVersion:'TLSv1.3',ALPNProtocols:['common-room/1'],requestCert:true,rejectUnauthorized:false,
    cert:peerCertificate(other.privateKey),key:other.privateKey.export({type:'pkcs8',format:'pem'})
  }, socket=>{
    socket.on('error',()=>{});
    socket.on('data',chunk=>{received+=chunk.length;});
    socket.once('close',()=>{closed=true;});
  }).listen(0,host);
  atOldAddress.on('connection',socket=>socket.once('close',()=>{closed=true;}));
  await once(atOldAddress,'listening');
  const peers = [{id:local.id,port},{id:expected.id,port:atOldAddress.address().port},{id:other.id,port:1}];
  await new Promise(done=>reservation.close(done));
  const dialer = createTransport({...local,group,peers,onStatus:(who,up)=>status.push([who,up])});
  t.after(async ()=>{
    await dialer.stop();
    await new Promise(done=>atOldAddress.close(done));
  });
  await dialer.start();
  await until(()=>closed);
  assert.equal(received,0);
  assert.deepEqual(status,[]);
});
