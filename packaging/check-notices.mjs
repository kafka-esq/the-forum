// Run on a freshly extracted beta after verifying the file checksums.
// Compare against the checkout used for the build, including its dependencies.
import { deepStrictEqual, ok, strictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [, , kind, path, ...extra] = process.argv;
ok(path && !extra.length && ['portable', 'website', 'protocol', 'linux'].includes(kind),
  'Use node packaging/check-notices.mjs portable|website|protocol|linux EXTRACTED_DIRECTORY');
const source = name => readFileSync(join(root, name), 'utf8');
const target = name => readFileSync(join(path, name), 'utf8');
const checked = new Map();
for (const row of target('SHA256SUMS').trimEnd().split('\n')) {
  const name = row.slice(66);
  ok(/^[0-9a-f]{64}  .+$/.test(row) && !checked.has(name), 'Invalid or duplicate checksum');
  checked.set(name, row.slice(0, 64));
}
function verify(name) {
  const file = join(path, name);
  ok(lstatSync(file).isFile(), 'Expected regular file ' + name);
  const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
  strictEqual(checked.get(name), actual, 'Missing or incorrect checksum for ' + name);
  return actual;
}
function copy(name, original) {
  verify(name);
  const value = target(name);
  ok(value.trim().length > 0 && value === original, 'Missing or different notice in ' + name);
}
copy('RIGHTS.txt', source('packaging/RIGHTS.txt'));
copy('PROTOCOL-FILES.json', source('packaging/protocol-kit.json'));
copy('LICENSE', source('LICENSE'));
const licences = {
  'LICENSES/Apache-2.0.txt': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'LICENSES/AGPL-3.0-only.txt': '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0'
};
for (const [name, digest] of Object.entries(licences)) {
  copy(name, source(name));
  strictEqual(checked.get(name), digest, 'Review changed licence text in ' + name);
}
verify('START-HERE.txt');
for (const term of ['RIGHTS.txt', 'LICENSE', 'Apache-2.0', 'AGPL-3.0-only']) {
  ok(target('START-HERE.txt').includes(term), 'Missing notice pointer to ' + term);
}
const protocol = JSON.parse(target('PROTOCOL-FILES.json'));
deepStrictEqual(protocol, [...new Set(protocol)].sort());
if (kind === 'protocol') {
  const expected = [...protocol, ...Object.keys(licences), 'LICENSE', 'PROTOCOL-FILES.json', 'RIGHTS.txt', 'START-HERE.txt'];
  deepStrictEqual([...checked.keys()].sort(), expected.sort());
  const files = readdirSync(path, {recursive:true, withFileTypes:true})
    .filter(entry => !entry.isDirectory()).map(entry => {
      ok(entry.isFile(), 'Only regular files allowed in the protocol kit');
      const absolute = resolve(entry.parentPath, entry.name);
      return absolute.slice(resolve(path).length + 1).replaceAll('\\', '/');
    });
  deepStrictEqual(files.sort(), [...expected, 'SHA256SUMS'].sort());
  for (const name of protocol) {
    verify(name);
    if (!name.endsWith('.md')) ok(target(name) === source(name), 'Source differs in ' + name);
  }
} else {
  const version = JSON.parse(source('package.json')).version;
  const embedded = 'source/The-Forum-' + version + '-portable.zip';
  if (kind !== 'portable') verify(embedded);
  execFileSync(process.platform === 'win32' ? 'python' : 'python3',
    ['-B', join(root, 'packaging/build-portable.py'), '--check-source',
      kind === 'portable' ? resolve(path) : resolve(path, embedded)], {stdio:'inherit'});
  const packages = JSON.parse(source('package-lock.json')).packages;
  const terms = {jsqr:'Apache-2.0', 'qrcode-generator':'MIT', tweetnacl:'Unlicense'};
  for (const [name, license] of Object.entries(terms)) {
    const installed = JSON.parse(source('node_modules/' + name + '/package.json'));
    const locked = packages['node_modules/' + name];
    strictEqual(installed.version, locked.version);
    strictEqual(locked.license, license);
    ok(target('RIGHTS.txt').includes(locked.version), 'Missing dependency version for ' + name);
  }
  const qr = source('docs/qr-notices.md');
  const nacl = source('node_modules/tweetnacl/LICENSE');
  copy('docs/qr-notices.md', qr);
  if (kind === 'portable') {
    for (const file of ['node_modules/jsqr/LICENSE', 'node_modules/tweetnacl/LICENSE']) {
      copy(file, source(file));
    }
  } else copy('TWEETNACL-LICENSE.txt', nacl);
  const client = target(kind === 'website' ? 'web/index.html' : 'Common-Room-Client.html');
  ok(client.includes(qr.trim()) && client.includes(nacl.trim()), 'Missing browser notice');
  ok(client.includes('https://github.com/kafka-esq/the-forum/tree/source/' + version),
    'Missing browser source link');
  for (const file of ['LICENSE', 'PROTOCOL-FILES.json', ...Object.keys(licences)]) {
    ok(client.includes(target(file).trim()), 'Missing browser notice for ' + file);
  }
  if (kind === 'linux') {
    for (const guide of ['rights', 'review', 'precedents']) {
      const content = target('docs/' + guide + '.md');
      for (const [, file] of content.matchAll(/\]\(\.\.\/([^#)]+)/g)) {
        ok(checked.has(file), 'Missing offline target in ' + guide + ': ' + file);
      }
    }
    copy('NODE-LICENSE.txt', readFileSync(resolve(process.execPath, '../../LICENSE'), 'utf8'));
  }
}
console.log('PASS', kind, 'licences, notices, matching source and protocol inventory', protocol.length);
