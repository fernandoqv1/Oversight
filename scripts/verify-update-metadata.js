#!/usr/bin/env node
/**
 * Check that latest.yml / latest-mac.yml describe exactly the files beside them.
 * Usage: node scripts/verify-update-metadata.js <dir> <version> <yml> [<yml>...]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const [dir, version, ...ymls] = process.argv.slice(2);
let failed = false;
const fail = (message) => { failed = true; console.error(`FAILED: ${message}`); };

if (!dir || !version || ymls.length === 0) {
  console.error('Usage: verify-update-metadata.js <dir> <version> <yml> [<yml>...]');
  process.exit(1);
}

for (const yml of ymls) {
  const text = fs.readFileSync(path.join(dir, yml), 'utf8');
  const field = (name) => (text.match(new RegExp(`^${name}:\\s*(.+)$`, 'm')) || [])[1]?.trim();
  if (field('version') !== version) fail(`${yml} is for ${field('version')}, expected ${version}`);

  const files = [...text.matchAll(/^\s+- url:\s*(.+)\n\s+sha512:\s*(.+)\n\s+size:\s*(\d+)/gm)];
  if (files.length === 0) fail(`${yml} lists no files`);
  for (const [, url, sha512, size] of files) {
    const file = path.join(dir, url.trim());
    if (!fs.existsSync(file)) { fail(`${yml} names ${url}, which is missing`); continue; }
    const data = fs.readFileSync(file);
    const actual = crypto.createHash('sha512').update(data).digest('base64');
    if (actual !== sha512.trim()) fail(`${url}: sha512 does not match ${yml}`);
    else if (data.length !== Number(size)) fail(`${url}: size does not match ${yml}`);
    else console.log(`OK ${yml} -> ${url} (${size} bytes)`);
    if (url.trim() === field('path') && sha512.trim() !== field('sha512')) {
      fail(`${yml}: top-level sha512 does not match its files entry`);
    }
  }
}
process.exit(failed ? 1 : 0);
