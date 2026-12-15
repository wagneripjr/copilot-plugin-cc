import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cancelRequested, createJob, jobDirectory, markCancelRequested, readJob, readRequest, storeRoot, updateJob } from './job-store.mjs';

function withDirectories(run) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'job-store-')));
  const root = join(base, 'data');
  const workspace = join(base, 'workspace');
  mkdirSync(workspace);
  try {
    return run({ base, root, workspace });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('the store root is the plugin data directory the caller states, and no other', () => {
  assert.equal(storeRoot({ CLAUDE_PLUGIN_DATA: '/data' }), '/data');
  assert.throws(() => storeRoot({}), /CLAUDE_PLUGIN_DATA/);
  assert.throws(() => storeRoot({ CLAUDE_PLUGIN_DATA: '' }), /CLAUDE_PLUGIN_DATA/);
});

test('a new job reads running, keyed by the workspace real path, with a creation time and no end', () =>
  withDirectories(({ base, root, workspace }) => {
    const link = join(base, 'link');
    symlinkSync(workspace, link);
    const job = createJob({ root, workspace: link, request: { argv: ['-p', 'x'], cwd: link } });
    const read = readJob({ root, id: job.id });
    assert.equal(read.id, job.id);
    assert.equal(read.state, 'running');
    assert.equal(read.workspace, workspace);
    assert.match(read.createdAt, /^\d{4}-\d\d-\d\dT/);
    assert.equal(read.endedAt ?? null, null);
  }));

test('every job gets an id of its own', () =>
  withDirectories(({ root, workspace }) => {
    const ids = new Set(Array.from({ length: 20 }, () => createJob({ root, workspace, request: {} }).id));
    assert.equal(ids.size, 20);
  }));

test('the job and its request live under the store root and nowhere in the workspace', () =>
  withDirectories(({ root, workspace }) => {
    const job = createJob({ root, workspace, request: { argv: ['-p', 'x'], cwd: workspace } });
    assert.ok(jobDirectory({ root, id: job.id }).startsWith(`${root}/`));
    assert.ok(existsSync(jobDirectory({ root, id: job.id })));
    assert.deepEqual(readRequest({ root, id: job.id }), { argv: ['-p', 'x'], cwd: workspace });
  }));

test('a job that was never created reads as absent', () =>
  withDirectories(({ root }) => {
    assert.equal(readJob({ root, id: 'nope' }), null);
  }));

test('an update merges its fields into the record and keeps the rest', () =>
  withDirectories(({ root, workspace }) => {
    const job = createJob({ root, workspace, request: {} });
    updateJob({ root, id: job.id, patch: { enginePid: 42 } });
    updateJob({ root, id: job.id, patch: { state: 'succeeded' } });
    const read = readJob({ root, id: job.id });
    assert.equal(read.enginePid, 42);
    assert.equal(read.state, 'succeeded');
    assert.equal(read.workspace, workspace);
  }));

test('a job id that would leave the store is refused', () =>
  withDirectories(({ root }) => {
    assert.throws(() => readJob({ root, id: '../x' }), /job id/);
  }));

test('a job reads as not asked to cancel until a cancel is marked, and then reads asked to cancel', () =>
  withDirectories(({ root, workspace }) => {
    const job = createJob({ root, workspace, request: {} });
    assert.equal(cancelRequested({ root, id: job.id }), false);
    markCancelRequested({ root, id: job.id });
    assert.equal(cancelRequested({ root, id: job.id }), true);
  }));

test('a cancel mark lives beside the job record, so a later update of the record cannot erase it', () =>
  withDirectories(({ root, workspace }) => {
    const job = createJob({ root, workspace, request: {} });
    markCancelRequested({ root, id: job.id });
    updateJob({ root, id: job.id, patch: { enginePid: 42 } });
    assert.equal(cancelRequested({ root, id: job.id }), true);
    assert.equal(readJob({ root, id: job.id }).state, 'running');
  }));

test('a job that was never created reads as not asked to cancel', () =>
  withDirectories(({ root }) => {
    assert.equal(cancelRequested({ root, id: 'nope' }), false);
  }));
