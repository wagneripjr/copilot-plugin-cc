import { boundFromEnvironment } from './bound.mjs';
import { resolveDirectories } from './directories.mjs';
import { buildEngineArgv } from './engine-argv.mjs';
import { createJob, readJob, readRequest, storeRoot } from './job-store.mjs';
import { instructionBlock, readInstruction } from './instruction.mjs';
import { jobsOf } from './job-views.mjs';
import { handBack } from './review.mjs';
import { startWorker } from './worker.mjs';

const POLL_MS = 25;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const PROMPT = 'Continue the review of this session. Report any further findings only; change nothing. Read the files you need with your reading tools.';

function valueOf(args, i) {
  const value = args[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${args[i]} needs a value`);
  return value;
}

export function parseFollowUpArgs(args) {
  const parsed = { session: null, cap: null, directories: [], background: false, instruction: false };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--background') {
      parsed.background = true;
      continue;
    }
    if (flag === '--instruction-stdin') {
      parsed.instruction = true;
      continue;
    }
    if (flag === '--session') parsed.session = valueOf(args, i);
    else if (flag === '--cap') parsed.cap = valueOf(args, i);
    else if (flag === '--add-dir') parsed.directories.push(valueOf(args, i));
    else throw new Error(`unknown follow-up option ${JSON.stringify(flag)}`);
    i += 1;
  }
  if (parsed.session === null) throw new Error('a follow-up names the Copilot session to continue: --session <id>');
  if (!SESSION_ID.test(parsed.session)) throw new Error(`${JSON.stringify(parsed.session)} is not a Copilot session id`);
  return parsed;
}

function previousJobOf({ root, cwd, session }) {
  const found = jobsOf({ root, cwd }).find((job) => job.report?.session === session || readRequest({ root, id: job.id })?.resume?.session === session);
  return found?.id ?? null;
}

function promptFor(instruction) {
  return instruction === null ? PROMPT : `${PROMPT}\n\n${instructionBlock(instruction)}`;
}

export async function runFollowUp({ args, source, cwd, create = createJob, start = startWorker, read = readJob, pollMs = POLL_MS, readStdin }) {
  const { session, cap, directories: named, background, instruction: hasInstruction } = parseFollowUpArgs(args);
  const instruction = hasInstruction ? await readInstruction(readStdin) : null;
  const boundMs = boundFromEnvironment(source);
  const root = storeRoot(source);
  const directories = resolveDirectories(named, cwd);
  const resume = { session, previousJobId: previousJobOf({ root, cwd, session }) };
  const argv = buildEngineArgv({ prompt: promptFor(instruction), model: null, effort: null, cap, directories, resume: session });
  const job = create({ root, workspace: cwd, request: { argv, cwd, directories, resume } });
  start({ jobId: job.id, source });
  return handBack({ root, jobId: job.id, background, boundMs, readJob: read, pollMs });
}
