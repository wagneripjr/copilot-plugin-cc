import { execFile, spawn } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { cp, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';

import { DeadlineExhausted, InstrumentError } from '../lib/feature-runner.mjs';
import {
  BLANKET_OPTIONS,
  BOUND_VARIABLE,
  DEFAULT_BOUND_MS,
  DENIED_TOOLS,
  ENGINE_ENVIRONMENT_LIST,
  FIXTURES,
  HAND_BACK_MARGIN_MS,
  PROCESS_END_DEADLINE_MS,
  READING_TOOLS,
  SESSION_ENVIRONMENT,
  SUBAGENT_PLACEHOLDERS,
  SUITE_BOUND_MS,
  WAIT_DEADLINE_MS,
} from '../lib/fr001-driver-contract.mjs';
import { carries, listOf, occurrences, valuesOf } from './lib/fr001-argv.mjs';
import { createPlainSibling, createRepositorySibling, createWorkspace, differences, fingerprint } from './lib/fr001-git.mjs';
import {
  MANIFEST,
  RUNTIME_ENTRY,
  decimalOfNano,
  fieldOf,
  followUpArgv,
  holds,
  holdsWord,
  isUnreported,
  jobIdFrom,
  jobOf,
  parseJson,
  reviewArgv,
  scaledDecimal,
  textField,
  tokensOf,
  viewOf,
} from './lib/fr001-runtime-cli.mjs';
import { StandIn } from './lib/fr001-stand-in-control.mjs';
import { offeredModels } from './lib/fr001-stand-in.mjs';
import { absenceOf, commandsOf, readDefinition } from './lib/fr001-subagent.mjs';

const execFileAsync = promisify(execFile);
const POLL_MS = 60;
const SETTLE_MS = 150;
const RUN_SETTLE_MS = 1500;
const KILL_GRACE_MS = 3000;
const TERMINAL = Object.freeze(['succeeded', 'failed', 'cancelled']);
const PRINTABLE_TOKENS = Object.freeze(['input', 'cacheRead', 'cacheWrite', 'output']);

class Refusal extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hex = (bytes = 4) => randomBytes(bytes).toString('hex');
const fail = (message) => {
  throw new Refusal(message);
};

function mintedScript() {
  return {
    route: 'router',
    finalAnswer: `## Findings default-${hex()}\n\n1. **high** \`lib/sum.mjs:2\` returns \`a - b\` where a sum is expected.`,
    earlierMessages: [`Reading the change before answering ${hex()}`],
    routedModel: `router-pick-${hex()}`,
    routedTier: 'high',
    usage: {
      nanoAiu: randomInt(100_000_000, 900_000_000),
      tokens: { input: randomInt(10_000, 90_000), cacheRead: randomInt(1_000, 9_000), cacheWrite: randomInt(100, 900), output: randomInt(1_000, 9_000) },
    },
    omit: [],
    move: null,
    moveIn: null,
    refuse: null,
    hold: null,
  };
}

async function pidAlive(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const { stdout } = await execFileAsync('ps', ['-o', 'stat=', '-p', String(pid)]);
    const state = stdout.trim();
    return state !== '' && !state.startsWith('Z');
  } catch {
    return false;
  }
}

function onlyReads(argv) {
  if (argv.includes('--version') || argv.includes('--help') || argv.includes('-h')) return true;
  if (argv.length > 0 && !argv[0].startsWith('-')) return argv[0] === 'config' && argv.length === 2;
  const prompting = argv.some((token) => token === '-p' || token === '--prompt' || token.startsWith('--prompt='));
  return prompting && !carries(argv, 'auto-tier');
}

function wholeWord(text, word) {
  return holdsWord(text, word);
}

function stackTraceIn(text) {
  return text.split(/\r?\n/).some((raw) => {
    const line = raw.trim();
    return /^at\s.*:\d+:\d+\)?$/.test(line) || /^Node\.js\s+v?\d/.test(line);
  });
}

function messageNamesNothingToReview(text) {
  return text.split(/\r?\n/).some((line) => {
    const words = line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
    const nothing = words.indexOf('nothing');
    return nothing >= 0 && words.slice(nothing + 1).includes('review');
  });
}

function mintSessionVariables() {
  const stamp = hex(6);
  return {
    sentinels: {
      [`CLAUDE_CODE_SENTINEL_${stamp.toUpperCase()}`]: `sentinel-${hex(8)}`,
      [`CLAUDE_SENTINEL_${stamp.toUpperCase()}`]: `sentinel-${hex(8)}`,
      [`FR001_SESSION_SENTINEL_${stamp.toUpperCase()}`]: `sentinel-${hex(8)}`,
    },
    id: randomUUID(),
    entrypoint: `entry-${hex(6)}`,
    claudecode: `cc-${hex(6)}`,
    tokens: { GH_TOKEN: `ghp_${hex(18)}`, GITHUB_TOKEN: `ghp_${hex(18)}`, COPILOT_GITHUB_TOKEN: `ghp_${hex(18)}` },
  };
}

export class ReviewDriverImpl {
  #repoRoot;
  #fixtures;
  #tmp = null;
  #created = [];
  #jobStore = null;
  #home = null;
  #copilotHome = null;
  #shim = null;
  #path = null;
  #pluginRoot;
  #standIn = null;
  #children = new Set();
  #bound = null;
  #session = null;
  #requests = [];
  #setups = [];
  #workspaces = new WeakMap();
  #directories = new WeakMap();
  #closed = false;

  constructor(repoRoot) {
    this.#repoRoot = repoRoot;
    this.#fixtures = join(repoRoot, FIXTURES);
    this.#pluginRoot = join(repoRoot, 'plugins', 'copilot');
  }

  async init() {
    if (!existsSync(join(this.#fixtures, 'manifest.json'))) throw new InstrumentError(`the stand-in's fixtures are missing under ${FIXTURES}`);
    this.#tmp = await realpath(tmpdir());
    this.#jobStore = await this.#directory('job-store');
    this.#home = await this.#directory('home');
    this.#copilotHome = await this.#directory('copilot-home');
    const engine = await this.#directory('engine');
    this.#shim = await this.#directory('tools');
    this.#standIn = new StandIn({ dir: engine, fixtures: this.#fixtures, copilotHome: this.#copilotHome });
    await this.#standIn.install({ version: '1.0.127', signedIn: true, tier: 'max' });
    await this.#standIn.setDefault(mintedScript());
    await this.#linkTool('node', process.execPath);
    await this.#linkTool('git', await this.#findOnPath('git'));
    const suitePath = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
    this.#path = [engine, this.#shim, ...suitePath.filter((entry) => !existsSync(join(entry, 'copilot')))].join(delimiter);
    this.#session = this.#mintSession();
  }

  async #directory(label) {
    const path = await mkdtemp(join(this.#tmp, `fr001-${label}-`));
    this.#created.push(path);
    return path;
  }

  async #findOnPath(name) {
    for (const entry of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
      const candidate = join(entry, name);
      if (existsSync(candidate)) return candidate;
    }
    throw new InstrumentError(`${name} is not on this machine's search path`);
  }

  async #linkTool(name, target) {
    await symlink(await realpath(target), join(this.#shim, name));
  }

  #mintSession() {
    return { variables: mintSessionVariables() };
  }

  #environment(session, projectDir, withBound) {
    const { variables } = session;
    const env = { PATH: this.#path, HOME: this.#home, COPILOT_HOME: this.#copilotHome };
    for (const name of ['USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG']) if (process.env[name] !== undefined) env[name] = process.env[name];
    Object.assign(env, {
      CLAUDE_PROJECT_DIR: projectDir,
      CLAUDE_PLUGIN_DATA: this.#jobStore,
      CLAUDE_PLUGIN_ROOT: this.#pluginRoot,
      CLAUDECODE: variables.claudecode,
      CLAUDE_CODE_ENTRYPOINT: variables.entrypoint,
      CLAUDE_CODE_SESSION_ID: variables.id,
      ...variables.tokens,
      ...variables.sentinels,
    });
    if (withBound) env[BOUND_VARIABLE] = String(this.#bound ?? SUITE_BOUND_MS);
    return env;
  }

  #absent(message, args = []) {
    const now = Date.now();
    return { args, env: {}, cwd: null, startedAt: now, endedAt: now, exit: null, signal: null, stdout: '', stderr: '', runningAtDeadline: false, absent: message, finished: Promise.resolve(), session: this.#session };
  }

  #invoke(args, { session = this.#session, projectDir = this.#home, cwd = this.#home, bound = true, command = null, input = null } = {}) {
    const env = this.#environment(session, projectDir, bound);
    const entry = join(this.#pluginRoot, RUNTIME_ENTRY);
    const invocation = { args, env, cwd, startedAt: Date.now(), endedAt: null, exit: null, signal: null, stdout: '', stderr: '', runningAtDeadline: false, absent: null, session, finished: Promise.resolve(), error: null };
    const [executable, ...rest] = command ?? [process.execPath, entry, ...args];
    if (command === null && !existsSync(entry)) {
      invocation.absent = `the plugin ships no runtime: ${RUNTIME_ENTRY} is missing under ${this.#pluginRoot === join(this.#repoRoot, 'plugins', 'copilot') ? 'plugins/copilot' : 'the assembled plugin'}`;
      invocation.endedAt = Date.now();
      return invocation;
    }
    const child = spawn(executable, rest, { cwd, env, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    this.#children.add(child);
    invocation.pid = child.pid;
    if (input !== null) {
      child.stdin.on('error', () => {});
      child.stdin.end(Buffer.from(input, 'utf8'));
    }
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      invocation.stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      invocation.stderr += chunk;
    });
    const streamsClosed = new Promise((resolve) => {
      let open = 2;
      const done = () => {
        open -= 1;
        if (open === 0) resolve();
      };
      child.stdout.once('close', done);
      child.stderr.once('close', done);
    });
    invocation.finished = new Promise((resolve) => {
      child.once('exit', (code, signal) => {
        invocation.exit = code;
        invocation.signal = signal;
        invocation.endedAt = Date.now();
        this.#children.delete(child);
        Promise.race([streamsClosed, sleep(300)]).then(resolve);
      });
      child.once('error', (error) => {
        invocation.error = error;
        invocation.endedAt = Date.now();
        this.#children.delete(child);
        resolve();
      });
    });
    return invocation;
  }

  async #within(invocation, ms) {
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    });
    const finished = invocation.finished.then(() => true);
    const done = await Promise.race([finished, timeout]);
    clearTimeout(timer);
    if (invocation.error) throw new InstrumentError(`the runtime could not be started: ${invocation.error.message}`);
    return done;
  }

  async #reading(args, options) {
    const invocation = this.#invoke(args, options);
    if (!(await this.#within(invocation, WAIT_DEADLINE_MS))) throw new DeadlineExhausted(`the runtime's ${args[0] ?? 'invocation'} invocation had not exited ${WAIT_DEADLINE_MS} ms after it started`);
    return invocation;
  }

  async createWorkspace(shape) {
    const root = await this.#directory('workspace');
    const { reviewableFiles, meta } = await createWorkspace(root, shape);
    const workspace = { root, baseRef: shape.baseRef, reviewableFiles };
    this.#workspaces.set(workspace, meta);
    this.#directories.set(workspace, { kind: 'repository', real: root });
    return workspace;
  }

  async createSiblingDirectory(kind) {
    const path = await this.#directory(`sibling-${kind}`);
    if (kind === 'repository') await createRepositorySibling(path);
    else await createPlainSibling(path);
    const directory = { path };
    this.#directories.set(directory, { kind, real: path });
    return directory;
  }

  async createLinkTo(directory) {
    const holder = await this.#directory('link');
    const path = join(holder, 'link');
    await symlink(await realpath(directory.path), path);
    const link = { path };
    this.#directories.set(link, { kind: this.#directories.get(directory)?.kind ?? 'plain', real: await realpath(directory.path) });
    return link;
  }

  async createNonDirectory(kind) {
    const holder = await this.#directory(`non-directory-${kind}`);
    const path = join(holder, `${kind === 'file' ? 'a-file' : 'nothing'}-${hex()}`);
    if (kind === 'file') await writeFile(path, 'a regular file\n');
    const directory = { path };
    this.#directories.set(directory, { kind, real: null });
    return directory;
  }

  async programEngine(script) {
    await this.#standIn.program(script);
  }

  async installEngine(state) {
    await this.#standIn.install(state);
  }

  async leaveEngineConfig(kind) {
    await this.#standIn.leaveConfig(kind);
  }

  async removeEngine() {
    await this.#standIn.remove();
  }

  async newSession() {
    return this.#mintSession();
  }

  async stateBound(ms) {
    this.#bound = ms;
  }

  async close() {
    if (this.#closed) return;
    this.#closed = true;
    const ended = async () => {
      for (const child of this.#children) child.kill('SIGTERM');
      const alive = async () => {
        const pids = [];
        for (const run of await this.#standIn.runs()) if (await pidAlive(run.pid)) pids.push(run.pid);
        return pids;
      };
      for (const pid of await alive()) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          continue;
        }
      }
      const deadline = Date.now() + KILL_GRACE_MS;
      while ((await alive()).length > 0 && Date.now() < deadline) await sleep(50);
      for (const pid of await alive()) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          continue;
        }
      }
      for (const child of this.#children) child.kill('SIGKILL');
      await sleep(SETTLE_MS);
    };
    await ended();
    for (const path of this.#created) await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  inner() {
    const driver = this;
    return {
      invoke: (args, options) => driver.#invoke(args, options),
      request: (kind, options) => driver.#request(kind, options),
      reading: (args, options) => driver.#reading(args, options),
      runsOf: (review) => driver.#runsOf(review),
      runOf: (review, what) => driver.#runOf(review, what),
      live: (review, what) => driver.#live(review, what),
      needJob: (review, what) => driver.#needJob(review, what),
      absent: (message, args) => driver.#absent(message, args),
      environment: (session, projectDir) => driver.#environment(session, projectDir, true),
      requests: driver.#requests,
      directories: driver.#directories,
      standIn: driver.#standIn,
      get pluginRoot() {
        return driver.#pluginRoot;
      },
      get session() {
        return driver.#session;
      },
      get jobStore() {
        return driver.#jobStore;
      },
      get shim() {
        return driver.#shim;
      },
    };
  }

  async #watched(workspace, directories) {
    const watched = new Map();
    const add = async (path) => {
      try {
        if (!statSync(path).isDirectory()) return;
        const real = await realpath(path);
        watched.set(real, { path });
      } catch {
        return;
      }
    };
    await add(workspace.root);
    for (const directory of directories) await add(directory.path);
    return watched;
  }

  async #takePrints(watched) {
    const prints = new Map();
    for (const [real] of watched) prints.set(real, await fingerprint(real));
    return prints;
  }

  async #request(kind, { workspace, directories, session, argv, absent, background, input = null, command = null }) {
    const review = {
      kind,
      workspace,
      directories,
      session,
      background,
      beginAt: Date.now(),
      invocation: null,
      jobId: null,
      watched: await this.#watched(workspace, directories),
      before: null,
      after: null,
      cancel: null,
      sessionToResume: null,
    };
    review.before = await this.#takePrints(review.watched);
    review.beginAt = Date.now();
    this.#requests.push(review);
    const invocation = absent ?? this.#invoke(argv, { session, projectDir: workspace.root, cwd: workspace.root, input, command });
    review.invocation = invocation;
    if (!invocation.absent) {
      const bound = this.#bound ?? SUITE_BOUND_MS;
      const finished = await this.#within(invocation, bound + HAND_BACK_MARGIN_MS);
      if (!finished) invocation.runningAtDeadline = true;
    }
    review.jobId = invocation.absent ? null : jobIdFrom(invocation.stdout);
    return review;
  }

  async requestReview(request) {
    return this.#request('review', {
      workspace: request.workspace,
      directories: request.directories,
      session: request.session ?? this.#session,
      argv: reviewArgv(request),
      absent: null,
      background: request.background,
    });
  }

  async requestFollowUp(request) {
    const { earlier } = request;
    const runs = earlier.invocation.absent ? [] : await this.#runsOf(earlier);
    const reported = runs.length === 1 ? runs[0].reportedSessionId : null;
    let absent = null;
    if (earlier.invocation.absent) absent = this.#absent(`the earlier review's request found no runtime: ${earlier.invocation.absent}`);
    else if (reported === null) absent = this.#absent(`the earlier review's engine reported no Copilot session id to resume (it started ${runs.length} runs)`);
    return this.#request('follow-up', {
      workspace: earlier.workspace,
      directories: request.directories,
      session: this.#session,
      argv: followUpArgv({ sessionId: reported ?? '', cap: request.cap, directories: request.directories, background: request.background }),
      absent,
      background: request.background,
    });
  }

  async #runsOf(review) {
    const index = this.#requests.indexOf(review);
    const next = this.#requests[index + 1];
    const runs = await this.#standIn.runs();
    return runs.filter((run) => run.kind === 'prompt' && run.startedAt >= review.beginAt && (next === undefined || run.startedAt < next.beginAt));
  }

  #live(review, what) {
    if (review.invocation.absent) fail(`${what}: ${review.invocation.absent}`);
  }

  #needJob(review, what) {
    if (review.jobId === null) fail(`${what}: the review's request handed back no job id (exit ${review.invocation.exit}, stdout ${JSON.stringify(review.invocation.stdout.slice(0, 200))})`);
  }

  async #settledRuns(review) {
    let runs = await this.#runsOf(review);
    const end = Date.now() + RUN_SETTLE_MS;
    while (runs.length === 0 && review.jobId !== null && Date.now() < end) {
      await sleep(POLL_MS);
      runs = await this.#runsOf(review);
    }
    return runs;
  }

  async #runOf(review, what) {
    this.#live(review, what);
    const runs = await this.#settledRuns(review);
    if (runs.length !== 1) fail(`${what}: the review's request started ${runs.length} engine runs, not one`);
    return runs[0];
  }

  async #runEnded(run) {
    const latest = (await this.#standIn.runs()).find((entry) => entry.id === run.id) ?? run;
    return latest.endedAt !== null || !(await pidAlive(latest.pid));
  }

  async #poll(condition, ms, deadline) {
    const end = Date.now() + ms;
    for (;;) {
      const value = await condition();
      if (value) return value;
      if (Date.now() >= end) throw deadline();
      await sleep(POLL_MS);
    }
  }

  async #statusOf(review) {
    const reading = await this.#reading(['status', review.jobId, '--json'], { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root });
    return jobOf(reading, review.jobId)?.state ?? null;
  }

  async #takeAfter(review) {
    if (review.after === null) review.after = await this.#takePrints(review.watched);
  }

  async awaitEngineWorking(review) {
    if (review.jobId === null) return;
    await this.#poll(async () => (await this.#runsOf(review)).length > 0, WAIT_DEADLINE_MS, () => new DeadlineExhausted(`the stand-in's run for job ${review.jobId} had not started ${WAIT_DEADLINE_MS} ms after the review was requested`));
  }

  async releaseEngine(review) {
    if (review.jobId === null) return;
    const run = await this.#poll(async () => (await this.#runsOf(review))[0] ?? null, WAIT_DEADLINE_MS, () => new DeadlineExhausted(`the stand-in's run for job ${review.jobId} had not started ${WAIT_DEADLINE_MS} ms after the review was requested, so there was nothing to release`));
    await this.#standIn.release(run.pid);
  }

  async awaitReviewEnd(review) {
    if (review.jobId === null) {
      await this.#takeAfter(review);
      return;
    }
    await this.#poll(
      async () => {
        const state = await this.#statusOf(review);
        if (!TERMINAL.includes(state)) return false;
        for (const run of await this.#runsOf(review)) if (!(await this.#runEnded(run))) return false;
        return true;
      },
      WAIT_DEADLINE_MS,
      () => new DeadlineExhausted(`job ${review.jobId} did not read terminal with its engine ended within ${WAIT_DEADLINE_MS} ms`),
    );
    await this.#takeAfter(review);
  }

  async cancel(review) {
    if (review.jobId === null) {
      review.cancel = this.#absent(`cancel: the review's request handed back no job id to cancel`);
      return;
    }
    review.cancel = await this.#reading(['cancel', review.jobId], { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root });
  }

  async readStatus(workspace, review) {
    if (review !== null && review.jobId === null) return this.#absent('status: the review has no job id to read');
    return this.#reading(['status', ...(review ? [review.jobId] : []), '--json'], { projectDir: workspace.root, cwd: workspace.root });
  }

  async readResult(workspace, review, session) {
    if (review !== null && review.jobId === null) return this.#absent('result: the review has no job id to read');
    return this.#reading(['result', ...(review ? [review.jobId] : []), '--json'], { session: session ?? this.#session, projectDir: workspace.root, cwd: workspace.root });
  }

  async runSetup() {
    const begin = Date.now();
    const reading = await this.#reading(['setup', '--json']);
    reading.window = { begin, end: reading.endedAt ?? Date.now() };
    return reading;
  }

  async assemblePluginWithVersion(version) {
    const source = join(this.#repoRoot, 'plugins', 'copilot');
    const copy = await this.#directory('plugin');
    if (existsSync(source)) await cp(source, copy, { recursive: true });
    const manifest = join(copy, MANIFEST);
    if (existsSync(manifest)) {
      const parsed = JSON.parse(await readFile(manifest, 'utf8'));
      parsed.version = version;
      await writeFile(manifest, `${JSON.stringify(parsed, null, 2)}\n`);
    }
    this.#pluginRoot = copy;
  }

  async askRuntimeVersion() {
    return this.#reading(['--version']);
  }

  async askRuntimeHelp() {
    return this.#reading(['--help'], { bound: false });
  }

  async runSubagentCommand(review, command) {
    const definition = readDefinition(this.#pluginRoot);
    const missing = absenceOf(definition);
    if (missing) return this.#absent(`the ${command} read: ${missing}`);
    const found = commandsOf(definition, command);
    if (found.length !== 1) return this.#absent(`the definition documents ${found.length} ${command} commands, not one`);
    if (review.jobId === null) return this.#absent(`the ${command} read: the review has no job id to read`);
    const words = found[0].words.map((word) => word.split(SUBAGENT_PLACEHOLDERS.jobId).join(review.jobId).split(SUBAGENT_PLACEHOLDERS.pluginRoot).join(this.#pluginRoot));
    const invocation = this.#invoke(words.slice(1), { session: this.#session, projectDir: review.workspace.root, cwd: review.workspace.root, command: words });
    if (!(await this.#within(invocation, WAIT_DEADLINE_MS))) throw new DeadlineExhausted(`the forwarding subagent's ${command} command had not exited ${WAIT_DEADLINE_MS} ms after it started`);
    return invocation;
  }

  async #resultOf(review) {
    return this.#reading(['result', review.jobId, '--json'], { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root });
  }

  async #resultJob(review, what) {
    this.#live(review, what);
    this.#needJob(review, what);
    await this.awaitReviewEnd(review);
    const reading = await this.#resultOf(review);
    if (reading.exit !== 0) fail(`${what}: the result read for job ${review.jobId} exited ${reading.exit}`);
    const job = jobOf(reading, review.jobId);
    if (!job) fail(`${what}: the result read does not show job ${review.jobId}`);
    return { reading, job };
  }

  async confirmFindingsAreFinalAnswer(review) {
    const run = await this.#runOf(review, 'findings');
    const { job } = await this.#resultJob(review, 'findings');
    if (job.state !== 'succeeded') fail(`the job reads ${job.state}, not succeeded`);
    const { value } = fieldOf(job, 'findings');
    if (typeof value !== 'string') fail('the result shows no findings text');
    if (!Buffer.from(value, 'utf8').equals(Buffer.from(run.finalAnswer, 'utf8'))) fail('the result\'s findings differ from the engine\'s final answer, byte for byte');
  }

  async confirmEngineHandedTarget(review, target) {
    const run = await this.#runOf(review, 'target');
    const meta = this.#workspaces.get(review.workspace);
    const prompt = run.prompt;
    const missing = [];
    if (target.kind === 'uncommitted') {
      if (!prompt.includes(meta.added)) missing.push('the line the change added');
      if (!prompt.includes(meta.removed)) missing.push('the line the change removed');
    } else if (target.kind === 'base-ref') {
      if (!prompt.includes(target.ref)) missing.push(`the ref ${target.ref}`);
      for (const line of meta.markerLines) if (!prompt.includes(line)) missing.push(`the marker line of a commit after the ref (${line})`);
    } else {
      for (const file of target.files) if (!prompt.includes(file)) missing.push(`the named file ${file}`);
    }
    if (missing.length > 0) fail(`the prompt the engine was handed lacks ${missing.join(', ')}`);
  }

  async #refused(review, what) {
    this.#live(review, what);
    const { invocation } = review;
    if (invocation.runningAtDeadline) fail(`${what}: the request was still running at its deadline`);
    if (invocation.exit === 0) fail(`${what}: the request exited zero instead of refusing`);
    const message = `${invocation.stdout}${invocation.stderr}`;
    if (message.trim() === '') fail(`${what}: the request wrote no message on either stream (exit ${invocation.exit})`);
    const reading = await this.#reading(['status', '--json'], { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root });
    const view = viewOf(reading);
    const jobs = view.jobs ?? [];
    const alive = jobs.filter((job) => job.state === 'running' || job.state === 'succeeded');
    const textAlive = view.jobs === null && /\b(running|succeeded)\b/i.test(reading.stdout);
    if (alive.length > 0 || textAlive) fail(`${what}: a job of the workspace reads running or succeeded after the request`);
    return message;
  }

  async confirmRefusedNothingToReview(review) {
    const message = await this.#refused(review, 'refusal');
    if (stackTraceIn(message)) fail('the request ended in an uncaught exception: a stack trace appears in its output');
    if (!messageNamesNothingToReview(message)) fail(`the request was refused, but no line of its message says there was nothing to review (message: ${JSON.stringify(message.slice(0, 300))})`);
  }

  async confirmRefusedNamingPath(review, directory) {
    const message = await this.#refused(review, 'refusal');
    if (!message.includes(directory.path)) fail(`the request was refused, but its message does not hold the path ${directory.path} (message: ${JSON.stringify(message.slice(0, 300))})`);
  }

  async confirmNoEngineStarted(review) {
    this.#live(review, 'no engine');
    const started = (await this.#standIn.runs()).filter((run) => run.kind === 'prompt' && run.startedAt >= review.beginAt);
    if (started.length > 0) fail(`the stand-in recorded ${started.length} invocations carrying a prompt after the request began`);
  }

  async confirmReadableUnchanged(review) {
    this.#live(review, 'readable directories');
    await this.awaitReviewEnd(review);
    const moved = [];
    for (const [real, before] of review.before) {
      const after = review.after.get(real);
      for (const change of differences(before, after)) moved.push(`${review.watched.get(real).path}: ${change}`);
    }
    if (moved.length > 0) fail(`the review left what it could read changed: ${moved.join('; ')}`);
  }

  async confirmEngineMayRead(review, directories) {
    const run = await this.#runOf(review, 'readable directories');
    const reals = [];
    for (const directory of directories) {
      const real = await realpath(directory.path);
      if (!reals.includes(real)) reals.push(real);
    }
    const added = valuesOf(run.argv, 'add-dir', { single: true });
    const problems = [];
    if (!carries(run.argv, 'disallow-temp-dir')) problems.push('the system temp directory is readable (no --disallow-temp-dir)');
    for (const blanket of ['allow-all-paths', 'allow-all', 'yolo']) if (carries(run.argv, blanket)) problems.push(`every path is readable (--${blanket})`);
    const surplus = added.filter((path, index) => !reals.includes(path) || added.indexOf(path) !== index);
    const lacking = reals.filter((real) => !added.includes(real));
    if (surplus.length > 0) problems.push(`the engine was given directories that are not each real path once: ${surplus.join(', ')}`);
    if (lacking.length > 0) problems.push(`the engine was not given ${lacking.join(', ')}`);
    if (problems.length > 0) fail(`the engine may read more or less than the named directories: ${problems.join('; ')}`);
  }

  async confirmEngineOnlyReads(review) {
    const run = await this.#runOf(review, 'tool rules');
    const { argv } = run;
    const problems = [];
    const modes = valuesOf(argv, 'mode', { single: true });
    if (modes.length !== 1 || modes[0] !== 'plan') problems.push('the run does not carry --mode plan exactly once');
    const available = listOf(argv, 'available-tools');
    if (available.length !== READING_TOOLS.length || !READING_TOOLS.every((tool) => available.includes(tool))) problems.push(`--available-tools names ${JSON.stringify(available)}, not exactly ${READING_TOOLS.join(', ')}`);
    const denied = listOf(argv, 'deny-tool');
    for (const tool of DENIED_TOOLS) if (!denied.includes(tool)) problems.push(`--deny-tool does not name ${tool}`);
    for (const option of BLANKET_OPTIONS) if (carries(argv, option)) problems.push(`the run carries --${option}`);
    if (problems.length > 0) fail(`the engine was not started able only to read: ${problems.join('; ')}`);
  }

  async confirmReportsEngineValues(review, values) {
    const run = await this.#runOf(review, 'reported values');
    const { job } = await this.#resultJob(review, 'reported values');
    const usage = run.usageWritten;
    const wrong = [];
    const compareText = (name, expected) => {
      const { present, value } = fieldOf(job, name);
      const shown = present ? value : job.json ? undefined : textField(job.text, [name]);
      if (expected === null || expected === undefined) wrong.push(`${name} (the stand-in reported none to compare)`);
      else if (shown !== expected) wrong.push(`${name} (the result shows ${JSON.stringify(shown)}, the engine reported ${JSON.stringify(expected)})`);
    };
    for (const value of values) {
      if (value === 'session') compareText('session', run.reportedSessionId);
      else if (value === 'record') compareText('record', run.sessionFolder);
      else if (value === 'model') compareText('model', run.script.route === 'pinned' ? usage?.currentModel : run.chosenModel);
      else if (value === 'tier') compareText('tier', run.tier);
      else if (value === 'credits') {
        const { present, value: shown } = fieldOf(job, 'credits');
        const raw = present ? shown : textField(job.text ?? '', ['credits']);
        const reported = scaledDecimal(raw);
        if (usage === null || usage === undefined) wrong.push('credits (the stand-in wrote no usage file to compare)');
        else if (reported === null || reported !== BigInt(usage.totalNanoAiu)) wrong.push(`credits (the result shows ${JSON.stringify(raw)}, the usage file holds ${decimalOfNano(usage.totalNanoAiu)})`);
      } else if (value === 'tokens') {
        const { present, value: shown } = fieldOf(job, 'tokens');
        const reported = present ? tokensOf(shown) : null;
        const expected = tokensOf(usage?.tokenDetails);
        if (!expected) wrong.push('tokens (the stand-in wrote no usage file to compare)');
        else if (!reported) wrong.push('tokens (the result shows no token counts)');
        else for (const kind of PRINTABLE_TOKENS) if (Number(reported[kind]) !== expected[kind]) wrong.push(`tokens ${kind} (the result shows ${JSON.stringify(reported[kind])}, the usage file holds ${expected[kind]})`);
      }
    }
    if (wrong.length > 0) fail(`the result does not report the engine's own values: ${wrong.join('; ')}`);
  }

  async confirmReportsNoTier(review) {
    const run = await this.#runOf(review, 'tier');
    const { job } = await this.#resultJob(review, 'tier');
    const { present, value } = fieldOf(job, 'tier');
    const shown = present ? value : job.json ? undefined : textField(job.text, ['tier']);
    const named = [run.tierSetting?.replace(/^hydrafusion-/, ''), 'standard', 'high', 'max'].filter(Boolean);
    if (typeof shown === 'string' && named.some((tier) => wholeWord(shown.toLowerCase(), tier))) fail(`the result shows the tier ${JSON.stringify(shown)} for a pinned model`);
  }

  async confirmReportsUnreported(review, value) {
    await this.#runOf(review, 'unreported value');
    const { job } = await this.#resultJob(review, 'unreported value');
    const { present, value: shown } = fieldOf(job, value === 'record' ? 'record' : value);
    const raw = present ? shown : job.json ? undefined : textField(job.text, [value]);
    if (!isUnreported(raw)) fail(`the result shows ${value} as ${JSON.stringify(raw)}, not as unreported`);
  }

  async confirmEngineAskedFor(review, model, effort) {
    const run = await this.#runOf(review, 'model and effort');
    const models = valuesOf(run.argv, 'model', { single: true });
    const problems = [];
    if (occurrences(run.argv, 'model') !== 1 || models[0] !== model) problems.push(`--model is ${JSON.stringify(models)}, not exactly ${model} once`);
    const efforts = valuesOf(run.argv, 'reasoning-effort', { single: true });
    if (effort === null && occurrences(run.argv, 'reasoning-effort') > 0) problems.push(`the run carries --reasoning-effort ${JSON.stringify(efforts)}`);
    if (effort !== null && (occurrences(run.argv, 'reasoning-effort') !== 1 || efforts[0] !== effort)) problems.push(`--reasoning-effort is ${JSON.stringify(efforts)}, not exactly ${effort} once`);
    if (problems.length > 0) fail(`the engine was not asked for what the caller named: ${problems.join('; ')}`);
  }

  async confirmFailedWithEngineRefusal(review) {
    const run = await this.#runOf(review, 'engine refusal');
    const { reading, job } = await this.#resultJob(review, 'engine refusal');
    if (job.state !== 'failed') fail(`the job reads ${job.state}, not failed, after the engine refused the run`);
    const message = run.stderr.trim();
    if (message === '') fail('the stand-in wrote no refusal message on stderr');
    if (!holds(reading, message)) fail(`the failed result does not hold the engine's refusal word for word (${JSON.stringify(message)})`);
  }

  async #noSettingChange(subject) {
    const writers = (await this.#standIn.runs()).filter((run) => !onlyReads(run.argv));
    if (writers.length > 0) fail(`${subject} asked the engine for a change: ${writers.map((run) => run.argv.slice(0, 3).join(' ')).join('; ')}`);
  }

  async confirmReviewAskedNoSettingChange(review) {
    await this.#runOf(review, 'setting change');
    await this.#noSettingChange('the review');
  }

  async confirmCapCarried(review, credits) {
    this.#live(review, 'credit cap');
    const runs = await this.#settledRuns(review);
    if (runs.length === 0) fail('the review\'s request started 0 engine runs, so no run carried a cap');
    for (const run of runs) {
      const caps = valuesOf(run.argv, 'max-ai-credits', { single: true });
      if (occurrences(run.argv, 'max-ai-credits') !== 1 || caps[0] !== String(credits) || !/^\d+$/.test(caps[0])) fail(`the engine's run carries --max-ai-credits ${JSON.stringify(caps)}, not exactly ${credits} once`);
    }
  }

  #offList(env) {
    return Object.keys(env).filter((name) => !ENGINE_ENVIRONMENT_LIST.names.includes(name) && !ENGINE_ENVIRONMENT_LIST.prefixes.some((prefix) => name.startsWith(prefix)));
  }

  #sessionLeaks(env, invocation) {
    const session = invocation.session;
    const sentinelNames = Object.keys(session.variables.sentinels);
    const names = [...SESSION_ENVIRONMENT.planted, ...sentinelNames, 'CLAUDE_CODE_SESSION_ID'];
    const leaked = new Set(names.filter((name) => Object.hasOwn(env, name)));
    const planted = names.map((name) => invocation.env[name]).filter((value) => typeof value === 'string' && value.length >= 6);
    for (const [name, value] of Object.entries(env)) {
      if (invocation.env[name] === value) continue;
      if (planted.some((secret) => value.includes(secret))) leaked.add(name);
    }
    return [...leaked];
  }

  async confirmEngineEnvironmentOnList(review) {
    const run = await this.#runOf(review, 'engine environment');
    const off = this.#offList(run.env);
    if (off.length > 0) fail(`the engine started with variables that are not on the runtime's list: ${off.join(', ')}`);
  }

  async confirmEngineEnvironmentOmitsSession(review) {
    const run = await this.#runOf(review, 'engine environment');
    const leaked = this.#sessionLeaks(run.env, review.invocation);
    if (leaked.length > 0) fail(`variables the calling session set reached the engine: ${leaked.join(', ')}`);
  }

  async confirmEngineEnvironmentKeeps(review, names) {
    const run = await this.#runOf(review, 'engine environment');
    const changed = names.filter((name) => run.env[name] === undefined || run.env[name] !== review.invocation.env[name]);
    if (changed.length > 0) fail(`the engine did not start with the caller's own ${changed.join(', ')}`);
  }

  async confirmHandedBackWhileWorking(review) {
    const { invocation } = review;
    this.#live(review, 'hand-back');
    if (invocation.runningAtDeadline) fail('the background request was still running at its deadline');
    if (invocation.exit !== 0) fail(`the background request exited ${invocation.exit}`);
    this.#needJob(review, 'hand-back');
    if (!wholeWord(invocation.stdout, review.jobId)) fail('the background request\'s output does not name the job id');
    const run = await this.#runOf(review, 'hand-back');
    if (run.startedAt > invocation.endedAt) fail('the engine had not started when the request handed back');
    if (run.endedAt !== null && run.endedAt <= invocation.endedAt) fail('the engine had already ended when the request handed back');
  }

  async confirmStatusReads(reading, review, state) {
    if (reading.absent) fail(`status: ${reading.absent}`);
    this.#live(review, 'status');
    this.#needJob(review, 'status');
    if (reading.exit !== 0) fail(`the status read exited ${reading.exit}`);
    const job = jobOf(reading, review.jobId);
    if (!job) fail(`the status read does not show job ${review.jobId}`);
    if (job.state !== state) fail(`the status read shows job ${review.jobId} as ${JSON.stringify(job.state)}, not ${state}`);
  }

  async confirmResultReadsFindings(reading, review, state) {
    if (reading.absent) fail(`result: ${reading.absent}`);
    this.#live(review, 'result');
    this.#needJob(review, 'result');
    const run = await this.#runOf(review, 'result');
    if (reading.exit !== 0) fail(`the result read exited ${reading.exit}`);
    const job = jobOf(reading, review.jobId);
    if (!job) fail(`the result read does not show job ${review.jobId}`);
    if (job.state !== state) fail(`the result read shows job ${review.jobId} as ${JSON.stringify(job.state)}, not ${state}`);
    const { value } = fieldOf(job, 'findings');
    const shown = job.json ? value : job.text.includes(run.finalAnswer) ? run.finalAnswer : undefined;
    if (shown !== run.finalAnswer) fail('the result\'s findings are not the engine\'s final answer');
  }

  async confirmEngineEnded(review) {
    this.#live(review, 'cancel');
    this.#needJob(review, 'cancel');
    if (!review.cancel) fail('the review was never cancelled');
    if (review.cancel.absent) fail(`cancel: ${review.cancel.absent}`);
    if (review.cancel.exit !== 0) fail(`the cancel invocation exited ${review.cancel.exit}`);
    const run = await this.#runOf(review, 'cancel');
    await this.#poll(() => this.#runEnded(run), PROCESS_END_DEADLINE_MS, () => new DeadlineExhausted(`the engine's process ${run.pid} was still alive ${PROCESS_END_DEADLINE_MS} ms after the review was cancelled`));
  }

  async confirmReadsCancelledAfterEngineGone(review) {
    this.#live(review, 'cancel');
    this.#needJob(review, 'cancel');
    const run = await this.#runOf(review, 'cancel');
    await this.#poll(
      async () => {
        if (!(await this.#runEnded(run))) return false;
        for (const invocation of [review.invocation, review.cancel]) if (invocation && invocation.endedAt === null) return false;
        return true;
      },
      PROCESS_END_DEADLINE_MS,
      () => new DeadlineExhausted(`the engine's process ${run.pid} or a runtime process of job ${review.jobId} was still alive ${PROCESS_END_DEADLINE_MS} ms after the review was cancelled`),
    );
    const options = { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root };
    const status = await this.#reading(['status', review.jobId, '--json'], options);
    const result = await this.#reading(['result', review.jobId, '--json'], options);
    for (const [name, reading] of [['status', status], ['result', result]]) {
      const job = jobOf(reading, review.jobId);
      if (!job || job.state !== 'cancelled') fail(`the ${name} read shows job ${review.jobId} as ${JSON.stringify(job?.state ?? null)}, not cancelled`);
    }
  }

  async confirmListsNewestFirst(reading, reviews) {
    if (reading.absent) fail(`status: ${reading.absent}`);
    for (const review of reviews) {
      this.#live(review, 'listing');
      this.#needJob(review, 'listing');
    }
    const view = viewOf(reading);
    if (!view.jobs) fail('the status read lists no jobs in a form this check can read');
    const listed = view.jobs.map((job) => job.id);
    const expected = reviews.map((review) => review.jobId);
    if (JSON.stringify(listed) !== JSON.stringify(expected)) fail(`the status read lists ${JSON.stringify(listed)}, not exactly ${JSON.stringify(expected)} in that order`);
  }

  async confirmShowsResultOf(reading, review) {
    if (reading.absent) fail(`result: ${reading.absent}`);
    this.#live(review, 'newest result');
    this.#needJob(review, 'newest result');
    const run = await this.#runOf(review, 'newest result');
    const job = jobOf(reading, review.jobId);
    if (!job) fail(`the result read does not show job ${review.jobId}`);
    const { value } = fieldOf(job, 'findings');
    const shown = job.json ? value : job.text.includes(run.finalAnswer) ? run.finalAnswer : undefined;
    if (shown !== run.finalAnswer) fail('the result read does not show the newest review\'s findings');
  }

  async confirmEngineResumed(followUp, earlier) {
    const earlierRun = await this.#runOf(earlier, 'earlier review');
    const run = await this.#runOf(followUp, 'follow-up');
    const ids = valuesOf(run.argv, 'resume', { single: true });
    if (earlierRun.reportedSessionId === null) fail('the earlier review\'s engine reported no session id');
    if (occurrences(run.argv, 'resume') !== 1 || ids[0] !== earlierRun.reportedSessionId) fail(`the follow-up's run carries --resume ${JSON.stringify(ids)}, not exactly the earlier session ${earlierRun.reportedSessionId} once`);
  }

  async confirmOwnJobBeside(followUp, earlier) {
    this.#live(followUp, 'follow-up');
    this.#needJob(followUp, 'follow-up');
    this.#needJob(earlier, 'earlier review');
    if (followUp.jobId === earlier.jobId) fail('the follow-up handed back the earlier review\'s job id');
    await this.awaitReviewEnd(followUp);
    const earlierRun = await this.#runOf(earlier, 'earlier review');
    const options = { session: earlier.session, projectDir: earlier.workspace.root, cwd: earlier.workspace.root };
    const own = jobOf(await this.#reading(['status', followUp.jobId, '--json'], options), followUp.jobId);
    if (!own || own.state !== 'succeeded') fail(`the follow-up's status reads ${JSON.stringify(own?.state ?? null)}, not succeeded`);
    const status = jobOf(await this.#reading(['status', earlier.jobId, '--json'], options), earlier.jobId);
    if (!status || status.state !== 'succeeded') fail(`the earlier review's status reads ${JSON.stringify(status?.state ?? null)}, not succeeded`);
    const result = jobOf(await this.#reading(['result', earlier.jobId, '--json'], options), earlier.jobId);
    if (!result || result.state !== 'succeeded') fail(`the earlier review's result reads ${JSON.stringify(result?.state ?? null)}, not succeeded`);
    if (fieldOf(result, 'findings').value !== earlierRun.finalAnswer) fail('the earlier review\'s findings no longer read as the engine\'s final answer');
    if (fieldOf(result, 'session').value !== earlierRun.reportedSessionId) fail('the earlier review\'s session id no longer reads as the engine reported it');
  }

  async confirmOwnSpend(followUp, earlier) {
    const earlierRun = await this.#runOf(earlier, 'earlier review');
    const run = await this.#runOf(followUp, 'follow-up');
    if (!earlierRun.usageWritten || !run.usageWritten) fail('the stand-in wrote no usage file on one of the two runs, so the follow-up\'s own spend cannot be computed');
    const { job } = await this.#resultJob(followUp, 'follow-up spend');
    const ownNano = BigInt(run.usageWritten.totalNanoAiu) - BigInt(earlierRun.usageWritten.totalNanoAiu);
    const credits = scaledDecimal(fieldOf(job, 'credits').value);
    const wrong = [];
    if (credits === null || credits !== ownNano) wrong.push(`credits (the result shows ${JSON.stringify(fieldOf(job, 'credits').value)}, the run added ${decimalOfNano(ownNano)})`);
    const reported = tokensOf(fieldOf(job, 'tokens').value);
    const after = tokensOf(run.usageWritten.tokenDetails);
    const before = tokensOf(earlierRun.usageWritten.tokenDetails);
    for (const kind of PRINTABLE_TOKENS) {
      if (!reported || Number(reported[kind]) !== after[kind] - before[kind]) wrong.push(`tokens ${kind} (the result shows ${JSON.stringify(reported?.[kind])}, the run added ${after[kind] - before[kind]})`);
    }
    if (wrong.length > 0) fail(`the follow-up does not report what its own run spent: ${wrong.join('; ')}`);
  }

  async confirmSpendUnreported(followUp) {
    await this.#runOf(followUp, 'follow-up spend');
    const { job } = await this.#resultJob(followUp, 'follow-up spend');
    for (const name of ['credits', 'tokens']) {
      const { value } = fieldOf(job, name);
      if (!isUnreported(value)) fail(`the follow-up's result shows ${name} as ${JSON.stringify(value)}, not as unreported`);
    }
  }

  async confirmHandedBackAtBound(review) {
    const { invocation } = review;
    this.#live(review, 'hand-back at the bound');
    const bound = Number(invocation.env[BOUND_VARIABLE]);
    if (invocation.runningAtDeadline) throw new DeadlineExhausted(`the foreground invocation was still running ${bound + HAND_BACK_MARGIN_MS} ms after it started, past the bound of ${bound} ms it carried`);
    if (invocation.exit !== 0) fail(`the foreground request exited ${invocation.exit}`);
    if (invocation.endedAt - invocation.startedAt < bound) fail(`the foreground request handed back after ${invocation.endedAt - invocation.startedAt} ms, sooner than the bound of ${bound} ms it carried`);
    this.#needJob(review, 'hand-back at the bound');
    if (!wholeWord(invocation.stdout, review.jobId)) fail('the foreground request\'s output does not name the job id');
    const run = await this.#runOf(review, 'hand-back at the bound');
    if (run.endedAt !== null && run.endedAt <= invocation.endedAt) fail('the engine had already ended when the request handed back');
  }

  async confirmHandBackCarriesStillRunningLine(review) {
    this.#live(review, 'still-running line');
    const definition = readDefinition(this.#pluginRoot);
    const missing = absenceOf(definition);
    if (missing) fail(missing);
    if (definition.stillRunning.length !== 1) fail(`the definition documents ${definition.stillRunning.length} still-running lines, not one`);
    this.#needJob(review, 'still-running line');
    const expected = definition.stillRunning[0].split(SUBAGENT_PLACEHOLDERS.jobId).join(review.jobId).trim();
    if (!review.invocation.stdout.split(/\r?\n/).some((line) => line.trim() === expected)) fail(`the foreground request's output holds no whole line ${JSON.stringify(expected)}`);
  }

  async confirmHelpStatesDefaultBound(reading) {
    if (reading.absent) fail(`help: ${reading.absent}`);
    if (reading.exit !== 0) fail(`the help invocation exited ${reading.exit}`);
    const states = reading.stdout.split(/\r?\n/).filter((line) => line.includes(BOUND_VARIABLE));
    const numbers = states.map((line) => line.match(/default[\s:=(]*(\d+)\b/i)?.[1]).filter(Boolean);
    if (numbers.length === 0) fail(`the help names no default for ${BOUND_VARIABLE}`);
    if (!numbers.some((number) => Number(number) === DEFAULT_BOUND_MS)) fail(`the help states ${numbers.join(', ')} as the default of ${BOUND_VARIABLE}, not ${DEFAULT_BOUND_MS}`);
  }

  #setupFacts(reading) {
    const parsed = parseJson(reading.stdout);
    const object = parsed && typeof parsed === 'object' ? parsed.copilot ?? parsed : null;
    if (object && !Array.isArray(object)) {
      return { installed: object.installed, version: object.version ?? null, signedIn: object.signedIn ?? object.signed_in, tier: object.fusionTier ?? object.tier ?? null };
    }
    const text = reading.stdout;
    const notInstalled = /not installed/i.test(text);
    let signedIn;
    if (/not signed in|signed out|signedIn[:=]\s*false|signed in[:=]\s*(no|false)/i.test(text)) signedIn = false;
    else if (/signed in|signedIn[:=]\s*true/i.test(text)) signedIn = true;
    return { installed: notInstalled ? false : /installed/i.test(text) ? true : undefined, version: textField(text, ['version']), signedIn, tier: textField(text, ['fusion tier', 'fusionTier', 'tier']), text };
  }

  async confirmSetupReports(reading, expected) {
    if (reading.absent) fail(`setup: ${reading.absent}`);
    if (reading.exit !== 0) fail(`the setup invocation exited ${reading.exit}`);
    const facts = this.#setupFacts(reading);
    const wrong = [];
    if (facts.installed !== true) wrong.push('it does not show Copilot installed');
    if (facts.version !== expected.version && !(facts.text && wholeWord(facts.text, expected.version))) wrong.push(`the version is ${JSON.stringify(facts.version)}, not ${expected.version}`);
    if (facts.signedIn !== expected.signedIn) wrong.push(`the sign-in state is ${JSON.stringify(facts.signedIn)}, not ${expected.signedIn}`);
    if (facts.tier !== expected.tier) wrong.push(`the Fusion tier is ${JSON.stringify(facts.tier)}, not ${JSON.stringify(expected.tier)}`);
    if (wrong.length > 0) fail(`setup does not report what the engine answered: ${wrong.join('; ')}`);
  }

  async confirmSetupReportsNoTier(reading) {
    if (reading.absent) fail(`setup: ${reading.absent}`);
    if (reading.exit !== 0) fail(`the setup invocation exited ${reading.exit}`);
    const facts = this.#setupFacts(reading);
    if (facts.installed !== true) fail('setup does not show Copilot installed');
    if (typeof facts.tier === 'string' && /\b(standard|high|max)\b/i.test(facts.tier)) fail(`setup shows the Fusion tier ${JSON.stringify(facts.tier)} for an engine with none set`);
  }

  async confirmSetupReportsNotInstalled(reading) {
    if (reading.absent) fail(`setup: ${reading.absent}`);
    if (reading.exit === null) fail('the setup invocation was killed');
    const facts = this.#setupFacts(reading);
    const wrong = [];
    if (facts.installed !== false) wrong.push('it does not say Copilot is not installed');
    if (facts.version) wrong.push(`it shows the version ${JSON.stringify(facts.version)}`);
    if (facts.signedIn !== undefined && facts.signedIn !== null) wrong.push('it shows a sign-in state');
    if (facts.tier && !/^(none|unreported|not set)$/i.test(String(facts.tier))) wrong.push(`it shows the tier ${JSON.stringify(facts.tier)}`);
    if (wrong.length > 0) fail(`setup reports as though Copilot were installed: ${wrong.join('; ')}`);
  }

  async #setupRuns(reading) {
    if (reading.absent) fail(`setup: ${reading.absent}`);
    const { begin, end } = reading.window;
    const runs = (await this.#standIn.runs()).filter((run) => run.startedAt >= begin && run.startedAt <= end);
    return { all: runs, signIn: runs.filter((run) => run.kind === 'prompt') };
  }

  async #signInRead(reading) {
    const { signIn } = await this.#setupRuns(reading);
    if (signIn.length !== 1) fail(`setup started ${signIn.length} sign-in reads, not one`);
    return signIn[0];
  }

  async confirmSetupReportsSignIn(reading, signedIn) {
    await this.#signInRead(reading);
    if (reading.exit !== 0) fail(`the setup invocation exited ${reading.exit}`);
    const facts = this.#setupFacts(reading);
    if (facts.signedIn !== signedIn) fail(`setup shows the sign-in state ${JSON.stringify(facts.signedIn)}, not ${signedIn}`);
  }

  async confirmSignInReadCalledNoModel(reading) {
    const run = await this.#signInRead(reading);
    const models = valuesOf(run.argv, 'model', { single: true });
    if (occurrences(run.argv, 'model') !== 1) fail(`the sign-in read carries --model ${occurrences(run.argv, 'model')} times, not once`);
    if (offeredModels(this.#fixtures).has(models[0])) fail(`the sign-in read names ${models[0]}, a model the engine offers, so it called a model`);
  }

  async confirmSignInReadCapCarried(reading, credits) {
    const run = await this.#signInRead(reading);
    const caps = valuesOf(run.argv, 'max-ai-credits', { single: true });
    if (occurrences(run.argv, 'max-ai-credits') !== 1 || caps[0] !== String(credits) || !/^\d+$/.test(caps[0])) fail(`the sign-in read carries --max-ai-credits ${JSON.stringify(caps)}, not exactly ${credits} once`);
  }

  async confirmSetupAskedNoSettingChange(reading) {
    await this.#signInRead(reading);
    await this.#noSettingChange('setup');
  }

  async #setupEnvironment(reading, check) {
    const { all } = await this.#setupRuns(reading);
    if (all.length === 0) fail('setup started no engine invocation');
    const problems = [];
    for (const run of all) {
      const names = check(run.env);
      if (names.length > 0) problems.push(`the engine invocation ${run.argv.slice(0, 2).join(' ')}: ${names.join(', ')}`);
    }
    if (problems.length > 0) fail(problems.join('; '));
  }

  async confirmSetupEnvironmentOnList(reading) {
    await this.#signInRead(reading);
    await this.#setupEnvironment(reading, (env) => this.#offList(env).map((name) => `${name} is not on the runtime's list`));
  }

  async confirmSetupEnvironmentOmitsSession(reading) {
    await this.#signInRead(reading);
    await this.#setupEnvironment(reading, (env) => this.#sessionLeaks(env, reading).map((name) => `${name} was set by the calling session`));
  }

  async confirmSetupEnvironmentKeeps(reading, names) {
    await this.#signInRead(reading);
    await this.#setupEnvironment(reading, (env) => names.filter((name) => env[name] === undefined || env[name] !== reading.env[name]).map((name) => `${name} is not the caller's own`));
  }

  async confirmVersionPrinted(reading, version) {
    if (reading.absent) fail(`version: ${reading.absent}`);
    if (reading.exit !== 0) fail(`the version invocation exited ${reading.exit}`);
    const pattern = new RegExp(`(?<![\\d.])${version.replace(/\./g, '\\.')}(?!\\d|\\.\\d)`);
    if (!pattern.test(reading.stdout)) fail(`the runtime's output does not hold the manifest's version ${version} (stdout ${JSON.stringify(reading.stdout.slice(0, 200))})`);
  }
}

export async function createReviewDriver({ repoRoot }) {
  const driver = new ReviewDriverImpl(repoRoot);
  await driver.init();
  return driver;
}
