import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewArgs } from './cli-args.mjs';

test('no flag names the uncommitted changes, with no model, effort or cap', () => {
  assert.deepEqual(parseReviewArgs([]), { target: { kind: 'uncommitted' }, model: null, effort: null, cap: null, directories: [], background: false, instruction: false });
});

test('--instruction-stdin is a flag that takes no value and does not name a target', () => {
  assert.equal(parseReviewArgs(['--instruction-stdin']).instruction, true);
  const parsed = parseReviewArgs(['--instruction-stdin', '--base', 'release-1']);
  assert.equal(parsed.instruction, true);
  assert.deepEqual(parsed.target, { kind: 'base-ref', ref: 'release-1' });
});

test('--uncommitted names the uncommitted changes explicitly', () => {
  assert.equal(parseReviewArgs(['--uncommitted']).target.kind, 'uncommitted');
});

test('a model, an effort and a cap are carried as written, unvalidated', () => {
  const parsed = parseReviewArgs(['--uncommitted', '--model', 'gpt-x', '--effort', 'banana', '--cap', '10']);
  assert.equal(parsed.model, 'gpt-x');
  assert.equal(parsed.effort, 'banana');
  assert.equal(parsed.cap, '10');
});

test('a flag whose value is missing is refused by name', () => {
  assert.throws(() => parseReviewArgs(['--model']), /--model needs a value/);
  assert.throws(() => parseReviewArgs(['--cap', '--uncommitted']), /--cap needs a value/);
});

test('a flag the review does not know is refused by name', () => {
  assert.throws(() => parseReviewArgs(['--yolo']), /unknown review option "--yolo"/);
});

test('--base names the changes since a base ref', () => {
  assert.deepEqual(parseReviewArgs(['--base', 'release-1']).target, { kind: 'base-ref', ref: 'release-1' });
});

test('--file may repeat and names the files in the order given', () => {
  assert.deepEqual(parseReviewArgs(['--file', 'a.mjs', '--file', 'dir/b.mjs']).target, { kind: 'named-files', files: ['a.mjs', 'dir/b.mjs'] });
});

test('a base ref that starts with a dash is refused so it can never read as a git option', () => {
  assert.throws(() => parseReviewArgs(['--base', '-x']), /base ref "-x"/);
});

test('more than one kind of target is refused by name', () => {
  assert.throws(() => parseReviewArgs(['--base', 'main', '--file', 'a.mjs']), /one target/);
  assert.throws(() => parseReviewArgs(['--uncommitted', '--base', 'main']), /one target/);
  assert.throws(() => parseReviewArgs(['--base', 'a', '--base', 'b']), /one target/);
});

test('--background asks for the review to run in the background, beside any target', () => {
  assert.equal(parseReviewArgs(['--background']).background, true);
  const parsed = parseReviewArgs(['--base', 'release-1', '--background', '--model', 'gpt-x']);
  assert.equal(parsed.background, true);
  assert.deepEqual(parsed.target, { kind: 'base-ref', ref: 'release-1' });
  assert.equal(parsed.model, 'gpt-x');
});

test('--add-dir may repeat and names the directories in the order given, as written', () => {
  assert.deepEqual(parseReviewArgs(['--add-dir', '../sibling', '--add-dir', '/abs/other']).directories, ['../sibling', '/abs/other']);
});

test('--add-dir sits beside any target and does not count as one', () => {
  const parsed = parseReviewArgs(['--base', 'release-1', '--add-dir', 'd', '--background']);
  assert.deepEqual(parsed.target, { kind: 'base-ref', ref: 'release-1' });
  assert.deepEqual(parsed.directories, ['d']);
});

test('--add-dir with no value is refused by name', () => {
  assert.throws(() => parseReviewArgs(['--add-dir']), /--add-dir needs a value/);
});
