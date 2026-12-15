import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { collectGitContext } from './git-context.mjs';

const GIT_ENV = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.test',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.test',
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });

function withRepository(run) {
  const root = mkdtempSync(join(tmpdir(), 'git-context-'));
  git(root, 'init', '-q', '-b', 'master');
  writeFileSync(join(root, 'a.txt'), 'one\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'first');
  return run(root).finally(() => rmSync(root, { recursive: true, force: true }));
}

const target = { kind: 'uncommitted' };
const source = { PATH: process.env.PATH, HOME: process.env.HOME };

test('an unchanged repository has an empty status and an empty diff', () =>
  withRepository(async (root) => {
    assert.deepEqual(await collectGitContext({ cwd: root, target, source }), { status: '', diff: '' });
  }));

test('an edited tracked file shows in the status and in the diff against HEAD', () =>
  withRepository(async (root) => {
    writeFileSync(join(root, 'a.txt'), 'one\ntwo\n');
    const context = await collectGitContext({ cwd: root, target, source });
    assert.match(context.status, /^ M a\.txt$/m);
    assert.match(context.diff, /^\+two$/m);
  }));

test('a staged change and an untracked file are both part of the uncommitted changes', () =>
  withRepository(async (root) => {
    writeFileSync(join(root, 'b.txt'), 'staged\n');
    git(root, 'add', 'b.txt');
    writeFileSync(join(root, 'c.txt'), 'untracked\n');
    const context = await collectGitContext({ cwd: root, target, source });
    assert.match(context.status, /^A {2}b\.txt$/m);
    assert.match(context.status, /^\?\? c\.txt$/m);
    assert.match(context.diff, /^\+staged$/m);
  }));

test('git is started as an argv array with optional locks off and nothing of the calling session', async () => {
  const bin = mkdtempSync(join(tmpdir(), 'git-context-bin-'));
  try {
    const fake = join(bin, 'git');
    writeFileSync(fake, `#!${process.execPath}\nprocess.stdout.write(JSON.stringify({ argv: process.argv.slice(2), locks: process.env.GIT_OPTIONAL_LOCKS, token: process.env.GH_TOKEN ?? null }));\n`);
    chmodSync(fake, 0o755);
    const context = await collectGitContext({ cwd: bin, target, source: { PATH: `${bin}:${dirname(process.execPath)}`, GH_TOKEN: 'secret' } });
    for (const text of [context.status, context.diff]) {
      const seen = JSON.parse(text);
      assert.equal(seen.locks, '0');
      assert.equal(seen.token, null);
    }
    assert.deepEqual(JSON.parse(context.status).argv.slice(0, 2), ['status', '--porcelain=v1']);
    assert.deepEqual(JSON.parse(context.diff).argv.slice(0, 2), ['diff', '--no-ext-diff']);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});

test('a directory that is not a repository is refused with git\'s own words', async () => {
  const root = mkdtempSync(join(tmpdir(), 'git-context-none-'));
  try {
    await assert.rejects(collectGitContext({ cwd: root, target, source }), /not a git repository/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a base ref brings the log of the commits after it and the diff against it', () =>
  withRepository(async (root) => {
    git(root, 'branch', 'base-point');
    writeFileSync(join(root, 'b.txt'), 'later\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'second change');
    const context = await collectGitContext({ cwd: root, target: { kind: 'base-ref', ref: 'base-point' }, source });
    assert.match(context.log, /second change/);
    assert.doesNotMatch(context.log, /first/);
    assert.match(context.diff, /^\+later$/m);
  }));

test('a base ref that does not exist is refused with git\'s own words', () =>
  withRepository(async (root) => {
    await assert.rejects(collectGitContext({ cwd: root, target: { kind: 'base-ref', ref: 'no-such-ref' }, source }), /no-such-ref/);
  }));

test('named files bring their path and their content as written on disk', () =>
  withRepository(async (root) => {
    writeFileSync(join(root, 'a.txt'), 'one\nuncommitted line\n');
    const context = await collectGitContext({ cwd: root, target: { kind: 'named-files', files: ['a.txt'] }, source });
    assert.deepEqual(context.files, [{ path: 'a.txt', content: 'one\nuncommitted line\n' }]);
  }));

test('a named file that cannot be read is refused naming its path', () =>
  withRepository(async (root) => {
    await assert.rejects(collectGitContext({ cwd: root, target: { kind: 'named-files', files: ['missing.txt'] }, source }), /missing\.txt/);
  }));
