// Optional local equivalent of CI's native container-network probe.
// Bind mock consoles only to an address actually owned by this machine and
// loopback. Nothing contacts the physical console or changes host networking.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [sourceArg, host] = process.argv.slice(2);
if (!sourceArg || !net.isIPv4(host) || !Object.values(os.networkInterfaces()).flat().some(x => x.address === host))
  throw new Error('Usage: node scripts/native-smoke.mjs SOURCE_DIRECTORY LOCAL_RFC1918_IP');
const source = path.resolve(sourceArg);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createDirectLanPolicy } = await import(pathToFileURL(path.join(source, 'wasm/proxy/direct-lan.mjs')));
createDirectLanPolicy(host); // Apply exactly the production configuration rules.
const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chiaki-native-test-'));
const children = [];
function run(args, env = process.env) {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.logs = '';
  child.done = new Promise((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  child.stdout.on('data', x => { child.logs += x; });
  child.stderr.on('data', x => { child.logs += x; });
  children.push(child);
  return child;
}
async function ready(url, child) {
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(child.logs);
    try { if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Not ready: ${url}; ${child.logs}`);
}
try {
  const mock = path.join(root, 'tests/container-smoke.mjs');
  for (const address of [host, '127.0.0.1']) {
    const child = run([mock, 'console', address]);
    await ready(`http://${address}:8081`, child);
  }
  const server = run([path.join(source, 'wasm/proxy/server.mjs')], {
    ...process.env, CHIAKI_ENV_FILE: path.join(dbDir, 'no-env-file'), CHIAKI_DB_DIR: dbDir,
    CHIAKI_WASM_BIND: '127.0.0.1', CHIAKI_WASM_PORT: '0', CHIAKI_WASM_LAN_HTTPS: 'false',
    CHIAKI_AUTH_ENABLED: 'false', CHIAKI_DIRECT_LAN_HOSTS: host, CHIAKI_RELAY_ALLOW_WAN: 'true'
  });
  let base;
  for (let i = 0; i < 60; i++) {
    base = server.logs.match(/chiaki-ng WASM \(local\): (http:\/\/127\.0\.0\.1:\d+)\//)?.[1];
    if (base) break;
    if (server.exitCode !== null) throw new Error(server.logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!base) throw new Error(`Server startup timeout: ${server.logs}`);
  const probe = run([mock, 'probe', base, host, '127.0.0.1']);
  const code = await probe.done;
  process.stdout.write(probe.logs);
  if (code !== 0) throw new Error(`Native smoke test failed (${code})`);
} finally {
  for (const child of children) if (child.exitCode === null) child.kill();
  await Promise.allSettled(children.map(child => child.done));
  fs.rmSync(dbDir, { recursive: true, force: true });
}
