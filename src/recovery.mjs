// Only a stopped peer's authenticated, loopback setup process may call these
// methods. The launcher holds the device lock across preview, install and open.
import { randomBytes, createHash } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backupBytes, restoreBytes, MAX_BACKUP_BYTES } from './backup.mjs';

const maxHeader=8192;
const validFor=5*60*1000;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const endpoints=new Set(['/setup/backup','/setup/check','/setup/preview','/setup/restore']);
export function recoveryRequest(url){
  if(!endpoints.has(url))return;
  return url==='/setup/backup'
    ? {limit:maxHeader,type:'application/json'}
    : {limit:maxHeader+1+MAX_BACKUP_BYTES,type:'application/octet-stream'};
}

function parseHeader(bytes,keys){
  let value;
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{}
  if(!value||typeof value!=='object'||Array.isArray(value)||
    Object.keys(value).length!==keys.length||!keys.every(k=>Object.hasOwn(value,k))||
    typeof value.passphrase!=='string')throw Error('Check the form and try again.');
  return value;
}
export function createRecovery(home,setup,now=Date.now){
  const dir=join(home,'device'), marker=join(dir,'.review-restore');
  let review;
  const request=join(home,'.backup-next');
  // The live app may request another setup, never the keys or archive.
  function prepare(){
    if(!existsSync(request))writeFileSync(request,'',{flag:'wx',mode:0o600});
  }
  const pending=()=>existsSync(marker)||existsSync(request);
  const clear=()=>{review=undefined;};
  function opened(){
    clear();
    for(const path of [request,marker])if(existsSync(path))rmSync(path,{force:true});
  }
  function options({self,contacts}){
    return {canRestore:!self&&!existsSync(dir),canBackup:!!self&&contacts.length>0,
      maxBackupBytes:MAX_BACKUP_BYTES,reviewRestore:existsSync(marker),backupRequested:existsSync(request)};
  }
  async function run(url,input){
    const route=recoveryRequest(url);
    if(!route||!Buffer.isBuffer(input)||input.length>route.limit)
      throw Error('Check the backup size and try again.');
    const current=setup.current();
    const {canRestore,canBackup}=options(current);
    const checking=url==='/setup/check', exporting=url==='/setup/backup';
    if((checking||exporting)?!canBackup:!canRestore)
      throw Error(checking||exporting?'Join a group before managing backups.':'Restore needs an unused profile. Existing data stays in place.');
    if(exporting){
      const {passphrase,confirm}=parseHeader(input,['passphrase','confirm']);
      if(confirm!==true)throw Error('Confirm that you want to save an encrypted backup.');
      try{return (await backupBytes({home,passphrase})).bytes;}
      catch{throw Error('Could not create a backup. Check your passphrase, profile and storage.');}
    }
    // Consume the last review on any new preview or installation attempt.
    // Keep no file, local name, plaintext, or passphrase between requests.
    const installing=url==='/setup/restore';
    const expected=review;
    clear();
    const split=input.indexOf(10);
    if(split<=0||split>maxHeader||input.length-split-1>MAX_BACKUP_BYTES)
      throw Error('Choose a valid Forum backup file.');
    const {passphrase,ticket,confirm}=parseHeader(input.subarray(0,split),
      installing?['passphrase','ticket','confirm']:['passphrase']);
    const bytes=input.subarray(split+1);
    if(installing&&(!expected||!ticket||ticket!==expected.ticket||confirm!==true||
       now()>=expected.expires||digest(bytes)!==expected.digest))
      throw Error('Review this backup again before restoring it.');
    let result;
    try{
      result=await restoreBytes({home,bytes,passphrase,preview:!installing,reviewOnLaunch:installing});
    }catch{
      throw Error('Could not verify the saved profile. Check your passphrase and backup file. Make sure you have enough free space.');
    }
    const {profile}=result;
    if(checking)return {profile,sameProfile:profile.id===current.self.id};
    if(installing)return {installed:true};
    review={ticket:randomBytes(32).toString('base64url'),digest:digest(bytes),expires:now()+validFor};
    return {profile,ticket:review.ticket,expires:review.expires};
  }
  return {options,run,clear,pending,opened,prepare};
}
