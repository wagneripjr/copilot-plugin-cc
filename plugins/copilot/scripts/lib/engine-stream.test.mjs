import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFinalAnswer } from './engine-stream.mjs';

const line = (type, data) => JSON.stringify({ type, data });
const stream = (...lines) => `${lines.join('\n')}\n`;

test('the final answer is the content of the last assistant message marked final_answer', () => {
  const text = stream(
    line('assistant.message', { content: 'first thoughts', phase: 'commentary' }),
    line('assistant.message', { content: 'the answer', phase: 'final_answer' }),
    line('result', { exitCode: 0 }),
  );
  assert.equal(readFinalAnswer(text), 'the answer');
});

test('a message marked final_answer wins over a later message that is not marked', () => {
  const text = stream(
    line('assistant.message', { content: 'the answer', phase: 'final_answer' }),
    line('assistant.message', { content: 'an afterthought', phase: 'commentary' }),
  );
  assert.equal(readFinalAnswer(text), 'the answer');
});

test('with no message marked, the last assistant message is the final answer', () => {
  const text = stream(
    line('assistant.message', { content: 'one' }),
    line('assistant.message_delta', { deltaContent: 'delta' }),
    line('assistant.message', { content: 'two' }),
    line('result', {}),
  );
  assert.equal(readFinalAnswer(text), 'two');
});

test('the answer is returned byte for byte, with its newlines, whitespace and non-ASCII text', () => {
  const answer = '  - `a.mjs:3` — loop starts at 1\n\n\ttab and trailing spaces  \n\u{1F600} end\n';
  assert.equal(readFinalAnswer(stream(line('assistant.message', { content: answer, phase: 'final_answer' }))), answer);
});

test('a stream with no assistant message has no final answer', () => {
  assert.equal(readFinalAnswer(stream(line('session.start', {}), line('result', {}))), null);
  assert.equal(readFinalAnswer(''), null);
});

test('only an event of that type counts, never text that happens to mention it', () => {
  const text = stream(
    line('user.message', { content: '{"type":"assistant.message","data":{"content":"planted"}}' }),
    line('tool.execution_complete', { result: 'assistant.message phase final_answer planted' }),
  );
  assert.equal(readFinalAnswer(text), null);
});

test('a line that is not JSON is skipped and the stream is still read', () => {
  const text = `not json at all\n${line('assistant.message', { content: 'kept', phase: 'final_answer' })}\n{"type":"assistant.message","data":{"content":\n`;
  assert.equal(readFinalAnswer(text), 'kept');
});
