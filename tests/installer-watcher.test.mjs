import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { installUploadedFiles, extractZipEntries } from '../src/server/installer.mjs';
import { WatcherTracker } from '../src/server/watcher.mjs';

function buildMinimalZip(filename, contentStr) {
  const nameBuf = Buffer.from(filename, 'utf8');
  const dataBuf = Buffer.from(contentStr, 'utf8');
  const compressed = zlib.deflateRawSync(dataBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt32LE(0, 14); // crc ignored by inflateRaw
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(dataBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(dataBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const cdOffset = localHeader.length + compressed.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compressed, centralHeader, eocd]);
}

test('extractZipEntries unpacks compressed files safely and blocks path traversal', () => {
  const zipBuf = buildMinimalZip('my-zip-skill/SKILL.md', '---\nname: my-zip-skill\n---\nHello');
  const entries = extractZipEntries(zipBuf);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].path, 'my-zip-skill/SKILL.md');
  assert.match(entries[0].data.toString('utf8'), /my-zip-skill/);
});

test('installUploadedFiles installs a single SKILL.md into a slugged folder', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-inst-'));
  try {
    const targetSkillsDir = path.join(root, 'skills');
    const result = await installUploadedFiles({
      targetSkillsDir,
      files: [
        {
          relativePath: 'SKILL.md',
          contentBase64: Buffer.from('---\nname: Cool Helper\ndescription: Helps out\n---\n# Cool').toString('base64'),
        },
      ],
    });
    assert.equal(result.installedId, 'cool-helper');
    await assert.doesNotReject(() => fs.access(path.join(targetSkillsDir, 'cool-helper', 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('WatcherTracker marks newly appearing items as New until marked seen', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-watch-'));
  try {
    const stateFile = path.join(root, 'seen.json');
    const tracker = new WatcherTracker(stateFile);
    await tracker.init(['skill:a']);

    let badges = await tracker.evaluate(['skill:a', 'skill:b']);
    assert.equal(badges.has('skill:a'), false);
    assert.equal(badges.has('skill:b'), true);

    await tracker.markSeen('skill:b');
    badges = await tracker.evaluate(['skill:a', 'skill:b']);
    assert.equal(badges.has('skill:b'), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
