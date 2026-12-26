import {test} from 'node:test';
import assert from 'node:assert/strict';
import {postRequestText, requestedPostId, lastPostRequest} from '../src/post-request.mjs';
import {newIdentity,signPost} from '../src/core.mjs';

test('private requests identify one exact post without its contents, subject, signature or thread',async()=>{
  const author=await newIdentity(),parent=await signPost(author,'group','Keep this private');
  const post=await signPost(author,'group','Do not quote this text',parent.id);
  const text=postRequestText(post,'Tools\nRoom\u202e','Riley \ud800');
  assert.equal(text.split('\n').length,5);
  assert(text.length<=2000&&text.isWellFormed());
  assert(text.includes('Tools Room · Riley'));
  assert(text.includes(new Date(post.time).toISOString()));
  for(const secret of [post.signature,author.secret,author.id,parent.id,post.content,parent.content,'\u202e'])
    assert(!text.includes(secret));
  assert.equal(requestedPostId(text),post.id);
  const badId=post.id.slice(0,-1)+'_';
  for(const invalid of [null,{},'Post ID '+post.id,text+'\n',text.replace(post.id,badId),
    text.replace(post.id,'short'),text.replace('Riley','Riley\u202e'),
    text.replace(post.id,post.id+' extra'),text.replace('Room','\nRoom'),
    text.replace(new Date(post.time).toISOString(),'yesterday'),text+'x'.repeat(2000)])
    assert.equal(requestedPostId(invalid),undefined);
});

test('repeated-request checks belong to the specific author, recipient and requested post',()=>{
  const id=Buffer.alloc(32,1).toString('base64url');
  const request={from:'me',to:'you',content:postRequestText({id,time:1},'Home','You')};
  const latest={...request,id:'latest'};
  const messages=[request,latest,{...request,to:'them'},{...request,from:'them'},
    {...request,content:request.content.replace(id,Buffer.alloc(32,2).toString('base64url'))}];
  assert.equal(lastPostRequest(messages,'me','you',id),latest);
  assert.equal(lastPostRequest(messages,'me','someone',id),undefined);
});
