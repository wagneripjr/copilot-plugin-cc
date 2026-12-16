export const INSTRUCTION_HEADING = "Caller's instruction:";

async function readStandardInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export async function readInstruction(read = readStandardInput) {
  const text = await read();
  const instruction = text.endsWith('\n') ? text.slice(0, -1) : text;
  if (instruction === '') throw new Error('--instruction-stdin received an empty instruction: standard input held no text; write the instruction on standard input or leave the option out');
  if (instruction.includes('\0')) throw new Error('--instruction-stdin received an instruction holding a NUL character, which no process argument can carry; remove it');
  return instruction;
}

export function instructionBlock(instruction) {
  return `${INSTRUCTION_HEADING}\n${instruction}\n`;
}
