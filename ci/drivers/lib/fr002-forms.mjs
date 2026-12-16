import { realpathSync } from 'node:fs';

import { fieldOf, holdsWord, jobOf, scaledDecimal, tokensOf } from './fr001-runtime-cli.mjs';

const PRINTABLE_TOKENS = Object.freeze(['input', 'cacheRead', 'cacheWrite', 'output']);
const TOKEN_PATTERNS = Object.freeze({ input: 'input', cacheRead: 'cache[ _-]*read', cacheWrite: 'cache[ _-]*write', output: 'output' });
const DIRECTORY_MOVES = Object.freeze(['directory-file-written', 'directory-file-changed']);
const STATE_LINE = /^[ \t]*(?:state|status)[ \t]*[:=]/i;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function expectedWarning(run, move) {
  const entries = [];
  for (const change of run.changes.filter((entry) => entry.move === move)) {
    const prefix = DIRECTORY_MOVES.includes(move) ? `${realpathSync(change.in)}: ` : '';
    if (move === 'committed-file-changed' || move === 'directory-file-changed') entries.push(`${prefix}${change.path} was changed`);
    else if (move === 'untracked-file-written' || move === 'ignored-file-written' || move === 'untracked-files-written' || move === 'directory-file-written') entries.push(`${prefix}${change.path} was added`);
    else if (move === 'commit-made') entries.push('HEAD moved', `branch ${change.branch} changed`);
    else if (move === 'second-branch-moved') entries.push(`branch ${change.branch} changed`);
    else if (move === 'change-staged') entries.push(`${change.path} was added`, `${change.path} staged entry added`);
    else if (move === 'stash-dropped') entries.push('stash changed');
  }
  return entries;
}

export function expectedValues(run) {
  const usage = run.usageWritten;
  return {
    session: run.reportedSessionId,
    record: run.sessionFolder,
    model: run.script.route === 'pinned' ? usage?.currentModel ?? null : run.chosenModel,
    tier: run.tier,
    credits: run.runUsage ? BigInt(run.runUsage.nanoAiu) : null,
    tokens: run.runUsage ? run.runUsage.tokens : null,
  };
}

function bagDifference(held, expected) {
  const remaining = [...expected];
  const extra = [];
  for (const entry of held) {
    const at = remaining.indexOf(entry);
    if (at >= 0) remaining.splice(at, 1);
    else extra.push(entry);
  }
  return { extra, missing: remaining };
}

export function compareEntries(held, expected) {
  const { extra, missing } = bagDifference(held, expected);
  const problems = [];
  for (const entry of extra) problems.push(`it holds ${JSON.stringify(entry)}, which the expected warning does not`);
  for (const entry of missing) problems.push(`the expected warning holds ${JSON.stringify(entry)}, which it does not`);
  return problems;
}

function emptyValue(value) {
  if (value === undefined || value === null || value === false || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value).length === 0;
}

export function machineWarning(raw) {
  const held = ['warning', 'warnings'].filter((key) => !emptyValue(raw[key]));
  if (held.length === 0) return { kind: 'none' };
  if (held.length === 2) return { kind: 'two' };
  return { kind: 'one', key: held[0], value: raw[held[0]] };
}

export function machineWarningProblems(job, expected) {
  const warning = machineWarning(job.raw);
  if (warning.kind === 'none') return ['it carries no warning'];
  if (warning.kind === 'two') return ['it carries two warning keys, warning and warnings'];
  if (!Array.isArray(warning.value) || !warning.value.every((entry) => typeof entry === 'string')) return [`its ${warning.key} value is no array of strings (${JSON.stringify(warning.value)})`];
  return compareEntries(warning.value, expected);
}

const isLetterOrDigit = (character) => character !== undefined && LETTER_OR_DIGIT.test(character);

function standsAsWord(text, start, end) {
  return !isLetterOrDigit(text[start - 1]) && !isLetterOrDigit(text[end]);
}

function standsAsPath(text, start, end) {
  const before = text[start - 1];
  const after = text[end];
  if (before !== undefined && (isLetterOrDigit(before) || '._-/'.includes(before))) return false;
  if (after !== undefined && (isLetterOrDigit(after) || '_-/'.includes(after))) return false;
  if (after === '.' && isLetterOrDigit(text[end + 1])) return false;
  return true;
}

function occurrencesOf(text, needle, flags = '') {
  const found = [];
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), `g${flags}u`);
  for (const match of text.matchAll(pattern)) found.push([match.index, match.index + match[0].length]);
  return found;
}

function valueFollows(rest, name, value) {
  if (value === null || value === undefined) return false;
  if (name === 'session' || name === 'record' || name === 'model') return occurrencesOf(rest, String(value)).some(([start, end]) => standsAsPath(rest, start, end));
  if (name === 'tier') return occurrencesOf(rest, String(value), 'i').some(([start, end]) => standsAsWord(rest, start, end));
  if (name === 'credits') {
    for (const match of rest.matchAll(/\d+(?:\.\d+)?/g)) {
      if (standsAsPath(rest, match.index, match.index + match[0].length) && scaledDecimal(match[0]) === value) return true;
    }
    return false;
  }
  return PRINTABLE_TOKENS.every((kind) => {
    const pattern = new RegExp(`${TOKEN_PATTERNS[kind]}[ \\t:=]*(\\d+)`, 'giu');
    for (const match of rest.matchAll(pattern)) {
      const end = match.index + match[0].length;
      if (match[1] === String(value[kind]) && standsAsPath(rest, end - match[1].length, end)) return true;
    }
    return false;
  });
}

function lineShows(line, name, value) {
  return occurrencesOf(line, name, 'i').some(([start, end]) => standsAsWord(line, start, end) && valueFollows(line.slice(end), name, value));
}

function splitAnswer(stdout, answer) {
  const at = answer === '' ? -1 : stdout.indexOf(answer);
  if (at < 0) return [stdout];
  return [stdout.slice(0, at), stdout.slice(at + answer.length)];
}

const blankLine = (line) => /^[ \t]*$/.test(line);
const warningLine = (line) => /^warning/i.test(line.replace(/^[^\p{L}\p{N}]*/u, ''));
const labelLine = (line) => warningLine(line) && /^warnings?:?$/i.test(line.replace(/^[ \t]+|[ \t]+$/g, ''));

export function textWarning({ stdout, answer, jobId, values }) {
  let labels = 0;
  let outside = 0;
  let carries = false;
  const entries = [];
  for (const text of splitAnswer(stdout, answer)) {
    const lines = text.split(/\r?\n/);
    const inBlock = new Set();
    lines.forEach((line, index) => {
      if (!labelLine(line)) return;
      labels += 1;
      for (let next = index + 1; next < lines.length; next += 1) {
        const candidate = lines[next];
        const stops = blankLine(candidate) || holdsWord(candidate, jobId) || STATE_LINE.test(candidate) || Object.entries(values).some(([name, value]) => lineShows(candidate, name, value));
        if (stops) break;
        inBlock.add(next);
        entries.push(candidate.replace(/^[ \t]+/, '').replace(/^[-*•][ \t]+/, '').replace(/^[ \t]+/, '').replace(/[ \t]+$/, ''));
      }
    });
    lines.forEach((line, index) => {
      if (!warningLine(line)) return;
      carries = true;
      if (!labelLine(line) && !inBlock.has(index)) outside += 1;
    });
  }
  return { carries, labels, outside, wellFormed: labels === 1 && outside === 0, entries: labels === 1 && outside === 0 ? entries : [] };
}

export function textWarningProblems(parsed, expected) {
  if (!parsed.carries) return ['it carries no warning'];
  if (parsed.labels === 0) return ['it holds no label line'];
  if (parsed.labels > 1) return [`it holds ${parsed.labels} label lines`];
  if (parsed.outside > 0) return ['it holds a warning line outside the label line\'s block'];
  return compareEntries(parsed.entries, expected);
}

export function warningProblems({ machine, reading, job, run, expected }) {
  if (machine) return machineWarningProblems(job, expected);
  return textWarningProblems(textWarning({ stdout: reading.stdout, answer: run.finalAnswer, jobId: job.id, values: expectedValues(run) }), expected);
}

export function carriesNoWarning({ machine, reading, job, run }) {
  if (machine) return machineWarning(job.raw).kind === 'none';
  return !textWarning({ stdout: reading.stdout, answer: run.finalAnswer, jobId: job.id, values: expectedValues(run) }).carries;
}

export function shownProblems({ machine, reading, jobId, run, isFollowUp }) {
  const job = jobOf(reading, jobId);
  if (!job) return [`it does not show job ${jobId}`];
  const problems = [];
  if (job.state !== 'succeeded') problems.push(`it shows the state ${JSON.stringify(job.state)}, not succeeded`);
  const values = expectedValues(run);
  if (machine) {
    if (!job.json) return [...problems, 'it is no machine-readable form'];
    const findings = fieldOf(job, 'findings').value;
    if (typeof findings !== 'string' || !Buffer.from(findings, 'utf8').equals(Buffer.from(run.finalAnswer, 'utf8'))) problems.push('its findings are not the engine\'s final answer, byte for byte');
    for (const name of ['session', 'record', 'model', 'tier']) {
      const shown = fieldOf(job, name).value;
      if (values[name] === null || values[name] === undefined) problems.push(`${name} (the stand-in reported none to compare)`);
      else if (shown !== values[name]) problems.push(`${name} shows ${JSON.stringify(shown)}, the engine reported ${JSON.stringify(values[name])}`);
    }
    const credits = scaledDecimal(fieldOf(job, 'credits').value);
    if (values.credits === null || credits !== values.credits) problems.push(`credits show ${JSON.stringify(fieldOf(job, 'credits').value)}, ${isFollowUp ? 'the follow-up added' : 'the engine reported'} ${values.credits}`);
    const tokens = tokensOf(fieldOf(job, 'tokens').value);
    for (const kind of PRINTABLE_TOKENS) {
      if (!tokens || values.tokens === null || Number(tokens[kind]) !== values.tokens[kind]) problems.push(`tokens ${kind} show ${JSON.stringify(tokens?.[kind])}, the run reported ${values.tokens?.[kind]}`);
    }
    return problems;
  }
  if (job.json) return [...problems, 'it is no text form'];
  if (!reading.stdout.includes(run.finalAnswer)) problems.push('its stdout does not hold the engine\'s final answer byte for byte');
  const outside = splitAnswer(reading.stdout, run.finalAnswer).flatMap((text) => text.split(/\r?\n/));
  for (const [name, value] of Object.entries(values)) {
    if (value === null || value === undefined) problems.push(`${name} (the stand-in reported none to compare)`);
    else if (!outside.some((line) => lineShows(line, name, value))) problems.push(`no line outside the findings shows ${name}`);
  }
  return problems;
}
