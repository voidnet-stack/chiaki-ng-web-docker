// Native container-network test: no destination translation or socket mocks.
import net from 'node:net';
import dgram from 'node:dgram';
import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ws, ipInt, parse, wait } from './helpers.mjs';

if (process.argv[2] === 'console') {
  const bind = process.argv[3] || '0.0.0.0';
  const events = [];
  for (const port of [80, 9295, 9296]) {
    net.createServer(socket => {
      events.push({ protocol: 'tcp', port });
      socket.on('data', data => socket.write(data));
      socket.on('error', () => {});
    }).listen(port, bind);
  }
  for (const port of [80, 987, 9295, 9296, 9297, 9302]) {
    const socket = dgram.createSocket('udp4');
    socket.on('message', (data, peer) => {
      events.push({ protocol: 'udp', port });
      socket.send(data, peer.port, peer.address);
    });
    socket.bind(port, bind);
  }
  http.createServer((req, res) => { res.end(JSON.stringify(events)); }).listen(8081, bind);
} else if (process.argv[2] === 'probe') {
  test('production proxy uses real TCP/UDP only to the approved console and ports', async t => {
    const [base, host, denied] = process.argv.slice(3);
    const url = new URL(base);
    const res = await fetch(`${base}/api/portcheck`, { method: 'POST', body: JSON.stringify({ host }) });
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.via, 'lan');
    const client = await ws(t, { hostname: url.hostname, port: Number(url.port) });
    assert.equal(client.status, 101);
    await client.rpc(1, 1, 2, 1);
    assert.equal((await client.rpc(4, 1, 2, 9295, ipInt(host))).result, 0);
    await client.rpc(5, 1, 0, 0, 0, Buffer.from('tcp fixture'));
    assert.equal(parse(await client.next(buf => buf[0] === 129)).payload.toString(), 'tcp fixture');
    await client.rpc(2, 1);
    for (const port of [987, 9295, 9296, 9297, 9302]) {
      await client.rpc(1, port, 2, 2);
      await client.rpc(6, port, 2, port, ipInt(host), Buffer.from(`udp ${port}`));
      assert.equal(parse(await client.next(buf => buf[0] === 129)).payload.toString(), `udp ${port}`);
      await client.rpc(2, port);
    }
    for (const [target, port] of [[host, 80], [host, 9296], [denied, 9295]]) {
      await client.rpc(1, 2, 2, 1);
      assert.equal((await client.rpc(4, 2, 2, port, ipInt(target))).error, 13);
      await client.rpc(2, 2);
    }
    for (const [target, port] of [[host, 80], [denied, 9295]]) {
      assert.equal((await client.rpc(6, 3, 2, port, ipInt(target), Buffer.from('forbidden'))).error, 13);
    }
    await wait(100);
    const events = await (await fetch(`http://${host}:8081`)).json();
    assert.deepEqual(events.filter(x => x.protocol === 'tcp'), [{ protocol: 'tcp', port: 9295 }, { protocol: 'tcp', port: 9295 }]);
    assert.deepEqual(events.filter(x => x.protocol === 'udp').map(x => x.port).sort((a,b) => a-b), [987, 9295, 9296, 9297, 9302]);
    assert.deepEqual(await (await fetch(`http://${denied}:8081`)).json(), []);
  });
} else throw new Error('Usage: container-smoke.mjs console | probe BASE_URL ALLOWED_IP DENIED_IP');
