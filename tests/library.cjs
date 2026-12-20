// Check the shipped metadata against the original files, then simulate a large
// user gallery in a temporary directory under .build/.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createLibrary, inspect } = require('../extension/lib/library');
const samples = require('../extension/lib/samples.json');
const root = path.resolve(__dirname, '../extension');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 20);

async function test() {
  const data = {};
  for (const [file, entry] of Object.entries(samples)) {
    const bytes = await fs.readFile(path.join(root, 'media', file));
    data[file] = bytes;
    assert.deepEqual(
      entry,
      {
        name: entry.name,
        ...inspect(bytes, file),
        bytes: bytes.length,
        rev: digest(bytes),
      },
      'Update the sample index for ' + file
    );
  }
  assert.deepEqual(Object.keys(samples).sort(), ['penguin.gif', 'whale.png']);

  const out = path.resolve(root, '../.build');
  await fs.mkdir(out, { recursive: true });
  const dir = await fs.mkdtemp(path.join(out, 'gallery-'));
  try {
    await testLibrary(createLibrary(root, dir), data['whale.png']);
  } finally {
    if (path.dirname(dir) === out) await fs.rm(dir, { recursive: true, maxRetries: 3 });
  }
}

async function testLibrary(library, png) {
  await library.init();
  const file = (name) => path.join(library.dir, name);
  for (let i = 1; i <= 40; i++) await fs.writeFile(file(i + '.png'), png);
  await fs.writeFile(file('invalid.png'), 'invalid');

  const read = fs.readFile;
  const stat = fs.lstat;
  const checks = [];
  fs.lstat = async (f, ...args) => {
    checks.push(path.basename(f));
    return stat(f, ...args);
  };
  const reads = [];
  fs.readFile = async (f, ...args) => {
    reads.push(path.basename(f));
    return read(f, ...args);
  };
  try {
    await library.scan([]);
    assert.equal(library.items.size, 2);
    assert.deepEqual(reads, []);
    assert.deepEqual(checks, []);

    const id = 'user/10.png';
    await library.scan([id, id, 'user/../../outside.png', 'sample/whale.png']);
    assert.deepEqual(reads, ['10.png']);
    assert.deepEqual(checks, ['10.png']);
    assert.equal(library.items.size, 3);
    await library.scan();
    assert.equal(library.items.size, 42);
    assert.equal(library.bad.length, 1);
    assert.equal(reads.length, 41);
    assert.equal([...library.items.keys()][3], 'user/2.png');

    await fs.unlink(file('invalid.png'));
    reads.length = 0;
    await library.scan();
    assert.deepEqual(reads, []);
    assert.equal(library.bad.length, 0);
    await fs.writeFile(file('10.png'), 'corrupt');
    await library.scan([id]);
    assert.equal(library.items.has(id), false);
    assert.equal(library.bad.length, 1);
    await fs.writeFile(file('10.png'), png);
    await library.scan([id]);
    assert.equal(library.items.get(id).rev, digest(png));
    assert.equal(library.bad.length, 0);
  } finally {
    fs.readFile = read;
    fs.lstat = stat;
  }
  console.log('PASS. Index, selective startup, sorted scan, cache, invalid files and replacement.');
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
