import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../guicheng-engine/test/match/', import.meta.url));
const tests = readdirSync(cwd).filter(name => name.endsWith('.test.js')).sort();
if (!tests.length) throw new Error('No regulation tests found');

// Each ruleset initializes its own simulation data in a fresh Node process.
for (const V of ['act3autochess-v3_1', 'act3autochess-v3_1u', 'act3autochess-v3_1f']) {
  console.log(V);
  const run = spawnSync(process.execPath, ['--test', ...tests], {
    cwd, stdio: 'inherit', env: { ...process.env, V },
  });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exitCode = 1;
}
