import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { InstrumentError } from '../lib/feature-runner.mjs';
import { INSTRUCTION_OPTION, INSTRUCTION_PLACEHOLDERS, JOB_FORMS, SUBAGENT_REQUEST_WORDS, SUBAGENT_SHELL } from '../lib/fr002-driver-contract.mjs';
import { ReviewDriverImpl } from './fr001-review-driver.mjs';
import { differences } from './lib/fr001-git.mjs';
import { followUpArgv, jobOf, reviewArgv, viewOf } from './lib/fr001-runtime-cli.mjs';
import { SUBAGENT_PLACEHOLDERS } from '../lib/fr001-driver-contract.mjs';
import { carriesNoWarning, expectedWarning, shownProblems, warningProblems } from './lib/fr002-forms.mjs';
import { helpProblems } from './lib/fr002-help.mjs';
import { additionProblems, insideStore, layoutProblems, releasedArgv, releasedPrompt, usageFileOf, withoutPromptAndUsage } from './lib/fr002-released.mjs';
import { readInstructionCommands } from './lib/fr002-subagent.mjs';

const execFileAsync = promisify(execFile);
const TERMINAL = Object.freeze(['succeeded', 'failed', 'cancelled']);
const OPTION_WORD = `--${INSTRUCTION_OPTION}`;

class Refusal extends Error {}

const fail = (message) => {
  throw new Refusal(message);
};

function stackTraceIn(text) {
  return text.split(/\r?\n/).some((raw) => {
    const line = raw.trim();
    return /^at\s.*:\d+:\d+\)?$/.test(line) || /^Node\.js\s+v?\d/.test(line);
  });
}

const QUOTES = '"\'`‘’“”';

function namesTheInstruction(line) {
  if (new RegExp(`(?<![\\p{L}\\p{N}-])${OPTION_WORD}(?![\\p{L}\\p{N}-])`, 'iu').test(line)) return true;
  for (const match of line.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (!match[0].toLowerCase().startsWith('instruction')) continue;
    const before = line[match.index - 1];
    const after = line[match.index + match[0].length];
    const bare = match[0].toLowerCase() === 'instruction';
    if (bare && before !== undefined && after !== undefined && QUOTES.includes(before) && QUOTES.includes(after)) continue;
    return true;
  }
  return false;
}

function refusesAsUnknownOption(message) {
  const words = message.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const problems = [];
  words.forEach((word, at) => {
    const next = words[at + 1] ?? '';
    if (word.startsWith('unknown') || word.startsWith('unrecogni') || word.startsWith('unsupported')) problems.push(word);
    if (['unexpected', 'invalid', 'illegal', 'bad'].includes(word) && next.startsWith('option')) problems.push(`${word} ${next}`);
    if (word === 'unexpected' && next.startsWith('argument')) problems.push(`${word} ${next}`);
    if (word === 'not' && (next === 'implemented' || next.startsWith('recogni'))) problems.push(`${word} ${next}`);
    if (word === 'no' && next === 'such' && words[at + 2] === 'option') problems.push('no such option');
  });
  return problems;
}

class Fr002ReviewDriver extends ReviewDriverImpl {
  #inner = null;

  async init() {
    await super.init();
    this.#inner = this.inner();
  }

  async #context({ workspace, target, session }) {
    const inner = this.#inner;
    const git = join(inner.shim, 'git');
    const caller = inner.environment(session ?? inner.session, workspace.root);
    const env = { GIT_OPTIONAL_LOCKS: '0' };
    for (const name of ['HOME', 'PATH', 'COPILOT_HOME']) if (caller[name] !== undefined) env[name] = caller[name];
    const read = async (args) => (await execFileAsync(git, args, { cwd: workspace.root, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })).stdout;
    const status = ['status', '--porcelain=v1', '--untracked-files=all'];
    const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-color'];
    try {
      if (target.kind === 'uncommitted') return { status: await read(status), diff: await read([...diff, 'HEAD']) };
      if (target.kind === 'base-ref') return { status: await read(status), log: await read(['log', '--no-color', '--oneline', `${target.ref}..HEAD`]), diff: await read([...diff, target.ref]) };
      if (target.kind === 'named-files') return { files: await Promise.all(target.files.map(async (path) => ({ path, content: await readFile(join(workspace.root, path), 'utf8') }))) };
    } catch {
      return null;
    }
    return null;
  }

  async requestReview(request) {
    const inner = this.#inner;
    const instruction = request.instruction ?? null;
    const context = await this.#context(request);
    const argv = reviewArgv(request);
    if (instruction !== null) argv.push(OPTION_WORD);
    const review = await inner.request('review', {
      workspace: request.workspace,
      directories: request.directories,
      session: request.session ?? inner.session,
      argv,
      absent: null,
      background: request.background,
      input: instruction === null ? null : instruction.stdin,
    });
    review.asked = { kind: 'review', target: request.target, model: request.model, effort: request.effort, cap: request.cap, directories: request.directories, context, instruction };
    return review;
  }

  async requestFollowUp(request) {
    const inner = this.#inner;
    const { earlier } = request;
    const instruction = request.instruction ?? null;
    const runs = earlier.invocation.absent ? [] : await inner.runsOf(earlier);
    const reported = runs.length === 1 ? runs[0].reportedSessionId : null;
    let absent = null;
    if (earlier.invocation.absent) absent = inner.absent(`the earlier review's request found no runtime: ${earlier.invocation.absent}`);
    else if (reported === null) absent = inner.absent(`the earlier review's engine reported no Copilot session id to resume (it started ${runs.length} runs)`);
    const argv = followUpArgv({ sessionId: reported ?? '', cap: request.cap, directories: request.directories, background: request.background });
    if (instruction !== null) argv.push(OPTION_WORD);
    const review = await inner.request('follow-up', {
      workspace: earlier.workspace,
      directories: request.directories,
      session: inner.session,
      argv,
      absent,
      background: request.background,
      input: instruction === null ? null : instruction.stdin,
    });
    review.asked = { kind: 'follow-up', cap: request.cap, directories: request.directories, earlier, sessionId: reported, instruction };
    return review;
  }

  async awaitRunEndIfHandedBack(review) {
    if (review.jobId === null || review.invocation.absent) return;
    const { invocation } = review;
    const runs = await this.#inner.runsOf(review);
    const state = jobOf({ stdout: invocation.stdout }, review.jobId)?.state ?? null;
    const ended = runs.length > 0 && runs.every((run) => run.endedAt !== null && run.endedAt <= invocation.endedAt);
    if (ended && TERMINAL.includes(state) && !invocation.runningAtDeadline) return;
    await this.awaitReviewEnd(review);
  }

  async runSubagentInstructionCommand(workspace, instruction) {
    const inner = this.#inner;
    const found = readInstructionCommands(inner.pluginRoot);
    let absent = null;
    let command = null;
    let delimiter = null;
    if (found.count !== 1) absent = inner.absent(`the plugin ships ${found.count} agent definitions under agents, not one`);
    else if (found.commands.length !== 1) absent = inner.absent(`the definition documents ${found.commands.length} instruction commands, not one`);
    else if (!found.commands[0].wordValid || !found.commands[0].delimiterPresent) absent = inner.absent('the definition\'s instruction command has no well-formed here-document');
    else {
      [command] = found.commands;
      delimiter = `FR002_${randomBytes(6).toString('hex').toUpperCase()}`;
    }
    let argv = [];
    let shell = null;
    if (command !== null) {
      const closing = command.delimiter.split(INSTRUCTION_PLACEHOLDERS.delimiter).join(delimiter);
      if (instruction.text.split('\n').includes(closing)) throw new InstrumentError('a line of the instruction equals the delimiter the driver minted');
      const request = SUBAGENT_REQUEST_WORDS.map((word) => `--${word}`).join(' ');
      const first = command.firstLine.split(SUBAGENT_PLACEHOLDERS.request).join(request).split(INSTRUCTION_PLACEHOLDERS.delimiter).join(delimiter);
      const body = command.body.map((line) => `${line.split(INSTRUCTION_PLACEHOLDERS.instruction).join(instruction.text)}\n`).join('');
      shell = `${first}\n${body}${closing}\n`;
      argv = ['-c', shell];
    }
    const review = await inner.request('review', {
      workspace,
      directories: [],
      session: inner.session,
      argv,
      absent,
      background: false,
      command: shell === null ? null : [SUBAGENT_SHELL, '-c', shell],
    });
    review.asked = null;
    return review;
  }

  async #movedFingerprint(review, change) {
    const real = await realpath(change.in ?? review.workspace.root);
    const before = review.before.get(real);
    const after = review.after?.get(real);
    if (!before || !after) fail(`the fingerprints taken around the request hold nothing for ${real}`);
    const changed = (name) => before.files.get(name) !== after.files.get(name);
    const git = (key) => before.git?.[key] !== after.git?.[key];
    const missing = [];
    if (change.kind === 'file' && !changed(change.path)) missing.push(`the file ${change.path}`);
    if (change.kind === 'staged' && !changed(change.path)) missing.push(`the file ${change.path}`);
    if (change.kind === 'staged' && !git('index')) missing.push('the index');
    if (change.kind === 'commit' && !(git('head') && git('refs'))) missing.push('HEAD and the branch ref');
    if (change.kind === 'branch' && !git('refs')) missing.push(`the ref of ${change.branch}`);
    if (change.kind === 'stash' && !git('stash')) missing.push('the stash');
    return missing;
  }

  async #movedRun(review, move, what) {
    const run = await this.#inner.runOf(review, what);
    if (!run.changes.some((change) => change.move === move)) fail(`${what}: the stand-in's run recorded no ${move} move among its changes`);
    return run;
  }

  #zero(review, what) {
    const { invocation } = review;
    if (invocation.runningAtDeadline) fail(`${what}: the request was still running at its deadline`);
    if (invocation.exit !== 0) fail(`${what}: the request's invocation exited ${invocation.exit}, not zero (stderr ${JSON.stringify(invocation.stderr.slice(0, 200))})`);
  }

  async #form(review, form) {
    const inner = this.#inner;
    if (form === 'own-output') return review.invocation;
    if (review.jobId === null) fail(`${form}: the request handed back no job id`);
    const command = form.startsWith('result') ? 'result' : 'status';
    const args = [command, review.jobId];
    if (form.endsWith('machine')) args.push('--json');
    return inner.reading(args, { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root });
  }

  #shown(review, run, form, reading) {
    if (reading.exit !== 0) return [`its reading exited ${reading.exit}, not zero`];
    return shownProblems({ machine: form.endsWith('machine'), reading, jobId: review.jobId, run, isFollowUp: review.kind === 'follow-up' });
  }

  async confirmSucceededWithWarning(review, move) {
    const run = await this.#movedRun(review, move, 'moved tree');
    await this.awaitReviewEnd(review);
    const unmoved = [];
    for (const change of run.changes.filter((entry) => entry.move === move)) unmoved.push(...(await this.#movedFingerprint(review, change)));
    if (unmoved.length > 0) fail(`moved tree: the fingerprints around the request do not differ in ${unmoved.join(', ')}, so the tree the warning reports on did not move`);
    this.#zero(review, 'moved tree');
    const reading = await this.#form(review, 'result-machine');
    if (reading.exit !== 0) fail(`moved tree: the result read exited ${reading.exit}`);
    const job = jobOf(reading, review.jobId);
    if (!job || job.state !== 'succeeded') fail(`moved tree: the job reads ${JSON.stringify(job?.state ?? null)} in its result-machine form, not succeeded`);
    const shown = this.#shown(review, run, 'result-machine', reading);
    if (shown.length > 0) fail(`moved tree: the result-machine form does not show the job, its findings and its whole report: ${shown.join('; ')}`);
    const problems = warningProblems({ machine: true, reading, job, run, expected: expectedWarning(run, move) });
    if (problems.length > 0) fail(`moved tree: the warning is not the expected warning ${JSON.stringify(expectedWarning(run, move))}: ${problems.join('; ')}`);
  }

  async confirmFormsCarrySameWarning(review, move) {
    const run = await this.#movedRun(review, move, 'forms');
    await this.awaitReviewEnd(review);
    const readings = new Map();
    for (const form of JOB_FORMS) readings.set(form, await this.#form(review, form));
    for (const form of JOB_FORMS) {
      const shown = this.#shown(review, run, form, readings.get(form));
      if (shown.length > 0) fail(`${form}: the form does not show the job, its findings and its whole report: ${shown.join('; ')}`);
    }
    const expected = expectedWarning(run, move);
    for (const form of JOB_FORMS) {
      const reading = readings.get(form);
      const problems = warningProblems({ machine: form.endsWith('machine'), reading, job: jobOf(reading, review.jobId), run, expected });
      if (problems.length > 0) fail(`${form}: the warning is not the expected warning ${JSON.stringify(expected)}: ${problems.join('; ')}`);
    }
  }

  async confirmFormCarriesNoWarning(review, form) {
    const run = await this.#inner.runOf(review, 'no warning');
    this.#zero(review, 'no warning');
    await this.awaitReviewEnd(review);
    const result = await this.#form(review, 'result-machine');
    const resultJob = jobOf(result, review.jobId);
    if (result.exit !== 0 || !resultJob || resultJob.state !== 'succeeded') fail(`no warning: the job reads ${JSON.stringify(resultJob?.state ?? null)} in its result-machine form (exit ${result.exit}), not succeeded`);
    const findings = resultJob.raw.findings;
    if (typeof findings !== 'string' || !Buffer.from(findings, 'utf8').equals(Buffer.from(run.finalAnswer, 'utf8'))) fail('no warning: the result-machine findings are not the engine\'s final answer, byte for byte');
    const moved = [];
    for (const [real, before] of review.before) {
      for (const change of differences(before, review.after.get(real))) moved.push(`${review.watched.get(real).path}: ${change}`);
    }
    if (moved.length > 0) fail(`no warning: the tree moved though the stand-in was not told to move it: ${moved.join('; ')}`);
    const reading = await this.#form(review, form);
    const shown = this.#shown(review, run, form, reading);
    if (shown.length > 0) fail(`${form}: the form does not show the job, its findings and its whole report: ${shown.join('; ')}`);
    if (!carriesNoWarning({ machine: form.endsWith('machine'), reading, job: jobOf(reading, review.jobId), run })) fail(`${form}: the form carries a warning though nothing changed`);
  }

  async confirmFailedWithEngineRefusalThoughMoved(review, move) {
    const run = await this.#inner.runOf(review, 'refusal though moved');
    if (run.refused === null) fail('refusal though moved: the stand-in recorded no refusal on its run');
    const written = run.changes.filter((change) => change.move === move);
    if (written.length === 0) fail(`refusal though moved: the stand-in's run recorded no ${move} move among its changes`);
    await this.awaitReviewEnd(review);
    const real = await realpath(review.workspace.root);
    const before = review.before.get(real);
    const after = review.after.get(real);
    for (const change of written.filter((entry) => entry.kind === 'file')) {
      if (before.files.has(change.path)) fail(`refusal though moved: the fingerprint taken before the request already holds ${change.path}`);
      if (!after.files.has(change.path)) fail(`refusal though moved: the fingerprint taken once the job reads terminal does not hold ${change.path}, so the tree had not moved`);
    }
    await this.confirmFailedWithEngineRefusal(review);
  }

  async confirmEngineHandedInstruction(review, instruction) {
    const run = await this.#inner.runOf(review, 'instruction');
    if (typeof run.prompt !== 'string' || !Buffer.from(run.prompt, 'utf8').includes(Buffer.from(instruction.text, 'utf8'))) fail(`the engine's prompt does not hold the caller's instruction byte for byte (prompt ${JSON.stringify(String(run.prompt).slice(0, 300))})`);
  }

  async #releasedProblems(review, run) {
    const asked = review.asked;
    if (!asked) return ['the request was not one this driver started'];
    const directories = [];
    for (const directory of asked.directories) directories.push(await realpath(directory.path));
    const sessionId = asked.sessionId ?? null;
    if (asked.kind === 'follow-up' && sessionId === null) return ['the follow-up resumed no session'];
    const usageFile = usageFileOf(run.argv);
    const problems = [];
    if (!insideStore(usageFile, this.#inner.jobStore)) problems.push(`the usage file ${JSON.stringify(usageFile)} is not a path inside the job store`);
    const expected = releasedArgv({ kind: asked.kind, prompt: run.prompt, usageFile, directories, cap: asked.cap, model: asked.model, effort: asked.effort, sessionId });
    problems.push(...layoutProblems(run.argv, expected));
    return problems;
  }

  async confirmInstructionIsOnlyAddition(without, instructed, instruction) {
    const inner = this.#inner;
    const run0 = await inner.runOf(without, 'without the instruction');
    const asked0 = without.asked;
    if (!asked0) fail('Released: the request without the instruction was not one this driver started');
    const expectedPrompt = releasedPrompt({ kind: asked0.kind, target: asked0.target, context: asked0.context });
    if (asked0.kind === 'review' && asked0.context === null && asked0.target.kind !== 'none') fail('Released: the driver could not read the git context the released prompt holds');
    if (run0.prompt !== expectedPrompt) fail(`Released: the request without the instruction did not start the engine with the prompt plugin 0.1.0 sent (prompt ${JSON.stringify(run0.prompt.slice(0, 200))}, released ${JSON.stringify(expectedPrompt.slice(0, 200))})`);
    const released0 = await this.#releasedProblems(without, run0);
    if (released0.length > 0) fail(`Released: the request without the instruction did not start the engine with the arguments plugin 0.1.0 sent: ${released0.join('; ')}`);
    const run1 = await inner.runOf(instructed, 'with the instruction');
    const released1 = await this.#releasedProblems(instructed, run1);
    if (released1.length > 0) fail(`Arguments: the instructed run's argument array is not laid out as released: ${released1.join('; ')}`);
    const stripped0 = withoutPromptAndUsage(run0.argv);
    const stripped1 = withoutPromptAndUsage(run1.argv);
    if (JSON.stringify(stripped0) !== JSON.stringify(stripped1)) fail(`Arguments: the two runs' arguments differ apart from the prompt and the usage file (${JSON.stringify(stripped0)} against ${JSON.stringify(stripped1)})`);
    const env0 = JSON.stringify(Object.entries(run0.env).sort());
    const env1 = JSON.stringify(Object.entries(run1.env).sort());
    if (env0 !== env1) {
      const names = [...new Set([...Object.keys(run0.env), ...Object.keys(run1.env)])].filter((name) => run0.env[name] !== run1.env[name]);
      fail(`Environment: the two runs' environments differ in ${names.join(', ')}`);
    }
    const problems = additionProblems({ p0: run0.prompt, p1: run1.prompt, text: instruction.text, kind: asked0.kind });
    if (problems.length > 0) fail(problems[0]);
  }

  async confirmEngineResumedThatSessionAlone(followUp, earlier) {
    const inner = this.#inner;
    const earlierRun = await inner.runOf(earlier, 'earlier review');
    const run = await inner.runOf(followUp, 'follow-up');
    if (earlierRun.reportedSessionId === null) fail('the earlier review\'s engine reported no session id');
    const named = [];
    for (let at = 0; at < run.argv.length; at += 1) {
      if (run.argv[at - 1] === '-p') continue;
      if (run.argv[at] === '--resume') named.push(run.argv[at + 1]);
      else if (run.argv[at].startsWith('--resume=')) named.push(run.argv[at].slice('--resume='.length));
    }
    if (named.length === 0) fail('the follow-up\'s run carries no --resume');
    const other = named.find((id) => id !== earlierRun.reportedSessionId);
    if (other !== undefined) fail(`the follow-up's run carries --resume ${JSON.stringify(other)}, not the earlier session ${earlierRun.reportedSessionId}`);
  }

  async confirmRefusedEmptyInstruction(review) {
    const inner = this.#inner;
    inner.live(review, 'refusal');
    const { invocation } = review;
    if (invocation.runningAtDeadline) fail('refusal: the request was still running at its deadline');
    if (invocation.exit === null || invocation.exit === 0) fail(`refusal: the request exited ${invocation.exit}, not with a status other than zero`);
    const message = `${invocation.stdout}${invocation.stderr}`;
    if (message.trim() === '') fail(`refusal: the request wrote no message on either stream (exit ${invocation.exit})`);
    if (stackTraceIn(message)) fail('refusal: the request ended in an uncaught exception: a stack trace appears in its output');
    if (!message.split(/\r?\n/).some(namesTheInstruction)) fail(`refusal: no line of the message names the instruction (message ${JSON.stringify(message.slice(0, 300))})`);
    const unknown = refusesAsUnknownOption(message);
    if (unknown.length > 0) fail(`refusal: the message refuses the option as one the runtime does not take (${unknown.join(', ')}; message ${JSON.stringify(message.slice(0, 300))})`);
    const reading = await inner.reading(['status', '--json'], { session: review.session, projectDir: review.workspace.root, cwd: review.workspace.root });
    const handedBack = inner.requests.filter((entry) => entry !== review && entry.jobId !== null).map((entry) => entry.jobId);
    const view = viewOf(reading);
    const alive = (view.jobs ?? []).filter((job) => !handedBack.includes(job.id) && (job.state === 'running' || job.state === 'succeeded'));
    const textAlive = view.jobs === null && reading.stdout.split(/\r?\n/).some((line) => !handedBack.some((id) => line.includes(id)) && /\b(running|succeeded)\b/i.test(line));
    if (alive.length > 0 || textAlive) fail('refusal: a job of the workspace other than the earlier requests\' reads running or succeeded after the request');
  }

  async confirmNoEngineStartedThoughArmed(review, control) {
    const inner = this.#inner;
    inner.live(control, 'control');
    const runs = await inner.runsOf(control);
    if (runs.length !== 1) fail(`the stand-in recorded nothing to compare against: the control request started ${runs.length} runs, not one`);
    const [run] = runs;
    if (run.endedAt === null || run.endedAt > review.beginAt) fail('the stand-in recorded nothing to compare against: the control run had not ended when the refused request began');
    if (run.reportedSessionId === null) fail('the stand-in recorded nothing to compare against: the stand-in reported no Copilot session id on the control run');
    inner.live(review, 'no engine');
    const started = (await inner.standIn.runs()).filter((entry) => entry.startedAt >= review.beginAt);
    if (started.length > 0) fail(`the stand-in recorded ${started.length} invocations after the refused request began (${started.map((entry) => entry.argv.slice(0, 2).join(' ')).join('; ')})`);
  }

  async confirmHelpNamesCommand(reading, command, options) {
    if (reading.absent) fail(`help: ${reading.absent}`);
    if (reading.exit !== 0) fail(`the help invocation exited ${reading.exit}`);
    const problems = helpProblems(reading.stdout, command, options);
    if (problems.length > 0) fail(`the help does not name the ${command} command and every option it takes: ${problems.join('; ')}`);
  }
}

export async function createFr002ReviewDriver({ repoRoot }) {
  const driver = new Fr002ReviewDriver(repoRoot);
  await driver.init();
  return driver;
}
