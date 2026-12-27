// Optional local drafts never enter a peer frame, profile backup or export.
// A consent token invalidates pending changes across opt-out, even if a tab
// missed the notification. Compare sealed revisions to protect newer edits.
function createWebDrafts({run,transact,broadcast,encode,decode,me,archive,rooms,groups}){
  const consent='forum.drafts.v1',key=id=>['forum.draft',id];
  const range=IDBKeyRange.bound(['forum.draft'],['forum.draft',[]]);
  let token=null;
  const saved=new Map();
  const stale=()=>Error('Drafts changed in another tab. Copy your text before reopening.');
  const revision=row=>row&&relayEncode(row.nonce);
  function load(enabled,entries){
    token=typeof enabled==='string'?enabled:null;
    if(!token)return;
    for(const row of entries){
      let bytes;
      try{
        bytes=nacl.secretbox.open(row.cipher,row.nonce,archive());
        const [tag,owner,id,text,parent]=decode(bytes);
        if(tag!==consent||owner!==me().id||id!==row.room||typeof text!=='string'||text.length>2000||
           !(rooms.has(id)||groups().activeRevision(id)))continue;
        if(parent!==null)relayDecode(parent,32);
        saved.set(id,{text,parent,revision:revision(row)});
      }catch{}finally{bytes?.fill(0);} // A damaged draft must not lock out an account.
    }
  }
  async function preference(enabled){
    me();
    const next=enabled?relayEncode(nacl.randomBytes(16)):null;
    if(enabled===!!token)return;
    await transact(['device'],true,(get,finish,guard)=>{
      const db=get('device');
      db.get(consent).onsuccess=e=>guard(()=>{
        if((e.target.result??null)!==token)throw stale();
        if(next)db.put(next,consent);
        else{db.delete(consent);db.delete(range);}
      });
    });
    token=next;saved.clear();broadcast();
  }
  async function write(id,text,parent,expectedToken){
    if(!token||token!==expectedToken)throw stale();
    const group=groups(),rev=group.activeRevision(id);
    if(!rooms.has(id)&&!rev)throw stale();
    if(typeof text!=='string'||text.length>2000)throw Error('Draft is too long.');
    if(parent!==null)relayDecode(parent,32);
    const prior=saved.get(id);
    const nonce=nacl.randomBytes(24),bytes=encode([consent,me().id,id,text,parent]);
    let cipher;
    try{cipher=nacl.secretbox(bytes,nonce,archive());}finally{bytes.fill(0);}
    await transact(['device'],true,(get,finish,guard)=>{
      const db=get('device');
      db.get(consent).onsuccess=e=>guard(()=>{if(e.target.result!==token)throw stale();});
      if(rev)db.get(group.stateKey(id)).onsuccess=e=>guard(()=>{
        if(revision(e.target.result)!==rev)throw stale();
      });
      db.get(key(id)).onsuccess=e=>guard(()=>{
        if(revision(e.target.result)!==prior?.revision)throw stale();
        if(text)db.put({room:id,cipher,nonce},key(id));else db.delete(key(id));
      });
    });
    if(text)saved.set(id,{text,parent,revision:relayEncode(nonce)});else saved.delete(id);
    broadcast('drafts');
  }
  // Run inside the local post transaction. Neither a failed append nor a
  // delivery from another author can consume a draft.
  function sent(db,event){
    const id=event.room,prior=saved.get(id);
    if(!prior||prior.text.trim()!==event.content||prior.parent!==event.parent)return;
    db.get(key(id)).onsuccess=e=>{
      if(revision(e.target.result)!==prior.revision)return;
      db.delete(key(id));
      db.transaction.addEventListener('complete',()=>{
        if(saved.get(id)===prior)saved.delete(id);
        broadcast('drafts');
      });
    };
  }
  return {
    consent,range,load,sent,
    leave(db,id){db.delete(key(id));db.transaction.addEventListener('complete',()=>saved.delete(id));},
    async compare(){
      if(!token||!saved.size)return false;
      let changed=false;
      await transact(['device'],false,get=>{
        for(const [id,draft] of saved){
          get('device').get(key(id)).onsuccess=e=>{
            if(!draft.stale&&revision(e.target.result)!==draft.revision){draft.stale=true;changed=true;}
          };
        }
      });
      return changed;
    },
    prune(){
      for(const id of saved.keys())if(!rooms.has(id)&&!groups().activeRevision(id))saved.delete(id);
    },
    revoked(value){
      if(!token||value===token)return false;
      token=null;saved.clear();return true;
    },
    api:{
      keepDrafts:()=>!!token,
      staleDraft:id=>!!saved.get(id)?.stale,
      localDraft:id=>{const d=saved.get(id);return d?{text:d.text,parent:d.parent}:null;},
      rememberDrafts:enabled=>run(()=>preference(enabled===true)),
      updateDraft:(id,text,parent=null)=>{
        const expected=token;
        return run(()=>write(id,text,parent,expected));
      }
    }
  };
}
