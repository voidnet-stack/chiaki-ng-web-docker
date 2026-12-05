import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.env.CHIAKI_TEST_SOURCE;
const source = fs.readFileSync(path.join(root, 'wasm/www/app.js'), 'utf8');
const start = source.indexOf('async function testAddHostPorts() {');
const end = source.indexOf('\nfunction ', start + 1);
assert.ok(start >= 0 && end > start);
const fn = source.slice(start, end);
const en = JSON.parse(fs.readFileSync(path.join(root, 'wasm/www/i18n/en.json'), 'utf8'));
const fr = JSON.parse(fs.readFileSync(path.join(root, 'wasm/www/i18n/fr.json'), 'utf8'));

for (const [name, body, ready, textKey] of [
  ['allowed', { directLan: true, via: 'lan', ports: [{ port: 9295, proto: 'tcp', status: 'open' }] }, true, 'add.portcheckOk'],
  ['denied', { error: 'direct_lan_denied', ports: [] }, false, 'add.portcheckDeniedLan'],
  ['unreachable', { directLan: true, via: 'lan', ports: [{ port: 9295, proto: 'tcp', status: 'closed' }] }, false, 'add.portcheckWarnLan'],
  ['default WAN', { via: 'wan', ports: [{ port: 9295, proto: 'tcp', status: 'closed' }] }, false, 'add.portcheckWarn']
]) {
  test(`registration form ${name} portcheck updates the add-console gate and message`, async () => {
    const nodes = { 'add-host': { value: '10.10.6.230' }, 'add-portcheck': { textContent: 'Test' },
      'add-portcheck-out': { innerHTML: '', classList: { remove() {} } } };
    const context = vm.createContext({
      $: id => nodes[id], t: key => en[key], escapeHtml: x => x, looksLikeIpv6: () => false,
      syncAddOkButton() {}, cloud: {}, cloudRequest: async () => ({ ok: true, body }),
      addPortcheckOk: false, addPortcheckHost: ''
    });
    await vm.runInContext(`${fn}\ntestAddHostPorts()`, context);
    assert.equal(context.addPortcheckOk, ready);
    assert.equal(context.addPortcheckHost, ready ? '10.10.6.230' : '');
    assert.ok(nodes['add-portcheck-out'].innerHTML.includes(en[textKey]));
    assert.equal(typeof fr['add.portcheckDeniedLan'], 'string');
    assert.equal(typeof fr['add.portcheckWarnLan'], 'string');
  });
}
