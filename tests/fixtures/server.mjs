// Test process only. Translate logical console traffic to real loopback echo
// sockets, recording every attempted destination before the translation.
import net from 'node:net';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const targets = JSON.parse(process.env.CHIAKI_TEST_TARGETS);
if (process.env.CHIAKI_TEST_TRANSLATE === 'true') {
  const connect = net.connect;
  net.connect = function(options, ...args) {
    process.send({ kind: 'egress', protocol: 'tcp', host: options.host, port: options.port });
    return connect.call(this, { ...options, host: '127.0.0.1', port: targets.tcp }, ...args);
  };
  const createSocket = dgram.createSocket;
  dgram.createSocket = function(...args) {
    const socket = createSocket.apply(this, args);
    const send = socket.send;
    socket.send = function(payload, port, host, ...rest) {
      // Node re-enters send after the implicit first bind. That queued call
      // already has the translated loopback destination.
      if (host === '127.0.0.1' && [...Object.values(targets.udp), targets.rogue].includes(port))
        return send.call(this, payload, port, host, ...rest);
      process.send({ kind: 'egress', protocol: 'udp', host, port });
      return send.call(this, payload, targets.udp[port] || targets.rogue, '127.0.0.1', ...rest);
    };
    const emit = socket.emit;
    socket.emit = function(event, ...args) {
      if (event === 'message') {
        const info = args[1];
        const port = Object.keys(targets.udp).find(p => targets.udp[p] === info.port);
        args[1] = { ...info, address: port ? '10.10.6.230' : '10.10.6.231', port: port ? Number(port) : 9295 };
      }
      return emit.call(this, event, ...args);
    };
    return socket;
  };
  dns.lookup = async function(host) {
    process.send({ kind: 'dns', host });
    return { address: '10.10.6.230', family: 4 };
  };
}
const { startServers } = await import(pathToFileURL(path.join(process.env.CHIAKI_TEST_SOURCE, 'wasm/proxy/server.mjs')));
const server = await startServers();
process.send({ kind: 'ready', port: server.port });
