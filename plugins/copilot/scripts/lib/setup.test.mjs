import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSetup, runSetup } from './setup.mjs';

const VERSION_OUT = 'GitHub Copilot CLI 1.0.127.\nRun \'copilot update\' to check for updates.\n';

function engineWith({ missing = false, tier = 'max\n', tierExit = 0, signIn = 'signed-in' } = {}) {
  const calls = [];
  const engine = async ({ argv, source, cwd }) => {
    calls.push({ argv, source, cwd });
    if (missing) return { started: false, exitCode: null, stdout: '', stderr: '' };
    if (argv[0] === '--version') return { started: true, exitCode: 0, stdout: VERSION_OUT, stderr: '' };
    if (argv[0] === 'config') return { started: true, exitCode: tierExit, stdout: tier, stderr: '' };
    const model = argv[argv.indexOf('--model') + 1];
    if (signIn === 'signed-in') {
      const event = { type: 'session.error', data: { errorType: 'query', message: `Execution failed: Model "${model}" is not available.` } };
      return { started: true, exitCode: 1, stdout: `${JSON.stringify({ type: 'session.start', data: {} })}\n${JSON.stringify(event)}\n`, stderr: '' };
    }
    if (signIn === 'signed-out') return { started: true, exitCode: 1, stdout: '', stderr: 'Error: No authentication information found.\n' };
    return { started: true, exitCode: 1, stdout: 'garbage\n', stderr: 'something else\n' };
  };
  return { engine, calls };
}

const run = (options) => {
  const { engine, calls } = engineWith(options);
  return runSetup({ source: { PATH: '/bin', HOME: '/h' }, cwd: '/w', engine }).then((report) => ({ report, calls }));
};

test('a signed-in engine with a tier is reported with its version, sign-in and tier', async () => {
  const { report } = await run();
  assert.deepEqual(report, { installed: true, version: '1.0.127', signedIn: true, fusionTier: 'max' });
});

test('a signed-out engine is reported as not signed in', async () => {
  const { report } = await run({ signIn: 'signed-out' });
  assert.equal(report.signedIn, false);
});

test('a sign-in answer that is neither is reported as unreported', async () => {
  const { report } = await run({ signIn: 'unclear' });
  assert.equal(report.signedIn, null);
});

test('an engine with no tier set reports no tier, whether it exits non-zero or prints nothing', async () => {
  assert.equal((await run({ tierExit: 1, tier: '' })).report.fusionTier, null);
  assert.equal((await run({ tier: '\n' })).report.fusionTier, null);
});

test('a missing engine is reported not installed with no version, sign-in or tier, and nothing else is started', async () => {
  const { report, calls } = await run({ missing: true });
  assert.deepEqual(report, { installed: false, version: null, signedIn: null, fusionTier: null });
  assert.equal(calls.length, 1);
});

test('the sign-in read is one prompt run naming a model the engine does not offer, capped at 30 credits', async () => {
  const { calls } = await run();
  const prompts = calls.filter(({ argv }) => argv.includes('-p'));
  assert.equal(prompts.length, 1);
  const { argv } = prompts[0];
  assert.equal(argv.filter((token) => token === '--model').length, 1);
  assert.notEqual(argv[argv.indexOf('--model') + 1], 'fusion');
  assert.equal(argv.filter((token) => token === '--max-ai-credits').length, 1);
  assert.equal(argv[argv.indexOf('--max-ai-credits') + 1], '30');
});

test('setup starts exactly the version read, the tier read and the sign-in read, and writes no setting', async () => {
  const { calls } = await run();
  const kinds = calls.map(({ argv }) => (argv[0] === '--version' ? 'version' : argv[0] === 'config' ? `config ${argv.slice(1).join(' ')}` : 'prompt')).sort();
  assert.deepEqual(kinds, ['config fusionTier', 'prompt', 'version']);
});

test('every read gets the caller environment source and working directory', async () => {
  const { calls } = await run();
  for (const call of calls) {
    assert.deepEqual(call.source, { PATH: '/bin', HOME: '/h' });
    assert.equal(call.cwd, '/w');
  }
});

test('the json form carries installed, version, signedIn and fusionTier', () => {
  const report = { installed: true, version: '1.0.127', signedIn: false, fusionTier: null };
  assert.deepEqual(JSON.parse(formatSetup(report, { json: true })), report);
});

test('the text form says installed, version, sign-in and tier, with a missing value as unreported', () => {
  const text = formatSetup({ installed: true, version: '1.0.127', signedIn: null, fusionTier: null }, { json: false });
  assert.match(text, /Copilot: installed/);
  assert.match(text, /Version: 1\.0\.127/);
  assert.match(text, /Signed in: unreported/);
  assert.match(text, /Fusion tier: none set/);
  assert.match(formatSetup({ installed: false, version: null, signedIn: null, fusionTier: null }, { json: false }), /Copilot: not installed/);
});
