import { readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { readJob, storeRoot } from './job-store.mjs';

const UNREPORTED = 'unreported';

function parseViewArgs(args) {
  const parsed = { id: null, json: false };
  for (const arg of args) {
    if (arg === '--json') parsed.json = true;
    else if (arg.startsWith('-')) throw new Error(`unknown option ${JSON.stringify(arg)}`);
    else if (parsed.id === null) parsed.id = arg;
    else throw new Error('one job id at most');
  }
  return parsed;
}

const REPORT_NAMES = ['session', 'record', 'model', 'tier', 'credits', 'tokens'];
const TOKEN_KINDS = ['input', 'cacheRead', 'cacheWrite', 'output'];

function reportOf(job) {
  return job.state === 'succeeded' && job.report && typeof job.report === 'object' ? job.report : null;
}

function reportLines(job) {
  const report = reportOf(job);
  if (report === null) return '';
  return REPORT_NAMES.map((name) => {
    const value = report[name];
    if (name === 'tokens' && value && typeof value === 'object') return `tokens: ${TOKEN_KINDS.map((kind) => `${kind}=${value[kind] ?? UNREPORTED}`).join(' ')}\n`;
    return `${name}: ${value ?? UNREPORTED}\n`;
  }).join('');
}

function warningsOf(job) {
  return job.state === 'succeeded' && Array.isArray(job.warnings) ? job.warnings : [];
}

function warningLines(job) {
  const warnings = warningsOf(job);
  return warnings.length === 0 ? '' : `warnings:\n${warnings.map((entry) => `${entry}\n`).join('')}`;
}

function summaryOf(job) {
  const summary = { id: job.id, state: job.state };
  const report = reportOf(job);
  if (report !== null) for (const name of REPORT_NAMES) summary[name] = report[name] ?? UNREPORTED;
  if (job.state === 'succeeded' && typeof job.findings === 'string') summary.findings = job.findings;
  if (warningsOf(job).length > 0) summary.warnings = job.warnings;
  if (job.state === 'failed' && job.error !== undefined) summary.error = job.error;
  summary.createdAt = job.createdAt;
  return summary;
}

export function formatJob(job) {
  const head = `job: ${job.id}\nstate: ${job.state}\n`;
  if (job.state === 'succeeded') {
    const lines = `${head}${reportLines(job)}${warningLines(job)}`;
    return typeof job.findings === 'string' ? `${lines}${job.findings}` : `${lines}findings: ${UNREPORTED}\n`;
  }
  if (job.state === 'failed') return `${head}error: ${job.error ?? UNREPORTED}\n`;
  return head;
}

export function jobsOf({ root, cwd }) {
  const workspace = realpathSync(cwd);
  let names;
  try {
    names = readdirSync(join(root, 'jobs'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names
    .map((id) => readJob({ root, id }))
    .filter((job) => job !== null && job.workspace === workspace)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id.localeCompare(a.id)));
}

function jobNamed({ root, id }) {
  const job = readJob({ root, id });
  if (job === null) throw new Error(`no job ${id}`);
  return job;
}

export function runStatus({ args, source, cwd }) {
  const { id, json } = parseViewArgs(args);
  const root = storeRoot(source);
  if (id !== null) {
    const job = jobNamed({ root, id });
    return json ? `${JSON.stringify(summaryOf(job), null, 2)}\n` : formatJob(job);
  }
  const jobs = jobsOf({ root, cwd });
  if (json) return `${JSON.stringify({ jobs: jobs.map(summaryOf) }, null, 2)}\n`;
  return jobs.map((job) => `${job.id} ${job.state} ${job.createdAt}\n`).join('');
}

export function runResult({ args, source, cwd }) {
  const { id, json } = parseViewArgs(args);
  const root = storeRoot(source);
  const job = id !== null ? jobNamed({ root, id }) : jobsOf({ root, cwd })[0];
  if (!job) throw new Error('no review in this workspace yet');
  return json ? `${JSON.stringify(summaryOf(job), null, 2)}\n` : formatJob(job);
}
