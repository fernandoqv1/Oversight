// Ad-hoc check of airdrop-inbox.js (the macOS AirDrop import watcher) against
// a temp folder standing in for ~/Downloads. Run: node scripts/test-airdrop-inbox.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { startAirdropInbox } = require('../airdrop-inbox');

const POLL_MS = 40;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = () => wait(POLL_MS * 6); // enough polls for a stable file to be taken

function makeDirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'airdrop-inbox-test-'));
  const watchDir = path.join(root, 'Downloads');
  const destDir = path.join(root, 'session');
  fs.mkdirSync(watchDir);
  fs.mkdirSync(destDir);
  return { root, watchDir, destDir };
}

async function withInbox(options, run) {
  const dirs = makeDirs();
  const received = [];
  if (options.before) options.before(dirs);
  const inbox = await startAirdropInbox({
    watchDir: dirs.watchDir,
    destDir: dirs.destDir,
    extensions: ['jpg', 'heic', 'pdf'],
    pollMs: POLL_MS,
    maxFiles: options.maxFiles,
    onArrival: options.onArrival,
    onFile: options.onFile ? (file) => options.onFile(file, received) : (file) => { received.push(file); },
  });
  try {
    await run({ ...dirs, received, inbox });
  } finally {
    inbox.stop();
    fs.rmSync(dirs.root, { recursive: true, force: true });
  }
}

const tests = {
  async 'ignores files that were already in the folder'() {
    await withInbox({ before: ({ watchDir }) => fs.writeFileSync(path.join(watchDir, 'old.jpg'), 'old') }, async ({ received }) => {
      await settle();
      assert.deepStrictEqual(received, []);
    });
  },

  async 'copies a new file once and leaves the original in place'() {
    await withInbox({}, async ({ watchDir, destDir, received }) => {
      const original = path.join(watchDir, 'IMG 0001.HEIC');
      fs.writeFileSync(original, 'photo-bytes');
      await settle();
      await settle();
      assert.strictEqual(received.length, 1);
      assert.strictEqual(received[0].name, 'IMG 0001.HEIC');
      assert.strictEqual(received[0].sizeBytes, 11);
      assert.strictEqual(path.dirname(received[0].localPath), destDir);
      assert.strictEqual(fs.readFileSync(received[0].localPath, 'utf8'), 'photo-bytes');
      assert.strictEqual(fs.readFileSync(original, 'utf8'), 'photo-bytes');
    });
  },

  async 'ignores other extensions, dotfiles, partial downloads and folders'() {
    await withInbox({}, async ({ watchDir, received }) => {
      fs.writeFileSync(path.join(watchDir, 'notes.txt'), 'x');
      fs.writeFileSync(path.join(watchDir, '.hidden.jpg'), 'x');
      fs.writeFileSync(path.join(watchDir, 'report.pdf.download'), 'x');
      fs.writeFileSync(path.join(watchDir, 'photo.jpg.crdownload'), 'x');
      fs.mkdirSync(path.join(watchDir, 'folder.jpg'));
      fs.writeFileSync(path.join(watchDir, 'empty.pdf'), '');
      await settle();
      assert.deepStrictEqual(received, []);
    });
  },

  async 'waits for a file that is still being written'() {
    await withInbox({}, async ({ watchDir, received }) => {
      const file = path.join(watchDir, 'big.pdf');
      fs.writeFileSync(file, 'a');
      for (let i = 0; i < 12; i += 1) {
        await wait(POLL_MS / 2);
        fs.appendFileSync(file, 'a');
        assert.strictEqual(received.length, 0, 'taken while still growing');
      }
      await settle();
      assert.strictEqual(received.length, 1);
      assert.strictEqual(fs.readFileSync(received[0].localPath, 'utf8').length, 13);
    });
  },

  async 'reports each arrival once, before the file is delivered'() {
    const events = [];
    const onFile = (file) => { events.push(`file:${file.name}`); };
    await withInbox({ onArrival: () => events.push('arrival'), onFile }, async ({ watchDir }) => {
      fs.writeFileSync(path.join(watchDir, 'notes.txt'), 'ignored');
      fs.writeFileSync(path.join(watchDir, 'a.jpg'), 'a');
      await settle();
      assert.deepStrictEqual(events, ['arrival', 'file:a.jpg']);
    });
  },

  async 'stops accepting at maxFiles'() {
    await withInbox({ maxFiles: 2 }, async ({ watchDir, received }) => {
      for (const name of ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']) fs.writeFileSync(path.join(watchDir, name), name);
      await settle();
      await settle();
      assert.strictEqual(received.length, 2);
    });
  },

  async 'a file whose handler fails is skipped and does not use up the cap'() {
    const onFile = (file, received) => {
      if (file.name === 'bad.jpg') throw new Error('cannot decode');
      received.push(file);
    };
    await withInbox({ maxFiles: 1, onFile }, async ({ watchDir, received }) => {
      fs.writeFileSync(path.join(watchDir, 'bad.jpg'), 'bad');
      await settle();
      fs.writeFileSync(path.join(watchDir, 'good.jpg'), 'good');
      await settle();
      assert.deepStrictEqual(received.map((f) => f.name), ['good.jpg']);
    });
  },

  async 'delivers nothing after stop()'() {
    await withInbox({}, async ({ watchDir, received, inbox }) => {
      inbox.stop();
      fs.writeFileSync(path.join(watchDir, 'late.jpg'), 'late');
      await settle();
      assert.deepStrictEqual(received, []);
    });
  },

  async 'rejects when the folder cannot be read'() {
    await assert.rejects(
      startAirdropInbox({ watchDir: path.join(os.tmpdir(), 'airdrop-inbox-missing-folder'), destDir: os.tmpdir(), extensions: ['jpg'], onFile() {} }),
      { code: 'ENOENT' }
    );
  },
};

(async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`ok    ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL  ${name}\n      ${err.message}`);
    }
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
