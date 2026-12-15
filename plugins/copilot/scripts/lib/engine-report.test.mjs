import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readEngineReport, spendSince } from './engine-report.mjs';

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

const TOTALS = (credits, tokens) => ({ credits, tokens });
const KINDS = (input, cacheRead, cacheWrite, output) => ({ input, cacheRead, cacheWrite, output });

test('a follow-up spent what the session total grew by, in exact decimal credits and per token kind', () => {
  const after = TOTALS('0.740941', KINDS(20, 10300, 5900, 3786));
  const before = TOTALS('0.570368', KINDS(9, 10261, 5791, 3052));
  assert.deepEqual(spendSince(after, before), TOTALS('0.170573', KINDS(11, 39, 109, 734)));
});

test('a total that did not move is a spend of zero, because the engine reported both totals', () => {
  const same = TOTALS('1.5', KINDS(1, 2, 3, 4));
  assert.deepEqual(spendSince(same, same), TOTALS('0', KINDS(0, 0, 0, 0)));
});

test('with no earlier totals the spend reads unreported, never the running total', () => {
  const after = TOTALS('0.74', KINDS(1, 2, 3, 4));
  const unreported = TOTALS('unreported', 'unreported');
  assert.deepEqual(spendSince(after, null), unreported);
  assert.deepEqual(spendSince(after, unreported), unreported);
});

test('with no total of its own the spend reads unreported', () => {
  const before = TOTALS('0.5', KINDS(1, 2, 3, 4));
  assert.deepEqual(spendSince(TOTALS('unreported', 'unreported'), before), TOTALS('unreported', 'unreported'));
});

test('a token kind missing on either side reads unreported for that kind only', () => {
  const after = TOTALS('2', KINDS(5, 'unreported', 9, 9));
  const before = TOTALS('1', KINDS(1, 1, 'unreported', 4));
  assert.deepEqual(spendSince(after, before), TOTALS('1', KINDS(4, 'unreported', 'unreported', 5)));
});

test('credits and tokens are read apart, so unreported credits leave a reported token spend as it is', () => {
  const after = TOTALS('unreported', KINDS(5, 5, 5, 5));
  const before = TOTALS('1', KINDS(1, 1, 1, 1));
  assert.deepEqual(spendSince(after, before), TOTALS('unreported', KINDS(4, 4, 4, 4)));
});

test('a total that went down is no spend and reads unreported', () => {
  const after = TOTALS('0.5', KINDS(1, 1, 1, 1));
  const before = TOTALS('0.6', KINDS(2, 2, 2, 2));
  assert.deepEqual(spendSince(after, before), TOTALS('unreported', KINDS('unreported', 'unreported', 'unreported', 'unreported')));
});

test('credits stay exact past what a float holds', () => {
  assert.equal(spendSince(TOTALS('9007199.254740993', 'unreported'), TOTALS('9007199.254740992', 'unreported')).credits, '0.000000001');
});
