import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { differences, takeFingerprint } from './fingerprint.mjs';

const SOURCE = { PATH: process.env.PATH, HOME: tmpdir() };
const GIT_IDENTITY = { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.test', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

function git(directory, ...args) {
  return execFileSync('git', args, { cwd: directory, env: { PATH: process.env.PATH, ...GIT_IDENTITY }, encoding: 'utf8' });
}

async function withRepository(run) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'fingerprint-')));
  try {
    git(directory, 'init', '-q', '-b', 'master');
    writeFileSync(join(directory, '.gitignore'), '*.log\n');
    writeFileSync(join(directory, 'a.txt'), 'one\n');
    mkdirSync(join(directory, 'lib'));
    writeFileSync(join(directory, 'lib', 'b.txt'), 'two\n');
    git(directory, 'add', '-A');
    git(directory, 'commit', '-q', '-m', 'first');
    git(directory, 'branch', 'second');
    appendFileSync(join(directory, 'a.txt'), 'stashed\n');
    git(directory, 'stash', 'push', '-q', '-m', 'kept');
    await run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function moved(directory, change) {
  const before = await takeFingerprint({ directory, source: SOURCE });
  change(directory);
  const after = await takeFingerprint({ directory, source: SOURCE });
  return differences(before, after);
}

function digestOfTree(root) {
  const hash = createHash('sha256');
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else hash.update(`${path}\n`).update(readFileSync(path));
    }
  };
  walk(root);
  return hash.digest('hex');
}

test('a directory read twice with nothing between gives equal fingerprints and no differences', () =>
  withRepository(async (directory) => {
    const first = await takeFingerprint({ directory, source: SOURCE });
    const second = await takeFingerprint({ directory, source: SOURCE });
    assert.deepEqual(first, second);
    assert.notDeepEqual(first, {});
    assert.deepEqual(differences(first, second), []);
  }));

test('reading a fingerprint changes nothing in the repository, not even when the index holds stale stat data', () =>
  withRepository(async (directory) => {
    const stamp = new Date(Date.now() - 3_600_000);
    utimesSync(join(directory, 'a.txt'), stamp, stamp);
    const before = digestOfTree(join(directory, '.git'));
    await takeFingerprint({ directory, source: SOURCE });
    assert.equal(digestOfTree(join(directory, '.git')), before);
  }));

test('a changed committed file is named by its path', () =>
  withRepository(async (directory) => {
    const found = await moved(directory, (dir) => appendFileSync(join(dir, 'lib', 'b.txt'), 'more\n'));
    assert.ok(found.some((line) => line.includes('lib/b.txt')), found.join('; '));
  }));

test('a new untracked file and a new ignored file are each named by their path', () =>
  withRepository(async (directory) => {
    const found = await moved(directory, (dir) => {
      writeFileSync(join(dir, 'fresh.txt'), 'x\n');
      writeFileSync(join(dir, 'cache.log'), 'x\n');
    });
    assert.ok(found.some((line) => line.includes('fresh.txt')), found.join('; '));
    assert.ok(found.some((line) => line.includes('cache.log')), found.join('; '));
  }));

test('a removed file is named, and so is a symbolic link that now points elsewhere', () =>
  withRepository(async (directory) => {
    symlinkSync('a.txt', join(directory, 'link'));
    const found = await moved(directory, (dir) => {
      rmSync(join(dir, 'link'));
      symlinkSync('lib', join(dir, 'link'));
      rmSync(join(dir, 'a.txt'));
    });
    assert.ok(found.some((line) => line.includes('a.txt')), found.join('; '));
    assert.ok(found.some((line) => line.includes('link')), found.join('; '));
  }));

test('a commit moves HEAD and names the branch it advanced', () =>
  withRepository(async (directory) => {
    const found = await moved(directory, (dir) => git(dir, 'commit', '-q', '--allow-empty', '-m', 'engine'));
    assert.ok(found.some((line) => line.includes('HEAD')), found.join('; '));
    assert.ok(found.some((line) => line.includes('master')), found.join('; '));
  }));

test('another branch that moved is named by its name', () =>
  withRepository(async (directory) => {
    git(directory, 'commit', '-q', '--allow-empty', '-m', 'ahead');
    const found = await moved(directory, (dir) => git(dir, 'update-ref', 'refs/heads/second', 'HEAD'));
    assert.ok(found.some((line) => line.includes('second')), found.join('; '));
    assert.ok(!found.some((line) => line.includes('HEAD')), found.join('; '));
  }));

test('a staged change is named by the path that was staged', () =>
  withRepository(async (directory) => {
    const found = await moved(directory, (dir) => {
      writeFileSync(join(dir, 'staged.txt'), 'x\n');
      git(dir, 'add', 'staged.txt');
    });
    assert.ok(found.some((line) => line.includes('staged.txt')), found.join('; '));
  }));

test('staging a change to a tracked file the working tree already held is named too', () =>
  withRepository(async (directory) => {
    appendFileSync(join(directory, 'lib', 'b.txt'), 'edit\n');
    const found = await moved(directory, (dir) => git(dir, 'add', 'lib/b.txt'));
    assert.ok(found.some((line) => line.includes('lib/b.txt') && /staged/.test(line)), found.join('; '));
  }));

test('a dropped stash entry is named by the word stash', () =>
  withRepository(async (directory) => {
    const found = await moved(directory, (dir) => git(dir, 'stash', 'drop', '-q'));
    assert.ok(found.some((line) => /\bstash\b/.test(line)), found.join('; '));
  }));

test('the .git directory itself is not part of the file listing', () =>
  withRepository(async (directory) => {
    const print = await takeFingerprint({ directory, source: SOURCE });
    assert.deepEqual(Object.keys(print.files).sort(), ['.gitignore', 'a.txt', 'lib/b.txt']);
  }));

test('a directory that is not a git repository is fingerprinted by its files alone', async () => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'fingerprint-plain-')));
  try {
    mkdirSync(join(directory, 'docs'));
    writeFileSync(join(directory, 'docs', 'a.txt'), 'x\n');
    const found = await moved(directory, (dir) => writeFileSync(join(dir, 'docs', 'new.txt'), 'y\n'));
    assert.deepEqual(found.length, 1);
    assert.ok(found[0].includes('docs/new.txt'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a repository with no commit yet is fingerprinted without failing', async () => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'fingerprint-unborn-')));
  try {
    git(directory, 'init', '-q', '-b', 'master');
    const print = await takeFingerprint({ directory, source: SOURCE });
    assert.deepEqual(differences(print, await takeFingerprint({ directory, source: SOURCE })), []);
    assert.notDeepEqual(print, {});
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a directory that cannot be read fails with the directory named', async () => {
  await assert.rejects(takeFingerprint({ directory: join(tmpdir(), 'fingerprint-no-such-directory'), source: SOURCE }), /fingerprint-no-such-directory/);
});

test('differences lists at most twenty lines and counts the rest', () => {
  const files = (count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`f${index}.txt`, 'h']));
  const found = differences({ files: {}, git: null }, { files: files(25), git: null });
  assert.equal(found.length, 21);
  assert.match(found[20], /5 more/);
});
