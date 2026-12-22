#!/usr/bin/env node
/**
 * Builds the native macOS helpers in mac-helpers/ (currently the Continuity
 * Camera scan bridge used by "Scan with iPhone"). macOS only; needs the Xcode
 * command line tools for swiftc. Never fatal: without the helper the app
 * simply does not offer that button.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const HELPERS = ['continuity-scan'];

function isUpToDate(source, binary) {
  try {
    return fs.statSync(binary).mtimeMs >= fs.statSync(source).mtimeMs;
  } catch {
    return false;
  }
}

function buildMacHelpers(rootDir) {
  if (process.platform !== 'darwin') return;
  const root = rootDir || path.join(__dirname, '..');
  const binDir = path.join(root, 'mac-helpers', 'bin');

  for (const name of HELPERS) {
    const source = path.join(root, 'mac-helpers', `${name}.swift`);
    const binary = path.join(binDir, name);
    if (!fs.existsSync(source) || isUpToDate(source, binary)) continue;

    console.log(`Building macOS helper ${name}…`);
    fs.mkdirSync(binDir, { recursive: true });
    // Build both architectures so the Intel and Apple silicon apps can share it.
    const slices = ['arm64', 'x86_64'].map((arch) => ({ arch, out: `${binary}-${arch}` }));
    const run = (args) => spawnSync('xcrun', args, { cwd: root, encoding: 'utf8' });
    let result;
    for (const { arch, out } of slices) {
      result = run(['swiftc', '-swift-version', '5', '-O', '-target', `${arch}-apple-macos12.0`, source, '-o', out]);
      if (result.status !== 0) break;
    }
    if (result.status === 0) {
      result = run(['lipo', '-create', ...slices.map((s) => s.out), '-output', binary]);
    }
    for (const { out } of slices) fs.rmSync(out, { force: true });
    if (result.status !== 0) {
      const reason = result.error ? result.error.message : (result.stderr || '').trim().split('\n').slice(-5).join('\n');
      console.warn(`Could not build ${name} (Scan with iPhone will be unavailable): ${reason}`);
    }
  }
}

if (require.main === module) {
  buildMacHelpers();
}

module.exports = { buildMacHelpers };
