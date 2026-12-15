import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runCancel } from './cancel.mjs';
import { createJob, jobDirectory, markCancelRequested, readJob, updateJob } from './job-store.mjs';
import { runWorker, startWorker } from './worker.mjs';

const nodeDirectory = dirname(process.execPath);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const WORKING = 'process.stdout.write("{\\"type\\":\\"session.start\\"}\\n"); setInterval(() => {}, 1000);';
const IGNORING_TERM = 'process.on("SIGTERM", () => {}); process.stdout.write("{\\"type\\":\\"session.start\\"}\\n"); setInterval(() => {}, 1000);';
const ANSWERING_ON_TERM = 'process.on("SIGTERM", () => { process.stdout.write("{\\"type\\":\\"assistant.message\\",\\"data\\":{\\"content\\":\\"done\\"}}\\n{\\"type\\":\\"result\\"}\\n"); process.exit(0); }); process.stdout.write("{\\"type\\":\\"session.start\\"}\\n"); setInterval(() => {}, 1000);';

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function until(condition, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = condition();
    if (value) return value;
    if (Date.now() >= end) throw new Error('condition not reached in time');
    await sleep(25);
  }
}

async function withRunningJob({ engine = WORKING }, run) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'cancel-')));
  const bin = join(base, 'bin');
  const root = join(base, 'data');
  const workspace = join(base, 'workspace');
  mkdirSync(bin);
  mkdirSync(workspace);
  writeFileSync(join(bin, 'copilot'), `#!${process.execPath}\n${engine}\n`);
  chmodSync(join(bin, 'copilot'), 0o755);
  const source = { PATH: `${bin}:${nodeDirectory}`, HOME: base, CLAUDE_PLUGIN_DATA: root };
  const job = createJob({ root, workspace, request: { argv: ['-p', 'x'], cwd: workspace } });
  try {
    startWorker({ jobId: job.id, source });
    const recorded = await until(() => {
      const read = readJob({ root, id: job.id });
      return read.enginePid && read.engineStartedAt && read.workerPid ? read : null;
    });
    await run({ job, root, source, workspace, base, recorded });
  } finally {
    const read = readJob({ root, id: job.id });
    for (const pid of [read.enginePid, read.workerPid]) if (pid && alive(pid)) process.kill(pid, 'SIGKILL');
    rmSync(base, { recursive: true, force: true });
  }
}

test('cancelling a running job ends its engine and its worker, and the record reads cancelled with an end time', () =>
  withRunningJob({}, async ({ job, root, source, recorded }) => {
    assert.ok(alive(recorded.enginePid));
    const output = await runCancel({ args: [job.id], source, graceMs: 2000, pollMs: 10 });
    assert.equal(alive(recorded.enginePid), false);
    assert.equal(alive(recorded.workerPid), false);
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'cancelled');
    assert.match(read.endedAt, /^\d{4}-/);
    assert.match(output, new RegExp(`job: ${job.id}`));
    assert.match(output, /state: cancelled/);
  }));

test('an engine that ignores the first signal is ended after the grace, and the job still reads cancelled', () =>
  withRunningJob({ engine: IGNORING_TERM }, async ({ job, root, source, recorded }) => {
    await runCancel({ args: [job.id], source, graceMs: 300, pollMs: 10 });
    assert.equal(alive(recorded.enginePid), false);
    assert.equal(alive(recorded.workerPid), false);
    assert.equal(readJob({ root, id: job.id }).state, 'cancelled');
  }));

test('a job whose engine exits zero with an answer once signalled still reads cancelled, with no findings or report', () =>
  withRunningJob({ engine: ANSWERING_ON_TERM }, async ({ job, root, source }) => {
    await runCancel({ args: [job.id], source, graceMs: 2000, pollMs: 10 });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'cancelled');
    assert.equal(read.findings, undefined);
    assert.equal(read.report, undefined);
  }));

test('a process the job did not record is never signalled', () =>
  withRunningJob({}, async ({ job, source, recorded }) => {
    const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
      await runCancel({ args: [job.id], source, graceMs: 2000, pollMs: 10 });
      assert.equal(alive(recorded.enginePid), false);
      await sleep(100);
      assert.ok(alive(bystander.pid));
    } finally {
      bystander.kill('SIGKILL');
    }
  }));

test('a job that already ended is refused, naming the state it is in, and its record is left as it was', () =>
  withRunningJob({}, async ({ job, root, source }) => {
    updateJob({ root, id: job.id, patch: { state: 'succeeded' } });
    await assert.rejects(() => runCancel({ args: [job.id], source, graceMs: 100, pollMs: 10 }), /succeeded/);
    assert.equal(readJob({ root, id: job.id }).state, 'succeeded');
  }));

test('a job that does not exist is refused by name', async () => {
  await assert.rejects(() => runCancel({ args: ['nope'], source: { CLAUDE_PLUGIN_DATA: '/nonexistent-store' }, graceMs: 100, pollMs: 10 }), /no job nope/);
});

test('a cancel names exactly one job and no option', async () => {
  const source = { CLAUDE_PLUGIN_DATA: '/nonexistent-store' };
  await assert.rejects(() => runCancel({ args: [], source }), /job id/);
  await assert.rejects(() => runCancel({ args: ['a', 'b'], source }), /job id/);
  await assert.rejects(() => runCancel({ args: ['--force'], source }), /unknown option/);
});

test('a worker that finds the cancel mark before it starts the engine never starts it and ends the job cancelled', async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'cancel-early-')));
  const bin = join(base, 'bin');
  const root = join(base, 'data');
  const workspace = join(base, 'workspace');
  mkdirSync(bin);
  mkdirSync(workspace);
  writeFileSync(join(bin, 'copilot'), `#!${process.execPath}\nrequire("node:fs").writeFileSync(${JSON.stringify(join(base, 'started'))}, "yes");\n`);
  chmodSync(join(bin, 'copilot'), 0o755);
  const source = { PATH: `${bin}:${nodeDirectory}`, HOME: base, CLAUDE_PLUGIN_DATA: root };
  try {
    const job = createJob({ root, workspace, request: { argv: ['-p', 'x'], cwd: workspace } });
    markCancelRequested({ root, id: job.id });
    await runWorker({ jobId: job.id, source });
    const read = readJob({ root, id: job.id });
    assert.equal(read.state, 'cancelled');
    assert.equal(read.enginePid, undefined);
    assert.throws(() => readFileSync(join(base, 'started')), /ENOENT/);
    assert.ok(jobDirectory({ root, id: job.id }));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
