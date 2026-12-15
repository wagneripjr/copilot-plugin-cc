import { boundFromEnvironment } from './bound.mjs';
import { parseReviewArgs } from './cli-args.mjs';
import { buildEngineArgv } from './engine-argv.mjs';
import { startEngine } from './engine-process.mjs';
import { collectGitContext } from './git-context.mjs';

const OPENING = {
  uncommitted: () => 'Review the uncommitted changes of this repository.',
  'base-ref': ({ ref }) => `Review the changes of this repository since the base ref ${ref}.`,
  'named-files': () => 'Review the files named below.',
};

function contextLines({ target }, context) {
  if (target.kind === 'named-files') {
    return context.files.flatMap(({ path, content }) => [`file: ${path}`, content]);
  }
  if (target.kind === 'base-ref') {
    return ['git log of the commits after the base ref:', context.log, 'git status:', context.status, `git diff against ${target.ref}:`, context.diff];
  }
  return ['git status:', context.status, 'git diff against HEAD:', context.diff];
}

function promptFor(request, context) {
  return [
    `${OPENING[request.target.kind](request.target)} Report findings only; change nothing.`,
    'Read the files you need with your reading tools.',
    '',
    ...contextLines(request, context),
  ].join('\n');
}

export async function runReview({ args, source, cwd, engine = startEngine, collect = collectGitContext }) {
  const request = parseReviewArgs(args);
  const context = await collect({ cwd, source, target: request.target });
  if (request.target.kind === 'uncommitted' && context.status.trim() === '') {
    throw new Error('nothing to review: the working tree has no uncommitted changes; name a base ref with --base or files with --file');
  }
  const argv = buildEngineArgv({ prompt: promptFor(request, context), ...request });
  const run = await engine({ argv, source, cwd, timeoutMs: boundFromEnvironment(source) });
  if (!run.started) throw new Error('copilot is not installed or not on PATH');
  if (run.exitCode !== 0) throw new Error(run.stderr.trim() || `copilot exited ${run.exitCode}`);
  return 'Review finished.\n';
}
