import net from 'node:net';
import dgram from 'node:dgram';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export const IP = '10.10.6.230';
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export const ipInt = ip => ip.split('.').reduce((n, x, i) => n + Number(x) * 2 ** (8 * i), 0) | 0;
export function message(type, id, fd = 1, a = 0, b = 0, c = 0, payload = Buffer.alloc(0)) {
  const buf = Buffer.alloc(28 + payload.length);
  buf[0] = type;
  buf.writeUInt32LE(id, 4);
  [fd, a, b, c].forEach((x, i) => buf.writeInt32LE(x, 8 + i * 4));
  buf.writeUInt32LE(payload.length, 24);
  payload.copy(buf, 28);
  return buf;
}
export function parse(buf) {
  return { type: buf[0], id: buf.readUInt32LE(4), fd: buf.readInt32LE(8), result: buf.readInt32LE(12),
    error: buf.readInt32LE(16), extra: buf.readInt32LE(20), payload: buf.subarray(28) };
}

export async function launch(t, { hosts = IP, auth = false, translate = true, wan = false, tcpOpen = true } = {}) {
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chiaki-direct-lan-test-'));
  const messages = [], udpMessages = [];
  const tcpPeers = new Set();
  const tcp = net.createServer(socket => {
    tcpPeers.add(socket);
    socket.on('close', () => tcpPeers.delete(socket));
    socket.on('data', data => socket.write(data));
    socket.on('error', () => {});
  });
  await new Promise(resolve => tcp.listen(0, '127.0.0.1', resolve));
  const sockets = new Map();
  for (const port of [987, 9295, 9296, 9297, 9302, 'rogue']) {
    const udp = dgram.createSocket('udp4');
    await new Promise(resolve => udp.bind(0, '127.0.0.1', resolve));
    udp.on('message', (data, rinfo) => {
      udpMessages.push({ port, data: data.toString() });
      udp.send(data, rinfo.port, rinfo.address);
    });
    sockets.set(port, udp);
  }
  const targets = { tcp: tcp.address().port, udp: Object.fromEntries([...sockets].filter(([p]) => p !== 'rogue').map(([p, s]) => [p, s.address().port])), rogue: sockets.get('rogue').address().port };
  if (!tcpOpen) await new Promise(resolve => tcp.close(resolve));
  const env = { ...process.env, CHIAKI_ENV_FILE: path.join(dbDir, 'no-env-file'),
    CHIAKI_DB_DIR: dbDir, CHIAKI_WASM_PORT: '0', CHIAKI_WASM_BIND: '127.0.0.1', CHIAKI_WASM_LAN_HTTPS: 'false',
    CHIAKI_AUTH_ENABLED: String(auth), CHIAKI_AUTH_ALLOW_REGISTER: 'false', CHIAKI_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    CHIAKI_ADMIN_USER: 'testadmin', CHIAKI_ADMIN_EMAIL: 'test@example.invalid', CHIAKI_ADMIN_PASSWORD: 'test-only-password',
    CHIAKI_RELAY_ALLOW_WAN: String(wan), CHIAKI_DIRECT_LAN_HOSTS: hosts,
    CHIAKI_TEST_TARGETS: JSON.stringify(targets), CHIAKI_TEST_TRANSLATE: String(translate) };
  const child = fork(fileURLToPath(new URL('./fixtures/server.mjs', import.meta.url)), [], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  let output = '';
  child.stdout.on('data', x => { output += x; });
  child.stderr.on('data', x => { output += x; });
  child.on('message', x => messages.push(x));
  t.after(async () => {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill();
      await exited;
    }
    for (const peer of tcpPeers) peer.destroy();
    if (tcp.listening) await new Promise(resolve => tcp.close(resolve));
    for (const udp of sockets.values()) await new Promise(resolve => udp.close(resolve));
    fs.rmSync(dbDir, { recursive: true, force: true });
  });
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server startup timeout: ${output}`)), 10000);
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${output}`)); });
    child.on('message', x => { if (x.kind === 'ready') { clearTimeout(timer); resolve(x); } });
  });
  const base = `http://127.0.0.1:${ready.port}`;
  let cookie = '';
  if (auth) {
    const login = await fetch(`${base}/api/login`, { method: 'POST', body: JSON.stringify({ email: env.CHIAKI_ADMIN_EMAIL, password: env.CHIAKI_ADMIN_PASSWORD }) });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
  }
  const api = async (host, headers = {}) => {
    const res = await fetch(`${base}/api/portcheck`, { method: 'POST', headers: { cookie, ...headers }, body: JSON.stringify({ host }) });
    return { status: res.status, body: await res.json() };
  };
  return { port: ready.port, base, cookie, api, messages, udpMessages, sockets, output: () => output,
    attempts: () => messages.filter(x => x.kind === 'egress' || x.kind === 'dns') };
}

export async function ws(t, server, route = '/posix-net', headers = {}) {
  const hostname = server.hostname || '127.0.0.1';
  const socket = net.createConnection({ host: hostname, port: server.port });
  const queue = [], pending = [];
  let acc = Buffer.alloc(0), upgraded = false, handshakeResolve;
  const handshake = new Promise(resolve => { handshakeResolve = resolve; });
  function deliver(data) {
    const index = pending.findIndex(x => x.predicate(data));
    if (index >= 0) { const [p] = pending.splice(index, 1); clearTimeout(p.timer); p.resolve(data); }
    else queue.push(data);
  }
  socket.on('data', chunk => {
    acc = Buffer.concat([acc, chunk]);
    if (!upgraded) {
      const end = acc.indexOf('\r\n\r\n');
      if (end < 0) return;
      const status = Number(acc.toString('utf8', 0, end).split(' ')[1]);
      handshakeResolve(status);
      if (status !== 101) return;
      upgraded = true;
      acc = acc.subarray(end + 4);
    }
    while (acc.length >= 2) {
      let len = acc[1] & 127, offset = 2;
      if (len === 126) { if (acc.length < 4) return; len = acc.readUInt16BE(2); offset = 4; }
      if (len === 127) { if (acc.length < 10) return; len = Number(acc.readBigUInt64BE(2)); offset = 10; }
      if (acc.length < offset + len) return;
      deliver(Buffer.from(acc.subarray(offset, offset + len)));
      acc = acc.subarray(offset + len);
    }
  });
  socket.on('error', () => {});
  t.after(() => {
    socket.destroy();
    for (const p of pending) { clearTimeout(p.timer); p.reject(new Error('WebSocket closed')); }
  });
  const key = crypto.randomBytes(16).toString('base64');
  socket.write(`GET ${route} HTTP/1.1\r\nHost: ${hostname}:${server.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Protocol: binary\r\nCookie: ${server.cookie || ''}\r\n${Object.entries(headers).map(([k,v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
  let handshakeTimer;
  const status = await Promise.race([handshake, new Promise((_, reject) => {
    handshakeTimer = setTimeout(() => reject(new Error('WebSocket handshake timeout')), 5000);
  })]).finally(() => clearTimeout(handshakeTimer));
  function send(payload) {
    const mask = crypto.randomBytes(4);
    const header = Buffer.alloc(payload.length < 126 ? 2 : 4);
    header[0] = 0x82;
    header[1] = 0x80 | (payload.length < 126 ? payload.length : 126);
    if (payload.length >= 126) header.writeUInt16BE(payload.length, 2);
    const body = Buffer.from(payload);
    for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
    socket.write(Buffer.concat([header, mask, body]));
  }
  function next(predicate = () => true, timeout = 3000) {
    const index = queue.findIndex(predicate);
    if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const rec = { predicate, resolve, reject, timer: null };
      rec.timer = setTimeout(() => {
        pending.splice(pending.indexOf(rec), 1);
        reject(new Error('WebSocket reply timeout'));
      }, timeout);
      pending.push(rec);
    });
  }
  let id = 1;
  async function rpc(type, fd = 1, a = 0, b = 0, c = 0, payload) {
    const requestId = id++;
    send(message(type, requestId, fd, a, b, c, payload));
    return parse(await next(buf => buf[0] === 128 && buf.readUInt32LE(4) === requestId));
  }
  return { status, send, next, rpc, queue };
}
