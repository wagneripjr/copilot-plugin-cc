import { markCancelRequested, readJob, storeRoot, updateJob } from './job-store.mjs';

const GRACE_MS = 3000;
const POLL_MS = 25;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseCancelArgs(args) {
  let id = null;
  for (const arg of args) {
    if (arg.startsWith('-')) throw new Error(`unknown option ${JSON.stringify(arg)}`);
    if (id !== null) throw new Error('cancel takes one job id');
    id = arg;
  }
  if (id === null) throw new Error('cancel takes one job id');
  return id;
}

function alive(pid) {
  if (!Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function signal(pid, name) {
  try {
    process.kill(pid, name);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

async function waitGone(pid, graceMs, pollMs) {
  const end = Date.now() + graceMs;
  while (alive(pid) && Date.now() < end) await sleep(pollMs);
  return !alive(pid);
}

async function endJobProcesses({ root, id, workerPid, graceMs, pollMs }) {
  if (!alive(workerPid)) return;
  const enginePid = () => readJob({ root, id }).enginePid;
  let asked = false;
  const end = Date.now() + graceMs;
  while (alive(workerPid) && Date.now() < end) {
    if (!asked && alive(enginePid())) {
      signal(enginePid(), 'SIGTERM');
      asked = true;
    }
    await sleep(pollMs);
  }
  if (!alive(workerPid)) return;
  if (alive(enginePid())) signal(enginePid(), 'SIGKILL');
  if (await waitGone(workerPid, graceMs, pollMs)) return;
  signal(workerPid, 'SIGKILL');
  if (!(await waitGone(workerPid, graceMs, pollMs))) throw new Error(`the worker process ${workerPid} is still alive after SIGKILL, so the job was not marked cancelled`);
}

export async function runCancel({ args, source, graceMs = GRACE_MS, pollMs = POLL_MS }) {
  const id = parseCancelArgs(args);
  const root = storeRoot(source);
  const job = readJob({ root, id });
  if (job === null) throw new Error(`no job ${id}`);
  if (job.state !== 'running') throw new Error(`job ${id} is ${job.state}, not running, so there is nothing to cancel`);
  markCancelRequested({ root, id });
  const settle = Date.now() + graceMs;
  let current = readJob({ root, id });
  while (current.state === 'running' && current.workerPid === undefined && current.enginePid === undefined && Date.now() < settle) {
    await sleep(pollMs);
    current = readJob({ root, id });
  }
  await endJobProcesses({ root, id, workerPid: current.workerPid, graceMs, pollMs });
  const final = readJob({ root, id });
  if (final.state !== 'cancelled') updateJob({ root, id, patch: { state: 'cancelled', endedAt: new Date().toISOString() } });
  return `job: ${id}\nstate: cancelled\n`;
}
