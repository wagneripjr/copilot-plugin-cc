import { sep } from 'node:path';

import { DEFAULT_CAP, FUSION } from '../../lib/fr001-driver-contract.mjs';
import { INSTRUCTION_HEADINGS, RELEASED_ARGV, RELEASED_FINDINGS_ONLY, RELEASED_PLACEHOLDERS, RELEASED_PROMPTS } from '../../lib/fr002-driver-contract.mjs';

const PLACEHOLDER_VALUES = new Set(Object.values(RELEASED_PLACEHOLDERS));
const TEMPLATE_TOKENS = new RegExp([RELEASED_PLACEHOLDERS.baseRef, RELEASED_PLACEHOLDERS.gitStatus, RELEASED_PLACEHOLDERS.gitLog, RELEASED_PLACEHOLDERS.gitDiff, RELEASED_PLACEHOLDERS.namedFiles].map((token) => token.replace(/[<>]/g, '\\$&')).join('|'), 'g');

export function releasedPrompt({ kind, target, context }) {
  const name = kind === 'follow-up' ? 'followUp' : target.kind;
  const values = {
    [RELEASED_PLACEHOLDERS.baseRef]: target?.ref ?? '',
    [RELEASED_PLACEHOLDERS.gitStatus]: context?.status ?? '',
    [RELEASED_PLACEHOLDERS.gitLog]: context?.log ?? '',
    [RELEASED_PLACEHOLDERS.gitDiff]: context?.diff ?? '',
    [RELEASED_PLACEHOLDERS.namedFiles]: (context?.files ?? []).flatMap(({ path, content }) => [`file: ${path}`, content]).join('\n'),
  };
  return RELEASED_PROMPTS[name].join('\n').replace(TEMPLATE_TOKENS, (token) => values[token]);
}

export function releasedArgv({ kind, prompt, usageFile, directories, cap, model, effort, sessionId }) {
  const expand = (token) => {
    if (token === RELEASED_PLACEHOLDERS.prompt) return [prompt];
    if (token === RELEASED_PLACEHOLDERS.directories) return directories.flatMap((real) => ['--add-dir', real]);
    if (token === RELEASED_PLACEHOLDERS.cap) return [String(cap ?? DEFAULT_CAP)];
    if (token === RELEASED_PLACEHOLDERS.model) return [model ?? FUSION];
    if (token === RELEASED_PLACEHOLDERS.effort) return effort === null || effort === undefined ? [] : ['--reasoning-effort', effort];
    if (token === RELEASED_PLACEHOLDERS.session) return [sessionId];
    if (token === RELEASED_PLACEHOLDERS.usageFile) return [usageFile];
    return [token];
  };
  const argv = [];
  for (const entry of RELEASED_ARGV[kind === 'follow-up' ? 'followUp' : 'review']) {
    if (entry.length === 1 && PLACEHOLDER_VALUES.has(entry[0])) {
      argv.push(...expand(entry[0]));
      continue;
    }
    const [name, ...values] = entry;
    argv.push(name.length === 1 ? `-${name}` : `--${name}`, ...values.flatMap(expand));
  }
  return argv;
}

export function withoutPromptAndUsage(argv) {
  const kept = [];
  for (let at = 0; at < argv.length; at += 1) {
    if (argv[at] === '-p' || argv[at] === '--usage-output-file') {
      at += 1;
      continue;
    }
    kept.push(argv[at]);
  }
  return kept;
}

export function usageFileOf(argv) {
  const at = argv.indexOf('--usage-output-file');
  return at >= 0 ? argv[at + 1] ?? null : null;
}

export function insideStore(path, store) {
  return typeof path === 'string' && path.startsWith(`${store}${sep}`);
}

export function layoutProblems(held, expected) {
  if (held.length !== expected.length) return [`the argument array holds ${held.length} elements, not the ${expected.length} of the released one (${JSON.stringify(held.filter((entry, at) => entry !== expected[at]).slice(0, 4))} differ)`];
  const at = held.findIndex((entry, index) => entry !== expected[index]);
  return at < 0 ? [] : [`argument ${at} is ${JSON.stringify(held[at])}, not ${JSON.stringify(expected[at])}`];
}

function normalise(text) {
  const lowered = text.toLowerCase().replace(/[‘’]/g, "'");
  return lowered.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[^\p{L}\p{N}']+/gu, ' ');
}

const HEADING_FORMS = (() => {
  const forms = new Set();
  for (const heading of INSTRUCTION_HEADINGS) {
    const base = normalise(heading);
    for (const variant of [base, base.replace(/\binstruction\b/, 'instructions')]) {
      forms.add(variant);
      forms.add(variant.replace(/\bthe (caller|requester)/, '$1'));
    }
  }
  return [...forms];
})();

export function namesCallers(line) {
  const text = normalise(line);
  return ['', 'the '].some((lead) => HEADING_FORMS.some((form) => text === `${lead}${form}` || text.startsWith(`${lead}${form} `)));
}

const blank = (line) => /^[ \t]*$/.test(line);

export function additionProblems({ p0, p1, text, kind }) {
  const first = p1.indexOf(text);
  if (first < 0 || p1.indexOf(text, first + 1) >= 0) return [`Instruction: P1 does not hold the instruction exactly once (${first < 0 ? 'none' : 'several'})`];
  const end = first + text.length;
  if (!(first === 0 || p1[first - 1] === '\n') || !(end === p1.length || p1[end] === '\n')) return ['Instruction: the instruction does not begin at the start of a line and end at a line break or at the end of P1'];
  const above = p1.slice(0, first).split('\n');
  above.pop();
  let at = above.length - 1;
  while (at >= 0 && blank(above[at])) at -= 1;
  if (at < 0) return ['Heading: no non-blank line stands above the instruction'];
  const headingLine = above[at];
  const headingStart = above.slice(0, at).reduce((sum, line) => sum + line.length + 1, 0);
  if (!namesCallers(headingLine)) return [`Heading: the line above the instruction, ${JSON.stringify(headingLine)}, does not name what follows as the caller's`];
  if (p1.length <= p0.length) return ['Insertion: P1 is no longer than P0'];
  let prefix = 0;
  while (prefix < p0.length && p0[prefix] === p1[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < p0.length && p0[p0.length - 1 - suffix] === p1[p1.length - 1 - suffix]) suffix += 1;
  const offsets = [];
  for (let offset = Math.max(0, p0.length - suffix); offset <= Math.min(prefix, p0.length); offset += 1) {
    const stop = offset + (p1.length - p0.length);
    if (headingStart < offset || end > stop) continue;
    const run = p1.slice(offset, stop);
    const cut = `${run.slice(0, first - offset)}${run.slice(end - offset)}`;
    if (cut.split('\n').filter((line) => !blank(line)).every((line) => line === headingLine)) offsets.push(offset);
  }
  if (offsets.length === 0) return ['Insertion: P1 is not P0 with one run of text inserted that carries the heading and the instruction and nothing else'];
  const placed = offsets.some((offset) => {
    if (kind === 'follow-up') return offset >= p0.length;
    const low = p0.indexOf(RELEASED_FINDINGS_ONLY) + RELEASED_FINDINGS_ONLY.length;
    const high = p0.split('\n', 3).join('\n').length + 1;
    return offset >= low && offset <= high;
  });
  return placed ? [] : ['Placement: the heading and the instruction do not come after the runtime\'s request for findings only and before the target\'s context'];
}
