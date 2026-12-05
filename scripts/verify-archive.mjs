import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const archive = path.resolve(process.argv[2]);
const runtime = path.resolve(process.argv[3]);
const runtimeWww = path.resolve(process.argv[4]);
for (const name of ['LICENSE', 'CMakeLists.txt', 'scripts/build-wasm.sh', 'wasm/proxy/server.mjs',
  'wasm/proxy/direct-lan.mjs', 'build-wasm/wasm/direct-lan.mjs'])
  assert.ok(fs.statSync(path.join(archive, 'app', name)).isFile(), name);
for (const name of ['Dockerfile', 'README.md', 'NOTICE.md', 'LICENSE', '.dockerignore', '.gitattributes',
  '.env.example', 'compose.yml', 'patches/0001-direct-lan-allowlist.patch', 'scripts/test.mjs',
  'scripts/verify-archive.mjs', 'scripts/native-smoke.mjs', 'tests/runtime.test.mjs', 'tests/policy.test.mjs', 'tests/ui.test.mjs', 'tests/helpers.mjs',
  'tests/fixtures/server.mjs', 'tests/container-smoke.mjs', 'docs/direct-lan.md', 'docs/komodo.md',
  '.github/workflows/docker-publish.yml'])
  assert.deepEqual(fs.readFileSync(path.join(archive, 'packaging', name)), fs.readFileSync(path.join(root, name)), name);
assert.equal(fs.readFileSync(path.join(archive, 'packaging/UPSTREAM_REVISION'), 'utf8').trim(), '70669b47a16376768001db229e3e8c3baf3e5238');
for (const name of ['server.mjs', 'direct-lan.mjs', 'env.mjs', 'store.mjs', 'share.mjs'])
  assert.deepEqual(fs.readFileSync(path.join(archive, 'app/wasm/proxy', name)), fs.readFileSync(path.join(runtime, name)), name);
assert.deepEqual(fs.readFileSync(path.join(archive, 'app/build-wasm/wasm/direct-lan.mjs')), fs.readFileSync(path.join(runtime, 'direct-lan.mjs')));
for (const name of ['app.js', 'i18n/en.json', 'i18n/fr.json']) {
  const expected = fs.readFileSync(path.join(runtimeWww, name));
  assert.deepEqual(fs.readFileSync(path.join(archive, 'app/wasm/www', name)), expected, name);
  assert.deepEqual(fs.readFileSync(path.join(archive, 'app/build-wasm/wasm', name)), expected, name);
}
execFileSync('git', ['init', '-q'], { cwd: path.join(archive, 'app') });
execFileSync('git', ['apply', '--reverse', '--check', path.join(archive, 'packaging/patches/0001-direct-lan-allowlist.patch')], { cwd: path.join(archive, 'app'), stdio: 'inherit' });
console.log('Corresponding source contains the applied patch, runtime modules, build copies, tests and packaging instructions.');
