/**
 * AirDrop inbox (macOS only).
 *
 * AirDrop has no receiving API: macOS saves whatever is sent to the Mac into
 * the user's Downloads folder. While an import modal is open, this watches
 * that folder and copies files that arrive during the session into the
 * session's temp directory, so the rest of the import flow can treat them like
 * files received over the Windows Wi-Fi Direct upload server.
 *
 * Originals are only ever read and copied — never moved, renamed or deleted.
 */
const fs = require('fs').promises;
const os = require('os');
const path = require('path');

const DEFAULT_POLL_MS = 1000;

/**
 * @param {object} options
 * @param {string} options.destDir      Session temp dir that receives the copies.
 * @param {string[]} options.extensions Allowed extensions, without the dot.
 * @param {(file: { localPath: string, name: string, sizeBytes: number }) => any} options.onFile
 *        Called once per received file; may be async. A rejection skips that file.
 * @param {() => any} [options.onArrival]
 *        Called as soon as a new file is first seen, before it has finished
 *        arriving (onFile follows once it is complete).
 * @param {number} [options.maxFiles]   Stop accepting after this many files.
 * @param {string} [options.watchDir]   Folder to watch (defaults to ~/Downloads).
 * @param {number} [options.pollMs]
 * @returns {Promise<{ stop: () => void }>} Rejects if the folder cannot be read
 *          (e.g. EPERM when macOS denies access to Downloads).
 */
async function startAirdropInbox(options) {
  const { destDir, onFile } = options;
  const watchDir = options.watchDir || path.join(os.homedir(), 'Downloads');
  const pollMs = options.pollMs || DEFAULT_POLL_MS;
  const maxFiles = Number.isFinite(options.maxFiles) ? options.maxFiles : Infinity;
  const allowed = new Set(
    (options.extensions || []).map((ext) => String(ext).toLowerCase().replace(/^\./, ''))
  );

  // Everything already in the folder belongs to an earlier moment, not to this
  // session. AirDrop keeps a photo's original modified date, so "new" has to
  // mean "name not seen at session start" rather than "recently modified".
  const existing = new Set(await fs.readdir(watchDir));
  const handled = new Set();
  const lastSeen = new Map(); // name -> "size:mtime" at the previous poll
  let accepted = 0;
  let stopped = false;
  let timer = null;

  // The extension allow-list also excludes in-progress downloads
  // (.download, .crdownload, .part).
  const isCandidate = (name) =>
    !name.startsWith('.') &&
    !existing.has(name) &&
    !handled.has(name) &&
    allowed.has(path.extname(name).slice(1).toLowerCase());

  async function findReadyFiles() {
    const ready = [];
    for (const name of await fs.readdir(watchDir)) {
      if (!isCandidate(name)) continue;
      let stat;
      try {
        stat = await fs.stat(path.join(watchDir, name));
      } catch {
        continue; // vanished between readdir and stat
      }
      if (!stat.isFile() || stat.size === 0) continue;
      // Only take a file once it has stopped changing between two polls, so a
      // transfer that is still being written is never copied half-finished.
      const signature = `${stat.size}:${stat.mtimeMs}`;
      if (!lastSeen.has(name) && options.onArrival) {
        try { options.onArrival(); } catch { /* notification only */ }
      }
      if (lastSeen.get(name) === signature) {
        ready.push({ name, arrivedMs: stat.birthtimeMs });
      } else {
        lastSeen.set(name, signature);
      }
    }
    return ready.sort((a, b) => a.arrivedMs - b.arrivedMs || a.name.localeCompare(b.name));
  }

  async function importFile(name) {
    handled.add(name);
    lastSeen.delete(name);
    const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const destPath = path.join(
      destDir,
      `airdrop_${Date.now()}_${Math.random().toString(36).slice(2)}_${safeName}`
    );
    await fs.copyFile(path.join(watchDir, name), destPath);
    if (stopped) return;
    const { size } = await fs.stat(destPath);
    await onFile({ localPath: destPath, name, sizeBytes: size });
    accepted += 1;
  }

  async function poll() {
    let ready;
    try {
      ready = await findReadyFiles();
    } catch (err) {
      console.warn('[airdrop-inbox] could not read folder:', err.message);
      return;
    }
    for (const { name } of ready) {
      if (stopped || accepted >= maxFiles) return;
      try {
        await importFile(name);
      } catch (err) {
        console.error('[airdrop-inbox] could not import file:', err.message);
      }
    }
  }

  function schedule() {
    if (stopped || accepted >= maxFiles) return;
    timer = setTimeout(async () => {
      await poll();
      schedule();
    }, pollMs);
  }
  schedule();

  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

module.exports = { startAirdropInbox };
