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

test('an instruction holding no character after its one trailing line break is refused, naming the option and saying it is empty', async () => {
  for (const nothing of ['', '\n']) {
    await assert.rejects(readInstruction(handing(nothing)), (error) => error.message.includes('--instruction-stdin') && /\bempty\b/.test(error.message));
  }
});

test('an instruction of only spaces, or of a second line break, is text and is not refused', async () => {
  assert.equal(await readInstruction(handing('   ')), '   ');
  assert.equal(await readInstruction(handing('\n\n')), '\n');
});

test('an instruction holding a NUL character is refused naming the option and the character, wherever the NUL stands', async () => {
  for (const text of ['a\0b', '\0', 'tail\0\n']) {
    await assert.rejects(readInstruction(handing(text)), (error) => error.message.includes('--instruction-stdin') && /\bNUL\b/.test(error.message));
  }
});

test('the block names the text as the caller\'s and holds it whole, line breaks and all', () => {
  assert.equal(instructionBlock('look at\n  the cache\n'), `${INSTRUCTION_HEADING}\nlook at\n  the cache\n\n`);
});
