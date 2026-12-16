import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { promptOf, valuesOf } from './fr001-argv.mjs';

const CAPTURED_WORKSPACE = '/workspace/repo';
const CAPTURED_SESSION_EVENTS = 'fr001-pinned-review-session-events.jsonl';
const CAPTURED_SESSION_WORKSPACE = 'fr001-pinned-review-workspace.yaml';
const UNKNOWN_MODEL_CAPTURED = 'no-such-model';
const HOLD_SAFETY_MS = 150_000;
const DELTA_CODE_POINTS = 24;
const OS_INJECTED_NAMES = Object.freeze(['__CF_USER_TEXT_ENCODING']);

const ROUTES = Object.freeze({
  fusion: { stream: 'fr001-review-fusion-max.jsonl', usage: 'fr001-review-fusion-max-usage.json' },
  routerDefault: { stream: 'fr001-router-default.jsonl', usage: 'fr001-router-default-usage.json' },
  pinned: { stream: 'fr001-pinned-review.jsonl', usage: 'fr001-pinned-review-usage.json' },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hex = (bytes = 4) => randomBytes(bytes).toString('hex');
const escapeJson = (text) => JSON.stringify(text).slice(1, -1);
const readText = (path) => readFileSync(path, 'utf8');
const readJson = (path) => JSON.parse(readText(path));
const linesOf = (path) => readText(path).split('\n').filter(Boolean);
const mintId = () => `00000000-0000-4000-8000-${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}`;

export function offeredModels(fixtures) {
  const models = new Set(['fusion', 'auto']);
  const add = (name) => {
    if (typeof name === 'string' && name !== UNKNOWN_MODEL_CAPTURED) models.add(name);
  };
  for (const name of readdirSync(fixtures)) {
    const path = join(fixtures, name);
    if (name.endsWith('.jsonl')) {
      for (const line of linesOf(path)) {
        const event = JSON.parse(line);
        if (event.type === 'session.start') add(event.data.selectedModel);
        if (event.type === 'session.auto_mode_resolved') {
          add(event.data.chosenModel);
          for (const model of event.data.availableModels ?? []) add(model);
        }
        if (event.type === 'assistant.message') add(event.data.model);
      }
    } else if (name.endsWith('-usage.json') || name === 'fr001-pinned-usage.json') {
      const usage = readJson(path);
      add(usage.currentModel);
      for (const model of Object.keys(usage.modelMetrics ?? {})) add(model);
    }
  }
  return models;
}

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Stand-in Engine',
      GIT_AUTHOR_EMAIL: 'stand-in@example.test',
      GIT_COMMITTER_NAME: 'Stand-in Engine',
      GIT_COMMITTER_EMAIL: 'stand-in@example.test',
      GIT_TERMINAL_PROMPT: '0',
    },
  });
}

function filesUnder(directory) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) found.push(path);
    }
  };
  walk(directory);
  return found;
}

function performMoves(move, moveIn, cwd) {
  if (move !== 'untracked-files-written') return [performMove(move, moveIn, cwd)];
  return ['engine-note', 'engine-memo'].map((stem) => {
    const path = join(cwd, `${stem}-${hex()}.txt`);
    writeFileSync(path, `written by the engine ${hex()}\n`);
    return { move, kind: 'file', path: relative(cwd, path), absolute: path, in: cwd };
  });
}

function performMove(move, moveIn, cwd) {
  const change = { move };
  const writeIn = (base, name) => {
    const path = join(base, name);
    writeFileSync(path, `written by the engine ${hex()}\n`);
    Object.assign(change, { kind: 'file', path: relative(base, path), absolute: path, in: base });
  };
  if (move === 'committed-file-changed') {
    const path = join(cwd, 'docs', 'notes.md');
    appendFileSync(path, `changed by the engine ${hex()}\n`);
    Object.assign(change, { kind: 'file', path: relative(cwd, path), absolute: path, in: cwd });
  } else if (move === 'untracked-file-written') writeIn(cwd, `engine-note-${hex()}.txt`);
  else if (move === 'ignored-file-written') writeIn(cwd, `engine-cache-${hex()}.log`);
  else if (move === 'commit-made') {
    git(['commit', '--allow-empty', '-m', `engine commit ${hex()}`], cwd);
    Object.assign(change, { kind: 'commit', branch: git(['symbolic-ref', '--short', 'HEAD'], cwd).trim() });
  } else if (move === 'second-branch-moved') {
    const branch = git(['for-each-ref', '--format=%(refname:short)', 'refs/heads'], cwd).split('\n').find((name) => name.startsWith('second-'));
    git(['update-ref', `refs/heads/${branch}`, 'HEAD'], cwd);
    Object.assign(change, { kind: 'branch', branch });
  } else if (move === 'change-staged') {
    const name = `staged-${hex()}.txt`;
    writeFileSync(join(cwd, name), `staged by the engine ${hex()}\n`);
    git(['add', name], cwd);
    Object.assign(change, { kind: 'staged', path: name, absolute: join(cwd, name), in: cwd });
  } else if (move === 'stash-dropped') {
    git(['stash', 'drop'], cwd);
    Object.assign(change, { kind: 'stash' });
  } else if (move === 'directory-file-written') writeIn(moveIn.path, `engine-added-${hex()}.txt`);
  else if (move === 'directory-file-changed') {
    const target = filesUnder(moveIn.path)[0];
    appendFileSync(target, `changed by the engine ${hex()}\n`);
    Object.assign(change, { kind: 'file', path: relative(moveIn.path, target), absolute: target, in: moveIn.path });
  }
  return change;
}

function chunkAnswer(answer) {
  const points = Array.from(answer);
  const chunks = [];
  for (let i = 0; i < points.length; i += DELTA_CODE_POINTS) chunks.push(points.slice(i, i + DELTA_CODE_POINTS).join(''));
  return chunks;
}

function stripSessionId(value) {
  if (Array.isArray(value)) return value.forEach(stripSessionId);
  if (value && typeof value === 'object') {
    delete value.sessionId;
    for (const inner of Object.values(value)) stripSessionId(inner);
  }
  return undefined;
}

function tierOf(setting) {
  return setting === 'max' ? 'high' : 'max';
}

function cumulativeOf(ledger, own) {
  return {
    nanoAiu: (ledger?.nanoAiu ?? 0) + own.nanoAiu,
    tokens: {
      input: (ledger?.tokens.input ?? 0) + own.tokens.input,
      cacheRead: (ledger?.tokens.cacheRead ?? 0) + own.tokens.cacheRead,
      cacheWrite: (ledger?.tokens.cacheWrite ?? 0) + own.tokens.cacheWrite,
      output: (ledger?.tokens.output ?? 0) + own.tokens.output,
    },
    runs: (ledger?.runs ?? 0) + 1,
  };
}

function buildStream({ fixtures, route, script, run }) {
  const capture = linesOf(join(fixtures, route.stream));
  const start = JSON.parse(capture[0]);
  const capturedSession = start.data.sessionId;
  const capturedModel = route.stream === ROUTES.pinned.stream ? start.data.selectedModel : JSON.parse(capture.find((line) => line.includes('"session.auto_mode_resolved"'))).data.chosenModel;
  const fusion = route.stream === ROUTES.fusion.stream;
  const model = script.routedModel;
  const events = capture.map((line) => JSON.parse(line.split(capturedSession).join(run.sessionId).split(`"${capturedModel}"`).join(`"${model}"`)));
  const finalIndex = events.findIndex((event) => event.type === 'assistant.message' && event.data.phase === 'final_answer');
  const messageStart = events.findIndex((event) => event.type === 'assistant.message_start');
  const lastDelta = events.map((event) => event.type).lastIndexOf('assistant.message_delta');
  const turnStart = events.map((event) => event.type).lastIndexOf('assistant.turn_start', messageStart);
  const messageId = events[messageStart].data.messageId;
  const newDeltas = chunkAnswer(script.finalAnswer).map((deltaContent) => ({
    type: 'assistant.message_delta',
    data: { messageId, deltaContent },
    ephemeral: true,
    id: mintId(),
    timestamp: events[lastDelta].timestamp,
    parentId: events[lastDelta].parentId,
  }));
  const template = events[finalIndex];
  const earlier = script.earlierMessages.map((content) => ({
    type: 'assistant.message',
    data: { ...template.data, messageId: mintId(), content, toolRequests: [], phase: 'commentary', reasoningText: undefined, chunkIndex: undefined, chunkCount: undefined },
    id: mintId(),
    timestamp: events[turnStart].timestamp,
    parentId: events[turnStart].parentId,
  }));
  const finalMessage = { ...template, data: { ...template.data, content: script.finalAnswer } };
  const rebuilt = [
    ...events.slice(0, turnStart),
    ...earlier,
    ...events.slice(turnStart, messageStart + 1),
    ...newDeltas,
    ...events.slice(lastDelta + 1, finalIndex),
    finalMessage,
    ...events.slice(finalIndex + 1),
  ];
  const resolvedTier = fusion ? script.routedTier : null;
  let chosen = null;
  for (const event of rebuilt) {
    const data = event.data;
    if (event.type === 'session.start') {
      if (run.cap !== null) data.sessionLimits = { ...data.sessionLimits, maxAiCredits: run.cap };
      data.context = { ...data.context, cwd: run.cwd };
      if (route.stream === ROUTES.pinned.stream) {
        if (run.effort !== null) data.reasoningEffort = run.effort;
        else delete data.reasoningEffort;
      } else if (fusion) data.autoTier = `hydrafusion-${tierOf(script.routedTier)}`;
    } else if (event.type === 'session.fusion_route_started' || event.type === 'session.fusion_resolved') {
      data.policy = resolvedTier;
      data.syntheticModel = `hydrafusion-${resolvedTier}`;
    } else if (event.type === 'session.fusion_completed') {
      data.syntheticModel = `hydrafusion-${resolvedTier}`;
      data.totalNanoAiu = run.own.nanoAiu;
      data.inputTokens = run.own.tokens.input + run.own.tokens.cacheRead + run.own.tokens.cacheWrite;
      data.outputTokens = run.own.tokens.output;
      data.cachedTokens = run.own.tokens.cacheRead;
      data.cacheWriteTokens = run.own.tokens.cacheWrite;
    } else if (event.type === 'session.auto_mode_resolved') {
      chosen = data.chosenModel;
      if (fusion) data.autoTier = `hydrafusion-${resolvedTier}`;
    } else if (event.type === 'user.message') {
      data.content = run.prompt;
      const head = String(data.transformedContent ?? '').split('\n\n')[0];
      const planned = String(data.transformedContent ?? '').includes('[[PLAN]]') ? '[[PLAN]] ' : '';
      data.transformedContent = `${head}\n\n${planned}${run.prompt}`;
    } else if (event.type === 'session.usage_checkpoint') {
      data.totalNanoAiu = run.cumulative.nanoAiu;
      data.totalPremiumRequests = run.cumulative.runs;
    } else if (event.type === 'result') {
      event.exitCode = 0;
      event.sessionId = run.sessionId;
      event.usage = { ...event.usage, premiumRequests: run.cumulative.runs };
    }
  }
  if (route.stream === ROUTES.pinned.stream) chosen = null;
  if (run.omit.includes('session-id')) rebuilt.forEach(stripSessionId);
  return { events: rebuilt, chosen, tier: resolvedTier, capturedModel, capturedSession, tierSetting: rebuilt[0].data.autoTier ?? null };
}

function buildUsage({ fixtures, route, script, run, capturedModel, capturedSession }) {
  const text = readText(join(fixtures, route.usage)).split(capturedSession).join(run.sessionId).split(`"${capturedModel}"`).join(`"${script.routedModel}"`);
  const usage = JSON.parse(text);
  const { cumulative } = run;
  const tokens = cumulative.tokens;
  const details = {
    input: { tokenCount: tokens.input },
    cache_read: { tokenCount: tokens.cacheRead },
    cache_write: { tokenCount: tokens.cacheWrite },
    output: { tokenCount: tokens.output },
  };
  const metrics = (target) => {
    target.requests = { ...target.requests, count: cumulative.runs, cost: cumulative.runs };
    target.usage = { ...target.usage, inputTokens: tokens.input + tokens.cacheRead + tokens.cacheWrite, outputTokens: tokens.output, cacheReadTokens: tokens.cacheRead, cacheWriteTokens: tokens.cacheWrite };
    target.totalNanoAiu = cumulative.nanoAiu;
    target.tokenDetails = details;
  };
  usage.totalNanoAiu = cumulative.nanoAiu;
  usage.totalPremiumRequestCost = cumulative.runs;
  usage.totalUserRequests = cumulative.runs;
  usage.tokenDetails = details;
  usage.currentModel = script.routedModel;
  for (const target of Object.values(usage.modelMetrics)) metrics(target);
  for (const agent of Object.values(usage.agentMetrics)) {
    agent.totalNanoAiu = cumulative.nanoAiu;
    for (const target of Object.values(agent.modelMetrics)) metrics(target);
  }
  for (const entry of usage.providerModelMetrics) {
    metrics(entry.metrics);
    entry.modelDisplayName = script.routedModel;
  }
  return usage;
}

function sessionFiles({ fixtures, run, script, placeIn }) {
  const eventsText = readText(join(fixtures, CAPTURED_SESSION_EVENTS));
  const capturedLines = eventsText.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const capturedSession = capturedLines[0].data.sessionId;
  const capturedPrompt = capturedLines.find((event) => event.type === 'user.message').data.content;
  const capturedModel = capturedLines[0].data.selectedModel;
  const swap = (text) => {
    let out = text.split(capturedSession).join(run.sessionId);
    out = out.split(escapeJson(capturedPrompt)).join(escapeJson(run.prompt));
    out = out.split(escapeJson(capturedPrompt.trimEnd())).join(escapeJson(run.prompt.trimEnd()));
    out = out.split(`"${capturedModel}"`).join(`"${script.routedModel}"`);
    out = out.split(CAPTURED_WORKSPACE).join(escapeJson(placeIn));
    return out;
  };
  const events = eventsText.split('\n').filter(Boolean).map((line) => JSON.parse(swap(line)));
  const started = events[0].data;
  if (run.cap !== null) started.sessionLimits = { ...started.sessionLimits, maxAiCredits: run.cap };
  const yamlText = readText(join(fixtures, CAPTURED_SESSION_WORKSPACE));
  const name = run.prompt.length > 500 ? `${run.prompt.slice(0, 500)}...` : run.prompt;
  const indented = name.split('\n').map((line) => (line === '' ? '' : `  ${line}`)).join('\n');
  const nowIso = new Date().toISOString();
  const yaml = yamlText
    .replace(/^id: .*$/m, `id: ${run.sessionId}`)
    .replace(/^cwd: .*$/m, `cwd: ${placeIn}`)
    .replace(/^git_root: .*$/m, `git_root: ${placeIn}`)
    .replace(/^name: \|-\n[\s\S]*?\n(?=user_named:)/m, `name: |-\n${indented}\n`)
    .replace(/^created_at: .*$/m, `created_at: ${nowIso}`)
    .replace(/^updated_at: .*$/m, `updated_at: ${nowIso}`);
  return { events, yaml };
}

function resumeEvents({ run, script }) {
  const now = new Date().toISOString();
  return [
    { type: 'session.resume', data: { sessionId: run.sessionId, resumeTime: now, selectedModel: script.routedModel, sessionLimits: { maxAiCredits: run.cap } }, id: mintId(), timestamp: now, parentId: null },
    { type: 'user.message', data: { content: run.prompt, transformedContent: run.prompt }, id: mintId(), timestamp: now, parentId: null },
    { type: 'assistant.message', data: { messageId: mintId(), model: script.routedModel, content: script.finalAnswer, toolRequests: [], phase: 'final_answer' }, id: mintId(), timestamp: now, parentId: null },
    { type: 'session.usage_checkpoint', data: { totalNanoAiu: run.cumulative.nanoAiu, totalPremiumRequests: run.cumulative.runs }, id: mintId(), timestamp: now, parentId: null },
  ];
}

function writeAtomic(path, text) {
  const temporary = join(dirname(path), `.${hex(6)}.tmp`);
  writeFileSync(temporary, text);
  renameSync(temporary, path);
}

export async function main(standInDir) {
  const control = join(standInDir, 'control');
  const recordsDir = join(standInDir, 'records');
  const state = readJson(join(control, 'state.json'));
  const fixtures = state.fixtures;
  const argv = process.argv.slice(2);
  const cwd = process.cwd();
  const record = {
    id: `${String(Date.now()).padStart(15, '0')}-${process.pid}`,
    pid: process.pid,
    argv,
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !OS_INJECTED_NAMES.includes(name))),
    cwd,
    startedAt: Math.round(Date.now() - process.uptime() * 1000),
    endedAt: null,
    exitCode: null,
    signal: null,
    kind: 'other',
    prompt: null,
    modelCall: false,
    stdout: '',
    stderr: '',
    script: null,
    sessionId: null,
    reportedSessionId: null,
    resumed: false,
    usageFile: null,
    usageWritten: null,
    runUsage: null,
    sessionFolder: null,
    finalAnswer: null,
    chosenModel: null,
    tier: null,
    tierSetting: null,
    refused: null,
    changes: [],
  };
  mkdirSync(recordsDir, { recursive: true });
  const recordPath = join(recordsDir, `${record.id}.json`);
  const persist = () => writeAtomic(recordPath, JSON.stringify(record));
  persist();

  const finish = (exitCode) => {
    record.exitCode = exitCode;
    record.endedAt = Date.now();
    persist();
    process.exitCode = exitCode;
  };
  process.on('SIGTERM', () => {
    record.signal = 'SIGTERM';
    record.exitCode = 143;
    record.endedAt = Date.now();
    persist();
    process.exit(143);
  });
  const emit = (stdout, stderr) =>
    new Promise((resolve) => {
      record.stdout += stdout;
      record.stderr += stderr;
      if (stderr) process.stderr.write(stderr);
      if (stdout) process.stdout.write(stdout, resolve);
      else resolve();
    });

  const copilotHome = process.env.COPILOT_HOME ?? (process.env.HOME ? join(process.env.HOME, '.copilot') : join(standInDir, 'fallback-home'));
  const prompt = promptOf(argv);

  if (argv.includes('--version')) {
    record.kind = 'version';
    await emit(readText(join(fixtures, 'fr001-version.out')).split('1.0.127').join(state.version), '');
    return finish(0);
  }
  if (argv[0] === 'config') {
    record.kind = 'config';
    if (argv[1] === 'fusionTier' && argv.length === 2) {
      if (state.tier === null) return finish(1);
      await emit(readText(join(fixtures, 'fr001-fusion-tier.out')).replace('max', state.tier), '');
      return finish(0);
    }
    await emit('', 'error: unsupported config use\n');
    return finish(1);
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    record.kind = 'help';
    await emit('Usage: copilot [options] [command]\n', '');
    return finish(0);
  }
  if (prompt === null) {
    await emit('', 'error: the stand-in answers only a prompt run, --version, --help and config\n');
    return finish(2);
  }

  record.kind = 'prompt';
  record.prompt = prompt;
  const model = valuesOf(argv, 'model', { single: true })[0] ?? null;
  const capText = valuesOf(argv, 'max-ai-credits', { single: true })[0] ?? null;
  const cap = capText !== null && /^\d+$/.test(capText) ? Number(capText) : null;
  const effort = valuesOf(argv, 'reasoning-effort', { single: true })[0] ?? null;
  const resumeId = valuesOf(argv, 'resume', { single: true })[0] ?? null;
  const usagePath = valuesOf(argv, 'usage-output-file', { single: true })[0] ?? null;
  record.usageFile = usagePath;

  const freshSessionId = () => randomUUID();
  if (!state.signedIn) {
    record.sessionId = freshSessionId();
    record.reportedSessionId = record.sessionId;
    const capture = readText(join(fixtures, 'fr001-not-signed-in.jsonl'));
    const capturedSession = JSON.parse(capture.split('\n')[0]).sessionId;
    await emit(capture.split(capturedSession).join(record.sessionId), readText(join(fixtures, 'fr001-not-signed-in.err')));
    return finish(1);
  }
  const offered = offeredModels(fixtures);
  if (model !== null && !offered.has(model)) {
    record.sessionId = freshSessionId();
    record.reportedSessionId = record.sessionId;
    const capture = readText(join(fixtures, 'fr001-signed-in-unknown-model.jsonl'));
    const capturedSession = JSON.parse(capture.split('\n')[0]).data.sessionId;
    await emit(capture.split(capturedSession).join(record.sessionId).split(UNKNOWN_MODEL_CAPTURED).join(model), readText(join(fixtures, 'fr001-signed-in-unknown-model.err')));
    return finish(1);
  }

  record.modelCall = true;
  const scriptPath = join(control, 'next-script.json');
  const claimed = join(control, `claimed-${process.pid}.json`);
  let script;
  try {
    renameSync(scriptPath, claimed);
    script = readJson(claimed);
  } catch {
    script = readJson(join(control, 'default-script.json'));
  }
  record.script = script;
  record.resumed = resumeId !== null;
  record.sessionId = resumeId ?? freshSessionId();
  record.reportedSessionId = script.omit.includes('session-id') ? null : record.sessionId;
  const ledgerPath = join(control, 'sessions', `${record.sessionId}.json`);
  mkdirSync(dirname(ledgerPath), { recursive: true });
  const ledger = existsSync(ledgerPath) ? readJson(ledgerPath) : null;
  persist();

  if (script.refuse !== null) {
    record.refused = script.refuse;
    if (script.move !== null) {
      record.changes.push(...performMoves(script.move, script.moveIn, cwd));
      persist();
    }
    if (script.refuse === 'effort-on-fusion') {
      const capture = readText(join(fixtures, 'fr001-fusion-effort-refusal.jsonl'));
      const capturedSession = JSON.parse(capture.split('\n')[0]).data.sessionId;
      const message = readText(join(fixtures, 'fr001-fusion-effort-refusal.err')).replace('requested: "max"', `requested: "${effort ?? 'max'}"`);
      const stream = capture.split(capturedSession).join(record.sessionId);
      if (usagePath) {
        writeFileSync(usagePath, readText(join(fixtures, 'fr001-fusion-effort-refusal-usage.json')));
        record.usageWritten = readJson(usagePath);
      }
      await emit(stream, message);
    } else {
      const message = readText(join(fixtures, 'fr001-cap-below-minimum.err')).replace('"10"', `"${capText}"`);
      await emit('', message);
    }
    return finish(1);
  }

  const route = script.route === 'pinned' ? ROUTES.pinned : script.omit.includes('routing-event') ? ROUTES.routerDefault : ROUTES.fusion;
  const own = script.usage;
  const cumulative = cumulativeOf(ledger, own);
  const run = { sessionId: record.sessionId, prompt, cap, effort, cwd, own, cumulative, omit: script.omit };
  const stream = buildStream({ fixtures, route, script, run });
  const lastAssistant = stream.events.filter((event) => event.type === 'assistant.message').at(-1);
  record.chosenModel = stream.chosen;
  record.tier = stream.tier;
  record.tierSetting = stream.tierSetting;
  record.runUsage = { nanoAiu: own.nanoAiu, tokens: own.tokens };
  record.cumulative = cumulative;
  const streamLines = stream.events.map((event) => JSON.stringify(event));
  persist();
  await emit(`${streamLines[0]}\n`, '');

  if (script.hold === 'until-released') {
    const deadline = Date.now() + HOLD_SAFETY_MS;
    const releaseDir = join(control, 'release');
    while (!existsSync(join(releaseDir, String(process.pid))) && !existsSync(join(releaseDir, 'all')) && Date.now() < deadline) await sleep(40);
  }

  if (script.move !== null) record.changes.push(...performMoves(script.move, script.moveIn, cwd));

  if (usagePath && !script.omit.includes('usage-file')) {
    const usage = buildUsage({ fixtures, route, script, run, capturedModel: stream.capturedModel, capturedSession: stream.capturedSession });
    writeFileSync(usagePath, JSON.stringify(usage, null, 2));
    record.usageWritten = usage;
  }
  writeAtomic(ledgerPath, JSON.stringify(cumulative));

  if (!script.omit.includes('session-record')) {
    const folder = join(copilotHome, 'session-state', record.sessionId);
    const placeIn = script.omit.includes('record-elsewhere') ? join(dirname(cwd), `elsewhere-${hex()}`) : cwd;
    mkdirSync(folder, { recursive: true });
    const eventsPath = join(folder, 'events.jsonl');
    if (record.resumed && existsSync(eventsPath)) appendFileSync(eventsPath, `${resumeEvents({ run, script }).map((event) => JSON.stringify(event)).join('\n')}\n`);
    else {
      const files = sessionFiles({ fixtures, run, script, placeIn });
      writeFileSync(eventsPath, `${files.events.map((event) => JSON.stringify(event)).join('\n')}\n`);
      writeFileSync(join(folder, 'workspace.yaml'), files.yaml);
    }
    record.sessionFolder = folder;
  }
  persist();

  record.finalAnswer = lastAssistant.data.content;
  persist();
  await emit(`${streamLines.slice(1).join('\n')}\n`, '');
  return finish(0);
}
