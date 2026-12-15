import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withUsageFile } from './engine-argv.mjs';
import { buildEngineEnvironment } from './engine-env.mjs';
import { readEngineReport, spendSince } from './engine-report.mjs';
import { readFinalAnswer } from './engine-stream.mjs';
import { differences, takeFingerprint } from './fingerprint.mjs';
import { cancelRequested, jobDirectory, readJob, readRequest, storeRoot, updateJob } from './job-store.mjs';

const ENGINE = 'copilot';
const STORE_VARIABLE = 'CLAUDE_PLUGIN_DATA';

export function stillRunningLine(jobId) {
  return `still running: ${jobId}`;
}

function readStream(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

const placesOf = (request) => [request.cwd, ...(request.directories ?? [])];

async function takePrints(request, source, when) {
  const prints = [];
  for (const directory of placesOf(request)) {
    try {
      prints.push(await takeFingerprint({ directory, source }));
    } catch (error) {
      const subject = directory === request.cwd ? 'the workspace' : `the directory ${directory}`;
      throw new Error(`${subject} could not be read ${when} the review: ${error.message}`);
    }
  }
  return prints;
}

function movedBetween(request, before, after) {
  return placesOf(request).flatMap((directory, index) => differences(before[index], after[index]).map((change) => (index === 0 ? change : `${directory}: ${change}`)));
}

function earlierTotals(root, { previousJobId }) {
  return previousJobId ? readJob({ root, id: previousJobId })?.sessionTotals ?? null : null;
}

export async function runWorker({ jobId, source, workerPid }) {
  const root = storeRoot(source);
  const request = readRequest({ root, id: jobId });
  const directory = jobDirectory({ root, id: jobId });
  const streamPath = join(directory, 'stream.jsonl');
  const usagePath = join(directory, 'usage.json');
  const update = (patch) => updateJob({ root, id: jobId, patch });
  const cancelled = () => cancelRequested({ root, id: jobId });
  const endCancelled = () => update({ state: 'cancelled', endedAt: new Date().toISOString() });
  if (workerPid !== undefined) update({ workerPid });
  if (cancelled()) return endCancelled();
  let before;
  try {
    before = await takePrints(request, source, 'before');
  } catch (error) {
    update({ state: 'failed', error: error.message, endedAt: new Date().toISOString() });
    return;
  }
  if (cancelled()) return endCancelled();
  return new Promise((resolve) => {
    let stderr = '';
    let spoke = false;
    let ended = false;
    const finish = (patch) => {
      if (ended) return;
      ended = true;
      update({ ...(cancelled() ? { state: 'cancelled' } : patch), endedAt: new Date().toISOString() });
      resolve();
    };
    const child = spawn(ENGINE, withUsageFile(request.argv, usagePath), { cwd: request.cwd, env: buildEngineEnvironment(source), stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      appendFileSync(streamPath, chunk);
      if (!spoke && chunk.includes('\n')) {
        spoke = true;
        update({ engineStartedAt: new Date().toISOString() });
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('spawn', () => {
      update({ enginePid: child.pid });
      if (cancelled()) child.kill('SIGTERM');
    });
    child.once('error', (error) => {
      finish({ state: 'failed', error: error.code === 'ENOENT' ? 'copilot is not installed or not on PATH' : error.message });
    });
    child.once('close', async (exitCode, signal) => {
      if (exitCode === 0) {
        let moved;
        try {
          moved = movedBetween(request, before, await takePrints(request, source, 'after'));
        } catch (error) {
          return finish({ state: 'failed', exitCode, error: error.message });
        }
        if (moved.length > 0) return finish({ state: 'failed', exitCode, error: `the review changed what it must leave as it was: ${moved.join('; ')}` });
        const streamText = readStream(streamPath);
        const findings = readFinalAnswer(streamText);
        const reported = readEngineReport({ streamText, usagePath, workspace: request.cwd, source });
        const sessionTotals = { credits: reported.credits, tokens: reported.tokens };
        const report = request.resume ? { ...reported, ...spendSince(sessionTotals, earlierTotals(root, request.resume)) } : reported;
        return finish({ state: 'succeeded', exitCode, report, sessionTotals, ...(findings === null ? {} : { findings }) });
      }
      const reason = stderr.trim() || (signal ? `copilot was ended by ${signal}` : `copilot exited ${exitCode}`);
      return finish({ state: 'failed', exitCode, error: reason });
    });
  });
}

export function workerEnvironment(source) {
  return { ...buildEngineEnvironment(source), [STORE_VARIABLE]: storeRoot(source) };
}

export function startWorker({ jobId, source }) {
  const worker = spawn(process.execPath, [fileURLToPath(import.meta.url), jobId], {
    detached: true,
    stdio: 'ignore',
    env: workerEnvironment(source),
  });
  worker.unref();
}

const isMain = process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) await runWorker({ jobId: process.argv[2], source: process.env, workerPid: process.pid });
