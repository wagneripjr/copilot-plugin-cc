import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveDirectories } from './directories.mjs';

function withTree(run) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'directories-')));
  try {
    mkdirSync(join(base, 'one'));
    mkdirSync(join(base, 'two'));
    writeFileSync(join(base, 'a-file'), 'x');
    symlinkSync(join(base, 'one'), join(base, 'link-to-one'));
    return run(base);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('no named directory resolves to none', () => {
  assert.deepEqual(resolveDirectories([], '/anywhere'), []);
});

test('each named directory resolves to its real path, in the order named', () =>
  withTree((base) => {
    assert.deepEqual(resolveDirectories([join(base, 'two'), join(base, 'one')], base), [join(base, 'two'), join(base, 'one')]);
  }));

test('a directory named through a link resolves to its real path', () =>
  withTree((base) => {
    assert.deepEqual(resolveDirectories([join(base, 'link-to-one')], base), [join(base, 'one')]);
  }));

test('a directory named twice, once through a link, resolves once', () =>
  withTree((base) => {
    assert.deepEqual(resolveDirectories([join(base, 'one'), join(base, 'link-to-one'), join(base, 'one')], base), [join(base, 'one')]);
  }));

test('a relative path resolves against the working directory', () =>
  withTree((base) => {
    assert.deepEqual(resolveDirectories(['one'], base), [join(base, 'one')]);
  }));

test('a path that does not exist is refused naming the path as the caller gave it', () =>
  withTree((base) => {
    assert.throws(() => resolveDirectories(['no-such-directory'], base), (error) => error.message.includes('no-such-directory') && /does not exist/.test(error.message));
  }));

test('a path that is a file is refused naming the path as the caller gave it', () =>
  withTree((base) => {
    assert.throws(() => resolveDirectories([join(base, 'a-file')], base), (error) => error.message.includes(join(base, 'a-file')) && /not a directory/.test(error.message));
  }));

test('every offending path is named, and a good directory beside them is not', () =>
  withTree((base) => {
    assert.throws(
      () => resolveDirectories([join(base, 'one'), 'missing-one', join(base, 'a-file')], base),
      (error) => error.message.includes('missing-one') && error.message.includes(join(base, 'a-file')) && !error.message.includes(join(base, 'one')),
    );
  }));
