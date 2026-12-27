import { conversationThreads } from './src/core.mjs';
import { handoffSource } from './src/handoff.mjs';
// Produces two standalone pages. Only the sandbox contains multiple local identities.
import { createHash } from 'node:crypto';
import { readFileSync as read, writeFileSync as write } from 'node:fs';
const file = path => read(new URL(path, import.meta.url),'utf8');
const governance = file('src/governance.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,'');
const memory = file('src/memory.mjs').replace(/^export\s+/gm,'');
const lab = file('Memory-Lab.html');
const engine = /\/\/ BEGIN MEMORY ENGINE[\s\S]*?\/\/ END MEMORY ENGINE/;
if (!engine.test(lab)) throw Error('Network lab is missing its shared engine.');
write(new URL('Memory-Lab.html',import.meta.url),
  lab.replace(engine, () => '// BEGIN MEMORY ENGINE\n'+memory+'// END MEMORY ENGINE'));
const version = JSON.parse(file('package.json')).version;
if(!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid source version.');
const edition = version.split('.').slice(0,2).join('.');
const sourceURL = 'https://github.com/kafka-esq/the-forum/tree/trial/peer-help';
const notices = [file('LICENSE'), file('packaging/protocol-kit.json'),
  file('LICENSES/Apache-2.0.txt'), file('LICENSES/AGPL-3.0-only.txt')].join('\n');
if (/\*\/|<\/script/i.test(notices)) throw Error('Unsafe notice delimiter.');
const licence = '/* Source code and licences for The Forum '+version+'\n'+sourceURL+'\n\n'+notices+'*/';
if(!/^\d+\.\d+$/.test(edition)) throw Error('Invalid app version.');
const arcade = file('src/mark.svg').match(/<path [^>]* d="([Mm0-9a-zA-Z. ,-]+)"/)[1];
const shell = file('src/shell.html').replace('/*arcade*/',arcade).replace('/*edition*/',edition).replace('/*styles*/', () => file('src/styles.css'));
for(const demo of [false,true]) {
  const js = [licence,
    'const DEMO = '+demo+';',
    ...(demo ? [file('src/core.mjs').replace(/^export\s+/gm,''), memory, governance, file('src/simulator.js')] : [conversationThreads.toString()]),
    file('src/ui.js')
  ].join('\n');
  if(/<\/script/i.test(js)) throw Error('Unexpected script delimiter');
  write(new URL(demo ? 'Common-Room.html':'advanced.html',import.meta.url),shell.replace('/*logic*/',()=>js));
}

// The browser peer is also distributed as a single download. The local
// desktop client never needs access to the browser peer's key store.
// Trial branch only. Keep the same code under test in Node and in a
// downloaded browser peer. Resolve trial imports against this bundle.
function trialModule(name,symbol){
  const body=file('research/'+name+'.mjs')
    .replace(/^import .*from '(?:\.\/(?:volunteer(?:-frames)?|pair-window|helper-links)|\.\.\/src\/(?:core|site-link))\.mjs';$/gm,'')
    .replace(/^export\s+/gm,'');
  if(/^(import|export)\b/m.test(body))throw Error('Unknown helper dependency.');
  return 'const '+symbol+'=(()=>{\n'+body+'\nreturn '+symbol+';\n})();';
}
const trial=[trialModule('volunteer','openVolunteer'),trialModule('volunteer-frames','volunteerFrames'),
  trialModule('helper-links','{helperLinks,offerLookup}'),trialModule('pair-window','pairWindow'),
  trialModule('guest-link','{guestCaller,guestCode,readGuestTicket}'),
  trialModule('paired-helpers','{pairedCaller,pairedHelper}'),trialModule('path-choice','pathChoice')].join('\n');
const client=file('src/client.html').replace('/*css*/',()=>file('src/client.css'))
 .replace('<!--valley-->',()=>file('src/valley.svg'));
for(const desktop of [true,false]){
  const nacl=desktop?'/* '+file('docs/qr-notices.md').replaceAll('*/','* /')+' */\n'+file('node_modules/qrcode-generator/dist/qrcode.js'):handoffSource()+'\n;\n/* TweetNaCl.js 1.0.3 · '+file('node_modules/tweetnacl/LICENSE')+'*/\n'+file('node_modules/tweetnacl/nacl-fast.js');
  const logic=['const DESKTOP = '+desktop+';', 'const SOURCE_VERSION = '+JSON.stringify(version)+';',licence,
    file('src/core.mjs').replace(/^export\s+/gm,''),
    file('src/post-request.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,''),
    file('src/record.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,''),
    ...(desktop?[]:[trial,file('src/follow.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,''),file('src/meet.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,''),file('src/site-link.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,''),file('src/direct.js'),file('src/group-wire.js'),file('src/group-room.js'),file('src/travel.js'),file('src/web-drafts.js'),file('src/pocket.js'),file('src/courier.mjs').replace(/^export\s+/gm,'')]),
    ...['screen','conversation','record-view','find-post','ask-member','desktop','pair',...(desktop?['link-view']:['together','peer-help','help-together','guest','group-view','travel-view','follow-view']),'client'].map(name=>file('src/'+name+'.js').replace('/*arcade*/',arcade))].join('\n');
  if(/<\/script/i.test(logic+nacl))throw Error('Unexpected script delimiter');
  const page=client.replace('/*nacl*/',()=>nacl).replace('/*logic*/',()=>logic);
  write(new URL(desktop?'index.html':'Common-Room-Client.html',import.meta.url),page);
}

// The two clients use different shells. Keep their cache membership and the
// list of static files copied into the web distribution in one place.
const shared = ['index.html','Memory-Lab.html','Governance-Lab.html','app.webmanifest',
  'icon-192.png','icon-512.png','apple-touch-icon.png'];
export const browserFiles = [...shared,'Common-Room.html'];
const desktopFiles = [...shared,'advanced.html','Common-Room-Client.html'];
const marker = /^const release = '[^']+';\nconst files = \[.*\];$/m;
const worker = file('sw.js');
if (!marker.test(worker)) throw Error('Missing offline shell release marker.');
const template = worker.replace(marker,'/* generated shell */');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function writeShell(root, variant, files) {
  const manifest = files.map(name=>[name,digest(read(new URL(name,root)))]);
  const release = variant+'-'+digest(JSON.stringify([template,manifest]));
  const paths = ['./',...files.map(name=>'./'+name)];
  const stamp = "const release = '"+release+"';\nconst files = "+JSON.stringify(paths)+";";
  const output = worker.replace(marker,()=>stamp);
  if(output!==worker || variant!=='desktop')write(new URL('sw.js',root),output);
}
writeShell(new URL('./',import.meta.url),'desktop',desktopFiles);
