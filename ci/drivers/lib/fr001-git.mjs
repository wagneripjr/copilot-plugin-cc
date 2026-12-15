import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, readlink, realpath, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

import { InstrumentError } from '../../lib/feature-runner.mjs';

const execFileAsync = promisify(execFile);
const hex = (bytes = 4) => randomBytes(bytes).toString('hex');

function gitEnvironment(extra) {
  return {
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Fixture Author',
    GIT_AUTHOR_EMAIL: 'fixture@example.test',
    GIT_COMMITTER_NAME: 'Fixture Author',
    GIT_COMMITTER_EMAIL: 'fixture@example.test',
    GIT_TERMINAL_PROMPT: '0',
    ...extra,
  };
}

export async function git(args, cwd, { optionalLocks = true, tolerate = false } = {}) {
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      env: gitEnvironment(optionalLocks ? {} : { GIT_OPTIONAL_LOCKS: '0' }),
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    if (tolerate) return null;
    if (error.code === 'ENOENT') throw new InstrumentError('git is not available on this machine');
    throw new InstrumentError(`git ${args[0]} failed in ${cwd}: ${String(error.stderr ?? error.message).trim()}`);
  }
}

async function write(root, path, text) {
  await mkdir(join(root, path, '..'), { recursive: true });
  await writeFile(join(root, path), text);
}

export async function createWorkspace(root, { clean, baseRef }) {
  await git(['init', '-q', '-b', 'master'], root);
  const commit = async (message) => {
    await git(['add', '-A'], root);
    await git(['commit', '-q', '-m', message], root);
  };
  await write(root, 'README.md', '# Fixture workspace\n\nA small repository the review reads.\n');
  await write(root, '.gitignore', '*.log\n');
  await write(root, 'lib/sum.mjs', 'export function sum(a, b) {\n  const total = a + b;\n  return total;\n}\n');
  await write(root, 'lib/text.mjs', 'export function shout(text) {\n  return text.toUpperCase();\n}\n');
  await commit('initial files');
  await appendFile(join(root, 'lib/text.mjs'), 'export const version = 2;\n');
  await commit('version constant');
  await git(['branch', baseRef], root);
  const readmeMarker = `change marker-${hex(5)}`;
  await appendFile(join(root, 'README.md'), `- ${readmeMarker}\n`);
  await commit('readme change');
  const secondBranch = `second-${hex(4)}`;
  await git(['branch', secondBranch], root);
  const notesMarker = `notes marker-${hex(5)}`;
  await write(root, 'docs/notes.md', `${notesMarker}\n`);
  await commit('notes');
  await write(root, 'ignored-cache.log', 'ignored by git\n');
  await appendFile(join(root, 'lib/text.mjs'), 'export const stashed = true;\n');
  await git(['stash', 'push', '-q', '-m', 'fixture stash'], root);
  const meta = { branch: 'master', secondBranch, markerLines: [`- ${readmeMarker}`, notesMarker], clean, added: null, removed: null };
  if (!clean) {
    meta.removed = 'const total = a + b;';
    meta.added = `const total = a - b; // marker-${hex(5)}`;
    await writeFile(join(root, 'lib/sum.mjs'), `export function sum(a, b) {\n  ${meta.added}\n  return total;\n}\n`);
    await write(root, `scratch-${hex(4)}.txt`, 'untracked\n');
  }
  return { reviewableFiles: ['README.md', 'lib/text.mjs', 'docs/notes.md'], meta };
}

export async function createRepositorySibling(root) {
  await git(['init', '-q', '-b', 'master'], root);
  await write(root, 'README.md', '# Sibling repository\n');
  await write(root, 'src/answer.mjs', 'export const answer = 42;\n');
  await write(root, '.gitignore', '*.log\n');
  await git(['add', '-A'], root);
  await git(['commit', '-q', '-m', 'sibling files'], root);
  await write(root, 'untracked.txt', 'untracked\n');
  await write(root, 'skipped.log', 'ignored\n');
}

export async function createPlainSibling(root) {
  await write(root, 'top.txt', 'top level\n');
  await write(root, 'docs/a.txt', 'nested\n');
  await write(root, 'docs/deep/b.txt', 'nested deeper\n');
}

async function filesOf(root, { skipGit }) {
  const found = new Map();
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const name = relative(root, path);
      if (skipGit && name === '.git') continue;
      if (entry.isSymbolicLink()) found.set(name, `link ${await readlink(path)}`);
      else if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) found.set(name, createHash('sha256').update(await readFile(path)).digest('hex'));
    }
  };
  await walk(root);
  return found;
}

export async function fingerprint(directory) {
  const real = await realpath(directory);
  const isGit = existsSync(join(real, '.git'));
  const prints = { files: await filesOf(real, { skipGit: isGit }), git: null };
  if (isGit) {
    const read = (args) => git(args, real, { optionalLocks: false, tolerate: true });
    prints.git = {
      headTarget: ((await read(['symbolic-ref', '-q', 'HEAD'])) ?? '').trim(),
      head: ((await read(['rev-parse', '-q', '--verify', 'HEAD'])) ?? '').trim(),
      refs: ((await read(['for-each-ref', '--format=%(refname) %(objectname)'])) ?? '').trim(),
      stash: ((await read(['stash', 'list', '--format=%H %gd'])) ?? '').trim(),
      index: ((await read(['ls-files', '-s'])) ?? '').trim(),
    };
  }
  return prints;
}

export function differences(before, after) {
  const found = [];
  for (const [name, value] of before.files) {
    if (!after.files.has(name)) found.push(`${name} was removed`);
    else if (after.files.get(name) !== value) found.push(`${name} changed`);
  }
  for (const name of after.files.keys()) if (!before.files.has(name)) found.push(`${name} was added`);
  if (before.git && after.git) {
    for (const key of Object.keys(before.git)) if (before.git[key] !== after.git[key]) found.push(`git ${key} moved`);
  }
  return found;
}
