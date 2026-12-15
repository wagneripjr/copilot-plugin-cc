#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ciDir = dirname(fileURLToPath(import.meta.url));
const root = dirname(ciDir);

const suites = readdirSync(ciDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && /^test-.*\.mjs$/.test(entry.name))
  .map((entry) => relative(root, join(ciDir, entry.name)))
  .sort();

let passed = 0;
let failed = 0;

for (const suite of suites) {
  console.log(`=== SUITE: ${suite} ===`);
  const run = spawnSync(process.execPath, [suite], { cwd: root, stdio: 'inherit', env: process.env });
  if (run.status === 0 && run.signal === null && run.error === undefined) {
    passed += 1;
  } else {
    failed += 1;
  }
}

console.log(`=== RUN-ALL: ${passed} passed, ${failed} failed ===`);
const ok = failed === 0 && suites.length > 0;
console.log(ok ? 'ALL SUITES PASSED' : `SOME SUITES FAILED (${failed})`);
process.exit(ok ? 0 : 1);
