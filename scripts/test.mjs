import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceArg = process.argv.indexOf('--source');
if (sourceArg < 0 || !process.argv[sourceArg + 1])
  throw new Error('Usage: node scripts/test.mjs --source /path/to/upstream [--apply]');
const source = path.resolve(process.argv[sourceArg + 1]);
if (process.argv.includes('--apply')) {
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
  if (revision !== '70669b47a16376768001db229e3e8c3baf3e5238')
    throw new Error(`Unreviewed upstream revision: ${revision}`);
  const patch = path.join(root, 'patches/0001-direct-lan-allowlist.patch');
  execFileSync('git', ['apply', '--check', '--whitespace=error-all', patch], { cwd: source, stdio: 'inherit' });
  execFileSync('git', ['apply', '--whitespace=error-all', patch], { cwd: source, stdio: 'inherit' });
}
const tests = fs.readdirSync(path.join(root, 'tests')).filter(x => x.endsWith('.test.mjs'));
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...tests.map(x => path.join(root, 'tests', x))], {
  stdio: 'inherit', env: { ...process.env, CHIAKI_TEST_SOURCE: source }
});
process.exit(result.status ?? 1);
