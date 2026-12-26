// Use the same offline bundle in browser pairing and loopback group setup.
import {readFileSync} from 'node:fs';

export function handoffSource(){
  const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
  const notices=source('docs/qr-notices.md');
  const code=['/* '+notices.replaceAll('*/','* /')+' */',
    source('node_modules/qrcode-generator/dist/qrcode.js'),
    source('node_modules/jsqr/dist/jsQR.js'),
    source('src/handoff.js')].join('\n;\n').replace(/[ \t]+$/gm,'');
  if(/<\/script/i.test(code))throw Error('Unexpected closing tag in QR bundle.');
  return code;
}
