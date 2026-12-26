// A private, optional second entrance to this peer's existing client.
// No proxy headers, wildcard binds, automatic certificates or public hosts.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { X509Certificate } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { createLinks } from './linked.mjs';

export function privateAddress(address) {
  if (typeof address !== 'string') return false;
  const [ip,port,...other] = address.split(':');
  if (!isIPv4(ip) || other.length || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port)>65535) return false;
  const [a,b]=ip.split('.').map(Number);
  return a===127 || a===10 || (a===172 && b>=16 && b<=31) ||
    (a===192 && b===168) || (a===100 && b>=64 && b<=127);
}

export function linkedServer(config, serve) {
  if (!config) return null;
  const {address,certFile,keyFile,deviceLimit} = config;
  if (address===undefined && certFile===undefined && keyFile===undefined) return null;
  if (!privateAddress(address) || !certFile || !keyFile)
    throw Error('Linking requires a private IPv4:port, TLS certificate and key. See docs/linked-devices.md.');
  const total = deviceLimit===undefined ? Infinity : Number(deviceLimit);
  if (deviceLimit!==undefined && (!Number.isSafeInteger(total) || total<1 || String(total)!==deviceLimit))
    throw Error('FORUM_DEVICE_LIMIT must be a positive whole number including this peer.');
  const [ip,port] = address.split(':');
  const {origin,host} = new URL('https://'+address);
  const cert=readFileSync(certFile);
  const leaf=new X509Certificate(cert);
  if (!leaf.checkIP(ip) || Date.now() < Date.parse(leaf.validFrom) || Date.now() >= Date.parse(leaf.validTo))
    throw Error('Use a current certificate for the private IP of this peer.');
  const sessions=createLinks({origin,limit:total-1});
  const server=createServer({
    key:readFileSync(keyFile),cert,minVersion:'TLSv1.3',headersTimeout:10000,
    requestTimeout:15000,handshakeTimeout:10000,keepAliveTimeout:5000
  },(req,res)=>serve(req,res,{host,origin,sessions}));
  return {
    sessions,
    limit:Number.isFinite(total)?total:null,
    start:()=>new Promise((ok,fail)=>{
      server.once('error',fail);
      server.listen(Number(port),ip,()=>{server.off('error',fail);ok();});
    }),
    close:()=>new Promise(resolve=>{
      if (!server.listening) return resolve();
      server.close(resolve);
      server.closeAllConnections();
    })
  };
}
