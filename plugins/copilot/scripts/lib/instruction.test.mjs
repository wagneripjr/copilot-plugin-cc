import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUCTION_HEADING, instructionBlock, readInstruction } from './instruction.mjs';

const handing = (text) => async () => text;

test('exactly one trailing line break is removed from what standard input holds, never all of them', async () => {
  assert.equal(await readInstruction(handing('x\n\n')), 'x\n');
  assert.equal(await readInstruction(handing('x\n')), 'x');
  assert.equal(await readInstruction(handing('x')), 'x');
});

test('spaces before the transport line break stay the caller\'s, and so does every inner line break', async () => {
  assert.equal(await readInstruction(handing('a  \n\n  b   \n')), 'a  \n\n  b   ');
});

test('the block names the text as the caller\'s and holds it whole, line breaks and all', () => {
  assert.equal(instructionBlock('look at\n  the cache\n'), `${INSTRUCTION_HEADING}\nlook at\n  the cache\n\n`);
});
