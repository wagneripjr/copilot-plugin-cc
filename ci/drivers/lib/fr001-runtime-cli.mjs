import { join } from 'node:path';

export const RUNTIME_ENTRY = join('scripts', 'copilot-companion.mjs');
export const MANIFEST = join('.claude-plugin', 'plugin.json');
export const UNREPORTED = 'unreported';

const JOB_LINE = /^[ \t]*job(?:[ \t]+id)?[ \t]*[:=][ \t]*(\S+)[ \t]*$/im;
const STATES = ['running', 'succeeded', 'failed', 'cancelled'];

export function reviewArgv({ target, model, effort, cap, directories, background }) {
  const argv = ['review'];
  if (background) argv.push('--background');
  if (target.kind === 'uncommitted') argv.push('--uncommitted');
  if (target.kind === 'base-ref') argv.push('--base', target.ref);
  if (target.kind === 'named-files') for (const file of target.files) argv.push('--file', file);
  if (model !== null) argv.push('--model', model);
  if (effort !== null) argv.push('--effort', effort);
  if (cap !== null) argv.push('--cap', String(cap));
  for (const directory of directories) argv.push('--add-dir', directory.path);
  return argv;
}

export function followUpArgv({ sessionId, cap, directories, background }) {
  const argv = ['follow-up', '--session', sessionId];
  if (background) argv.push('--background');
  if (cap !== null) argv.push('--cap', String(cap));
  for (const directory of directories) argv.push('--add-dir', directory.path);
  return argv;
}

export function jobIdFrom(text) {
  return text.match(JOB_LINE)?.[1] ?? null;
}

export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const wordIn = (text, word) => new RegExp(`(?<![\\w.-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`).test(text);

export function holdsWord(text, word) {
  return wordIn(text, word);
}

function jobsOfParsed(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.jobs)) return parsed.jobs;
    if (parsed.job && typeof parsed.job === 'object') return [parsed.job];
    if ('id' in parsed || 'jobId' in parsed) return [parsed];
  }
  return null;
}

const idOf = (job) => job.id ?? job.jobId ?? null;
const stateOf = (job) => job.state ?? job.status ?? null;

export function textField(text, names) {
  const pattern = new RegExp(`^[ \\t]*(?:${names.join('|')})[ \\t]*[:=][ \\t]*(.+?)[ \\t]*$`, 'im');
  return text.match(pattern)?.[1] ?? null;
}

export function viewOf(reading) {
  const parsed = parseJson(reading.stdout);
  const jobs = parsed === undefined ? null : jobsOfParsed(parsed);
  return {
    parsed,
    jobs: jobs?.map((job) => ({ raw: job, id: idOf(job), state: stateOf(job) })) ?? null,
    text: reading.stdout,
  };
}

export function jobOf(reading, jobId) {
  const view = viewOf(reading);
  if (view.jobs) {
    const found = view.jobs.find((job) => job.id === jobId);
    return found ? { ...found, json: true } : null;
  }
  if (!holdsWord(view.text, jobId)) return null;
  const state = textField(view.text, ['state', 'status']);
  const named = state ? state.toLowerCase().split(/[^a-z]+/).find((word) => STATES.includes(word)) : null;
  return { raw: null, id: jobId, state: named ?? null, json: false, text: view.text };
}

function leaves(value, found = []) {
  if (typeof value === 'string') found.push(value);
  else if (Array.isArray(value)) value.forEach((inner) => leaves(inner, found));
  else if (value && typeof value === 'object') Object.values(value).forEach((inner) => leaves(inner, found));
  return found;
}

export function holds(reading, needle) {
  if (reading.stdout.includes(needle)) return true;
  const parsed = parseJson(reading.stdout);
  return parsed !== undefined && leaves(parsed).some((leaf) => leaf.includes(needle));
}

const KEYS = Object.freeze({
  session: ['session', 'sessionId', 'copilotSession'],
  record: ['record', 'recordLocation', 'sessionRecord', 'recordPath'],
  model: ['model'],
  tier: ['tier'],
  credits: ['credits'],
  tokens: ['tokens'],
  findings: ['findings'],
});

export function fieldOf(job, name) {
  if (!job.json) return { present: false, value: undefined };
  for (const key of KEYS[name]) if (job.raw[key] !== undefined) return { present: true, value: job.raw[key] };
  return { present: false, value: undefined };
}

export function isUnreported(value) {
  if (typeof value === 'string') return value.toLowerCase().replace(/[^a-z]+/g, ' ').trim() === UNREPORTED;
  if (value && typeof value === 'object') {
    const inner = Object.values(value);
    return inner.length > 0 && inner.every(isUnreported);
  }
  return false;
}

const TOKEN_KINDS = Object.freeze({ input: 'input', cacheread: 'cacheRead', cachewrite: 'cacheWrite', output: 'output' });

export function tokensOf(value) {
  if (!value || typeof value !== 'object') return null;
  const found = {};
  for (const [key, count] of Object.entries(value)) {
    const kind = TOKEN_KINDS[key.toLowerCase().replace(/[^a-z]/g, '').replace(/tokens?$|count$/, '')];
    if (kind) found[kind] = typeof count === 'object' && count !== null ? count.tokenCount ?? count.count : count;
  }
  return found;
}

export function scaledDecimal(value) {
  let text;
  if (typeof value === 'number') text = Number.isFinite(value) ? value.toFixed(9) : null;
  else if (typeof value === 'string') text = value.trim().match(/^(\d+(?:\.\d+)?)(?![\d.])/)?.[1] ?? null;
  else text = null;
  if (text === null) return null;
  const [whole, fraction = ''] = text.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  if (trimmed.length > 9) return null;
  return BigInt(whole) * 1_000_000_000n + BigInt(trimmed.padEnd(9, '0'));
}

export function decimalOfNano(nano) {
  const whole = BigInt(nano) / 1_000_000_000n;
  const fraction = String(BigInt(nano) % 1_000_000_000n).padStart(9, '0').replace(/0+$/, '');
  return fraction === '' ? String(whole) : `${whole}.${fraction}`;
}
