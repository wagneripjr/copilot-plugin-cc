import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runReview } from './review.mjs';

const CONTEXT = { status: ' M lib/sum.mjs\n', diff: 'diff --git a/lib/sum.mjs b/lib/sum.mjs\n-  a + b\n+  a - b\n' };
const RUNNING = { id: 'j1', state: 'running' };
const WORKING = { id: 'j1', state: 'running', engineStartedAt: '2026-01-01T00:00:00.000Z' };
const SUCCEEDED = { id: 'j1', state: 'succeeded', engineStartedAt: '2026-01-01T00:00:00.000Z' };

function harness({ context = CONTEXT, states = [SUCCEEDED] } = {}) {
  const calls = { create: [], start: [], collect: [], read: 0 };
  const collect = async (request) => {
    calls.collect.push(request);
    return context;
  };
  const createJob = (request) => {
    calls.create.push(request);
    return { id: 'j1' };
  };
  const startWorker = (request) => {
    calls.start.push(request);
  };
  const readJob = () => {
    const record = states[Math.min(calls.read, states.length - 1)];
    calls.read += 1;
    return record;
  };
  return { calls, collect, create: createJob, start: startWorker, read: readJob, pollMs: 2 };
}

const source = { PATH: '/bin', HOME: '/h', COPILOT_PLUGIN_BOUND_MS: '5000', CLAUDE_PLUGIN_DATA: '/data' };
const run = (args, deps, environment = source, readStdin) => runReview({ args, source: environment, cwd: '/w', ...(readStdin ? { readStdin } : {}), ...deps });
const promptOf = (call) => call.request.argv[call.request.argv.indexOf('-p') + 1];

test('a review makes one job in the store, handed the status and the diff in the engine prompt, and starts its worker', async () => {
  const deps = harness();
  await run([], deps);
  assert.equal(deps.calls.create.length, 1);
  assert.equal(deps.calls.create[0].root, '/data');
  assert.equal(deps.calls.create[0].workspace, '/w');
  assert.equal(deps.calls.create[0].request.cwd, '/w');
  assert.deepEqual(deps.calls.collect[0], { cwd: '/w', source, target: { kind: 'uncommitted' } });
  const prompt = promptOf(deps.calls.create[0]);
  assert.ok(prompt.includes(CONTEXT.status));
  assert.ok(prompt.includes(CONTEXT.diff));
  assert.deepEqual(deps.calls.start, [{ jobId: 'j1', source }]);
});

test('the model, effort and cap the caller names reach the engine argv as written', async () => {
  const deps = harness();
  await run(['--uncommitted', '--model', 'gpt-x', '--effort', 'high', '--cap', '10'], deps);
  const { argv } = deps.calls.create[0].request;
  assert.equal(argv[argv.indexOf('--model') + 1], 'gpt-x');
  assert.equal(argv[argv.indexOf('--reasoning-effort') + 1], 'high');
  assert.equal(argv[argv.indexOf('--max-ai-credits') + 1], '10');
});

test('a foreground review that finishes prints the same text as its result, the findings after the job and state lines', async () => {
  const answer = '- finding one\n\n  kept  \n';
  const deps = harness({ states: [RUNNING, WORKING, { ...SUCCEEDED, findings: answer }] });
  assert.equal(await run([], deps), `job: j1\nstate: succeeded\n${answer}`);
});

test('a foreground review that finished with no final answer says its findings are unreported', async () => {
  const deps = harness({ states: [SUCCEEDED] });
  assert.equal(await run([], deps), 'job: j1\nstate: succeeded\nfindings: unreported\n');
});

test('a background review hands back its job id as soon as the engine has produced its first line, and does not wait for the end', async () => {
  const deps = harness({ states: [RUNNING, RUNNING, WORKING] });
  assert.equal(await run(['--background'], deps), 'job: j1\n');
  assert.equal(deps.calls.read, 3);
});

test('a foreground review still running at the bound hands back its job id and the still-running line', async () => {
  const deps = harness({ states: [WORKING] });
  const output = await run([], deps, { ...source, COPILOT_PLUGIN_BOUND_MS: '60' });
  assert.deepEqual(output.split('\n'), ['job: j1', 'still running: j1', '']);
});

test('a background review whose engine never speaks is handed back at the bound too', async () => {
  const deps = harness({ states: [RUNNING] });
  const output = await run(['--background'], deps, { ...source, COPILOT_PLUGIN_BOUND_MS: '60' });
  assert.equal(output, 'job: j1\n');
});

test('an engine that ends the job failed fails the review with its own message', async () => {
  const deps = harness({ states: [RUNNING, { id: 'j1', state: 'failed', error: 'Error: refused' }] });
  await assert.rejects(run([], deps), (error) => /Error: refused/.test(error.message) && error.output === 'job: j1\nstate: failed\nerror: Error: refused\n');
});

test('a foreground review whose job is read as cancelled during the wait ends the wait at once with the cancelled view the result read gives', async () => {
  const deps = harness({ states: [WORKING, { id: 'j1', state: 'cancelled' }] });
  const started = Date.now();
  const output = await run([], deps);
  assert.equal(output, 'job: j1\nstate: cancelled\n');
  assert.equal(deps.calls.read, 2);
  assert.ok(Date.now() - started < 1000);
});

test('a background review whose job is read as cancelled before the engine spoke hands back the cancelled view too', async () => {
  const deps = harness({ states: [{ id: 'j1', state: 'cancelled' }] });
  assert.equal(await run(['--background'], deps), 'job: j1\nstate: cancelled\n');
});

test('a background review whose engine failed before it spoke fails the review too', async () => {
  const deps = harness({ states: [{ id: 'j1', state: 'failed', error: 'copilot is not installed or not on PATH' }] });
  await assert.rejects(run(['--background'], deps), /copilot is not installed/);
});

test('a review with no plugin data directory is refused before any job or engine exists', async () => {
  const deps = harness();
  await assert.rejects(run([], deps, { PATH: '/bin' }), /CLAUDE_PLUGIN_DATA/);
  assert.equal(deps.calls.create.length + deps.calls.start.length, 0);
});

test('a bad option fails before git or the job store is touched', async () => {
  const deps = harness();
  await assert.rejects(run(['--yolo'], deps), /unknown review option/);
  assert.equal(deps.calls.create.length + deps.calls.collect.length, 0);
});

test('a bad bound fails before git or the job store is touched', async () => {
  const deps = harness();
  await assert.rejects(run([], deps, { ...source, COPILOT_PLUGIN_BOUND_MS: 'soon' }), /COPILOT_PLUGIN_BOUND_MS/);
  assert.equal(deps.calls.create.length + deps.calls.collect.length, 0);
});

test('no uncommitted change and no named target is refused as nothing to review, before any job or worker exists', async () => {
  const deps = harness({ context: { status: '', diff: '' } });
  await assert.rejects(run([], deps), /nothing to review/i);
  assert.equal(deps.calls.create.length + deps.calls.start.length, 0);
});

test('a base ref reaches the prompt as written with the log of the commits after it', async () => {
  const deps = harness({ context: { status: '', log: 'abc123 a later commit\n', diff: 'diff body\n' } });
  await run(['--base', 'release-1'], deps);
  assert.deepEqual(deps.calls.collect[0].target, { kind: 'base-ref', ref: 'release-1' });
  const prompt = promptOf(deps.calls.create[0]);
  assert.ok(prompt.includes('release-1'));
  assert.ok(prompt.includes('abc123 a later commit'));
  assert.ok(prompt.includes('diff body'));
});

test('a base ref review of a clean workspace still runs, because the target is named', async () => {
  const deps = harness({ context: { status: '', log: 'abc123 c\n', diff: '' } });
  await run(['--base', 'release-1'], deps);
  assert.equal(deps.calls.start.length, 1);
});

test('named files reach the prompt with their path and their content', async () => {
  const deps = harness({ context: { files: [{ path: 'lib/a.mjs', content: 'const a = 1;\n' }, { path: 'docs/b.md', content: 'bee\n' }] } });
  await run(['--file', 'lib/a.mjs', '--file', 'docs/b.md'], deps);
  const prompt = promptOf(deps.calls.create[0]);
  for (const text of ['lib/a.mjs', 'const a = 1;', 'docs/b.md', 'bee']) assert.ok(prompt.includes(text), text);
});

async function withDirectories(runWith) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'review-directories-')));
  try {
    mkdirSync(join(base, 'sibling'));
    mkdirSync(join(base, 'other'));
    writeFileSync(join(base, 'a-file'), 'x');
    symlinkSync(join(base, 'sibling'), join(base, 'link'));
    await runWith(base);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const addedIn = (argv) => argv.flatMap((token, i) => (token === '--add-dir' ? [argv[i + 1]] : []));

test('each directory the caller names reaches the engine once by its real path, and the job request records the set', () =>
  withDirectories(async (base) => {
    const deps = harness();
    await run(['--add-dir', join(base, 'sibling'), '--add-dir', join(base, 'link'), '--add-dir', join(base, 'other')], deps);
    const { request } = deps.calls.create[0];
    assert.deepEqual(addedIn(request.argv), [join(base, 'sibling'), join(base, 'other')]);
    assert.deepEqual(request.directories, [join(base, 'sibling'), join(base, 'other')]);
  }));

test('a review naming no directory records none and gives the engine none', async () => {
  const deps = harness();
  await run([], deps);
  assert.deepEqual(addedIn(deps.calls.create[0].request.argv), []);
  assert.deepEqual(deps.calls.create[0].request.directories, []);
});

test('a review with --instruction-stdin puts the caller\'s instruction under its own heading at the start of the context and changes nothing else', async () => {
  const plain = harness();
  await run([], plain);
  const instructed = harness();
  const reads = [];
  const readStdin = async () => {
    reads.push(instructed.calls.collect.length);
    return 'check the cache  \n\nand the TTL  \n';
  };
  await run(['--instruction-stdin'], instructed, source, readStdin);
  const without = plain.calls.create[0].request.argv;
  const withIt = instructed.calls.create[0].request.argv;
  const at = without.indexOf('-p') + 1;
  const lines = without[at].split('\n');
  const expected = [...lines.slice(0, 3), "Caller's instruction:", 'check the cache  \n\nand the TTL  ', '', ...lines.slice(3)].join('\n');
  assert.equal(withIt[at], expected);
  assert.deepEqual(withIt.filter((_, i) => i !== at), without.filter((_, i) => i !== at));
  assert.deepEqual(reads, [0]);
});

test('a review whose instruction is empty or holds a NUL is refused before git, a job or an engine exists', async () => {
  for (const [text, pattern] of [['', /empty/], ['\n', /empty/], ['a\0b\n', /NUL/]]) {
    const deps = harness();
    await assert.rejects(run(['--instruction-stdin'], deps, source, async () => text), (error) => error.message.includes('--instruction-stdin') && pattern.test(error.message));
    assert.equal(deps.calls.create.length + deps.calls.start.length + deps.calls.collect.length, 0);
  }
});

test('a review without --instruction-stdin never reads standard input', async () => {
  const deps = harness();
  await run([], deps, source, async () => {
    throw new Error('standard input was read');
  });
  assert.equal(deps.calls.create.length, 1);
});

test('a named path that is missing or is a file is refused naming it, before git, a job or an engine exists', () =>
  withDirectories(async (base) => {
    for (const path of [join(base, 'missing'), join(base, 'a-file')]) {
      const deps = harness();
      await assert.rejects(run(['--add-dir', join(base, 'sibling'), '--add-dir', path], deps), (error) => error.message.includes(path));
      assert.equal(deps.calls.create.length + deps.calls.start.length + deps.calls.collect.length, 0);
    }
  }));
