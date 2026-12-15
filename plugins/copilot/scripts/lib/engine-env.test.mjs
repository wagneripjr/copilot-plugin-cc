import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEngineEnvironment } from './engine-env.mjs';

test('the operating-system variables on the list pass through unchanged', () => {
  const source = { PATH: '/bin', HOME: '/h', USER: 'u', LOGNAME: 'u', SHELL: '/bin/zsh', TMPDIR: '/t', LANG: 'C', COPILOT_HOME: '/c' };
  assert.deepEqual(buildEngineEnvironment(source), source);
});

test('every LC_ variable passes through', () => {
  assert.deepEqual(buildEngineEnvironment({ LC_ALL: 'C', LC_CTYPE: 'UTF-8' }), { LC_ALL: 'C', LC_CTYPE: 'UTF-8' });
});

test('a variable off the list is dropped, tokens and the calling session included', () => {
  const source = { PATH: '/bin', GH_TOKEN: 'a', GITHUB_TOKEN: 'b', COPILOT_GITHUB_TOKEN: 'c', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_PLUGIN_ROOT: '/p', EDITOR: 'vi' };
  assert.deepEqual(buildEngineEnvironment(source), { PATH: '/bin' });
});

test('a listed variable the caller did not set is absent, not empty', () => {
  assert.deepEqual(buildEngineEnvironment({ PATH: '/bin' }), { PATH: '/bin' });
});

test('a name that only starts like a listed one is dropped', () => {
  assert.deepEqual(buildEngineEnvironment({ LCX_ALL: 'a', PATHEXT: 'b', COPILOT_HOME_EXTRA: 'c' }), {});
});
