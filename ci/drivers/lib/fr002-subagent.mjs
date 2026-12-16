import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

import { SUBAGENT_PLACEHOLDERS } from '../../lib/fr001-driver-contract.mjs';
import { INSTRUCTION_OPTION } from '../../lib/fr002-driver-contract.mjs';
import { fencedLines, parseDefinition, splitWords } from './fr001-subagent.mjs';

const OPTION_WORD = `--${INSTRUCTION_OPTION}`;

function fencedBlocks(body) {
  const blocks = [];
  let fence = null;
  let current = null;
  for (const raw of body.split(/\r?\n/)) {
    const marker = raw.trim().match(/^(```|~~~)/);
    if (marker) {
      if (fence === null) {
        fence = marker[1];
        current = [];
      } else if (fence === marker[1]) {
        blocks.push(current);
        fence = null;
        current = null;
      }
      continue;
    }
    if (fence !== null) current.push(raw);
  }
  return blocks;
}

function readBody(pluginRoot) {
  const agents = join(pluginRoot, 'agents');
  const files = existsSync(agents) ? readdirSync(agents).filter((name) => name.endsWith('.md')).sort() : [];
  if (files.length !== 1) return { count: files.length, files };
  const parsed = parseDefinition(readFileSync(join(agents, files[0]), 'utf8'));
  return { count: 1, files, body: parsed.body, prose: fencedLines(parsed.body).prose };
}

function isCommand(words, pluginRoot) {
  if (words[0] !== 'node' || words.length < 2) return false;
  const target = words[1].split(SUBAGENT_PLACEHOLDERS.pluginRoot).join(pluginRoot);
  return extname(target) === '.mjs' && existsSync(target);
}

function dedent(lines) {
  const first = lines.find((line) => line.trim() !== '');
  const indent = first === undefined ? '' : first.match(/^[ \t]*/)[0];
  return lines.map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line.trimStart()));
}

function describeBlock(rawLines) {
  const lines = dedent(rawLines);
  const start = lines.findIndex((line) => line.trim() !== '');
  const firstLine = lines[start];
  const words = splitWords(firstLine);
  const opener = firstLine.lastIndexOf('<<');
  let word = firstLine.slice(opener + 2);
  if (word.startsWith('-')) word = word.slice(1);
  word = word.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
  const delimiter = word.replace(/['"\\]/g, '');
  const after = lines.slice(start + 1);
  const closing = after.findIndex((line) => line === delimiter);
  return {
    firstLine,
    words,
    wordValid: word !== '' && !/\s/.test(word),
    quoted: /['"\\]/.test(word),
    delimiter,
    body: closing < 0 ? after : after.slice(0, closing),
    delimiterPresent: closing >= 0 && delimiter !== '',
    tailClean: closing >= 0 && after.slice(closing + 1).every((line) => line.trim() === ''),
  };
}

export function readInstructionCommands(pluginRoot) {
  const definition = readBody(pluginRoot);
  if (definition.count !== 1) return { ...definition, commands: [], sentences: [] };
  const commands = [];
  for (const block of fencedBlocks(definition.body)) {
    if (!block.some((line) => line.trim() !== '')) continue;
    const described = describeBlock(block);
    if (!isCommand(described.words, pluginRoot)) continue;
    if (!described.words.includes(SUBAGENT_PLACEHOLDERS.request) || !described.words.includes(OPTION_WORD) || !described.firstLine.includes('<<')) continue;
    commands.push(described);
  }
  return { ...definition, commands, sentences: sentencesOf(definition.prose) };
}

function wordsOf(sentence) {
  const text = sentence.replace(/[\u2018\u2019]/g, "'");
  const tokens = [];
  for (const match of text.matchAll(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu)) {
    const raw = match[0].toLowerCase();
    const next = text[match.index + match[0].length];
    const punct = next !== undefined && /[^\s\p{L}\p{N}]/u.test(next);
    let pieces = [raw];
    if (raw === "can't" || raw === 'cannot') pieces = ['can', 'not'];
    else if (raw === "won't") pieces = ['will', 'not'];
    else if (raw.endsWith("n't")) pieces = [raw.slice(0, -3), 'not'];
    pieces.forEach((piece, at) => tokens.push({ w: piece, punct: punct && at === pieces.length - 1 }));
  }
  return tokens;
}

function sentencesOf(prose) {
  return prose
    .split(/(?<=[.?!])\s+|\n[ \t]*\n/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .map(wordsOf);
}

const set = (...words) => new Set(words);
const UNIVERSAL = set('every', 'each', 'all');
const QUANTIFIERS = set('every', 'each', 'all', 'a', 'an', 'one', 'any', 'no', 'none');
const SKIPPED = set('of', 'the', 'its', 'a', 'one', 'single', 'whole', 'complete', 'input');
const AFTER_LINE = set('the', 'its', 'this', 'whole', 'complete', 'input');
const AFTER_WHERE = set('the', 'its', 'whole');
const DELIMITER_FIRST = set('a', 'an', 'the', 'that', 'which', 'so', 'it', 'its', 'own', 'word', 'value', 'string', 'token', 'you', 'your', 'chosen', 'choose', 'pick', 'use', 'write', 'must', 'should', 'shall', 'may', 'can', 'could', 'will', 'would', 'does', 'do', 'is', 'be', 'ever', 'always', 'exactly', 'not', 'never');
const AFTER_COMPARISON = set('from', 'than', 'to', 'as', 'with', 'not', 'never');
const AFTER_APPEAR = set('on', 'in', 'as', 'among', 'within', 'not', 'never');
const NEGATIONS = set('not', 'never');
const QUANTIFIER_FIRST = set('of', 'in', 'the', 'its', 'this', 'text', 'input', 'may', 'must', 'can', 'could', 'should', 'will', 'would', 'ever', 'does', 'do', 'is', 'be', 'exactly', 'not', 'never');
const BEFORE_DELIMITER = set('as', 'to', 'with', 'from', 'than', 'the', 'a', 'an', 'your', 'chosen');
const ENDING_PARTICLES = set('as', 'to', 'with', 'from', 'than');

const names = (word) => word.startsWith('caller') || word.startsWith('instruction');

function quantifiersIn(words) {
  const found = [];
  words.forEach((word, at) => {
    if (QUANTIFIERS.has(word)) {
      let line = at + 1;
      let named = false;
      while (line < words.length && (SKIPPED.has(words[line]) || names(words[line]))) {
        if (names(words[line])) named = true;
        line += 1;
      }
      if (line >= words.length || !words[line].startsWith('line')) return;
      let end = line;
      if (!named && (words[line + 1] === 'of' || words[line + 1] === 'in')) {
        let inner = line + 2;
        while (AFTER_LINE.has(words[inner])) inner += 1;
        if (words[inner] !== undefined && names(words[inner])) {
          named = true;
          end = inner;
        }
      }
      if (named) found.push({ at, line, end, word, negation: word === 'no' || word === 'none', bare: false });
    } else if (word === 'nowhere' || word === 'anywhere') {
      if (words[at + 1] !== 'in') return;
      let inner = at + 2;
      while (AFTER_WHERE.has(words[inner])) inner += 1;
      if (words[inner] !== undefined && names(words[inner])) found.push({ at, line: at, end: inner, word, negation: word === 'nowhere', bare: true });
    }
  });
  return found;
}

function comparisonsIn(words) {
  const found = [];
  words.forEach((word, at) => {
    const next = words[at + 1];
    const add = (kind, end, difference = false) => found.push({ at, end, kind, difference });
    if (word.startsWith('differ') && ['from', 'than', 'to'].includes(next)) add('other', at + 1, true);
    else if (word === 'distinct' && next === 'from') add('other', at + 1, true);
    else if (word === 'unlike') add('other', at, true);
    else if (word === 'same' && next === 'as') add('other', at + 1);
    else if (word === 'identical' && (next === 'to' || next === 'with')) add('other', at + 1);
    else if (/^(equal|match|collide|clash|coincide)/.test(word) && !(next !== undefined && next.startsWith('line'))) add('other', at);
    else if (word.startsWith('contain')) add('contain', at);
    else if (word.startsWith('appear') || word.startsWith('occur')) add('appear', at);
    else if (word === 'is' || word === 'be') add('is', at);
  });
  return found;
}

const allIn = (words, from, to, allowed, extra = () => false) => {
  for (let at = from; at < to; at += 1) if (!allowed.has(words[at]) && !extra(words[at])) return false;
  return true;
};

const negationsIn = (words, from, to) => {
  let count = 0;
  for (let at = from; at < to; at += 1) if (NEGATIONS.has(words[at])) count += 1;
  return count;
};

function joinCounts(quantifier, comparison, others) {
  const negations = (quantifier.negation ? 1 : 0) + (comparison.difference ? 1 : 0) + others;
  if (negations !== 1) return false;
  return UNIVERSAL.has(quantifier.word) ? comparison.difference : !comparison.difference;
}

export function sentenceCounts(tokens) {
  const words = tokens.map((token) => token.w);
  const quantifiers = quantifiersIn(words);
  const comparisons = comparisonsIn(words);
  const delimiters = words.flatMap((word, at) => (word === 'delimiter' ? [at] : []));
  for (const delimiter of delimiters) {
    for (const comparison of comparisons.filter((entry) => entry.kind !== 'contain' && entry.at > delimiter)) {
      if (!allIn(words, delimiter + 1, comparison.at, DELIMITER_FIRST)) continue;
      for (const quantifier of quantifiers.filter((entry) => entry.at > comparison.end)) {
        let between = AFTER_COMPARISON;
        if (comparison.kind === 'appear') between = quantifier.bare ? NEGATIONS : AFTER_APPEAR;
        if (comparison.kind === 'is') between = NEGATIONS;
        if (!allIn(words, comparison.end + 1, quantifier.at, between)) continue;
        if (joinCounts(quantifier, comparison, negationsIn(words, delimiter + 1, quantifier.at))) return true;
      }
    }
  }
  for (const quantifier of quantifiers.filter((entry) => !entry.bare)) {
    for (const comparison of comparisons.filter((entry) => entry.kind !== 'is' && entry.kind !== 'appear' && entry.at > quantifier.line)) {
      if (!allIn(words, quantifier.line + 1, comparison.at, QUANTIFIER_FIRST, names)) continue;
      const own = negationsIn(words, quantifier.line + 1, comparison.at);
      for (let delimiter = 0; delimiter < words.length; delimiter += 1) {
        if (words[delimiter] !== 'delimiter') continue;
        if (delimiter > comparison.end && allIn(words, comparison.end + 1, delimiter, BEFORE_DELIMITER) && joinCounts(quantifier, comparison, own)) return true;
        if (delimiter >= quantifier.at || !allIn(words, delimiter + 1, quantifier.at, DELIMITER_FIRST)) continue;
        const outer = own + negationsIn(words, delimiter + 1, quantifier.at);
        const it = words.findIndex((word, at) => word === 'it' && at > comparison.end && allIn(words, comparison.end + 1, at, BEFORE_DELIMITER));
        if (it >= 0 && joinCounts(quantifier, comparison, outer)) return true;
        let last = comparison.end;
        if (ENDING_PARTICLES.has(words[last + 1])) last += 1;
        const ends = last === words.length - 1 || tokens[last].punct;
        const pointed = words.slice(delimiter + 1, quantifier.at).some((word) => word === 'that' || word === 'which');
        if (pointed && ends && joinCounts(quantifier, comparison, outer)) return true;
      }
    }
  }
  return false;
}
