import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path, encoding) => readFileSync(new URL('../'+path, import.meta.url),encoding);

test('the illustrated tour and the front page keep their images in the portable release', () => {
  const tour = read('docs/visual-guide.md', 'utf8');
  const home = read('README.md', 'utf8');
  assert.ok(home.includes('(docs/visual-guide.md)'));
  for(const file of ['repair-night.jpg','desktop-board.png','phone-chat.png','phone-inbox.png','screens-and-peers.svg','mailbox.svg']) {
    const path = 'images/'+file;
    assert.ok(tour.includes(path), file);
    if(['repair-night.jpg','desktop-board.png'].includes(file)) assert.ok(home.includes('(docs/'+path+')'));
    const bytes = read('docs/'+path);
    if(file.endsWith('.svg')) {
      const svg = bytes.toString('utf8');
      assert.match(svg, /<title id="title">[^<]+<\/title>/);
      assert.match(svg, /<desc id="desc">[^<]+<\/desc>/);
      assert.doesNotMatch(svg, /<script|<foreignObject|\bhref\s*=|#(?:key|link)=/i);
    } else if(file.endsWith('.png')) {
      assert.equal(bytes.toString('hex',0,8), '89504e470d0a1a0a');
      assert.equal(bytes.readUInt32BE(16), file.startsWith('phone') ? 384 : 1200);
      assert.equal(bytes.readUInt32BE(20), 800);
    } else {
      assert.equal(bytes.readUInt16BE(0), 0xffd8);
      assert.equal(bytes.readUInt16BE(bytes.length-2), 0xffd9);
    }
  }
});
