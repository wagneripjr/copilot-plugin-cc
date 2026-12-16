import { boundFromEnvironment } from './bound.mjs';
import { parseReviewArgs } from './cli-args.mjs';
import { resolveDirectories } from './directories.mjs';
import { buildEngineArgv } from './engine-argv.mjs';
import { collectGitContext } from './git-context.mjs';
import { instructionBlock, readInstruction } from './instruction.mjs';
import { formatJob } from './job-views.mjs';
import { createJob, readJob, storeRoot } from './job-store.mjs';
import { startWorker, stillRunningLine } from './worker.mjs';

const POLL_MS = 25;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

function promptFor(request, context, instruction) {
  return [
    `${OPENING[request.target.kind](request.target)} Report findings only; change nothing.`,
    'Read the files you need with your reading tools.',
    '',
    ...(instruction === null ? [] : [instructionBlock(instruction)]),
    ...contextLines(request, context),
  ].join('\n');
}

function failure(job) {
  const error = new Error(job.error ?? 'copilot failed');
  error.output = formatJob(job);
  return error;
}

export async function handBack({ root, jobId, background, boundMs, readJob: read, pollMs }) {
  const deadline = Date.now() + boundMs;
  const jobLine = `job: ${jobId}\n`;
  for (;;) {
    const job = read({ root, id: jobId });
    if (job.state === 'failed') throw failure(job);
    if (job.state === 'succeeded' || job.state === 'cancelled') return formatJob(job);
    if (background && job.engineStartedAt) return jobLine;
    if (Date.now() >= deadline) return background ? jobLine : `${jobLine}${stillRunningLine(jobId)}\n`;
    await sleep(pollMs);
  }
}

export async function runReview({ args, source, cwd, collect = collectGitContext, create = createJob, start = startWorker, read = readJob, pollMs = POLL_MS, readStdin }) {
  const request = parseReviewArgs(args);
  const instruction = request.instruction ? await readInstruction(readStdin) : null;
  const boundMs = boundFromEnvironment(source);
  const root = storeRoot(source);
  const directories = resolveDirectories(request.directories, cwd);
  const context = await collect({ cwd, source, target: request.target });
  if (request.target.kind === 'uncommitted' && context.status.trim() === '') {
    throw new Error('nothing to review: the working tree has no uncommitted changes; name a base ref with --base or files with --file');
  }
  const argv = buildEngineArgv({ prompt: promptFor(request, context, instruction),...request, directories });
  const job = create({ root, workspace: cwd, request: { argv, cwd, directories } });
  start({ jobId: job.id, source });
  return handBack({ root, jobId: job.id, background: request.background, boundMs, readJob: read, pollMs });
}
