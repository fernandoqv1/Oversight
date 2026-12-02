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
    const result = spawnSync('xcrun', ['swiftc', '-swift-version', '5', '-O', source, '-o', binary], {
      cwd: root,
      encoding: 'utf8',
    });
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
