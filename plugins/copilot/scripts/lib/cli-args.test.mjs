import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewArgs } from './cli-args.mjs';

test('no flag names the uncommitted changes, with no model, effort or cap', () => {
  assert.deepEqual(parseReviewArgs([]), { target: { kind: 'uncommitted' }, model: null, effort: null, cap: null });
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
