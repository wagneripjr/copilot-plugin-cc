import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, readlink, realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { buildEngineEnvironment } from './engine-env.mjs';

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 256 * 1024 * 1024;
const MAX_LISTED = 20;
const STASH_REF = 'refs/stash';
const BRANCH_PREFIX = 'refs/heads/';

async function readGit(args, { directory, source, absentWhenExit = [] }) {
  const env = { ...buildEngineEnvironment(source), GIT_OPTIONAL_LOCKS: '0' };
  try {
    const { stdout } = await execFileAsync('git', args, { cwd: directory, env, encoding: 'utf8', maxBuffer: MAX_BUFFER });
    return stdout;
  } catch (error) {
    if (absentWhenExit.includes(error.code)) return '';
    if (error.code === 'ENOENT') throw new Error('git is not installed');
    throw new Error(`git ${args[0]} failed in ${directory}: ${String(error.stderr ?? error.message).trim()}`);
  }
}

async function readFiles(root, skipGit) {
  const found = {};
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const name = relative(root, path);
      if (skipGit && name === '.git') continue;
      if (entry.isSymbolicLink()) found[name] = `link ${await readlink(path)}`;
      else if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) found[name] = createHash('sha256').update(await readFile(path)).digest('hex');
    }
  };
  await walk(root);
  return found;
}

function linesOf(text) {
  return text.split('\n').filter((line) => line !== '');
}

async function readGitState(directory, source) {
  const read = (args, absentWhenExit) => readGit(args, { directory, source, absentWhenExit });
  const refs = {};
  for (const line of linesOf(await read(['for-each-ref', '--format=%(refname) %(objectname)']))) {
    const [name, object] = line.split(' ');
    if (name !== STASH_REF) refs[name] = object;
  }
  const index = {};
  for (const entry of (await read(['ls-files', '-s', '-z'])).split('\0').filter((item) => item !== '')) {
    const tab = entry.indexOf('\t');
    const [mode, object, stage] = entry.slice(0, tab).split(' ');
    index[`${entry.slice(tab + 1)}\0${stage}`] = `${mode} ${object}`;
  }
  return {
    head: {
      target: (await read(['symbolic-ref', '-q', 'HEAD'], [1])).trim(),
      commit: (await read(['rev-parse', '-q', '--verify', 'HEAD'], [1])).trim(),
    },
    refs,
    stash: linesOf(await read(['stash', 'list', '--format=%H %gd'])),
    index,
  };
}

export async function takeFingerprint({ directory, source }) {
  const real = await realpath(directory);
  const isGit = existsSync(join(real, '.git'));
  return {
    files: await readFiles(real, isGit),
    git: isGit ? await readGitState(real, source) : null,
  };
}

function keysOf(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])];
}

function compareEach(before, after, describe) {
  const found = [];
  for (const key of keysOf(before, after)) {
    if (before[key] === after[key]) continue;
    const verb = !(key in before) ? 'added' : !(key in after) ? 'removed' : 'changed';
    found.push(describe(key, verb));
  }
  return found;
}

function gitDifferences(before, after) {
  const found = [];
  if (before.head.target !== after.head.target || before.head.commit !== after.head.commit) found.push('HEAD moved');
  found.push(...compareEach(before.refs, after.refs, (name, verb) => (name.startsWith(BRANCH_PREFIX) ? `branch ${name.slice(BRANCH_PREFIX.length)} ${verb}` : `ref ${name} ${verb}`)));
  if (JSON.stringify(before.stash) !== JSON.stringify(after.stash)) found.push('stash changed');
  found.push(...compareEach(before.index, after.index, (key, verb) => `${key.split('\0')[0]} staged entry ${verb}`));
  return found;
}

export function differences(before, after) {
  const found = compareEach(before.files, after.files, (name, verb) => `${name} was ${verb}`);
  if (before.git !== null && after.git !== null) found.push(...gitDifferences(before.git, after.git));
  else if ((before.git === null) !== (after.git === null)) found.push('the git directory appeared or disappeared');
  if (found.length <= MAX_LISTED) return found;
  return [...found.slice(0, MAX_LISTED), `and ${found.length - MAX_LISTED} more`];
}
