#!/usr/bin/env node
/**
 * Downloads and extracts Electron.
 * Windows/Linux: adm-zip (more reliable than extract-zip on Windows).
 * macOS: system `unzip` — adm-zip corrupts the Electron Framework bundle
 * (symlinks and Mach-O binaries) inside Electron.app.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const root = process.argv[2] || path.join(__dirname, '..');
const electronDir = path.join(root, 'node_modules', 'electron');
const { version } = require(path.join(electronDir, 'package.json'));

const { downloadArtifact } = require(
  require.resolve('@electron/get', { paths: [electronDir] })
);

function exeName() {
  if (process.platform === 'win32') return 'electron.exe';
  if (process.platform === 'darwin') return path.join('Electron.app', 'Contents', 'MacOS', 'Electron');
  return 'electron';
}

/** Relative path written to path.txt (posix-style for Electron's index.js). */
function pathTxtValue() {
  if (process.platform === 'win32') return 'electron.exe';
  if (process.platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  return 'electron';
}

function distDir() {
  return path.join(electronDir, 'dist');
}

function cacheDistDir() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'oversight-desktop', `electron-v${version}-win32-x64`);
}

function extractZip(zipPath, destDir) {
  if (fs.existsSync(destDir)) {
    fs.rmSync(destDir, { recursive: true, force: true });
  }
  fs.mkdirSync(destDir, { recursive: true });

  if (process.platform !== 'darwin') {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(destDir, true);
    return;
  }

  const result = spawnSync('unzip', ['-q', zipPath, '-d', destDir], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`unzip failed with status ${result.status}`);
  }
}

function writeMarkers() {
  fs.mkdirSync(distDir(), { recursive: true });
  fs.writeFileSync(path.join(electronDir, 'path.txt'), pathTxtValue());
  fs.writeFileSync(path.join(distDir(), 'version'), version);
}

async function main() {
  const platform = process.env.ELECTRON_INSTALL_PLATFORM || process.platform;
  const arch = process.env.ELECTRON_INSTALL_ARCH || process.arch;
  const targets = [
    { dir: distDir(), label: 'project folder' },
  ];
  if (process.platform === 'win32') {
    targets.push({ dir: cacheDistDir(), label: 'AppData cache' });
  }

  console.log('Downloading Electron…');
  const zipPath = await downloadArtifact({
    version,
    artifactName: 'electron',
    platform,
    arch,
    force: process.env.force_no_cache === 'true',
    checksums: require(path.join(electronDir, 'checksums.json')),
  });

  for (const { dir, label } of targets) {
    console.log(`Extracting Electron to ${label}…`);
    extractZip(zipPath, dir);
    const exe = path.join(dir, exeName());
    if (fs.existsSync(exe)) {
      try {
        fs.chmodSync(exe, 0o755);
      } catch {
        /* ignore chmod failures */
      }
      writeMarkers();
      console.log('Electron ready:', exe);
      return;
    }
    console.warn(`Extract to ${label} did not produce ${exeName()}, trying next location…`);
  }

  throw new Error('Electron executable missing after extract. Check antivirus or disk space.');
}

main().catch((err) => {
  console.error(err.stack || err);
  process.exit(1);
});
