// Writes Dispatch/VERSION (and a build number) into every platform manifest, so one file controls the version.
// Usage: node Dispatch/tools/set-version.mjs [buildNumber]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = readFileSync(join(root, 'VERSION'), 'utf8').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`VERSION must be MAJOR.MINOR.PATCH, got "${version}"`);
const build = process.argv[2] ?? String(version.split('.').reduce((n, p) => n * 1000 + Number(p), 0));
const edit = (file, fn) => { const p = join(root, file); writeFileSync(p, fn(readFileSync(p, 'utf8'))); };

edit('app/package.json', s => s.replace(/"version": "[^"]+"/, `"version": "${version}"`));
edit('windows/src-tauri/Cargo.toml', s => s.replace(/^version = "[^"]+"/m, `version = "${version}"`));
edit('windows/src-tauri/tauri.conf.json', s => s.replace(/"version": "[^"]+"/, `"version": "${version}"`));
edit('ios/project.yml', s => s
  .replace(/MARKETING_VERSION: "[^"]+"/, `MARKETING_VERSION: "${version}"`)
  .replace(/CURRENT_PROJECT_VERSION: "[^"]+"/, `CURRENT_PROJECT_VERSION: "${build}"`)
  .replace(/CFBundleShortVersionString: "[^"]+"/, `CFBundleShortVersionString: "${version}"`)
  .replace(/CFBundleVersion: "[^"]+"/, `CFBundleVersion: "${build}"`));
console.log(`Dispatch ${version} (build ${build})`);
