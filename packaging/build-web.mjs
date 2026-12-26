// Installable browser-only sandbox. A static host has no peer API.
// The live peer serves its own index.html and the same offline assets.
import '../build.mjs';
import { mkdirSync, copyFileSync } from 'node:fs';
const out = new URL('../dist/web/',import.meta.url);
mkdirSync(out,{recursive:true});
for (const name of ['index.html','app.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png','sw.js','Memory-Lab.html','Governance-Lab.html'])
  copyFileSync(new URL('../'+(name==='index.html'?'Common-Room.html':name),import.meta.url),new URL(name,out));
console.log('Browser simulation ready in dist/web/. Serve over HTTPS or loopback.');
