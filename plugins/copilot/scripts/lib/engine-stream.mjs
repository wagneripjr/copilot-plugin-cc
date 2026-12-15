const MESSAGE = 'assistant.message';
const FINAL = 'final_answer';

function eventOf(line) {
  if (line.trim() === '') return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function readFinalAnswer(streamText) {
  let last = null;
  let marked = null;
  for (const line of streamText.split('\n')) {
    const event = eventOf(line);
    if (event?.type !== MESSAGE || typeof event.data?.content !== 'string') continue;
    last = event.data.content;
    if (event.data.phase === FINAL) marked = event.data.content;
  }
  return marked ?? last;
}
