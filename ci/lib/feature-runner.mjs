//status: Approved
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export class InstrumentError extends Error {}

export class DeadlineExhausted extends Error {}

const INSTRUMENT_FAULTS = [InstrumentError, TypeError, ReferenceError, SyntaxError, RangeError];
const SCENARIO_HEADER = /^(Scenario Outline|Scenario Template|Scenario|Example):\s*(.+\S)\s*$/;
const STEP_HEADER = /^(Given|When|Then|And|But)\s+(.+\S)\s*$/;
const SCENARIO_MARKER = /^#\s*sdlc-scenario:\s*(.+\S)\s*$/;
const PLACEHOLDER = /<[^<>]+>/;
const DEFAULT_TIMEOUT_MS = 900_000;

export function Given(pattern, run) {
  return { keyword: 'Given', pattern, run };
}

export function When(pattern, run) {
  return { keyword: 'When', pattern, run };
}

export function Then(pattern, run) {
  return { keyword: 'Then', pattern, run };
}

function misread(path, number, message) {
  return new InstrumentError(`${path}:${number}: ${message}`);
}

function tableCells(line) {
  return line.slice(1, line.lastIndexOf('|')).split('|').map((cell) => cell.trim());
}

export function parseFeature(path) {
  const scenarios = [];
  const state = { featureTags: [], ruleTags: [], rule: '', pendingTags: [], marker: null, scenario: null, table: null, prose: false };
  const lines = readFileSync(path, 'utf8').split('\n');

  lines.forEach((raw, index) => {
    const number = index + 1;
    const line = raw.trim();
    if (line === '') return;
    if (line.startsWith('#')) {
      const marker = line.match(SCENARIO_MARKER);
      if (marker) state.marker = marker[1];
      return;
    }
    if (line.startsWith('@')) {
      state.pendingTags.push(...line.split(/\s+/).filter((token) => token.startsWith('@')));
      state.prose = false;
      return;
    }
    if (line.startsWith('Feature:')) {
      state.featureTags = state.pendingTags;
      state.pendingTags = [];
      state.prose = true;
      return;
    }
    if (line.startsWith('Rule:')) {
      state.rule = line.slice('Rule:'.length).trim();
      state.ruleTags = state.pendingTags;
      state.pendingTags = [];
      state.scenario = null;
      state.table = null;
      state.prose = true;
      return;
    }
    const header = line.match(SCENARIO_HEADER);
    if (header) {
      const name = header[2];
      if (state.marker !== name) throw misread(path, number, `scenario "${name}" carries no "# sdlc-scenario: ${name}" marker above it`);
      state.scenario = {
        name,
        outline: header[1] === 'Scenario Outline' || header[1] === 'Scenario Template',
        rule: state.rule,
        tags: [...state.featureTags, ...state.ruleTags, ...state.pendingTags],
        path,
        line: number,
        steps: [],
        rows: [],
      };
      scenarios.push(state.scenario);
      state.pendingTags = [];
      state.marker = null;
      state.table = null;
      state.prose = false;
      return;
    }
    if (line.startsWith('Examples:') || line.startsWith('Scenarios:')) {
      if (!state.scenario?.outline) throw misread(path, number, 'Examples belong to a Scenario Outline');
      state.table = { header: null };
      state.pendingTags = [];
      return;
    }
    if (line.startsWith('|')) {
      if (!state.table) throw misread(path, number, 'a table is read only under Examples');
      const cells = tableCells(line);
      if (state.table.header === null) {
        state.table.header = cells;
        return;
      }
      if (cells.length !== state.table.header.length) throw misread(path, number, 'an example row is not as wide as its header');
      state.scenario.rows.push({ header: state.table.header, cells, line: number });
      return;
    }
    if (state.prose) return;
    const step = line.match(STEP_HEADER);
    if (step) {
      if (!state.scenario) throw misread(path, number, 'a step outside any scenario');
      if (state.table) throw misread(path, number, 'a step after Examples');
      const keyword = step[1] === 'And' || step[1] === 'But' ? state.scenario.steps.at(-1)?.keyword : step[1];
      if (!keyword) throw misread(path, number, `"${step[1]}" cannot open a scenario`);
      state.scenario.steps.push({ keyword, text: step[2], line: number });
      return;
    }
    throw misread(path, number, `unrecognised line: ${line}`);
  });

  for (const scenario of scenarios) {
    if (scenario.steps.length === 0) throw misread(path, scenario.line, `scenario "${scenario.name}" has no steps`);
    if (scenario.outline && scenario.rows.length === 0) throw misread(path, scenario.line, `outline "${scenario.name}" has no example rows`);
    if (!scenario.outline && scenario.steps.some((step) => PLACEHOLDER.test(step.text))) {
      throw misread(path, scenario.line, `scenario "${scenario.name}" holds a placeholder but is not an outline`);
    }
  }
  return scenarios;
}

function fill(text, row) {
  return row.header.reduce((out, column, i) => out.split(`<${column}>`).join(row.cells[i]), text);
}

export function casesOf(scenario) {
  if (!scenario.outline) return [{ label: '', steps: scenario.steps }];
  return scenario.rows.map((row) => {
    const steps = scenario.steps.map((step) => ({ ...step, text: fill(step.text, row) }));
    const left = steps.find((step) => PLACEHOLDER.test(step.text));
    if (left) throw misread(scenario.path, row.line, `no column fills "${left.text}"`);
    return { label: `[${row.cells.join(' | ')}]`, steps };
  });
}

export function loadScenarios(paths) {
  const scenarios = paths.flatMap((path) => parseFeature(path));
  const seen = new Set();
  for (const scenario of scenarios) {
    if (seen.has(scenario.name)) throw new InstrumentError(`${scenario.path}:${scenario.line}: a second scenario is named "${scenario.name}"`);
    seen.add(scenario.name);
    casesOf(scenario);
  }
  return scenarios;
}

function bindingsFor(bindings, step) {
  return bindings.flatMap((binding) => {
    if (binding.keyword !== step.keyword) return [];
    const found = step.text.match(binding.pattern);
    return found ? [{ binding, args: found.slice(1) }] : [];
  });
}

export function unboundSteps(scenarios, bindings) {
  const problems = [];
  for (const scenario of scenarios) {
    for (const { steps } of casesOf(scenario)) {
      for (const step of steps) {
        const found = bindingsFor(bindings, step);
        if (found.length !== 1) problems.push(`${scenario.path}:${step.line}: ${found.length} bindings match "${step.keyword} ${step.text}"`);
      }
    }
  }
  return [...new Set(problems)];
}

function sliceSelection(root, err) {
  const { SDLC_TEST_SLICE: slice, SDLC_TEST_REQS: reqs, CLAUDE_PLUGIN_ROOT: pluginRoot } = process.env;
  if (!slice || !reqs) return null;
  if (!pluginRoot) {
    err.write(`selection: slice ${slice} of ${reqs} asked for, but CLAUDE_PLUGIN_ROOT is unset; running the whole suite\n`);
    return null;
  }
  const asked = spawnSync(process.execPath, [join(pluginRoot, 'hooks', 'deliver-ledger.mjs'), 'scenarios', root, reqs, slice], { encoding: 'utf8' });
  if (asked.status !== 0) {
    err.write(`selection: the plugin names no scenarios for slice ${slice} of ${reqs}; running the whole suite\n`);
    return null;
  }
  return new Set(asked.stdout.split('\n').map((line) => line.trim()).filter(Boolean));
}

function describe(error) {
  return error instanceof Error ? error.message : String(error);
}

function verdictOf(error) {
  if (error instanceof DeadlineExhausted) return { outcome: 'failed', cause: 'exhaustion' };
  if (INSTRUMENT_FAULTS.some((kind) => error instanceof kind)) return { outcome: 'errored', cause: null };
  return { outcome: 'failed', cause: 'refusal' };
}

function withinTimeout(work, timeoutMs) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineExhausted(`the scenario outlived the runner's timeout of ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

async function runCase(scenario, testCase, bindings, createWorld, timeoutMs) {
  for (const step of testCase.steps) {
    const found = bindingsFor(bindings, step);
    if (found.length !== 1) return { outcome: 'errored', cause: null, step, message: `${found.length} bindings match this step` };
  }
  let world;
  try {
    world = await createWorld(scenario);
  } catch (error) {
    return { outcome: 'errored', cause: null, step: null, message: `the scenario's world could not be made: ${describe(error)}` };
  }
  let verdict = { outcome: 'passed' };
  let current = null;
  try {
    await withinTimeout((async () => {
      for (const step of testCase.steps) {
        current = step;
        const [{ binding, args }] = bindingsFor(bindings, step);
        await binding.run(world, ...args);
      }
    })(), timeoutMs);
  } catch (error) {
    verdict = { ...verdictOf(error), step: current, message: describe(error) };
  } finally {
    try {
      await world?.close?.();
    } catch (error) {
      if (verdict.outcome === 'passed') verdict = { outcome: 'errored', cause: null, step: null, message: `the scenario's world could not be closed: ${describe(error)}` };
    }
  }
  return verdict;
}

function summarise(results) {
  if (results.some((result) => result.outcome === 'errored')) return { outcome: 'errored', cause: null };
  const failed = results.filter((result) => result.outcome === 'failed');
  if (failed.length === 0) return { outcome: 'passed', cause: null };
  return { outcome: 'failed', cause: failed.some((result) => result.cause === 'exhaustion') ? 'exhaustion' : 'refusal' };
}

export async function runFeatures({ root, features, bindings, createWorld, select = () => true, concurrency = 1, timeoutMs = DEFAULT_TIMEOUT_MS, out = process.stdout, err = process.stderr }) {
  const counts = { passed: 0, failed: 0, errored: 0 };
  let scenarios;
  try {
    scenarios = loadScenarios(features);
  } catch (error) {
    out.write(`ERROR the specification could not be read: ${describe(error)}\n`);
    counts.errored = 1;
    out.write(`=== RESULTS: ${counts.passed} passed, ${counts.failed} failed, ${counts.errored} errored ===\n`);
    return counts;
  }
  const chosen = sliceSelection(root, err);
  const selected = scenarios.filter((scenario) => select(scenario) && (chosen === null || chosen.has(scenario.name)));
  const queue = selected.flatMap((scenario, at) => casesOf(scenario).map((testCase) => ({ at, scenario, testCase })));
  const results = selected.map((scenario) => ({ pending: casesOf(scenario).length, cases: [], started: 0 }));
  let printed = 0;
  let firstFailurePrinted = false;

  const report = () => {
    while (printed < selected.length && results[printed].pending === 0) {
      const scenario = selected[printed];
      const { cases, started } = results[printed];
      const verdict = summarise(cases.map(({ result }) => result));
      counts[verdict.outcome] += 1;
      out.write(`=== SCENARIO: ${scenario.name} ===\n`);
      for (const { testCase, result } of cases) {
        if (result.outcome === 'passed') continue;
        if (result.outcome === 'failed' && !firstFailurePrinted) {
          out.write('=== FIRST FAILING ASSERTION ===\n');
          firstFailurePrinted = true;
        }
        const label = result.outcome === 'failed' ? 'FAIL' : 'ERROR';
        out.write(`${label} ${scenario.name}${testCase.label ? ` ${testCase.label}` : ''}\n`);
        if (result.step) out.write(`     at: ${result.step.keyword} ${result.step.text} (${scenario.path}:${result.step.line})\n`);
        out.write(`     ${result.message}\n`);
      }
      if (verdict.outcome === 'failed') out.write(`=== FAILED: ${scenario.name} (${verdict.cause}) ===\n`);
      err.write(`=== DURATION: ${scenario.name} (${Math.floor(performance.now() - started)} ms) ===\n`);
      printed += 1;
    }
  };

  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const { at, scenario, testCase } = queue[next];
      next += 1;
      if (results[at].started === 0) results[at].started = performance.now();
      const result = await runCase(scenario, testCase, bindings, createWorld, timeoutMs);
      results[at].cases.push({ testCase, result });
      results[at].pending -= 1;
      report();
    }
  };
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new InstrumentError(`concurrency must be a positive integer, not ${concurrency}`);
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(queue.length, 1)) }, worker));
  report();
  out.write(`=== RESULTS: ${counts.passed} passed, ${counts.failed} failed, ${counts.errored} errored ===\n`);
  return counts;
}
