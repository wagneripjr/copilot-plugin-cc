import { boundFromEnvironment } from './bound.mjs';
import { parseReviewArgs } from './cli-args.mjs';
import { buildEngineArgv } from './engine-argv.mjs';
import { startEngine } from './engine-process.mjs';
import { collectGitContext } from './git-context.mjs';

function promptFor({ status, diff }) {
  return [
    'Review the uncommitted changes of this repository. Report findings only; change nothing.',
    'Read the files you need with your reading tools.',
    '',
    'git status:',
    status,
    'git diff against HEAD:',
    diff,
  ].join('\n');
}

export async function runReview({ args, source, cwd, engine = startEngine, collect = collectGitContext }) {
  const request = parseReviewArgs(args);
  const context = await collect({ cwd, source });
  const argv = buildEngineArgv({ prompt: promptFor(context), ...request });
  const run = await engine({ argv, source, cwd, timeoutMs: boundFromEnvironment(source) });
  if (!run.started) throw new Error('copilot is not installed or not on PATH');
  if (run.exitCode !== 0) throw new Error(run.stderr.trim() || `copilot exited ${run.exitCode}`);
  return 'Review finished.\n';
}
