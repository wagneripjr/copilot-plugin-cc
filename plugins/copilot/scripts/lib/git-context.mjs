import { execFile } from 'node:child_process';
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

export async function collectGitContext({ cwd, source }) {
  const [status, diff] = await Promise.all([
    readGit(UNCOMMITTED.status, { cwd, source }),
    readGit(UNCOMMITTED.diff, { cwd, source }),
  ]);
  return { status, diff };
}
