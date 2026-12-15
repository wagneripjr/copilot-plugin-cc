import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJob, updateJob } from './job-store.mjs';
import { formatJob, runResult, runStatus } from './job-views.mjs';

async function withStore(run) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'views-')));
  const root = join(base, 'data');
  const workspace = join(base, 'ws');
  const other = join(base, 'other');
  mkdirSync(workspace);
  mkdirSync(other);
  const make = (where, patch = {}) => {
    const job = createJob({ root, workspace: where, request: { argv: [], cwd: where } });
    return updateJob({ root, id: job.id, patch });
  };
  const source = { CLAUDE_PLUGIN_DATA: root };
  try {
    await run({ make, source, workspace, other, root });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const at = (n) => ({ createdAt: `2026-01-01T00:00:0${n}.000Z` });

test('result by id shows the job line, the state line and then the findings, byte for byte', () =>
  withStore(({ make, source, workspace }) => {
    const answer = '- finding one\n\n  indented  \n';
    const job = make(workspace, { state: 'succeeded', findings: answer });
    assert.equal(runResult({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: succeeded\n${answer}`);
  }));

test('result --json carries id, state, findings and createdAt', () =>
  withStore(({ make, source, workspace }) => {
    const job = make(workspace, { state: 'succeeded', findings: 'F', ...at(1) });
    assert.deepEqual(JSON.parse(runResult({ args: [job.id, '--json'], source, cwd: workspace })), {
      id: job.id,
      state: 'succeeded',
      findings: 'F',
      createdAt: '2026-01-01T00:00:01.000Z',
    });
  }));

test('a failed job shows the engine message whole, as error in both forms and with no findings', () =>
  withStore(({ make, source, workspace }) => {
    const message = 'Error: line one\nline two';
    const job = make(workspace, { state: 'failed', error: message });
    assert.equal(runResult({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: failed\nerror: ${message}\n`);
    const json = JSON.parse(runResult({ args: [job.id, '--json'], source, cwd: workspace }));
    assert.equal(json.state, 'failed');
    assert.equal(json.error, message);
    assert.equal('findings' in json, false);
  }));

test('a running job reads running and has no findings yet', () =>
  withStore(({ make, source, workspace }) => {
    const job = make(workspace);
    assert.equal(runStatus({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: running\n`);
    assert.equal('findings' in JSON.parse(runStatus({ args: [job.id, '--json'], source, cwd: workspace })), false);
  }));

test('a job that succeeded with no final answer reads findings as unreported', () =>
  withStore(({ make, source, workspace }) => {
    const job = make(workspace, { state: 'succeeded' });
    assert.equal(runResult({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: succeeded\nfindings: unreported\n`);
    assert.equal('findings' in JSON.parse(runResult({ args: [job.id, '--json'], source, cwd: workspace })), false);
  }));

test('status with no id lists the workspace jobs newest first and no job of another workspace', () =>
  withStore(({ make, source, workspace, other }) => {
    const a = make(workspace, { state: 'succeeded', ...at(1) });
    const b = make(workspace, { state: 'failed', error: 'x', ...at(2) });
    const c = make(workspace, { state: 'running', ...at(3) });
    make(other, { state: 'succeeded', ...at(4) });
    const listed = JSON.parse(runStatus({ args: ['--json'], source, cwd: workspace })).jobs;
    assert.deepEqual(listed.map((job) => job.id), [c.id, b.id, a.id]);
    assert.deepEqual(listed.map((job) => job.state), ['running', 'failed', 'succeeded']);
    const text = runStatus({ args: [], source, cwd: workspace }).trim().split('\n');
    assert.equal(text.length, 3);
    assert.ok(text[0].includes(c.id) && text[0].includes('running'));
    assert.ok(text[2].includes(a.id) && text[2].includes('succeeded'));
  }));

test('result with no id shows the newest job of the workspace, never one of another workspace', () =>
  withStore(({ make, source, workspace, other }) => {
    make(workspace, { state: 'succeeded', findings: 'old', ...at(1) });
    const newest = make(workspace, { state: 'succeeded', findings: 'new', ...at(2) });
    make(other, { state: 'succeeded', findings: 'foreign', ...at(3) });
    assert.equal(runResult({ args: [], source, cwd: workspace }), `job: ${newest.id}\nstate: succeeded\nnew`);
  }));

test('a workspace with no job says so, and an unknown id is refused naming it', () =>
  withStore(({ source, workspace }) => {
    assert.throws(() => runResult({ args: [], source, cwd: workspace }), /no review/);
    assert.deepEqual(JSON.parse(runStatus({ args: ['--json'], source, cwd: workspace })), { jobs: [] });
    assert.throws(() => runResult({ args: ['abcdef012345'], source, cwd: workspace }), /abcdef012345/);
  }));

test('an id that leaves the store and an unknown option are refused', () =>
  withStore(({ source, workspace }) => {
    assert.throws(() => runStatus({ args: ['../../etc'], source, cwd: workspace }), /not a job id/);
    assert.throws(() => runStatus({ args: ['--bogus'], source, cwd: workspace }), /--bogus/);
  }));

test('formatJob is the one text a finished foreground review prints too', () => {
  const job = { id: 'j1', state: 'succeeded', findings: 'F', createdAt: 'x' };
  assert.equal(formatJob(job), 'job: j1\nstate: succeeded\nF');
});
