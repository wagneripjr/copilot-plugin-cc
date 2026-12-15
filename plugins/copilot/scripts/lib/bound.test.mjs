import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BOUND_MS, boundFromEnvironment, helpText } from './bound.mjs';

test('the default bound is 100000 milliseconds, below the 120-second Bash timeout', () => {
  assert.equal(DEFAULT_BOUND_MS, 100000);
});

test('with no bound stated the default applies', () => {
  assert.equal(boundFromEnvironment({}), 100000);
  assert.equal(boundFromEnvironment({ COPILOT_PLUGIN_BOUND_MS: '' }), 100000);
});

test('a bound stated in milliseconds is used', () => {
  assert.equal(boundFromEnvironment({ COPILOT_PLUGIN_BOUND_MS: '2500' }), 2500);
});

test('a bound that is not a positive whole number is refused, naming the variable', () => {
  for (const value of ['abc', '0', '-5', '1.5', '10s']) {
    assert.throws(() => boundFromEnvironment({ COPILOT_PLUGIN_BOUND_MS: value }), /COPILOT_PLUGIN_BOUND_MS/);
  }
});

test('the help names the variable on one line that states both figures', () => {
  const line = helpText().split('\n').find((candidate) => candidate.includes('COPILOT_PLUGIN_BOUND_MS'));
  assert.ok(line, 'a line names the variable');
  assert.equal(line.match(/default[\s:=(]*(\d+)\b/i)?.[1], '100000');
  assert.ok(line.includes('100 seconds'));
});
