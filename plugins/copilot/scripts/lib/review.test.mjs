import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runReview } from './review.mjs';

const CONTEXT = { status: ' M lib/sum.mjs\n', diff: 'diff --git a/lib/sum.mjs b/lib/sum.mjs\n-  a + b\n+  a - b\n' };

function harness({ engineResult = { started: true, exitCode: 0, stdout: '', stderr: '' }, context = CONTEXT } = {}) {
  const calls = { engine: [], collect: [] };
  const engine = async (request) => {
    calls.engine.push(request);
    return engineResult;
  };
  const collect = async (request) => {
    calls.collect.push(request);
    return context;
  };
  return { calls, engine, collect };
}

const source = { PATH: '/bin', HOME: '/h', COPILOT_PLUGIN_BOUND_MS: '5000' };

test('a review starts one engine run in the workspace, handed the status and the diff in the prompt', async () => {
  const { calls, engine, collect } = harness();
  await runReview({ args: [], source, cwd: '/w', engine, collect });
  assert.equal(calls.engine.length, 1);
  assert.equal(calls.engine[0].cwd, '/w');
  assert.equal(calls.engine[0].source, source);
  assert.deepEqual(calls.collect[0], { cwd: '/w', source });
  const prompt = calls.engine[0].argv[calls.engine[0].argv.indexOf('-p') + 1];
  assert.ok(prompt.includes(CONTEXT.status));
  assert.ok(prompt.includes(CONTEXT.diff));
});

test('the model, effort and cap the caller names reach the engine as written', async () => {
  const { calls, engine, collect } = harness();
  await runReview({ args: ['--uncommitted', '--model', 'gpt-x', '--effort', 'high', '--cap', '10'], source, cwd: '/w', engine, collect });
  const { argv } = calls.engine[0];
  assert.equal(argv[argv.indexOf('--model') + 1], 'gpt-x');
  assert.equal(argv[argv.indexOf('--reasoning-effort') + 1], 'high');
  assert.equal(argv[argv.indexOf('--max-ai-credits') + 1], '10');
});

test('the engine waits no longer than the bound the environment states', async () => {
  const { calls, engine, collect } = harness();
  await runReview({ args: [], source, cwd: '/w', engine, collect });
  assert.equal(calls.engine[0].timeoutMs, 5000);
});

test('an engine that is not installed fails the review in plain words, with no run', async () => {
  const { engine, collect } = harness({ engineResult: { started: false, exitCode: null, stdout: '', stderr: '' } });
  await assert.rejects(runReview({ args: [], source, cwd: '/w', engine, collect }), /copilot is not installed/);
});

test('an engine that exits non-zero fails the review with its own message', async () => {
  const { engine, collect } = harness({ engineResult: { started: true, exitCode: 1, stdout: '', stderr: 'Error: refused\n' } });
  await assert.rejects(runReview({ args: [], source, cwd: '/w', engine, collect }), /Error: refused/);
});

test('a bad option fails before git or the engine is touched', async () => {
  const { calls, engine, collect } = harness();
  await assert.rejects(runReview({ args: ['--yolo'], source, cwd: '/w', engine, collect }), /unknown review option/);
  assert.equal(calls.engine.length + calls.collect.length, 0);
});

test('a finished review says so and claims nothing the engine did not report', async () => {
  const { engine, collect } = harness();
  assert.equal(await runReview({ args: [], source, cwd: '/w', engine, collect }), 'Review finished.\n');
});
