import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STORE_VARIABLE = 'CLAUDE_PLUGIN_DATA';
const ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function storeRoot(source) {
  const root = source[STORE_VARIABLE];
  if (typeof root !== 'string' || root === '') {
    throw new Error(`${STORE_VARIABLE} is not set, so the job store has nowhere to live`);
  }
  return root;
}

export function jobDirectory({ root, id }) {
  if (!ID_SHAPE.test(id)) throw new Error(`${JSON.stringify(id)} is not a job id`);
  return join(root, 'jobs', id);
}

function writeAtomic(path, value) {
  const staging = `${path}.${process.pid}.tmp`;
  writeFileSync(staging, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(staging, path);
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function createJob({ root, workspace, request }) {
  const id = randomBytes(6).toString('hex');
  const directory = jobDirectory({ root, id });
  mkdirSync(directory, { recursive: true });
  const record = { id, workspace: realpathSync(workspace), state: 'running', createdAt: new Date().toISOString() };
  writeAtomic(join(directory, 'request.json'), request);
  writeAtomic(join(directory, 'job.json'), record);
  return record;
}

export function readJob({ root, id }) {
  return readJson(join(jobDirectory({ root, id }), 'job.json'));
}

export function readRequest({ root, id }) {
  return readJson(join(jobDirectory({ root, id }), 'request.json'));
}

export function updateJob({ root, id, patch }) {
  const record = { ...readJob({ root, id }), ...patch };
  writeAtomic(join(jobDirectory({ root, id }), 'job.json'), record);
  return record;
}

const CANCEL_MARK = 'cancel-requested.json';

export function markCancelRequested({ root, id }) {
  writeAtomic(join(jobDirectory({ root, id }), CANCEL_MARK), { requestedAt: new Date().toISOString() });
}

export function cancelRequested({ root, id }) {
  return readJson(join(jobDirectory({ root, id }), CANCEL_MARK)) !== null;
}
