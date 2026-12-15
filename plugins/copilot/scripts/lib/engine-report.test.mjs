import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readEngineReport } from './engine-report.mjs';

const SESSION = '11111111-2222-4333-8444-555555555555';
const line = (type, data, extra = {}) => JSON.stringify({ type, data, ...extra });
const stream = (...lines) => `${lines.join('\n')}\n`;
const resultLine = (sessionId = SESSION) => JSON.stringify({ type: 'result', sessionId, exitCode: 0 });
const USAGE = {
  totalNanoAiu: 140738500,
  currentModel: 'pinned-model',
  tokenDetails: { input: { tokenCount: 9 }, cache_read: { tokenCount: 10261 }, cache_write: { tokenCount: 5791 }, output: { tokenCount: 1160 } },
};
const ROUTED = stream(
  line('session.start', { sessionId: SESSION, autoTier: 'hydrafusion-high' }),
  line('session.fusion_resolved', { policy: 'max' }),
  line('session.auto_mode_resolved', { chosenModel: 'routed-model' }),
  resultLine(),
);
const PINNED = stream(line('session.start', { sessionId: SESSION, selectedModel: 'pinned-model', autoTier: 'hydrafusion-max' }), resultLine());

async function withWorld(run) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'report-')));
  const workspace = join(base, 'ws');
  const home = join(base, 'copilot-home');
  mkdirSync(workspace);
  const writeUsage = (usage = USAGE) => {
    const path = join(base, 'usage.json');
    writeFileSync(path, JSON.stringify(usage));
    return path;
  };
  const writeRecord = (cwd, { id = SESSION, first } = {}) => {
    const folder = join(home, 'session-state', id);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'events.jsonl'), `${first ?? line('session.start', { sessionId: id, context: { cwd } })}\n${line('session.context_changed', { cwd: workspace })}\n`);
    return folder;
  };
  const read = (streamText, overrides = {}) =>
    readEngineReport({ streamText, usagePath: join(base, 'usage.json'), workspace, source: { COPILOT_HOME: home }, ...overrides });
  try {
    await run({ base, workspace, home, writeUsage, writeRecord, read });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('a router run reports the session, record, model, tier, credits and tokens the engine wrote', () =>
  withWorld(({ workspace, writeUsage, writeRecord, read }) => {
    writeUsage();
    const folder = writeRecord(workspace);
    assert.deepEqual(read(ROUTED), {
      session: SESSION,
      record: folder,
      model: 'routed-model',
      tier: 'max',
      credits: '0.1407385',
      tokens: { input: 9, cacheRead: 10261, cacheWrite: 5791, output: 1160 },
    });
  }));

test('a pinned run takes its model from the usage file and reports no tier whatever the start names', () =>
  withWorld(({ workspace, writeUsage, writeRecord, read }) => {
    writeUsage();
    writeRecord(workspace);
    const report = read(PINNED);
    assert.equal(report.model, 'pinned-model');
    assert.equal(report.tier, 'unreported');
  }));

test('with no usage file the credits and tokens read unreported, and a pinned model too', () =>
  withWorld(({ workspace, writeRecord, read }) => {
    writeRecord(workspace);
    assert.equal(read(ROUTED).credits, 'unreported');
    assert.equal(read(ROUTED).tokens, 'unreported');
    assert.equal(read(ROUTED).model, 'routed-model');
    assert.equal(read(PINNED).model, 'unreported');
  }));

test('a stream with no result session id reads the session and the record unreported', () =>
  withWorld(({ workspace, writeUsage, writeRecord, read }) => {
    writeUsage();
    writeRecord(workspace);
    const report = read(stream(line('session.start', { selectedModel: 'x' }), JSON.stringify({ type: 'result', exitCode: 0 })));
    assert.equal(report.session, 'unreported');
    assert.equal(report.record, 'unreported');
  }));

test('a stream with no fusion routing event reads the tier unreported', () =>
  withWorld(({ workspace, writeUsage, writeRecord, read }) => {
    writeUsage();
    writeRecord(workspace);
    const text = stream(line('session.start', { sessionId: SESSION, autoTier: 'hydrafusion-max' }), line('session.auto_mode_resolved', { chosenModel: 'm', autoTier: 'intelligence' }), resultLine());
    assert.equal(read(text).tier, 'unreported');
  }));

test('no session folder reads the record unreported', () =>
  withWorld(({ writeUsage, read }) => {
    writeUsage();
    assert.equal(read(ROUTED).record, 'unreported');
  }));

test('a session folder whose first event names another working directory reads the record unreported', () =>
  withWorld(({ base, writeRecord, read }) => {
    writeRecord(join(base, 'elsewhere'));
    assert.equal(read(ROUTED).record, 'unreported');
  }));

test('the record is compared by real path, so a workspace reached through a link still matches', () =>
  withWorld(({ base, workspace, writeRecord, read }) => {
    const link = join(base, 'link');
    symlinkSync(workspace, link);
    const folder = writeRecord(link);
    assert.equal(read(ROUTED).record, folder);
  }));

test('a first event that is not JSON reads the record unreported', () =>
  withWorld(({ writeRecord, read }) => {
    writeRecord(null, { first: 'not json' });
    assert.equal(read(ROUTED).record, 'unreported');
  }));

test('the Copilot home falls back to .copilot under HOME when COPILOT_HOME is not set', () =>
  withWorld(({ base, workspace, read }) => {
    const folder = join(base, 'h', '.copilot', 'session-state', SESSION);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'events.jsonl'), `${line('session.start', { context: { cwd: workspace } })}\n`);
    assert.equal(read(ROUTED, { source: { HOME: join(base, 'h') } }).record, folder);
  }));

test('credits are the nano amount over a billion as an exact decimal, never a float', () =>
  withWorld(({ writeUsage, read }) => {
    writeUsage({ ...USAGE, totalNanoAiu: 9007199254740993 });
    assert.equal(read(ROUTED).credits, 'unreported');
    writeUsage({ ...USAGE, totalNanoAiu: '9007199254740993' });
    assert.equal(read(ROUTED).credits, '9007199.254740993');
    writeUsage({ ...USAGE, totalNanoAiu: 3000000000 });
    assert.equal(read(ROUTED).credits, '3');
    writeUsage({ ...USAGE, totalNanoAiu: 0 });
    assert.equal(read(ROUTED).credits, '0');
  }));

test('a usage file with no total, or one that is not JSON, reads credits unreported', () =>
  withWorld(({ base, writeUsage, read }) => {
    writeUsage({ currentModel: 'm' });
    assert.equal(read(ROUTED).credits, 'unreported');
    writeFileSync(join(base, 'usage.json'), '{ nope');
    assert.equal(read(ROUTED).credits, 'unreported');
  }));

test('a token kind the usage file leaves out reads unreported, never zero', () =>
  withWorld(({ writeUsage, read }) => {
    writeUsage({ ...USAGE, tokenDetails: { input: { tokenCount: 4 }, output: { tokenCount: 2 } } });
    assert.deepEqual(read(ROUTED).tokens, { input: 4, cacheRead: 'unreported', cacheWrite: 'unreported', output: 2 });
  }));
