//status: Draft
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { InstrumentError } from './feature-runner.mjs';
import { PluginSourceDsl, REPO_ROOT, ReviewDsl, SPAWN_FREE } from './fr001-dsl.mjs';
import { COMMAND_OPTIONS, DRIVER_MODULES, JOB_FORMS, MOVES, PluginSourceDriver, ReviewDriver } from './fr002-driver-contract.mjs';

export { REPO_ROOT, SPAWN_FREE };

export const FR002_FEATURES = Object.freeze([
  join(REPO_ROOT, 'ci', 'features', 'FR-002-copilot-moved-tree.feature'),
  join(REPO_ROOT, 'ci', 'features', 'FR-002-copilot-instruction.feature'),
]);

function mint(prefix) {
  return `${prefix}-${randomBytes(4).toString('hex')}`;
}

function mintedInstruction() {
  const marker = mint('instruction');
  const text = [
    `  --verify every finding against the sibling's "docs/contract.md" and 'notes.md' (${marker})`,
    'List each one as: $SEVERITY at `path:line`, then ${PATH} and $(id) and `uname -a` unexpanded',
    '\tA tab leads this line; a backslash \\ stands alone, \\n is two characters, and C:\\Users\\example\\ ends in one \\',
    '',
    `naïve “curly” quotes, an em dash — and a check mark ✓ close it ${marker}  `,
  ].join('\n');
  return Object.freeze({ text, stdin: `${text}\n` });
}

const NO_TEXT = Object.freeze({
  'nothing at all': '',
  'a line break alone': '\n',
});

const FOLLOW_UP_MOVES = Object.freeze({
  'write a new untracked file during the follow-up': 'write a new untracked file during the review',
  'write two new untracked files during the follow-up': 'write two new untracked files during the review',
});

const FR002_MOVES = Object.freeze({
  'write two new untracked files during the review': 'untracked-files-written',
});

const WARNING_NAMES = Object.freeze({
  'that file': Object.freeze(['committed-file-changed', 'untracked-file-written', 'ignored-file-written']),
  'that file under that directory': Object.freeze(['directory-file-written', 'directory-file-changed']),
  'the moved branch': Object.freeze(['commit-made']),
  'that branch': Object.freeze(['second-branch-moved']),
  'the staged file and the index': Object.freeze(['change-staged']),
  'the stash': Object.freeze(['stash-dropped']),
  'both files': Object.freeze(['untracked-files-written']),
});

const FORMS = Object.freeze({
  'its own output': 'own-output',
  "the job's result in its text form": 'result-text',
  "the job's result in its machine-readable form": 'result-machine',
  "the job's status in its text form": 'status-text',
  "the job's status in its machine-readable form": 'status-machine',
});

export const VOCABULARY = Object.freeze({
  noText: Object.keys(NO_TEXT),
  followUpMoves: Object.keys(FOLLOW_UP_MOVES),
  fr002Moves: Object.keys(FR002_MOVES),
  warningNames: Object.keys(WARNING_NAMES),
  forms: Object.keys(FORMS),
  commands: Object.keys(COMMAND_OPTIONS),
});

function lookup(table, phrase, what) {
  if (!Object.hasOwn(table, phrase)) throw new InstrumentError(`the FR-002 vocabulary has no ${what} "${phrase}"`);
  return table[phrase];
}

function formNamed(phrase) {
  const form = lookup(FORMS, phrase, 'form the runtime prints a job in');
  if (!JOB_FORMS.includes(form)) throw new InstrumentError(`"${phrase}" names no form of the FR-002 contract`);
  return form;
}

async function loadDriver(module, contract) {
  const path = join(REPO_ROOT, module.path);
  if (!existsSync(path)) throw new InstrumentError(`the FR-002 protocol driver is not built yet: ${module.path}`);
  const exported = await import(pathToFileURL(path).href);
  if (typeof exported[module.factory] !== 'function') throw new InstrumentError(`${module.path} does not export ${module.factory}`);
  const driver = await exported[module.factory]({ repoRoot: REPO_ROOT });
  const missing = Object.keys(contract).filter((name) => typeof driver?.[name] !== 'function');
  if (missing.length > 0) throw new InstrumentError(`${module.path} leaves contract methods unimplemented: ${missing.join(', ')}`);
  return driver;
}

class Requests {
  #instruction = null;
  #planted = null;
  #script = null;
  #workspace = null;
  #help = null;
  #entries = [];

  give(instruction) {
    if (this.#instruction !== null) throw new InstrumentError('the scenario gives a second instruction before a request carried the first');
    this.#instruction = instruction;
  }

  requireNoInstruction(what) {
    if (this.#instruction !== null) throw new InstrumentError(`the scenario gives an instruction before ${what}, which carries none`);
  }

  take() {
    const instruction = this.#instruction;
    this.#instruction = null;
    return instruction;
  }

  plant(move) {
    if (!MOVES.includes(move)) throw new InstrumentError(`"${move}" is no move of the FR-002 contract`);
    if (this.#planted !== null) throw new InstrumentError('the scenario plants a second move before a request carried the first');
    this.#planted = move;
  }

  programmed(script) {
    const planted = this.#planted;
    this.#planted = null;
    if (planted !== null && script.move !== null) throw new InstrumentError(`the scenario plants ${planted} beside ${script.move}`);
    this.#script = planted === null ? script : { ...script, move: planted, moveIn: null };
    return this.#script;
  }

  madeWorkspace(workspace) {
    this.#workspace ??= workspace;
  }

  get workspace() {
    if (this.#workspace === null) throw new InstrumentError('the scenario runs a request before it has a workspace');
    return this.#workspace;
  }

  helped(reading) {
    this.#help = reading;
    return reading;
  }

  get help() {
    if (this.#help === null) throw new InstrumentError('the scenario confirms the help before asking for it');
    return this.#help;
  }

  record(kind, instruction, review, earlier = null) {
    this.#entries.push({ kind, instruction, review, earlier, move: this.#script?.move ?? null, refuse: this.#script?.refuse ?? null });
    this.#script = null;
    return review;
  }

  latest(kind = null) {
    const entry = this.#entries.at(-1);
    if (!entry) throw new InstrumentError('the scenario confirms a request before it made one');
    if (kind !== null && entry.kind !== kind) throw new InstrumentError(`the scenario confirms a ${kind}, but its latest request was a ${entry.kind}`);
    return entry;
  }

  latestInstructed(kind = null) {
    const entry = this.latest(kind);
    if (entry.instruction === null || entry.instruction.text === '') throw new InstrumentError('the scenario confirms the caller\'s instruction on a request that carried none');
    return entry;
  }

  latestWithoutText(kind) {
    const entry = this.latest(kind);
    if (entry.instruction === null || entry.instruction.text !== '') throw new InstrumentError('the scenario confirms an instruction with no text on a request that carried another or none');
    return entry;
  }

  uninstructedBefore(entry, kind) {
    const earlier = this.#entries.slice(0, this.#entries.indexOf(entry)).filter((candidate) => candidate.kind === kind && candidate.instruction === null);
    if (earlier.length === 0) throw new InstrumentError(`the scenario made no ${kind} without an instruction before the one it compares`);
    return earlier.at(-1);
  }
}

function observed(driver, requests) {
  const intercepted = {
    createWorkspace: async (shape) => {
      const workspace = await driver.createWorkspace(shape);
      requests.madeWorkspace(workspace);
      return workspace;
    },
    programEngine: async (script) => {
      await driver.programEngine(requests.programmed(script));
    },
    requestReview: async (request) => {
      const instruction = requests.take();
      return requests.record('review', instruction, await driver.requestReview({ ...request, instruction }));
    },
    requestFollowUp: async (request) => {
      const instruction = requests.take();
      return requests.record('follow-up', instruction, await driver.requestFollowUp({ ...request, instruction }), request.earlier);
    },
    askRuntimeHelp: async () => requests.helped(await driver.askRuntimeHelp()),
  };
  return new Proxy(driver, {
    get(target, name) {
      if (Object.hasOwn(intercepted, name)) return intercepted[name];
      const value = target[name];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export class Fr002ReviewDsl extends ReviewDsl {
  #driver;
  #requests;

  constructor(driver, requests) {
    super(driver);
    this.#driver = driver;
    this.#requests = requests;
  }

  static async create() {
    const requests = new Requests();
    return new Fr002ReviewDsl(observed(await loadDriver(DRIVER_MODULES.review, ReviewDriver), requests), requests);
  }

  engineWill(phrase) {
    const asked = Object.hasOwn(FOLLOW_UP_MOVES, phrase) ? FOLLOW_UP_MOVES[phrase] : phrase;
    if (Object.hasOwn(FR002_MOVES, asked)) return this.#requests.plant(FR002_MOVES[asked]);
    return super.engineWill(asked);
  }

  giveInstruction() {
    this.#requests.give(mintedInstruction());
  }

  giveNoText(form) {
    this.#requests.give(Object.freeze({ text: '', stdin: lookup(NO_TEXT, form, 'way to hand an instruction with no text') }));
  }

  async finishedReviewWithoutInstruction(phrase) {
    this.#requests.requireNoInstruction('a finished review');
    const review = await this.foregroundReviewFinished(phrase);
    await this.#driver.awaitRunEndIfHandedBack(review);
    return review;
  }

  async finishedFollowUpWithoutInstruction(phrase) {
    this.#requests.requireNoInstruction('a finished follow-up');
    const followUp = await this.requestFollowUp(phrase);
    await this.#driver.awaitReviewEnd(followUp);
    return followUp;
  }

  async runSubagentInstructionCommand() {
    const instruction = this.#requests.take();
    if (instruction === null) throw new InstrumentError('the scenario runs the subagent\'s command for a request with an instruction before the caller gave one');
    this.#requests.record('subagent', instruction, await this.#driver.runSubagentInstructionCommand(this.#requests.workspace, instruction));
  }

  #moveNamed(entry, phrase) {
    const accepted = lookup(WARNING_NAMES, phrase, 'thing a warning names');
    if (!accepted.includes(entry.move)) throw new InstrumentError(`"${phrase}" does not name what the engine was told to move (${entry.move})`);
    return entry.move;
  }

  confirmSucceededWithWarning(subject, phrase) {
    const entry = this.#requests.latest(subject);
    return this.#driver.confirmSucceededWithWarning(entry.review, this.#moveNamed(entry, phrase));
  }

  confirmFormsCarrySameWarning(phrase) {
    const entry = this.#requests.latest();
    return this.#driver.confirmFormsCarrySameWarning(entry.review, this.#moveNamed(entry, phrase));
  }

  confirmSucceededWithoutWarning(formPhrase, subject) {
    const entry = this.#requests.latest(subject);
    if (entry.move !== null) throw new InstrumentError('the scenario told the engine to move the tree, yet confirms no warning');
    return this.#driver.confirmFormCarriesNoWarning(entry.review, formNamed(formPhrase));
  }

  confirmFailedWithRefusalThoughMoved() {
    const entry = this.#requests.latest('review');
    if (entry.refuse === null || entry.move === null) throw new InstrumentError('the scenario confirms a refusal beside a move, but did not tell the engine to make both');
    return this.#driver.confirmFailedWithEngineRefusalThoughMoved(entry.review, entry.move);
  }

  confirmEngineHandedInstruction() {
    const entry = this.#requests.latestInstructed();
    return this.#driver.confirmEngineHandedInstruction(entry.review, entry.instruction);
  }

  confirmInstructionIsOnlyAddition(subject) {
    const instructed = this.#requests.latestInstructed(subject);
    const without = this.#requests.uninstructedBefore(instructed, subject);
    return this.#driver.confirmInstructionIsOnlyAddition(without.review, instructed.review, instructed.instruction);
  }

  confirmEngineResumedThatSessionAlone() {
    const followUp = this.#requests.latestInstructed('follow-up');
    return this.#driver.confirmEngineResumedThatSessionAlone(followUp.review, followUp.earlier);
  }

  confirmRefusedEmptyInstruction(subject) {
    return this.#driver.confirmRefusedEmptyInstruction(this.#requests.latestWithoutText(subject).review);
  }

  confirmNoEngineStartedThoughArmed() {
    const entry = this.#requests.latest();
    return this.#driver.confirmNoEngineStartedThoughArmed(entry.review, this.#requests.uninstructedBefore(entry, 'review').review);
  }

  confirmHelpNamesCommand(command) {
    return this.#driver.confirmHelpNamesCommand(this.#requests.help, command, lookup(COMMAND_OPTIONS, command, 'runtime command'));
  }
}

export class Fr002PluginSourceDsl extends PluginSourceDsl {
  #driver;

  constructor(driver) {
    super(driver);
    this.#driver = driver;
  }

  static async create() {
    return new Fr002PluginSourceDsl(await loadDriver(DRIVER_MODULES.pluginSource, PluginSourceDriver));
  }

  confirmSubagentInstructionCommandCarriesInstructionAlone() {
    return this.#driver.confirmSubagentInstructionCommandCarriesInstructionAlone();
  }

  confirmSubagentToldToPickDelimiter() {
    return this.#driver.confirmSubagentToldToPickDelimiter();
  }
}

export function createWorld(scenario) {
  return scenario.tags.includes(SPAWN_FREE) ? Fr002PluginSourceDsl.create() : Fr002ReviewDsl.create();
}
