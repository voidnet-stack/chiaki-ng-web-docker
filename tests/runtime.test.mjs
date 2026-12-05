import test from 'node:test';
import assert from 'node:assert/strict';
import { IP, launch, ws, wait, ipInt, message, parse } from './helpers.mjs';

test('unmodified socket runtime starts, serves UI isolation headers, and authenticates', async t => {
  const server = await launch(t, { auth: true, translate: false });
  const response = await fetch(server.base);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(response.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.equal((await fetch(`${server.base}/api/portcheck`, { method: 'POST', body: JSON.stringify({ host: IP }) })).status, 401);
  assert.equal((await ws(t, { ...server, cookie: '' })).status, 401);
  assert.equal((await ws(t, server)).status, 101);
  assert.match(server.output(), /Direct LAN allowlist: 1 console/);
});

test('allowed direct portcheck opens TCP 9295 without a saved host or Home Proxy', async t => {
  const server = await launch(t);
  const result = await server.api(IP);
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.via, 'lan');
  assert.deepEqual(result.body.ports, [{ port: 9295, proto: 'tcp', role: 'session', status: 'open' }]);
  assert.deepEqual(server.attempts(), [{ kind: 'egress', protocol: 'tcp', host: IP, port: 9295 }]);
});

test('allowed but unreachable console reports closed without suggesting a Home Proxy', async t => {
  const server = await launch(t, { tcpOpen: false });
  const result = await server.api(IP);
  assert.equal(result.body.ok, false);
  assert.equal(result.body.directLan, true);
  assert.equal(result.body.ports[0].status, 'closed');
  assert.equal(result.body.error, undefined);
});

test('invalid nonempty configuration stops the actual server at startup', async t => {
  await assert.rejects(launch(t, { hosts: `${IP},localhost` }), /CHIAKI_DIRECT_LAN_HOSTS/);
});

test('multiple configured consoles are each eligible for direct portcheck', async t => {
  const server = await launch(t, { hosts: `${IP},10.10.6.231` });
  assert.equal((await server.api('10.10.6.231')).body.ok, true);
  assert.equal(server.attempts()[0].host, '10.10.6.231');
});

for (const host of ['10.10.6.231', '8.8.8.8', '127.0.0.1', '169.254.169.254', '224.0.0.1',
  '255.255.255.255', '10.010.6.230', '168429286', '::ffff:10.10.6.230', 'console.local', `${IP}:9295`]) {
  test(`portcheck rejects ${host} without network activity, even with Electron/WAN`, async t => {
    const server = await launch(t, { wan: true });
    const { body } = await server.api(host, { 'user-agent': 'Electron/99' });
    assert.equal(body.ok === true, false);
    assert.ok(['invalid_host', 'direct_lan_denied'].includes(body.error));
    assert.deepEqual(server.attempts(), []);
  });
}

test('saving another address in an authenticated profile cannot authorise portcheck', async t => {
  const server = await launch(t, { auth: true });
  const response = await fetch(`${server.base}/api/state`, { method: 'PUT', headers: { cookie: server.cookie }, body: JSON.stringify({ hosts: [{ addr: '10.10.6.231', name: 'untrusted' }] }) });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.ok(saved.hosts.some(h => h.addr === '10.10.6.231'));
  assert.equal((await server.api('10.10.6.231')).body.error, 'direct_lan_denied');
  assert.deepEqual(server.attempts(), []);
});

test('TCP stream opens and echoes registration/session bytes only on 9295', async t => {
  const server = await launch(t);
  const client = await ws(t, server);
  assert.equal((await client.rpc(1, 1, 2, 1)).result, 0);
  assert.equal((await client.rpc(4, 1, 2, 9295, ipInt(IP))).result, 0);
  const bytes = Buffer.from('registration/session transport fixture');
  assert.equal((await client.rpc(5, 1, 0, 0, 0, bytes)).result, bytes.length);
  const data = parse(await client.next(buf => buf[0] === 129));
  assert.deepEqual(data.payload, bytes);
  assert.equal(data.error, 9295);
  assert.equal(data.extra, ipInt(IP));
  // Reconnect, type confusion and explicit SENDTO fields must not retarget it.
  assert.equal((await client.rpc(4, 1, 2, 9295, ipInt(IP))).error, 106);
  assert.equal((await client.rpc(3, 1, 2)).error, 22);
  assert.equal((await client.rpc(1, 1, 2, 2)).error, 22);
  assert.equal((await client.rpc(6, 1, 2, 80, ipInt(IP), bytes)).error, 13);
  assert.equal(server.attempts().length, 1);
});

test('TCP destination/port restrictions also cover nonblocking and alternate WS paths', async t => {
  const server = await launch(t, { wan: true });
  const client = await ws(t, server, '/posix-net-extra', { 'User-Agent': 'Electron/99' });
  let fd = 10;
  for (const host of [IP, '10.10.6.231', '127.0.0.1', '169.254.169.254', '255.255.255.255', '224.0.0.1', '8.8.8.8']) {
    for (const port of host === IP ? [0, 22, 80, 987, 9296, 9297, 9302, -1, 65536] : [9295]) {
      assert.equal((await client.rpc(1, fd, 2, 1)).result, 0);
      assert.equal((await client.rpc(4, fd, 2, port, ipInt(host))).error, 13, `${host}:${port}`);
      await client.rpc(2, fd++);
    }
  }
  await client.rpc(1, 100, 2, 1);
  client.send(message(4, 0, 100, 2, 80, ipInt(IP)));
  assert.equal(parse(await client.next(buf => buf[0] === 128 && buf.readUInt32LE(4) === 0)).error, 13);
  await client.next(buf => buf[0] === 132 && buf.readInt32LE(8) === 100);
  assert.deepEqual(server.attempts(), []);
});

test('UDP search, connected SEND, SENDTO, media, discovery and wakeup use allowed ports', async t => {
  const server = await launch(t);
  const client = await ws(t, server);
  for (const port of [987, 9295, 9296, 9297, 9302]) {
    const fd = port;
    await client.rpc(1, fd, 2, 2);
    assert.equal((await client.rpc(4, fd, 2, port, ipInt(IP))).result, 0);
    for (const [op, b, c] of [[5, 0, 0], [6, port, ipInt(IP)]]) {
      const bytes = Buffer.from(`udp ${port} op ${op}`);
      assert.equal((await client.rpc(op, fd, 2, b, c, bytes)).result, bytes.length);
      const reply = parse(await client.next(buf => buf[0] === 129 && buf.readInt32LE(8) === fd).catch(error => {
        throw new Error(`UDP ${port} op ${op}: ${error.message}; attempts=${JSON.stringify(server.attempts())}; received=${JSON.stringify(server.udpMessages)}; logs=${server.output()}`);
      }));
      assert.deepEqual(reply.payload, bytes);
    }
    await client.rpc(2, fd);
  }
  assert.equal(server.udpMessages.length, 10);
  assert.equal(server.attempts().length, 10);
  assert.ok(server.attempts().every(x => x.host === IP && x.protocol === 'udp'));
});

test('UDP denies unconnected/connected SEND and SENDTO retargets and forged peers', async t => {
  const server = await launch(t, { wan: true });
  const client = await ws(t, server);
  await client.rpc(1, 1, 2, 2);
  assert.equal((await client.rpc(5, 1, 0, 0, 0, Buffer.from('unconnected'))).error, 13);
  await client.rpc(4, 1, 2, 9295, ipInt(IP));
  for (const op of [5, 6]) {
    for (const host of [IP, '10.10.6.231', '127.0.0.1', '169.254.169.254', '255.255.255.255', '224.0.0.1', '8.8.8.8']) {
      for (const port of host === IP ? [-1, 22, 80, 65536] : [9295])
        assert.equal((await client.rpc(op, 1, 2, port, ipInt(host), Buffer.from('denied'))).error, 13);
    }
  }
  assert.equal((await client.rpc(4, 1, 2, 80, ipInt(IP))).error, 13);
  // SENDTO without SOCKET uses upstream's implicit UDP creation path.
  assert.equal((await client.rpc(6, 99, 2, 80, ipInt(IP), Buffer.from('implicit'))).error, 13);
  assert.deepEqual(server.attempts(), []);
  assert.deepEqual(server.udpMessages, []);
});

test('UDP ingress drops packets from nonallowlisted senders', async t => {
  const server = await launch(t);
  const client = await ws(t, server);
  await client.rpc(1, 1, 2, 2);
  await client.rpc(3, 1, 2);
  const bound = await client.rpc(8, 1);
  server.sockets.get('rogue').send(Buffer.from('unsolicited'), bound.result, '127.0.0.1');
  await wait(100);
  assert.equal(client.queue.some(buf => buf[0] === 129), false);
  server.sockets.get(9295).send(Buffer.from('console'), bound.result, '127.0.0.1');
  assert.equal(parse(await client.next(buf => buf[0] === 129)).payload.toString(), 'console');
});

test('GETADDRINFO permits only exact console literals and never calls DNS', async t => {
  const server = await launch(t);
  const client = await ws(t, server);
  const allowed = await client.rpc(9, 0, 0, 0, 0, Buffer.from(`${IP}\0`));
  assert.equal(allowed.result, ipInt(IP));
  for (const host of ['console.local', 'localhost', '10.10.6.231', '10.010.6.230', '::ffff:10.10.6.230', `${IP}\0junk`])
    assert.equal((await client.rpc(9, 0, 0, 0, 0, Buffer.from(host))).error, 13);
  assert.deepEqual(server.attempts(), []);
});

test('malformed POSIX lengths and unsupported socket families fail closed', async t => {
  const server = await launch(t);
  const client = await ws(t, server);
  assert.equal((await client.rpc(1, 1, 10, 1)).error, 22);
  const short = message(6, 999, 1, 2, 9295, ipInt(IP), Buffer.from('bad'));
  short.writeUInt32LE(100, 24);
  client.send(short);
  assert.equal(parse(await client.next(buf => buf[0] === 128 && buf.readUInt32LE(4) === 999)).error, 22);
  const trailing = Buffer.concat([message(4, 1000, 1, 2, 9295, ipInt(IP)), Buffer.from('junk')]);
  client.send(trailing);
  assert.equal(parse(await client.next(buf => buf[0] === 128 && buf.readUInt32LE(4) === 1000)).error, 22);
  assert.deepEqual(server.attempts(), []);
});

test('all Home Proxy upgrade aliases are rejected in direct mode', async t => {
  const server = await launch(t);
  for (const route of ['/posix-agent', '/posix-agent-extra', '/posix-net/agent', '/posix-net/agent-extra', '/posix-net?agent=1', '/posix-net-extra?agent=1'])
    assert.equal((await ws(t, server, route)).status, 403, route);
  assert.deepEqual(server.attempts(), []);
});

test('unset mode keeps need_home_proxy, broad private relay, DNS and Home Proxy forwarding', async t => {
  const server = await launch(t, { hosts: '' });
  assert.equal((await server.api(IP)).body.error, 'need_home_proxy');
  const direct = await ws(t, server);
  await direct.rpc(1, 1, 2, 1);
  assert.equal((await direct.rpc(4, 1, 2, 80, ipInt('10.10.6.231'))).result, 0);
  assert.equal((await direct.rpc(9, 0, 0, 0, 0, Buffer.from('console.local'))).result, ipInt(IP));
  assert.ok(server.attempts().some(x => x.kind === 'dns'));
  const agent = await ws(t, server, '/posix-net?agent=1');
  assert.equal(agent.status, 101);
  const approved = await fetch(`${server.base}/api/proxy/approve`, { method: 'POST' });
  assert.equal(approved.status, 200);
  const piped = await ws(t, server);
  const open = await agent.next(buf => buf[0] === 1);
  const sid = open.readUInt32LE(4);
  const raw = message(4, 123, 9, 2, 80, ipInt('10.10.6.231'));
  piped.send(raw);
  const forwarded = await agent.next(buf => buf[0] === 3);
  assert.equal(forwarded.readUInt32LE(4), sid);
  assert.deepEqual(forwarded.subarray(16), raw);
});

test('unset mode retains UDP denied-connect bookkeeping and broadcast/multicast permissions', async t => {
  const server = await launch(t, { hosts: '' });
  const client = await ws(t, server);
  await client.rpc(1, 1, 2, 2);
  await client.rpc(4, 1, 2, 9295, ipInt(IP));
  assert.equal((await client.rpc(4, 1, 2, 9295, ipInt('8.8.8.8'))).error, 13);
  // Upstream remembers the denied peer. A following SEND is silently dropped.
  await client.rpc(5, 1, 0, 0, 0, Buffer.from('dropped'));
  assert.deepEqual(server.attempts(), []);
  for (const host of ['255.255.255.255', '224.0.0.1']) {
    await client.rpc(6, 1, 2, 9302, ipInt(host), Buffer.from('legacy permissions'));
    await client.next(buf => buf[0] === 129);
  }
  assert.equal(server.attempts().length, 2);
});
