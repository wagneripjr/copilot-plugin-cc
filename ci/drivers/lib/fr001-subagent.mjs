import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

import { SUBAGENT_PLACEHOLDERS } from '../../lib/fr001-driver-contract.mjs';

const INSTRUCTED_OPTION = '--instruction-stdin';

const unquote = (value) => {
  const text = value.trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) return text.slice(1, -1).replace(/\\(["\\])/g, '$1');
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  return text;
};

export function parseDefinition(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { fields: {}, body: text };
  const lines = match[1].split(/\r?\n/);
  const fields = {};
  for (let i = 0; i < lines.length; i += 1) {
    const found = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!found) continue;
    const [, key, raw] = found;
    const value = raw.trim();
    if (value === '') {
      const items = [];
      while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) {
        i += 1;
        items.push(unquote(lines[i].replace(/^\s*-\s+/, '')));
      }
      fields[key] = items.length > 0 ? items : '';
    } else if (/^[|>][+-]?$/.test(value)) {
      const block = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1] === '')) {
        i += 1;
        block.push(lines[i].trim());
      }
      fields[key] = (value.startsWith('|') ? block.join('\n') : block.join(' ')).trim();
    } else {
      let joined = value;
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]) && !/^\s*-\s+/.test(lines[i + 1])) {
        i += 1;
        joined = `${joined} ${lines[i].trim()}`;
      }
      fields[key] = unquote(joined);
    }
  }
  return { fields, body: match[2] };
}

export function toolsOf(fields) {
  if (!Object.hasOwn(fields, 'tools')) return null;
  const value = fields.tools;
  if (Array.isArray(value)) return value.map((tool) => tool.trim()).filter(Boolean);
  return String(value).replace(/^\[|\]$/g, '').split(',').map((tool) => unquote(tool)).filter(Boolean);
}

export function splitWords(line) {
  const words = [];
  let current = '';
  let quoted = false;
  let started = false;
  for (const character of line) {
    if (character === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && /\s/.test(character)) {
      if (started) words.push(current);
      current = '';
      started = false;
    } else {
      current += character;
      started = true;
    }
  }
  if (started) words.push(current);
  return words;
}

export function fencedLines(body) {
  const lines = [];
  const outside = [];
  let fence = null;
  for (const raw of body.split(/\r?\n/)) {
    const marker = raw.trim().match(/^(```|~~~)/);
    if (marker) {
      fence = fence === null ? marker[1] : fence === marker[1] ? null : fence;
      outside.push('');
      continue;
    }
    if (fence !== null) {
      const line = raw.trim();
      if (line !== '') lines.push(line);
    } else outside.push(raw);
  }
  return { documented: lines, prose: outside.join('\n') };
}

export function sentencesOf(prose) {
  return prose
    .split(/(?<=[.?!])\s+|\n[ \t]*\n/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .map((sentence) => sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean));
}

export function readDefinition(pluginRoot) {
  const agents = join(pluginRoot, 'agents');
  const files = existsSync(agents) ? readdirSync(agents).filter((name) => name.endsWith('.md')).sort() : [];
  if (files.length !== 1) return { count: files.length, files };
  const parsed = parseDefinition(readFileSync(join(agents, files[0]), 'utf8'));
  const { documented, prose } = fencedLines(parsed.body);
  const commands = documented
    .map((line) => ({ line, words: splitWords(line) }))
    .filter(({ words }) => {
      if (words[0] !== 'node' || words.length < 2) return false;
      const target = words[1].split(SUBAGENT_PLACEHOLDERS.pluginRoot).join(pluginRoot);
      return extname(target) === '.mjs' && existsSync(target);
    });
  const commandLines = new Set(commands.map(({ line }) => line));
  return {
    count: 1,
    files,
    fields: parsed.fields,
    description: parsed.fields.description ?? null,
    tools: toolsOf(parsed.fields),
    documented,
    commands,
    stillRunning: documented.filter((line) => !commandLines.has(line) && line.includes(SUBAGENT_PLACEHOLDERS.jobId)),
    sentences: sentencesOf(prose),
  };
}

export function commandsOf(definition, kind) {
  const { request, jobId } = SUBAGENT_PLACEHOLDERS;
  if (kind === 'review') return definition.commands.filter(({ line, words }) => line.includes(request) && !words.includes(INSTRUCTED_OPTION));
  return definition.commands.filter(({ line, words }) => words.includes(kind) && line.includes(jobId));
}

export function absenceOf(definition) {
  if (definition.count === 0) return 'the plugin ships no agent definition under agents';
  if (definition.count > 1) return `the plugin ships ${definition.count} agent definitions under agents, not one`;
  return null;
}
