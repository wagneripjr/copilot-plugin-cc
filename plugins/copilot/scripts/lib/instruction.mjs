export const INSTRUCTION_HEADING = "Caller's instruction:";

async function readStandardInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export async function readInstruction(read = readStandardInput) {
  const text = await read();
  return text.endsWith('\n') ? text.slice(0, -1) : text;
}

export function instructionBlock(instruction) {
  return `${INSTRUCTION_HEADING}\n${instruction}\n`;
}
