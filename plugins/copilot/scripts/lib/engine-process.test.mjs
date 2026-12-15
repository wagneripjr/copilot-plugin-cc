import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { startEngine } from './engine-process.mjs';

function withEngine(body, run) {
  const directory = mkdtempSync(join(tmpdir(), 'engine-process-'));
  const path = join(directory, 'copilot');
  writeFileSync(path, `#!${process.execPath}\n${body}\n`);
  chmodSync(path, 0o755);
  return run(directory).finally(() => rmSync(directory, { recursive: true, force: true }));
}

const nodeDirectory = dirname(process.execPath);

test('the engine is found on the caller PATH and reports its output and exit code', () =>
  withEngine('process.stdout.write(JSON.stringify(process.argv.slice(2))); process.stderr.write("warn"); process.exitCode = 3;', async (directory) => {
    const result = await startEngine({ argv: ['config', 'fusionTier'], source: { PATH: `${directory}:${nodeDirectory}` }, cwd: directory });
    assert.equal(result.started, true);
    assert.equal(result.exitCode, 3);
    assert.equal(result.stdout, '["config","fusionTier"]');
    assert.equal(result.stderr, 'warn');
  }));

test('the engine starts with the allowlisted environment and nothing of the calling session', () =>
  withEngine('process.stdout.write(JSON.stringify(Object.keys(process.env).filter((name) => !name.startsWith("__CF"))));', async (directory) => {
    const source = { PATH: `${directory}:${nodeDirectory}`, HOME: '/h', GH_TOKEN: 'secret', CLAUDE_PLUGIN_ROOT: '/p', LC_ALL: 'C' };
    const result = await startEngine({ argv: [], source, cwd: directory });
    assert.deepEqual(JSON.parse(result.stdout).sort(), ['HOME', 'LC_ALL', 'PATH']);
  }));

test('an engine absent from PATH is reported as not started, not as a failure to read', async () => {
  const result = await startEngine({ argv: ['--version'], source: { PATH: tmpdir() }, cwd: tmpdir() });
  assert.equal(result.started, false);
  assert.equal(result.exitCode, null);
});

test('an engine that outlives its time limit is stopped and reported as timed out', () =>
  withEngine('setInterval(() => {}, 1000);', async (directory) => {
    const result = await startEngine({ argv: [], source: { PATH: `${directory}:${nodeDirectory}` }, cwd: directory, timeoutMs: 200 });
    assert.equal(result.started, true);
    assert.equal(result.timedOut, true);
    assert.equal(result.exitCode, null);
  }));
