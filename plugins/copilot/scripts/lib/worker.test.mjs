import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createJob, jobDirectory, readJob, readRequest, updateJob } from './job-store.mjs';
import { runWorker, startWorker, stillRunningLine } from './worker.mjs';

const nodeDirectory = dirname(process.execPath);

async function withJob({ engine, request = {} }, run) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'worker-')));
  const bin = join(base, 'bin');
  const root = join(base, 'data');
  const workspace = join(base, 'workspace');
  mkdirSync(bin);
  mkdirSync(workspace);
  if (engine !== null) {
    writeFileSync(join(bin, 'copilot'), `#!${process.execPath}\n${engine}\n`);
    chmodSync(join(bin, 'copilot'), 0o755);
  }
  const source = { PATH: `${bin}:${nodeDirectory}`, HOME: base, CLAUDE_PLUGIN_DATA: root, CLAUDE_CODE_SESSION_ID: 'session-secret' };
  const extra = typeof request === 'function' ? request(base) : request;
  const job = createJob({ root, workspace, request: { argv: ['-p', 'x'], cwd: workspace, ...extra } });
  try {
    await run({ job, root, source, workspace });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('the still-running line is the fixed text the forwarding subagent waits on', () => {
  assert.equal(stillRunningLine('abc123'), 'still running: abc123');
});

test('an engine that exits zero ends the job succeeded, with its pid, its first line time and its stream kept', () =>
  withJob({ engine: 'process.stdout.write("{\\"type\\":\\"session.start\\"}\\n{\\"type\\":\\"result\\"}\\n");' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal(typeof read.enginePid, 'number');
    assert.match(read.engineStartedAt, /^\d{4}-/);
    assert.match(read.endedAt, /^\d{4}-/);
    assert.equal(readFileSync(join(jobDirectory({ root, id: job.id }), 'stream.jsonl'), 'utf8'), '{"type":"session.start"}\n{"type":"result"}\n');
  }));

test('the engine is started with the argv and the working directory the request holds', () =>
  withJob({ engine: 'process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }) + "\\n");' }, async ({ job, root, source, workspace }) => {
    await runWorker({ jobId: job.id, source });
    const line = JSON.parse(readFileSync(join(jobDirectory({ root, id: job.id }), 'stream.jsonl'), 'utf8'));
    assert.deepEqual(line.argv.slice(0, 2), ['-p', 'x']);
    assert.equal(line.cwd, workspace);
  }));

test('an engine that exits non-zero ends the job failed with its own message', () =>
  withJob({ engine: 'process.stderr.write("Error: refused\\n"); process.exitCode = 1;' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.equal(read.error, 'Error: refused');
    assert.equal(read.engineStartedAt ?? null, null);
  }));

test('an engine that is not installed ends the job failed in plain words', () =>
  withJob({ engine: null }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.match(read.error, /copilot is not installed/);
  }));

test('the engine gets the allowlisted environment and nothing of the calling session or the store', () =>
  withJob({ engine: 'process.stdout.write(JSON.stringify(Object.keys(process.env).filter((name) => !name.startsWith("__CF"))) + "\\n");' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const names = JSON.parse(readFileSync(join(jobDirectory({ root, id: job.id }), 'stream.jsonl'), 'utf8'));
    assert.ok(names.includes('PATH'));
    assert.ok(!names.includes('CLAUDE_PLUGIN_DATA'));
    assert.ok(!names.includes('CLAUDE_CODE_SESSION_ID'));
  }));

test('a detached worker ends the job on its own, with no caller waiting on it', () =>
  withJob({ engine: 'process.stdout.write("{}\\n");' }, async ({ job, root, source }) => {
    startWorker({ jobId: job.id, source });
    const end = Date.now() + 10_000;
    while (readJob({ root, id: job.id }).state === 'running' && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(readJob({ root, id: job.id }).state, 'succeeded');
    assert.ok(existsSync(jobDirectory({ root, id: job.id })));
  }));

test('an engine that exits zero has the final answer of its stream stored as the job findings', () =>
  withJob({ engine: 'for (const e of [{ type: "assistant.message", data: { content: "thinking", phase: "commentary" } }, { type: "assistant.message", data: { content: "the answer\\n", phase: "final_answer" } }, { type: "result", data: {} }]) process.stdout.write(JSON.stringify(e) + "\\n");' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    assert.equal(readJob({ root, id: job.id }).findings, 'the answer\n');
  }));

test('an engine that exits zero with no assistant message leaves the job with no findings', () =>
  withJob({ engine: 'process.stdout.write("{\\"type\\":\\"result\\"}\\n");' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal('findings' in read, false);
  }));

test('a failed engine run stores no findings even when its stream held an answer', () =>
  withJob({ engine: 'process.stdout.write(JSON.stringify({ type: "assistant.message", data: { content: "partial" } }) + "\\n"); process.stderr.write("boom\\n"); process.exitCode = 1;' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.equal('findings' in read, false);
  }));

test('the engine is asked to write its usage file into the job own directory, once, after the request argv', () =>
  withJob({ engine: 'process.stdout.write(JSON.stringify(process.argv.slice(2)) + "\\n");' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const argv = JSON.parse(readFileSync(join(jobDirectory({ root, id: job.id }), 'stream.jsonl'), 'utf8'));
    assert.deepEqual(argv, ['-p', 'x', '--usage-output-file', join(jobDirectory({ root, id: job.id }), 'usage.json')]);
  }));

const REPORTING_ENGINE = `
const { writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const argv = process.argv.slice(2);
const usagePath = argv[argv.indexOf('--usage-output-file') + 1];
const session = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const folder = join(process.env.COPILOT_HOME, 'session-state', session);
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, 'events.jsonl'), JSON.stringify({ type: 'session.start', data: { context: { cwd: process.cwd() } } }) + '\\n');
writeFileSync(usagePath, JSON.stringify({ totalNanoAiu: 2500000000, currentModel: 'pinned-m', tokenDetails: { input: { tokenCount: 1 }, cache_read: { tokenCount: 2 }, cache_write: { tokenCount: 3 }, output: { tokenCount: 4 } } }));
for (const e of [{ type: 'session.start', data: {} }, { type: 'assistant.message', data: { content: 'ok', phase: 'final_answer' } }, { type: 'result', sessionId: session, exitCode: 0 }]) process.stdout.write(JSON.stringify(e) + '\\n');
`;

test('a finished run stores the report the engine own output gives: session, record, model, tier, credits and tokens', () =>
  withJob({ engine: REPORTING_ENGINE }, async ({ job, root, source, workspace }) => {
    const home = join(workspace, '..', 'copilot-home');
    await runWorker({ jobId: job.id, source: { ...source, COPILOT_HOME: home } });
    assert.deepEqual(readJob({ root, id: job.id }).report, {
      session: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      record: join(home, 'session-state', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'),
      model: 'pinned-m',
      tier: 'unreported',
      credits: '2.5',
      tokens: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 },
    });
  }));

test('a finished run whose engine reported nothing stores every value as unreported', () =>
  withJob({ engine: 'process.stdout.write("{}\\n");' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    assert.deepEqual(readJob({ root, id: job.id }).report, {
      session: 'unreported',
      record: 'unreported',
      model: 'unreported',
      tier: 'unreported',
      credits: 'unreported',
      tokens: 'unreported',
    });
  }));

test('a failed run stores no report', () =>
  withJob({ engine: 'process.stderr.write("boom\\n"); process.exitCode = 1;' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    assert.equal('report' in readJob({ root, id: job.id }), false);
  }));

const ANSWERING = 'process.stdout.write(JSON.stringify({ type: "assistant.message", data: { content: "ok", phase: "final_answer" } }) + "\\n");';

const WRITING_A_NOTE = `require("node:fs").writeFileSync("engine-note.txt", "x"); ${ANSWERING}`;

test('an engine that exits zero after writing a file in the workspace ends the job succeeded, with no error', () =>
  withJob({ engine: WRITING_A_NOTE }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal(read.exitCode, 0);
    assert.equal('error' in read, false);
  }));

test('an engine that exits zero after writing a file in the workspace keeps its findings and report', () =>
  withJob({ engine: WRITING_A_NOTE }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.findings, 'ok');
    assert.equal(typeof read.report, 'object');
  }));

test('an engine that exits zero after writing a file in the workspace warns with the fingerprint entries', () =>
  withJob({ engine: WRITING_A_NOTE }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    assert.deepEqual(readJob({ root, id: job.id }).warnings, ['engine-note.txt was added']);
  }));

const GIT_IDENTITY = { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.test', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

function inRepository(base) {
  const workspace = join(base, 'workspace');
  const git = (...args) => execFileSync('git', args, { cwd: workspace, env: { PATH: process.env.PATH, ...GIT_IDENTITY } });
  git('init', '-q', '-b', 'master');
  git('commit', '-q', '--allow-empty', '-m', 'first');
  return {};
}

test('an engine that moves a branch in a repository workspace ends the job succeeded, warning with the branch entry', () =>
  withJob({ engine: `const fs = require("node:fs"); fs.copyFileSync(".git/refs/heads/master", ".git/refs/heads/second"); ${ANSWERING}`, request: inRepository }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source: { ...source, PATH: `${source.PATH}:${process.env.PATH}` } });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal(read.findings, 'ok');
    assert.deepEqual(read.warnings, ['branch second added']);
  }));

test('an engine that leaves the workspace as it found it ends the job succeeded and stores no warnings key', () =>
  withJob({ engine: 'process.stdout.write("{}\\n");' }, async ({ job, root, source, workspace }) => {
    writeFileSync(join(workspace, 'kept.txt'), 'kept');
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal('warnings' in read, false);
  }));

test('an engine that exits non-zero after writing a file in the workspace still ends the job failed with its own message and no warnings', () =>
  withJob({ engine: 'require("node:fs").writeFileSync("engine-note.txt", "x"); process.stderr.write("Error: refused\\n"); process.exitCode = 1;' }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.equal(read.error, 'Error: refused');
    assert.equal('warnings' in read, false);
  }));

test('a workspace that cannot be read after the review ends the job failed with no warnings', () =>
  withJob({ engine: `require("node:fs").rmSync(process.cwd(), { recursive: true, force: true }); ${ANSWERING}` }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.match(read.error, /could not be read after the review/);
    assert.equal('warnings' in read, false);
  }));

test('a workspace that cannot be read before the review ends the job failed and never starts the engine', () =>
  withJob({ engine: 'process.stdout.write("{}\\n");', request: { cwd: '/nonexistent-review-workspace' } }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.match(read.error, /nonexistent-review-workspace/);
    assert.equal(read.enginePid ?? null, null);
  }));

const WRITING_INTO_DIRECTORY = 'const { join } = require("node:path"); const directory = process.argv[process.argv.indexOf("--add-dir") + 1]; require("node:fs").writeFileSync(join(directory, "engine-added.txt"), "x"); process.stdout.write("{}\\n");';

function namingDirectory(base) {
  const directory = join(base, 'sibling');
  mkdirSync(directory);
  writeFileSync(join(directory, 'kept.txt'), 'kept');
  return { argv: ['-p', 'x', '--add-dir', directory], directories: [directory] };
}

test('an engine that writes a file in a directory it was let read ends the job succeeded, warning with the directory-prefixed entry', () =>
  withJob({ engine: WRITING_INTO_DIRECTORY, request: namingDirectory }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal(typeof read.report, 'object');
    assert.deepEqual(read.warnings, [`${readRequest({ root, id: job.id }).directories[0]}: engine-added.txt was added`]);
  }));

test('an engine that changes a file in a directory it was let read ends the job succeeded, warning with the directory-prefixed entry', () =>
  withJob({ engine: 'const { join } = require("node:path"); const directory = process.argv[process.argv.indexOf("--add-dir") + 1]; require("node:fs").appendFileSync(join(directory, "kept.txt"), "more"); process.stdout.write("{}\\n");', request: namingDirectory }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.deepEqual(read.warnings, [`${readRequest({ root, id: job.id }).directories[0]}: kept.txt was changed`]);
  }));

test('an engine that leaves every directory it was let read as it found them ends the job succeeded and stores no warnings key', () =>
  withJob({ engine: 'process.stdout.write("{}\\n");', request: namingDirectory }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'succeeded');
    assert.equal('warnings' in read, false);
  }));

test('a directory that cannot be read before the review ends the job failed, naming it, and never starts the engine', () =>
  withJob({ engine: 'process.stdout.write("{}\\n");', request: (base) => ({ directories: [join(base, 'vanished-directory')] }) }, async ({ job, root, source }) => {
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'failed');
    assert.match(read.error, /vanished-directory/);
    assert.equal(read.enginePid ?? null, null);
  }));

const EARLIER_TOTALS = { credits: '1', tokens: { input: 0, cacheRead: 1, cacheWrite: 1, output: 1 } };
const UNREPORTED_TOTALS = { credits: 'unreported', tokens: 'unreported' };

async function followUpAfter({ earlier, resume = (id) => ({ previousJobId: id }), engine = REPORTING_ENGINE }, run) {
  await withJob({ engine }, async ({ job, root, source, workspace }) => {
    const home = join(workspace, '..', 'copilot-home');
    const previous = createJob({ root, workspace, request: { argv: [], cwd: workspace } });
    if (earlier !== undefined) updateJob({ root, id: previous.id, patch: { state: 'succeeded', sessionTotals: earlier } });
    const request = { ...readRequest({ root, id: job.id }), resume: resume(previous.id) };
    writeFileSync(join(jobDirectory({ root, id: job.id }), 'request.json'), JSON.stringify(request));
    await runWorker({ jobId: job.id, source: { ...source, COPILOT_HOME: home } });
    await run({ read: readJob({ root, id: job.id }) });
  });
}

test('a finished run keeps the session totals the engine reported beside its report', () =>
  withJob({ engine: REPORTING_ENGINE }, async ({ job, root, source, workspace }) => {
    await runWorker({ jobId: job.id, source: { ...source, COPILOT_HOME: join(workspace, '..', 'copilot-home') } });
    assert.deepEqual(readJob({ root, id: job.id }).sessionTotals, { credits: '2.5', tokens: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 } });
  }));

test('a resumed run reports what the session grew by since the earlier job of that session', () =>
  followUpAfter({ earlier: EARLIER_TOTALS }, ({ read }) => {
    assert.equal(read.state, 'succeeded');
    assert.equal(read.report.credits, '1.5');
    assert.deepEqual(read.report.tokens, { input: 1, cacheRead: 1, cacheWrite: 2, output: 3 });
  }));

test('a resumed run keeps the session totals the engine reported', () =>
  followUpAfter({ earlier: EARLIER_TOTALS }, ({ read }) => {
    assert.deepEqual(read.sessionTotals, { credits: '2.5', tokens: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 } });
  }));

test('a resumed run whose earlier job reported no spend still reports the session the engine named', () =>
  followUpAfter({ earlier: UNREPORTED_TOTALS }, ({ read }) => {
    assert.equal(read.report.session, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  }));

const RESUMED_WITHOUT_A_SPEND_TO_MEASURE = [
  ['a resumed run whose earlier job reported no spend reads credits and tokens unreported', { earlier: UNREPORTED_TOTALS }],
  ['a resumed run whose earlier job never finished reads credits and tokens unreported', {}],
  ['a resumed run naming no earlier job reads credits and tokens unreported', { earlier: EARLIER_TOTALS, resume: () => ({ previousJobId: null }) }],
  ['a resumed run whose own usage file is missing reads credits and tokens unreported', { earlier: EARLIER_TOTALS, engine: 'process.stdout.write(JSON.stringify({ type: "result", sessionId: "s", exitCode: 0 }) + "\\n");' }],
];

for (const [name, options] of RESUMED_WITHOUT_A_SPEND_TO_MEASURE) {
  test(name, () =>
    followUpAfter(options, ({ read }) => {
      assert.deepEqual({ credits: read.report.credits, tokens: read.report.tokens }, UNREPORTED_TOTALS);
    }));
}
