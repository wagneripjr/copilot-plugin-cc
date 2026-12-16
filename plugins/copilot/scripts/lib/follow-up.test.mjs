import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFollowUpArgs, runFollowUp } from './follow-up.mjs';
import { createJob, readJob, readRequest, updateJob } from './job-store.mjs';

const SESSION = '11111111-2222-4333-8444-555555555555';
const OTHER_SESSION = '99999999-2222-4333-8444-555555555555';
const valuesOf = (argv, flag) => argv.flatMap((token, i) => (token === flag ? [argv[i + 1]] : []));

test('a follow-up names its session, and takes a cap, a background flag and directories as a review does', () => {
  assert.deepEqual(parseFollowUpArgs(['--session', SESSION]), { session: SESSION, cap: null, directories: [], background: false, instruction: false });
  assert.deepEqual(parseFollowUpArgs(['--background', '--session', SESSION, '--cap', '120', '--add-dir', 'a', '--add-dir', 'b']), {
    session: SESSION,
    cap: '120',
    directories: ['a', 'b'],
    background: true,
    instruction: false,
  });
});

test('a follow-up takes --instruction-stdin as a flag with no value, in any position', () => {
  assert.equal(parseFollowUpArgs(['--session', SESSION, '--instruction-stdin']).instruction, true);
  assert.equal(parseFollowUpArgs(['--instruction-stdin', '--session', SESSION, '--cap', '9']).instruction, true);
});

const REFUSED_ARGS = [
  ['a follow-up naming no session is refused in plain words', [], /--session/],
  ['a follow-up whose --session ends the arguments is refused as lacking a value', ['--session'], /--session needs a value/],
  ['a follow-up whose --session is followed by an option is refused as lacking a value', ['--session', '--yolo'], /--session needs a value/],
  ['a session that starts with a dash is refused as no Copilot session id', ['--session', '-x'], /not a Copilot session id/],
  ['a session that holds a space is refused as no Copilot session id', ['--session', 'a b'], /not a Copilot session id/],
  ['an option a follow-up does not know is refused in plain words', ['--session', SESSION, '--model', 'm'], /unknown follow-up option/],
];

for (const [name, args, pattern] of REFUSED_ARGS) {
  test(name, () => {
    assert.throws(() => parseFollowUpArgs(args), pattern);
  });
}

const jobIdOf = (handed) => handed.match(/^job: (\S+)$/m)[1];

async function withStore(run, { read = ({ id }) => ({ id, state: 'succeeded', engineStartedAt: 'x' }) } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'follow-up-')));
  const workspace = join(base, 'workspace');
  mkdirSync(workspace);
  const root = join(base, 'data');
  const source = { PATH: '/bin', HOME: base, COPILOT_PLUGIN_BOUND_MS: '5000', CLAUDE_PLUGIN_DATA: root };
  let day = 0;
  const earlierJob = ({ session = SESSION, state = 'succeeded', where = workspace, totals } = {}) => {
    const job = createJob({ root, workspace: where, request: { argv: [], cwd: where } });
    day += 1;
    return updateJob({ root, id: job.id, patch: { state, createdAt: `2001-01-0${day}T00:00:00.000Z`, report: { session }, ...(totals ? { sessionTotals: totals } : {}) } });
  };
  const calls = { start: [] };
  const deps = {
    start: (request) => calls.start.push(request),
    read,
    pollMs: 2,
  };
  const follow = (args, environment = source, readStdin) => runFollowUp({ args, source: environment, cwd: workspace, ...(readStdin ? { readStdin } : {}), ...deps });
  try {
    await run({ root, source, workspace, earlierJob, calls, follow });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('a follow-up makes a job of its own, apart from the earlier job', () =>
  withStore(async ({ earlierJob, follow }) => {
    const earlier = earlierJob();
    const id = jobIdOf(await follow(['--session', SESSION, '--background']));
    assert.notEqual(id, earlier.id);
  }));

test('a follow-up engine argv resumes the named session exactly once', () =>
  withStore(async ({ root, earlierJob, follow }) => {
    earlierJob();
    const id = jobIdOf(await follow(['--session', SESSION, '--background']));
    assert.deepEqual(valuesOf(readRequest({ root, id }).argv, '--resume'), [SESSION]);
  }));

test('a follow-up engine runs in the workspace the follow-up was asked from', () =>
  withStore(async ({ root, workspace, earlierJob, follow }) => {
    earlierJob();
    const id = jobIdOf(await follow(['--session', SESSION, '--background']));
    assert.equal(readRequest({ root, id }).cwd, workspace);
  }));

test('a follow-up starts the worker of its own job with the environment it was given', () =>
  withStore(async ({ source, earlierJob, calls, follow }) => {
    earlierJob();
    const id = jobIdOf(await follow(['--session', SESSION, '--background']));
    assert.deepEqual(calls.start, [{ jobId: id, source }]);
  }));

test('a follow-up leaves the earlier job as it was', () =>
  withStore(async ({ root, earlierJob, follow }) => {
    const earlier = earlierJob();
    await follow(['--session', SESSION, '--background']);
    assert.equal(readJob({ root, id: earlier.id }).state, 'succeeded');
    assert.deepEqual(readRequest({ root, id: earlier.id }).argv, []);
  }));

test('a follow-up carries the cap its caller states or 300, never the earlier job\'s', () =>
  withStore(async ({ root, earlierJob, follow }) => {
    earlierJob();
    const capOf = async (args) => valuesOf(readRequest({ root, id: jobIdOf(await follow(args)) }).argv, '--max-ai-credits');
    assert.deepEqual(await capOf(['--session', SESSION]), ['300']);
    assert.deepEqual(await capOf(['--session', SESSION, '--cap', '120']), ['120']);
  }));

test('a follow-up with --instruction-stdin appends the caller\'s instruction under its own heading after the fixed prompt and changes nothing else', () =>
  withStore(async ({ root, earlierJob, follow }) => {
    earlierJob();
    const requestOf = async (args, readStdin) => readRequest({ root, id: jobIdOf(await follow(args, undefined, readStdin)) });
    const plain = await requestOf(['--session', SESSION]);
    const instructed = await requestOf(['--session', SESSION, '--instruction-stdin'], async () => 'look at the cache  \n\nand the TTL  \n');
    const at = plain.argv.indexOf('-p') + 1;
    assert.equal(instructed.argv[at], `${plain.argv[at]}\n\nCaller's instruction:\nlook at the cache  \n\nand the TTL  \n`);
    assert.deepEqual(instructed.argv.filter((_, i) => i !== at), plain.argv.filter((_, i) => i !== at));
    assert.deepEqual(valuesOf(instructed.argv, '--resume'), [SESSION]);
  }));

test('a follow-up whose instruction is empty or holds a NUL is refused before a job or an engine exists', () =>
  withStore(async ({ root, earlierJob, calls, follow }) => {
    earlierJob();
    const jobsBefore = readdirSync(join(root, 'jobs')).length;
    for (const [text, pattern] of [['', /empty/], ['\n', /empty/], ['a\0b\n', /NUL/]]) {
      await assert.rejects(follow(['--session', SESSION, '--instruction-stdin'], undefined, async () => text), (error) => error.message.includes('--instruction-stdin') && pattern.test(error.message));
    }
    assert.equal(calls.start.length, 0);
    assert.equal(readdirSync(join(root, 'jobs')).length, jobsBefore);
  }));

test('a follow-up without --instruction-stdin never reads standard input', () =>
  withStore(async ({ earlierJob, calls, follow }) => {
    earlierJob();
    await follow(['--session', SESSION], undefined, async () => {
      throw new Error('standard input was read');
    });
    assert.equal(calls.start.length, 1);
  }));

test('a follow-up reads its instruction before the directories, the store or a worker are touched', () =>
  withStore(async ({ root, calls, follow }) => {
    await assert.rejects(
      follow(['--session', SESSION, '--instruction-stdin', '--add-dir', join(root, 'missing')], undefined, async () => {
        throw new Error('read first');
      }),
      /read first/,
    );
    assert.equal(calls.start.length, 0);
    assert.equal(existsSync(join(root, 'jobs')), false);
  }));

test('a follow-up naming no directory carries none, and one naming a directory carries its real path once', () =>
  withStore(async ({ root, workspace, earlierJob, follow }) => {
    earlierJob();
    const idOf = async (args) => jobIdOf(await follow(args));
    assert.deepEqual(valuesOf(readRequest({ root, id: await idOf(['--session', SESSION]) }).argv, '--add-dir'), []);
    mkdirSync(join(workspace, '..', 'extra'));
    const named = join(workspace, '..', 'extra');
    const request = readRequest({ root, id: await idOf(['--session', SESSION, '--add-dir', named, '--add-dir', named]) });
    assert.deepEqual(valuesOf(request.argv, '--add-dir'), [named]);
    assert.deepEqual(request.directories, [named]);
  }));

test('a directory that cannot be used refuses the follow-up before a job or an engine exists', () =>
  withStore(async ({ root, earlierJob, calls, follow }) => {
    earlierJob();
    await assert.rejects(follow(['--session', SESSION, '--add-dir', join(root, 'missing')]), /cannot be used/);
    assert.equal(calls.start.length, 0);
    assert.equal(readdirSync(join(root, 'jobs')).length, 1);
  }));

test('the request names the newest job of that session in this workspace as the one whose totals the spend is measured from', () =>
  withStore(async ({ root, workspace, earlierJob, follow }) => {
    earlierJob({ totals: { credits: '1', tokens: 'unreported' } });
    const newest = earlierJob({ totals: { credits: '2', tokens: 'unreported' } });
    earlierJob({ session: OTHER_SESSION });
    earlierJob({ where: realpathSync(join(workspace, '..')) });
    const id = jobIdOf(await follow(['--session', SESSION]));
    assert.deepEqual(readRequest({ root, id }).resume, { session: SESSION, previousJobId: newest.id });
  }));

test('a failed follow-up of the session counts as the newest job of it, so its lost spend is never counted as the next one\'s', () =>
  withStore(async ({ root, earlierJob, follow }) => {
    earlierJob({ totals: { credits: '1', tokens: 'unreported' } });
    const failedId = jobIdOf(await follow(['--session', SESSION]));
    updateJob({ root, id: failedId, patch: { state: 'failed', error: 'boom', createdAt: '2002-01-01T00:00:00.000Z' } });
    const id = jobIdOf(await follow(['--session', SESSION]));
    assert.equal(readRequest({ root, id }).resume.previousJobId, failedId);
  }));

test('a session no job of this workspace holds is still followed up, with no earlier job to measure from', () =>
  withStore(async ({ root, follow }) => {
    const id = jobIdOf(await follow(['--session', SESSION]));
    assert.deepEqual(readRequest({ root, id }).resume, { session: SESSION, previousJobId: null });
  }));

test('a follow-up whose job ended failed fails with the engine\'s own message and the job\'s output', () =>
  withStore(
    async ({ earlierJob, follow }) => {
      earlierJob();
      await assert.rejects(follow(['--session', SESSION]), (error) => /Error: refused/.test(error.message) && /^job: \S+\nstate: failed\nerror: Error: refused\n$/.test(error.output));
    },
    { read: ({ id }) => ({ id, state: 'failed', error: 'Error: refused' }) },
  ));

test('a follow-up with no plugin data directory is refused before any job exists', async () => {
  await assert.rejects(runFollowUp({ args: ['--session', SESSION], source: { PATH: '/bin' }, cwd: '/w' }), /CLAUDE_PLUGIN_DATA/);
});

test('a bad option fails before the job store is touched', async () => {
  await assert.rejects(runFollowUp({ args: ['--yolo'], source: { PATH: '/bin' }, cwd: '/w' }), /unknown follow-up option/);
});
