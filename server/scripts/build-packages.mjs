// Builds .nyxapp packages from packages-src/* into server/packages/.
// .nyxapp = ZIP { manifest.json, index.html, ... }. Run: npm run build:packages
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const srcRoot = path.resolve(serverRoot, '..', 'packages-src');
const outDir = path.resolve(serverRoot, 'packages');
fs.mkdirSync(outDir, { recursive: true });

// Remove previously generated packages so old versions don't linger.
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith('.nyxapp')) fs.unlinkSync(path.join(outDir, f));
}

let built = 0;
for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = path.join(srcRoot, entry.name);
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) continue;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const files = {};
  const walk = (d, prefix = '') => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, f.name);
      if (full === manifestPath) continue;
      if (f.isDirectory()) walk(full, `${prefix}${f.name}/`);
      else files[`${prefix}${f.name}`] = strToU8(fs.readFileSync(full));
    }
  };
  walk(dir);
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  if (!files['index.html']) throw new Error(`${entry.name}: index.html missing`);
  const zip = zipSync(files, { level: 9 });
  const outFile = path.join(outDir, `${manifest.id}-${manifest.version}.nyxapp`);
  fs.writeFileSync(outFile, zip);

  // Sanity check: unzip and verify manifest round-trips.
  const check = unzipSync(new Uint8Array(fs.readFileSync(outFile)));
  const round = JSON.parse(strFromU8(check['manifest.json']));
  if (round.id !== manifest.id) throw new Error(`${entry.name}: manifest id mismatch after zip`);
  if (zip.byteLength > 1.6 * 1024 * 1024) throw new Error(`${entry.name}: package too large (${zip.byteLength} bytes)`);
  console.log(`built ${path.basename(outFile)}  ${(zip.byteLength / 1024).toFixed(1)} KB  (${Object.keys(files).length} files)`);
  built++;
}
console.log(`\n${built} package(s) written to ${outDir}`);
