// A human-readable request in ordinary private mail. A recognized reference
// is a shortcut to look in local history, never permission to reply or fetch.
import { relayDecode } from './core.mjs';

const askIntro='Do you still have this group post?';
const askHelp='If you want to help, use Message options → Keep a signed copy and pass me the file privately. Check the ID under Signed message.';

function requestLabel(name) {
  return Array.from(name.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu,' '))
    .slice(0,80).join('').trim()||'Unknown';
}
export function postRequestText(row,space,author) {
  relayDecode(row.id,32);
  return [askIntro,requestLabel(space)+' · '+requestLabel(author),
    new Date(row.time).toISOString(),askHelp,'Post ID '+row.id].join('\n');
}
export function requestedPostId(text) {
  if(typeof text!=='string'||text.length>2000||!text.startsWith(askIntro+'\n'))return;
  const lines=text.split('\n');
  if(lines.length!==5||lines[3]!==askHelp||!lines[4].startsWith('Post ID ')||
     !lines[1].includes(' · ')||/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(lines[1]))return;
  const id=lines[4].slice(8);
  try{
    relayDecode(id,32);
    if(new Date(lines[2]).toISOString()===lines[2])return id;
  }catch{}
}
// Both screens must have seen the last outgoing request before either
// repeats it. A pending one already has retries through the normal mailbox.
export function lastPostRequest(messages,me,to,id) {
  return messages.findLast(m=>m.from===me&&m.to===to&&requestedPostId(m.content)===id);
}
