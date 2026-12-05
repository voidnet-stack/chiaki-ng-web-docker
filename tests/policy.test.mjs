import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { createDirectLanPolicy: policy } = await import(pathToFileURL(path.join(process.env.CHIAKI_TEST_SOURCE, 'wasm/proxy/direct-lan.mjs')));
const ip = '10.10.6.230';

test('unset and empty values retain the upstream policy', () => {
  for (const value of [undefined, null, '', '  ']) assert.equal(policy(value).enabled, false);
});
test('individual RFC1918 consoles, whitespace and duplicates', () => {
  const p = policy(` ${ip}, 172.16.0.1,192.168.1.2,${ip} `);
  assert.equal(p.count, 3);
  for (const host of [ip, '172.16.0.1', '192.168.1.2']) assert.equal(p.allowsHost(host), true);
  assert.equal(p.allowsHost('10.10.6.231'), false);
});
test('invalid configuration fails closed, including mixed valid/invalid entries', () => {
  for (const value of ['*', '10.0.0.0/8', 'console.local', 'localhost', '127.0.0.1', '0.0.0.0',
    '169.254.169.254', '100.64.0.1', '8.8.8.8', '224.0.0.1', '255.255.255.255', '172.15.1.2',
    '172.32.1.2', '192.169.1.2', '10.10.6.0', '10.10.6.255', '10.10.6.999', '10.010.6.230',
    '::1', '::ffff:10.10.6.230', '10.10.6.230:9295', '0x0a0a06e6', '168429286', '10.6.230',
    ',', `${ip},`, `,${ip}`, `${ip},,${ip}`, `${ip},localhost`]) {
    assert.throws(() => policy(value), /CHIAKI_DIRECT_LAN_HOSTS/, value);
  }
});
test('protocol-specific port matrix and exact IP matching', () => {
  const p = policy(ip);
  for (const port of [0, 22, 80, 443, 987, 9295, 9296, 9297, 9302, 65535, 65536, -1, 9295.1, '9295', null, undefined]) {
    assert.equal(p.allows(ip, port, 'tcp'), port === 9295, `tcp ${port}`);
    assert.equal(p.allows(ip, port, 'udp'), [987, 9295, 9296, 9297, 9302].includes(port), `udp ${port}`);
    assert.equal(p.allows(ip, port, 'icmp'), false);
    for (const host of ['10.10.6.231', '127.0.0.1', '255.255.255.255', '224.0.0.1', '8.8.8.8',
      '10.010.6.230', '::ffff:10.10.6.230', `${ip}\0`, ` ${ip}`, `${ip}:9295`])
      assert.equal(p.allows(host, port, 'udp'), false, host);
  }
});
