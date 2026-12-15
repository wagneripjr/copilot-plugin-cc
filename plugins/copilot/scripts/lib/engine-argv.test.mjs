import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEngineArgv, withUsageFile } from './engine-argv.mjs';

const valuesAfter = (argv, flag) => {
  const found = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== flag) continue;
    for (let j = i + 1; j < argv.length && !argv[j].startsWith('-'); j += 1) found.push(argv[j]);
  }
  return found;
};
const count = (argv, flag) => argv.filter((token) => token === flag).length;
const build = (overrides = {}) => buildEngineArgv({ prompt: 'review this', model: null, effort: null, cap: null, ...overrides });

test('the prompt goes in the prompt argument and the output is JSON', () => {
  const argv = build();
  assert.equal(argv[argv.indexOf('-p') + 1], 'review this');
  assert.deepEqual(valuesAfter(argv, '--output-format'), ['json']);
});

test('the run is in plan mode with only the reading tools available and the writing tools denied', () => {
  const argv = build();
  assert.deepEqual(valuesAfter(argv, '--mode'), ['plan']);
  assert.deepEqual(valuesAfter(argv, '--available-tools').sort(), ['glob', 'rg', 'view']);
  assert.deepEqual(valuesAfter(argv, '--deny-tool').sort(), ['memory', 'shell', 'url', 'write']);
  assert.equal(count(argv, '--disallow-temp-dir'), 1);
});

test('no blanket permission option is ever carried', () => {
  for (const option of ['--allow-all', '--allow-all-tools', '--allow-all-paths', '--allow-all-urls', '--yolo', '--trust-folder']) {
    assert.equal(count(build({ model: 'm', effort: 'high', cap: '5' }), option), 0, option);
  }
});

test('no model named asks for fusion and carries no effort', () => {
  const argv = build();
  assert.deepEqual(valuesAfter(argv, '--model'), ['fusion']);
  assert.equal(count(argv, '--reasoning-effort'), 0);
});

test('a model and an effort the caller names are carried as written, once each', () => {
  const argv = build({ model: 'gpt-x', effort: 'max' });
  assert.deepEqual(valuesAfter(argv, '--model'), ['gpt-x']);
  assert.deepEqual(valuesAfter(argv, '--reasoning-effort'), ['max']);
});

test('an effort named with no model is carried beside fusion for the engine to refuse', () => {
  const argv = build({ effort: 'max' });
  assert.deepEqual(valuesAfter(argv, '--model'), ['fusion']);
  assert.deepEqual(valuesAfter(argv, '--reasoning-effort'), ['max']);
});

test('the credit cap is 300 when the caller states none, and the stated value as written otherwise', () => {
  assert.deepEqual(valuesAfter(build(), '--max-ai-credits'), ['300']);
  assert.deepEqual(valuesAfter(build({ cap: '10' }), '--max-ai-credits'), ['10']);
});

test('the argv sets no Copilot setting', () => {
  const argv = build({ model: 'm', effort: 'low', cap: '9' });
  for (const token of ['config', '--auto-tier', '--experimental', '--no-experimental']) assert.equal(argv.includes(token), false, token);
});

test('the usage file is asked for once, at the path the worker names, and the argv it extends is left alone', () => {
  const argv = build({ model: 'm' });
  const before = [...argv];
  const extended = withUsageFile(argv, '/job/usage.json');
  assert.deepEqual(valuesAfter(extended, '--usage-output-file'), ['/job/usage.json']);
  assert.equal(count(extended, '--usage-output-file'), 1);
  assert.deepEqual(extended.slice(0, argv.length), before);
  assert.deepEqual(argv, before);
});

test('no named directory adds no --add-dir', () => {
  assert.equal(count(build(), '--add-dir'), 0);
  assert.equal(count(build({ directories: [] }), '--add-dir'), 0);
});

test('each named directory reaches the engine as one --add-dir with its path as given, in order', () => {
  const argv = build({ directories: ['/real/one', '/real/two'] });
  assert.equal(count(argv, '--add-dir'), 2);
  const added = argv.flatMap((token, i) => (token === '--add-dir' ? [argv[i + 1]] : []));
  assert.deepEqual(added, ['/real/one', '/real/two']);
  assert.equal(count(argv, '--disallow-temp-dir'), 1);
});

test('a resumed run carries --resume with the session id once, and no model and no effort of its own', () => {
  const argv = build({ resume: 'sess-1', model: 'ignored', effort: 'high' });
  assert.deepEqual(valuesAfter(argv, '--resume'), ['sess-1']);
  assert.equal(count(argv, '--resume'), 1);
  assert.equal(count(argv, '--model'), 0);
  assert.equal(count(argv, '--reasoning-effort'), 0);
});

test('a run that is not resumed carries no --resume', () => {
  assert.equal(count(build(), '--resume'), 0);
});

test('a resumed run keeps the reading tools, the denied tools, the temp-directory drop and the cap rule', () => {
  const argv = build({ resume: 'sess-1' });
  assert.deepEqual(valuesAfter(argv, '--mode'), ['plan']);
  assert.deepEqual(valuesAfter(argv, '--available-tools').sort(), ['glob', 'rg', 'view']);
  assert.deepEqual(valuesAfter(argv, '--deny-tool').sort(), ['memory', 'shell', 'url', 'write']);
  assert.equal(count(argv, '--disallow-temp-dir'), 1);
  assert.equal(count(argv, '--trust-folder'), 0);
  assert.deepEqual(valuesAfter(argv, '--max-ai-credits'), ['300']);
  assert.deepEqual(valuesAfter(build({ resume: 'sess-1', cap: '120' }), '--max-ai-credits'), ['120']);
  assert.equal(count(build({ resume: 'sess-1', directories: ['/a'] }), '--add-dir'), 1);
});
