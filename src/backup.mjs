// Stop the independent peer and hold its writer lock for the whole operation.
// No archive-supplied name, path, cost parameter or algorithm is ever used.
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { createSetup } from './invitations.mjs';
import { archive } from './private.mjs';
import { createSpaces } from './spaces.mjs';
import { createGovernance } from './governance.mjs';
import { createPeer } from './core.mjs';

const MiB=1024*1024, capacity=64*MiB, absent=0xffffffff;
const slots=['identity.json','private-keys.json','card.json','contacts.json',
  'spaces.json','events.jsonl','governance.jsonl','mail.enc','memory.enc'];
const directorySize=slots.length*4;
const limit=i=>i<3?4096:i===3?4*MiB:capacity;
const magic=Buffer.from('Common Room backup v1\n');
const headerSize=magic.length+16+12, tagSize=16;
const derive=promisify(scrypt);
const invalid=()=>Error('Invalid or unsupported Common Room backup.');
const stat=path=>lstatSync(path,{throwIfNoEntry:false});

function paths(home,file) {
  if(!home||!file)throw Error('Choose a backup path and device home.');
  const root=resolve(home), dir=join(root,'device'), path=resolve(file);
  for(const item of [dir,path]){
    for(let p=item;p!==dirname(p);p=dirname(p)){
      if(stat(p)?.isSymbolicLink())throw Error('Choose paths without symbolic links.');
    }
  }
  const rel=relative(dir,path);
  if(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))
    throw Error('Keep the backup outside the device directory.');
  return {root,dir,path};
}

function readBounded(path,max,optional=false) {
  const entry=stat(path);
  if(!entry && optional)return null;
  if(!entry)throw Error('Missing backup file or incomplete device profile.');
  if(!entry.isFile()||entry.nlink!==1)throw Error('Expected a regular file without links.');
  if(entry.size>max)throw Error('File exceeds the size limit for a device backup.');
  const fd=openSync(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try{
    const actual=fstatSync(fd);
    if(!actual.isFile()||actual.ino!==entry.ino||actual.dev!==entry.dev||actual.size!==entry.size)
      throw Error('The file changed while opening it.');
    const data=Buffer.alloc(entry.size);
    for(let at=0;at<data.length;){
      const n=readSync(fd,data,at,data.length-at,null);
      if(!n)throw Error('Incomplete read. Stop the peer and retry.');
      at+=n;
    }
    return data;
  }finally{closeSync(fd);}
}

function snapshot(dir) {
  const table=Buffer.alloc(directorySize), body=[];
  let total=0;
  try{
    for(const [i,name] of slots.entries()){
      const data=readBounded(join(dir,name),Math.min(capacity-total,limit(i)),i>=4);
      table.writeUInt32BE(data?.length??absent,4*i);
      if(data){body.push(data);total+=data.length;}
    }
    return Buffer.concat([table,...body]);
  }finally{for(const part of body)part.fill(0);}
}

function unpack(plain) {
  if(plain.length<directorySize||plain.length>directorySize+capacity)throw invalid();
  let at=directorySize;
  const files=new Map();
  for(const [i,name] of slots.entries()){
    const n=plain.readUInt32BE(4*i);
    if(n===absent&&i>=4)continue;
    if(n>limit(i)||at+n>plain.length)throw invalid();
    files.set(name,plain.subarray(at,at+n));
    at+=n;
  }
  if(at!==plain.length)throw invalid();
  return files;
}

function rows(file) {
  const records=[];
  if(!file)return records;
  for(let start=0;start<file.length;){
    const next=file.indexOf(10,start);
    const end=next===-1?file.length:next;
    if(end-start>1024*1024||records.length>=250000)throw invalid();
    const line=file.toString('utf8',start,end);
    if(line.trim())records.push(JSON.parse(line));
    start=end+1;
  }
  return records;
}

// Reuse startup validators without opening a port or advancing mailbox expiry.
// Never surface a JSON parse error that might quote keys or private content.
async function validate(root,files) {
  try{
    const {device:{dir,identity,keys},roster}=await createSetup(root).start();
    const {rooms}=createSpaces({dir,identity,roster});
    const members=rooms[0].members;
    const gov=await createGovernance({identity,members,initial:rows(files.get('governance.jsonl'))});
    for(const r of gov.records())if(r.action==='create')rooms.push({id:r.id,members});
    await createPeer({identity,rooms,initial:rows(files.get('events.jsonl')).map(r=>r.event)});
    for(const purpose of ['memory','mail'])archive(dir,keys,roster,purpose).read();
  }catch{throw Error('Cannot verify the joined profile, its keys or its saved history.');}
}

function checkPassphrase(value) {
  if(typeof value!=='string'||!value.isWellFormed()||Buffer.byteLength(value)>1024||
      /[\p{Cc}]/u.test(value)||[...value.trim()].length<12)
    throw Error('Use at least 12 characters and at most 1,024 UTF-8 bytes on one line.');
}

async function keyFor(passphrase,header) {
  return derive(passphrase,header.subarray(magic.length,magic.length+16),32,
    {N:131072,r:8,p:1,maxmem:160*MiB});
}

function writeNew(path,chunks) {
  const fd=openSync(path,'wx',0o600);
  try{
    try{
      for(const chunk of chunks)writeFileSync(fd,chunk);
      fsyncSync(fd);
    }finally{closeSync(fd);}
  }catch(error){rmSync(path,{force:true});throw error;}
}

export async function backupDevice({home,file,passphrase}) {
  checkPassphrase(passphrase);
  const {root,dir,path}=paths(home,file);
  if(stat(path))throw Error('Choose a new backup file. This path already exists.');
  const plain=snapshot(dir);
  let key;
  try{
    const files=unpack(plain);
    await validate(root,files);
    const header=Buffer.concat([magic,randomBytes(16),randomBytes(12)]);
    key=await keyFor(passphrase,header);
    const cipher=createCipheriv('aes-256-gcm',key,header.subarray(-12),{authTagLength:tagSize});
    cipher.setAAD(header);
    writeNew(path,[header,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
    return {files:files.size,bytes:plain.length-directorySize};
  }finally{key?.fill(0);plain.fill(0);}
}

export async function restoreDevice({home,file,passphrase}) {
  checkPassphrase(passphrase);
  const {root,dir,path}=paths(home,file);
  function fresh() {
    if(stat(dir))throw Error('Restore needs a fresh home without a device directory.');
  }
  fresh();
  const bytes=readBounded(path,headerSize+directorySize+capacity+tagSize);
  if(bytes.length<headerSize+directorySize+tagSize||!bytes.subarray(0,magic.length).equals(magic))throw invalid();
  const header=bytes.subarray(0,headerSize);
  const key=await keyFor(passphrase,header);
  let plain,temp;
  try{
    const cipher=createDecipheriv('aes-256-gcm',key,header.subarray(-12),{authTagLength:tagSize});
    cipher.setAAD(header);
    cipher.setAuthTag(bytes.subarray(-tagSize));
    plain=cipher.update(bytes.subarray(headerSize,-tagSize));
    try{cipher.final();}catch{throw Error('Wrong passphrase or damaged backup.');}
    const files=unpack(plain);
    mkdirSync(root,{recursive:true,mode:0o700});
    temp=mkdtempSync(join(root,'.restore-'));
    const stage=join(temp,'device');
    mkdirSync(stage,{mode:0o700});
    for(const [name,data] of files)writeNew(join(stage,name),[data]);
    await validate(temp,files);
    fresh();
    renameSync(stage,dir);
    return {files:files.size,bytes:plain.length-directorySize};
  }finally{
    key.fill(0);plain?.fill(0);
    if(temp)rmSync(temp,{recursive:true,force:true});
  }
}

// In a terminal, raw mode prevents echo. Redirected input supplies one line.
// Never parse a passphrase from the CLI arguments or the environment.
async function password(confirm) {
  const {stdin,stderr}=process;
  const terminal=Boolean(stdin.isTTY),wasRaw=stdin.isRaw;
  const data=Buffer.alloc(1024);
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  let n=0,first;
  const cancelled=()=>Error('Passphrase entry cancelled.');
  function finish(){
    let line;
    try{line=text.decode(data.subarray(0,n));}
    catch{throw Error('Use a UTF-8 passphrase.');}
    checkPassphrase(line);
    if(first!==undefined&&line!==first)throw Error('Passphrases did not match.');
    if(!terminal||!confirm||first!==undefined)return line;
    first=line;data.fill(0);n=0;
    stderr.write('\nRepeat passphrase (hidden)  ');
  }
  try{
    if(terminal){stdin.setRawMode(true);stderr.write('Passphrase (hidden, at least 12 characters)  ');}
    for await(const chunk of stdin.iterator({destroyOnReturn:false})){
      for(const byte of chunk){
        if(byte===3||byte===4)throw cancelled();
        if(byte===10||byte===13){
          const line=finish();
          if(line!==undefined)return line;
        }else if(terminal&&(byte===8||byte===127)){
          if(n)do{n--;}while(n&&(data[n]&192)===128);
        }else{
          if(n===data.length)throw Error('Passphrase exceeds 1,024 UTF-8 bytes.');
          data[n++]=byte;
        }
      }
    }
    if(!terminal&&n)return finish();
    throw cancelled();
  }finally{
    data.fill(0);
    stdin.pause();
    if(terminal){stdin.setRawMode(wasRaw);stderr.write('\n');}
  }
}

export async function runBackup({action,home,file}) {
  if(!['backup','restore'].includes(action)||!file)throw Error('Specify backup FILE or restore FILE.');
  const passphrase=await password(action==='backup');
  const result=await (action==='backup'?backupDevice:restoreDevice)({home,file,passphrase});
  console.log(action==='backup'?'Encrypted device backup saved. Keep its passphrase separately.':
    'Device restored. Keep the old peer offline. Check your address before starting.');
  return result;
}
