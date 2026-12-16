import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';

import { InstrumentError } from '../lib/feature-runner.mjs';
import { FIXTURES, SUBAGENT_PLACEHOLDERS } from '../lib/fr001-driver-contract.mjs';
import { absenceOf, commandsOf, readDefinition } from './lib/fr001-subagent.mjs';

const RUNTIME_EXTENSIONS = Object.freeze(['.mjs', '.js', '.cjs', '.ts', '.mts', '.cts', '.py', '.rb', '.pl']);
const DEPENDENCY_KEYS = Object.freeze(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies']);
const SHELL_NAMES = Object.freeze(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const SIBLINGS_FIXTURE = 'fr001-sibling-subagent-descriptions.json';
const BUILTINS = new Set(builtinModules.flatMap((name) => [name, name.replace(/^node:/, '')]));

class Refusal extends Error {}

const fail = (message) => {
  throw new Refusal(message);
};

const collapse = (text) => text.replace(/\s+/g, ' ').trim();

function walk(root) {
  const files = [];
  const directories = [];
  const visit = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        directories.push(path);
        visit(path);
      } else if (entry.isFile() || entry.isSymbolicLink()) files.push(path);
    }
  };
  if (existsSync(root)) visit(root);
  return { files: files.sort(), directories };
}

function specifiersOf(source) {
  const found = [];
  const patterns = [
    /\bimport\s*(['"])([^'"\n]+)\1/g,
    /\b(?:import|export)\s+(?:type\s+)?[\w$*{}\s,]*?\bfrom\s*(['"])([^'"\n]+)\1/g,
    /\bimport\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g,
    /\brequire\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g,
  ];
  for (const pattern of patterns) for (const match of source.matchAll(pattern)) found.push(match[2]);
  const computedDynamic = (source.match(/\bimport\s*\(/g) ?? []).length - (source.match(/\bimport\s*\(\s*(['"`])[^'"`\n]+\1\s*\)/g) ?? []).length;
  const computedRequire = (source.match(/\brequire\s*\(/g) ?? []).length - (source.match(/\brequire\s*\(\s*(['"`])[^'"`\n]+\1\s*\)/g) ?? []).length;
  return { found, computed: computedDynamic + computedRequire };
}

export class PluginSourceDriverImpl {
  #pluginRoot;
  #fixtures;

  constructor(repoRoot) {
    this.#pluginRoot = join(repoRoot, 'plugins', 'copilot');
    this.#fixtures = join(repoRoot, FIXTURES);
  }

  async close() {}

  #plugin() {
    return walk(this.#pluginRoot);
  }

  #runtimeFiles(tree) {
    return tree.files.filter((path) => RUNTIME_EXTENSIONS.includes(extname(path)));
  }

  #needRuntime() {
    const tree = this.#plugin();
    if (!tree.files.some((path) => extname(path) === '.mjs')) fail('the plugin ships no .mjs file, so there is no runtime to scan');
    return tree;
  }

  #name(path) {
    return relative(this.#pluginRoot, path).split(sep).join('/');
  }

  #definition() {
    this.#needRuntime();
    const definition = readDefinition(this.#pluginRoot);
    const missing = absenceOf(definition);
    if (missing) fail(missing);
    return definition;
  }

  async confirmSubagentNamesCopilotAndReviews() {
    const definition = this.#definition();
    if (typeof definition.description !== 'string' || definition.description.trim() === '') fail('the forwarding subagent\'s definition has no description');
    const description = definition.description;
    const missing = [];
    if (!/\bcopilot\b/i.test(description)) missing.push('the word Copilot');
    if (!/\breview/i.test(description)) missing.push('a word beginning review');
    if (missing.length > 0) fail(`the forwarding subagent's description lacks ${missing.join(' and ')}: ${JSON.stringify(description)}`);
  }

  async confirmSubagentDiffersFromSiblings() {
    const definition = this.#definition();
    if (typeof definition.description !== 'string' || definition.description.trim() === '') fail('the forwarding subagent\'s definition has no description');
    const path = join(this.#fixtures, SIBLINGS_FIXTURE);
    if (!existsSync(path)) throw new InstrumentError(`the sibling subagent descriptions are missing under ${FIXTURES}`);
    const siblings = JSON.parse(readFileSync(path, 'utf8'));
    const own = collapse(definition.description);
    const same = Object.entries(siblings).filter(([, sibling]) => collapse(sibling.description) === own).map(([name]) => name);
    if (same.length > 0) fail(`the forwarding subagent's description is the ${same.join(' and ')} plugin's, word for word`);
  }

  async confirmSubagentToolsAreBashOnly() {
    const definition = this.#definition();
    if (definition.tools === null) fail('the forwarding subagent\'s definition names no tools, which gives it every tool');
    if (definition.tools.length !== 1 || definition.tools[0] !== 'Bash') fail(`the forwarding subagent's tools are ${JSON.stringify(definition.tools)}, not exactly Bash`);
  }

  #hasSentence(definition, words) {
    return definition.sentences.some((sentence) => words.every((word) => (word.endsWith('*') ? sentence.some((candidate) => candidate.startsWith(word.slice(0, -1))) : sentence.includes(word))));
  }

  async confirmSubagentForwardsOnce() {
    const definition = this.#definition();
    const reviews = commandsOf(definition, 'review');
    if (reviews.length !== 1) fail(`the definition documents ${reviews.length} review commands carrying ${SUBAGENT_PLACEHOLDERS.request}, not one`);
    const carried = reviews[0].line.split(SUBAGENT_PLACEHOLDERS.request).length - 1;
    if (carried !== 1) fail(`the review command carries ${SUBAGENT_PLACEHOLDERS.request} ${carried} times, not once`);
    if (!this.#hasSentence(definition, ['once', 'review'])) fail('no instruction of the definition holds the words once and review');
    if (!this.#hasSentence(definition, ['stdout', 'unchanged'])) fail('no instruction of the definition holds the words stdout and unchanged');
  }

  async confirmSubagentWaitsThenRepliesWithResult() {
    const definition = this.#definition();
    const problems = [];
    if (definition.stillRunning.length !== 1) problems.push(`it documents ${definition.stillRunning.length} still-running lines, not one`);
    const statuses = commandsOf(definition, 'status');
    const results = commandsOf(definition, 'result');
    if (statuses.length !== 1) problems.push(`it documents ${statuses.length} status commands, not one`);
    if (results.length !== 1) problems.push(`it documents ${results.length} result commands, not one`);
    if (!this.#hasSentence(definition, ['status', 'wait*'])) problems.push('no instruction holds the word status and a word beginning wait');
    if (!this.#hasSentence(definition, ['result', 'stdout', 'unchanged'])) problems.push('no instruction holds the words result, stdout and unchanged');
    if (problems.length > 0) fail(`the forwarding subagent is not told to wait then reply with the result: ${problems.join('; ')}`);
  }

  async confirmRuntimeIsZeroDependencyNode() {
    const tree = this.#needRuntime();
    const problems = [];
    const runtime = this.#runtimeFiles(tree);
    for (const path of runtime.filter((file) => extname(file) !== '.mjs')) problems.push(`${this.#name(path)} is not a .mjs file`);
    for (const path of runtime.filter((file) => extname(file) === '.mjs')) {
      const { found, computed } = specifiersOf(readFileSync(path, 'utf8'));
      if (computed > 0) problems.push(`${this.#name(path)} has ${computed} dynamic import or require of a computed specifier`);
      for (const specifier of found) {
        if (specifier.startsWith('node:') || BUILTINS.has(specifier)) continue;
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
          const target = resolve(dirname(path), specifier);
          const inside = target.startsWith(`${this.#pluginRoot}${sep}`);
          if (inside && existsSync(target) && statSync(target).isFile()) continue;
        }
        problems.push(`${this.#name(path)} imports ${specifier}, which is neither a node: module, a Node built-in nor a file of the plugin`);
      }
    }
    for (const path of tree.files.filter((file) => basename(file) === 'package.json')) {
      let manifest = {};
      try {
        manifest = JSON.parse(readFileSync(path, 'utf8'));
      } catch {
        problems.push(`${this.#name(path)} is not valid JSON`);
        continue;
      }
      for (const key of DEPENDENCY_KEYS) if (manifest[key] !== undefined && Object.keys(manifest[key]).length > 0) problems.push(`${this.#name(path)} declares ${key}`);
    }
    for (const directory of tree.directories.filter((path) => basename(path) === 'node_modules')) problems.push(`${this.#name(directory)} is a node_modules directory`);
    if (problems.length > 0) fail(`the plugin's runtime is not zero-dependency Node: ${problems.join('; ')}`);
  }

  async confirmNoShellOrCommandLine() {
    const tree = this.#needRuntime();
    const patterns = [
      ['shell: true', /shell\s*:\s*true/],
      ['exec(', /exec\s*\(/],
      ['execSync(', /execSync\s*\(/],
    ];
    const found = [];
    for (const path of this.#runtimeFiles(tree)) {
      const source = readFileSync(path, 'utf8');
      for (const [label, pattern] of patterns) if (pattern.test(source)) found.push(`${this.#name(path)} contains ${label}`);
    }
    if (found.length > 0) fail(`the runtime asks for a shell or runs a command line: ${found.join('; ')}`);
  }

  async confirmNoShellScript() {
    const tree = this.#needRuntime();
    const found = [];
    for (const path of tree.files) {
      if (extname(path) === '.sh') {
        found.push(`${this.#name(path)} ends .sh`);
        continue;
      }
      const head = readFileSync(path).subarray(0, 512).toString('utf8').split('\n')[0];
      if (!head.startsWith('#!')) continue;
      const words = head.slice(2).trim().split(/\s+/);
      const interpreter = basename(words[0]) === 'env' ? words.find((word, index) => index > 0 && !word.startsWith('-')) : words[0];
      if (SHELL_NAMES.includes(basename(interpreter ?? ''))) found.push(`${this.#name(path)} starts with a ${basename(interpreter)} shebang`);
    }
    if (found.length > 0) fail(`the plugin holds a shell script: ${found.join('; ')}`);
  }

  async confirmNoAgenticSdlcReach() {
    const tree = this.#needRuntime();
    const found = [];
    for (const path of tree.files) {
      if (/^(README|LICENSE|CHANGELOG)/i.test(basename(path))) continue;
      if (readFileSync(path).toString('utf8').includes('agentic-sdlc')) found.push(this.#name(path));
    }
    if (found.length > 0) fail(`plugin files reach for agentic-sdlc: ${found.join(', ')}`);
  }
}

export async function createPluginSourceDriver({ repoRoot }) {
  return new PluginSourceDriverImpl(repoRoot);
}
