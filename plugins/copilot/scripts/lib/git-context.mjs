import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { buildEngineEnvironment } from './engine-env.mjs';

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 64 * 1024 * 1024;

const UNCOMMITTED = {
  status: ['status', '--porcelain=v1', '--untracked-files=all'],
  diff: ['diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD'],
};

async function readGit(args, { cwd, source }) {
  const env = { ...buildEngineEnvironment(source), GIT_OPTIONAL_LOCKS: '0' };
  try {
    const { stdout } = await execFileAsync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: MAX_BUFFER });
    return stdout;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('git is not installed');
    throw new Error(`git ${args[0]} failed: ${String(error.stderr ?? error.message).trim()}`);
  }
}

async function uncommitted({ cwd, source }) {
  const [status, diff] = await Promise.all([
    readGit(UNCOMMITTED.status, { cwd, source }),
    readGit(UNCOMMITTED.diff, { cwd, source }),
  ]);
  return { status, diff };
}

async function sinceBase(ref, { cwd, source }) {
  const [status, log, diff] = await Promise.all([
    readGit(UNCOMMITTED.status, { cwd, source }),
    readGit(['log', '--no-color', '--oneline', `${ref}..HEAD`], { cwd, source }),
    readGit(['diff', '--no-ext-diff', '--no-textconv', '--no-color', ref], { cwd, source }),
  ]);
  return { status, log, diff };
}

async function namedFiles(paths, { cwd }) {
  const files = await Promise.all(paths.map(async (path) => {
    try {
      return { path, content: await readFile(resolve(cwd, path), 'utf8') };
    } catch (error) {
      throw new Error(`cannot read ${path}: ${error.code === 'ENOENT' ? 'no such file' : error.message}`);
    }
  }));
  return { files };
}

export async function collectGitContext({ cwd, source, target = { kind: 'uncommitted' } }) {
  if (target.kind === 'base-ref') return sinceBase(target.ref, { cwd, source });
  if (target.kind === 'named-files') return namedFiles(target.files, { cwd });
  return uncommitted({ cwd, source });
}
