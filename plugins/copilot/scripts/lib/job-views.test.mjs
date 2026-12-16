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

test('result in a workspace with no job says there is no review', () =>
  withStore(({ source, workspace }) => {
    assert.throws(() => runResult({ args: [], source, cwd: workspace }), /no review/);
  }));

test('status --json in a workspace with no job lists no jobs', () =>
  withStore(({ source, workspace }) => {
    assert.deepEqual(JSON.parse(runStatus({ args: ['--json'], source, cwd: workspace })), { jobs: [] });
  }));

test('an unknown id is refused naming it', () =>
  withStore(({ source, workspace }) => {
    assert.throws(() => runResult({ args: ['abcdef012345'], source, cwd: workspace }), /abcdef012345/);
  }));

for (const [name, args, pattern] of [
  ['an id that leaves the store is refused as no job id', ['../../etc'], /not a job id/],
  ['an unknown option is refused naming it', ['--bogus'], /--bogus/],
]) {
  test(name, () =>
    withStore(({ source, workspace }) => {
      assert.throws(() => runStatus({ args, source, cwd: workspace }), pattern);
    }));
}

test('formatJob is the one text a finished foreground review prints too', () => {
  const job = { id: 'j1', state: 'succeeded', findings: 'F', createdAt: 'x' };
  assert.equal(formatJob(job), 'job: j1\nstate: succeeded\nF');
});

const REPORT = {
  session: 'sess-1',
  record: '/home/x/session-state/sess-1',
  model: 'm-1',
  tier: 'max',
  credits: '0.1407385',
  tokens: { input: 9, cacheRead: 10261, cacheWrite: 5791, output: 1160 },
};

const REPORT_LINES = 'session: sess-1\nrecord: /home/x/session-state/sess-1\nmodel: m-1\ntier: max\ncredits: 0.1407385\ntokens: input=9 cacheRead=10261 cacheWrite=5791 output=1160\n';

test('a finished job prints each reported value on its own line between the state and the findings', () =>
  withStore(({ make, source, workspace }) => {
    const job = make(workspace, { state: 'succeeded', findings: 'F\n', report: REPORT });
    assert.equal(runResult({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: succeeded\n${REPORT_LINES}F\n`);
  }));

test('a value the engine did not report prints as unreported, whole or per token kind', () =>
  withStore(({ make, source, workspace }) => {
    const report = { ...REPORT, session: 'unreported', tokens: { input: 4, cacheRead: 'unreported', cacheWrite: 'unreported', output: 2 } };
    const text = runResult({ args: [make(workspace, { state: 'succeeded', findings: 'F', report }).id], source, cwd: workspace });
    assert.match(text, /^session: unreported$/m);
    assert.match(text, /^tokens: input=4 cacheRead=unreported cacheWrite=unreported output=2$/m);
    const none = runResult({ args: [make(workspace, { state: 'succeeded', findings: 'F', report: { ...REPORT, tokens: 'unreported' } }).id], source, cwd: workspace });
    assert.match(none, /^tokens: unreported$/m);
  }));

test('--json carries the same values under session, record, model, tier, credits and tokens', () =>
  withStore(({ make, source, workspace }) => {
    const job = make(workspace, { state: 'succeeded', findings: 'F', report: REPORT, ...at(1) });
    const json = JSON.parse(runResult({ args: [job.id, '--json'], source, cwd: workspace }));
    for (const [name, value] of Object.entries(REPORT)) assert.deepEqual(json[name], value, name);
    assert.deepEqual(JSON.parse(runStatus({ args: ['--json'], source, cwd: workspace })).jobs[0].tokens, REPORT.tokens);
  }));

test('a running job shows no report lines', () =>
  withStore(({ make, source, workspace }) => {
    const running = make(workspace, { report: REPORT });
    assert.equal(runResult({ args: [running.id], source, cwd: workspace }), `job: ${running.id}\nstate: running\n`);
  }));

test('a failed job shows no report lines', () =>
  withStore(({ make, source, workspace }) => {
    const failed = make(workspace, { state: 'failed', error: 'x', report: REPORT });
    assert.equal(runResult({ args: [failed.id], source, cwd: workspace }), `job: ${failed.id}\nstate: failed\nerror: x\n`);
  }));

test('a failed job --json carries no report values', () =>
  withStore(({ make, source, workspace }) => {
    const failed = make(workspace, { state: 'failed', error: 'x', report: REPORT });
    assert.equal('model' in JSON.parse(runResult({ args: [failed.id, '--json'], source, cwd: workspace })), false);
  }));

test('--json carries a succeeded job warnings as the one warnings array, in result and in status, and no warning key', () =>
  withStore(({ make, source, workspace }) => {
    const warnings = ['docs/notes.md was changed', 'HEAD moved'];
    const job = make(workspace, { state: 'succeeded', findings: 'F', report: REPORT, warnings });
    const result = JSON.parse(runResult({ args: [job.id, '--json'], source, cwd: workspace }));
    assert.deepEqual(result.warnings, warnings);
    assert.equal('warning' in result, false);
    assert.deepEqual(JSON.parse(runStatus({ args: [job.id, '--json'], source, cwd: workspace })).warnings, warnings);
    assert.deepEqual(JSON.parse(runStatus({ args: ['--json'], source, cwd: workspace })).jobs[0].warnings, warnings);
  }));

test('every view of a succeeded job with warnings prints a warnings label and each entry on its own line after the report lines and before the findings', () =>
  withStore(({ make, source, workspace }) => {
    const warnings = ['docs/notes.md was changed', 'HEAD moved', 'branch work changed'];
    const job = make(workspace, { state: 'succeeded', findings: '## Findings\nbody\n', report: REPORT, warnings });
    const expected = `job: ${job.id}\nstate: succeeded\n${REPORT_LINES}warnings:\ndocs/notes.md was changed\nHEAD moved\nbranch work changed\n## Findings\nbody\n`;
    assert.equal(runResult({ args: [job.id], source, cwd: workspace }), expected);
    assert.equal(runResult({ args: [], source, cwd: workspace }), expected);
    assert.equal(runStatus({ args: [job.id], source, cwd: workspace }), expected);
    assert.equal(formatJob({ ...job, warnings }), expected);
  }));

test('warning entries print whole and unchanged on their own lines ahead of a findings text with no final newline', () =>
  withStore(({ make, source, workspace }) => {
    const warnings = ['/x/dir: a b.txt was added', 'stash changed'];
    const job = make(workspace, { state: 'succeeded', findings: 'F', report: REPORT, warnings });
    assert.ok(runResult({ args: [job.id], source, cwd: workspace }).endsWith('warnings:\n/x/dir: a b.txt was added\nstash changed\nF'));
  }));

test('no line but the warnings label starts with warning', () =>
  withStore(({ make, source, workspace }) => {
    const warnings = ['/x/dir: a b.txt was added', 'stash changed'];
    const job = make(workspace, { state: 'succeeded', findings: 'F', report: REPORT, warnings });
    const text = runResult({ args: [job.id], source, cwd: workspace });
    assert.equal(text.split('\n').filter((line) => /^\W*warning/i.test(line)).length, 1);
  }));

test('a succeeded job with no findings string still prints the warnings block before the unreported findings line', () =>
  withStore(({ make, source, workspace }) => {
    const job = make(workspace, { state: 'succeeded', warnings: ['HEAD moved'] });
    assert.equal(runResult({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: succeeded\nwarnings:\nHEAD moved\nfindings: unreported\n`);
  }));

for (const [name, extra] of [
  ['a succeeded job with no warnings prints exactly what 0.1.0 printed', {}],
  ['a succeeded job with an empty warnings list prints exactly what 0.1.0 printed', { warnings: [] }],
]) {
  test(name, () =>
    withStore(({ make, source, workspace }) => {
      const job = make(workspace, { state: 'succeeded', findings: 'F\n', report: REPORT, ...extra });
      assert.equal(runResult({ args: [job.id], source, cwd: workspace }), `job: ${job.id}\nstate: succeeded\n${REPORT_LINES}F\n`);
    }));
}

test('a failed job prints no warnings block', () =>
  withStore(({ make, source, workspace }) => {
    const failed = make(workspace, { state: 'failed', error: 'x', warnings: ['a was added'] });
    assert.equal(runResult({ args: [failed.id], source, cwd: workspace }), `job: ${failed.id}\nstate: failed\nerror: x\n`);
  }));

test('a running job prints no warnings block', () =>
  withStore(({ make, source, workspace }) => {
    const running = make(workspace, { warnings: ['a was added'] });
    assert.equal(runResult({ args: [running.id], source, cwd: workspace }), `job: ${running.id}\nstate: running\n`);
  }));

test('--json carries no warnings key for a job without warnings or with an empty list, and none for a job that did not succeed', () =>
  withStore(({ make, source, workspace }) => {
    for (const patch of [{ state: 'succeeded', findings: 'F' }, { state: 'succeeded', findings: 'F', warnings: [] }, { state: 'failed', error: 'x', warnings: ['a was added'] }, { warnings: ['a was added'] }]) {
      const json = JSON.parse(runResult({ args: [make(workspace, patch).id, '--json'], source, cwd: workspace }));
      assert.equal('warnings' in json, false);
      assert.equal('warning' in json, false);
    }
  }));
