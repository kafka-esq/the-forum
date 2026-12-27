import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path, encoding) => readFileSync(new URL('../'+path, import.meta.url),encoding);

test('the illustrated tour and the front page keep their images in the portable release', () => {
  const tour = read('docs/visual-guide.md', 'utf8');
  const home = read('README.md', 'utf8');
  assert.ok(home.includes('(docs/visual-guide.md)'));
  for(const file of ['desktop-board.png','phone-chat.png','phone-inbox.png','screens-and-peers.svg','mailbox.svg']) {
    const path = 'images/'+file;
    assert.ok(tour.includes(path), file);
    if(file==='desktop-board.png') assert.ok(home.includes('(docs/'+path+')'));
    const bytes = read('docs/'+path);
    if(file.endsWith('.svg')) {
      const svg = bytes.toString('utf8');
      assert.match(svg, /<title id="title">[^<]+<\/title>/);
      assert.match(svg, /<desc id="desc">[^<]+<\/desc>/);
      assert.doesNotMatch(svg, /<script|<foreignObject|\bhref\s*=|#(?:key|link)=/i);
    } else {
      assert.equal(bytes.toString('hex',0,8), '89504e470d0a1a0a');
      assert.equal(bytes.readUInt32BE(16), file.startsWith('phone') ? 384 : 1200);
      assert.equal(bytes.readUInt32BE(20), 800);
    }
  }
});

test('both clients use the same arcade as the install icons', () => {
  const path=read('src/mark.svg','utf8').match(/<path [^>]* d="([^"]+)"/)[1];
  for(const page of ['index.html','Common-Room-Client.html','Common-Room.html','advanced.html','src/setup.html']){
    const source=read(page,'utf8');
    assert.ok(source.includes('d="'+path+'"'),page);
    assert.ok(!source.includes('/*arcade*/'));
  }
  for(const [size,name] of [[180,'apple-touch-icon'],[192,'icon-192'],[512,'icon-512']]){
    const png=read(name+'.png');
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
  }
});
