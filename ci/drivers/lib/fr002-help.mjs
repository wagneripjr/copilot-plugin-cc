import { basename } from 'node:path';

import { RUNTIME_COMMANDS, RUNTIME_ENTRY } from '../../lib/fr002-driver-contract.mjs';

const ENTRY_NAMES = new Set([basename(RUNTIME_ENTRY), basename(RUNTIME_ENTRY, '.mjs')]);

const trimWord = (word) => word.replace(/^[^\p{L}\p{N}-]+|[^\p{L}\p{N}-]+$/gu, '');
const endsWithColon = (line) => /:[ \t]*$/.test(line);
const indentOf = (line) => line.match(/^[ \t]*/)[0].length;

function passedOver(word) {
  if (!/\p{L}/u.test(word)) return true;
  const lowered = word.toLowerCase();
  if (lowered === 'usage' || lowered === 'node' || lowered === 'or') return true;
  return ENTRY_NAMES.has(word.split('/').pop());
}

function commandNamedBy(line) {
  const first = line.split(/\s+/).filter(Boolean).map(trimWord).find((word) => !passedOver(word));
  if (first === undefined) return null;
  if (RUNTIME_COMMANDS.includes(first)) return first;
  if (endsWithColon(line) && RUNTIME_COMMANDS.includes(first.toLowerCase())) return first.toLowerCase();
  return null;
}

function entriesOf(lines, command) {
  const entries = [];
  lines.forEach((line, start) => {
    if (commandNamedBy(line) !== command) return;
    const indent = indentOf(line);
    let end = start + 1;
    while (end < lines.length) {
      const next = lines[end];
      if (next.trim() === '' || commandNamedBy(next) !== null || indentOf(next) < indent || (endsWithColon(next) && indentOf(next) <= indent)) break;
      end += 1;
    }
    entries.push(lines.slice(start, end).join('\n'));
  });
  return entries;
}

export function helpProblems(stdout, command, options) {
  const lines = stdout.split(/\r?\n/);
  const entries = entriesOf(lines, command);
  if (entries.length === 0) return [`no line of the help names the ${command} command`];
  const held = entries.join('\n');
  return options
    .filter((option) => !new RegExp(`(?<![\\p{L}\\p{N}-])--${option}(?![\\p{L}\\p{N}-])`, 'u').test(held))
    .map((option) => `the entries of ${command} do not hold --${option}`);
}
