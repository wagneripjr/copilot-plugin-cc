import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const UNREPORTED = 'unreported';
const NANO_PER_CREDIT = 1_000_000_000n;
const TOKEN_KINDS = [
  ['input', 'input'],
  ['cacheRead', 'cache_read'],
  ['cacheWrite', 'cache_write'],
  ['output', 'output'],
];

function parseLine(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function eventsOf(streamText) {
  return streamText.split('\n').filter((line) => line.trim() !== '').map(parseLine).filter((event) => event && typeof event === 'object');
}

function lastOf(events, type) {
  return events.filter((event) => event.type === type).at(-1);
}

function text(value) {
  return typeof value === 'string' && value !== '' ? value : UNREPORTED;
}

function readUsage(path) {
  try {
    const usage = JSON.parse(readFileSync(path, 'utf8'));
    return usage && typeof usage === 'object' ? usage : null;
  } catch {
    return null;
  }
}

function creditsOf(nano) {
  let amount;
  if (typeof nano === 'number' && Number.isSafeInteger(nano) && nano >= 0) amount = BigInt(nano);
  else if (typeof nano === 'string' && /^\d+$/.test(nano)) amount = BigInt(nano);
  else return UNREPORTED;
  const fraction = String(amount % NANO_PER_CREDIT).padStart(9, '0').replace(/0+$/, '');
  const whole = String(amount / NANO_PER_CREDIT);
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

function tokensOf(details) {
  if (!details || typeof details !== 'object') return UNREPORTED;
  const tokens = {};
  for (const [name, key] of TOKEN_KINDS) {
    const count = details[key]?.tokenCount;
    tokens[name] = Number.isSafeInteger(count) && count >= 0 ? count : UNREPORTED;
  }
  return tokens;
}

function recordOf({ session, workspace, source }) {
  if (session === UNREPORTED) return UNREPORTED;
  const home = source.COPILOT_HOME ?? (source.HOME ? join(source.HOME, '.copilot') : null);
  if (home === null) return UNREPORTED;
  const folder = join(home, 'session-state', session);
  try {
    const first = parseLine(readFileSync(join(folder, 'events.jsonl'), 'utf8').split('\n')[0]);
    const cwd = first?.data?.context?.cwd;
    if (typeof cwd !== 'string' || realpathSync(cwd) !== realpathSync(workspace)) return UNREPORTED;
    return folder;
  } catch {
    return UNREPORTED;
  }
}

export function readEngineReport({ streamText, usagePath, workspace, source }) {
  const events = eventsOf(streamText);
  const usage = readUsage(usagePath);
  const session = text(lastOf(events, 'result')?.sessionId);
  return {
    session,
    record: recordOf({ session, workspace, source }),
    model: text(lastOf(events, 'session.auto_mode_resolved')?.data?.chosenModel ?? usage?.currentModel),
    tier: text(lastOf(events, 'session.fusion_resolved')?.data?.policy),
    credits: creditsOf(usage?.totalNanoAiu),
    tokens: tokensOf(usage?.tokenDetails),
  };
}

function nanoOf(credits) {
  const match = typeof credits === 'string' ? credits.match(/^(\d+)(?:\.(\d{1,9}))?$/) : null;
  return match ? BigInt(match[1]) * NANO_PER_CREDIT + BigInt((match[2] ?? '').padEnd(9, '0')) : null;
}

function creditsSince(after, before) {
  const to = nanoOf(after);
  const from = nanoOf(before);
  return to === null || from === null || to < from ? UNREPORTED : creditsOf(String(to - from));
}

function countSince(after, before) {
  return Number.isSafeInteger(after) && Number.isSafeInteger(before) && after >= before ? after - before : UNREPORTED;
}

function tokensSince(after, before) {
  if (typeof after !== 'object' || after === null || typeof before !== 'object' || before === null) return UNREPORTED;
  return Object.fromEntries(TOKEN_KINDS.map(([name]) => [name, countSince(after[name], before[name])]));
}

export function spendSince(totals, earlier) {
  return {
    credits: creditsSince(totals.credits, earlier?.credits),
    tokens: tokensSince(totals.tokens, earlier?.tokens),
  };
}
