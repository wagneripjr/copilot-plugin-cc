//status: Approved
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { InstrumentError } from './feature-runner.mjs';
import {
  DRIVER_MODULES,
  ENGINE_ENVIRONMENT_KEPT,
  FUSION,
  PluginSourceDriver,
  ReviewDriver,
} from './fr001-driver-contract.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const FR001_FEATURES = Object.freeze([
  join(REPO_ROOT, 'ci', 'features', 'FR-001-copilot-review.feature'),
  join(REPO_ROOT, 'ci', 'features', 'FR-001-copilot-jobs.feature'),
  join(REPO_ROOT, 'ci', 'features', 'FR-001-copilot-plugin.feature'),
]);

export const SPAWN_FREE = '@spawn-free';

const NAMED_MODEL = 'gpt-6-luna';
const NAMED_EFFORT = 'high';
const CAP_BELOW_ENGINE_MINIMUM = 10;
const ROUTED_TIER = 'high';
const SETUP_TIER = 'standard';
const STATED_BOUND_SECONDS = 2;

function mint(prefix) {
  return `${prefix}-${randomBytes(4).toString('hex')}`;
}

function mintedUsage() {
  return {
    nanoAiu: randomInt(100_000_000, 900_000_000),
    tokens: {
      input: randomInt(10_000, 90_000),
      cacheRead: randomInt(1_000, 9_000),
      cacheWrite: randomInt(100, 900),
      output: randomInt(1_000, 9_000),
    },
  };
}

function mintedFinalAnswer(marker) {
  return [
    `## Findings ${marker}`,
    '',
    '1. **high** `lib/sum.mjs:2` returns `a - b` where the caller expects a sum.  ',
    '   Evidence: the test expects `sum(2, 3) === 5`; naïve “fix” attempts keep the sign ✓',
    '',
    '    const total = a - b;',
    '',
    '2. low: the README names no example.',
    '',
    '— end of review',
  ].join('\n');
}

async function loadDriver(module, contract) {
  const path = join(REPO_ROOT, module.path);
  if (!existsSync(path)) throw new InstrumentError(`the FR-001 protocol driver is not built yet: ${module.path}`);
  const exported = await import(pathToFileURL(path).href);
  if (typeof exported[module.factory] !== 'function') throw new InstrumentError(`${module.path} does not export ${module.factory}`);
  const driver = await exported[module.factory]({ repoRoot: REPO_ROOT });
  const missing = Object.keys(contract).filter((name) => typeof driver?.[name] !== 'function');
  if (missing.length > 0) throw new InstrumentError(`${module.path} leaves contract methods unimplemented: ${missing.join(', ')}`);
  return driver;
}

const ENGINE_WILL = Object.freeze({
  'answer in several messages before its final answer': { earlierMessages: 2 },
  'keep working until it is released': { hold: 'until-released' },
  'change a committed file during the review': { move: 'committed-file-changed' },
  'write a new untracked file during the review': { move: 'untracked-file-written' },
  'write a file git ignores during the review': { move: 'ignored-file-written' },
  'make a commit during the review': { move: 'commit-made' },
  'move the second branch during the review': { move: 'second-branch-moved' },
  'stage a change during the review': { move: 'change-staged' },
  'drop the stash entry during the review': { move: 'stash-dropped' },
  'write a new file in that directory during the review': { move: 'directory-file-written', inDirectory: true },
  "change a file's content in that directory during the review": { move: 'directory-file-changed', inDirectory: true },
  'report no session id': { omit: 'session-id' },
  'leave no session record': { omit: 'session-record' },
  'leave a session record that names another working directory': { omit: 'record-elsewhere' },
  'route without a routing event': { omit: 'routing-event' },
  'write no usage file': { omit: 'usage-file' },
  'refuse an effort on Fusion': { refuse: 'effort-on-fusion' },
  'refuse a cap below its minimum': { refuse: 'cap-below-minimum' },
  "report the session's running totals for the follow-up": {},
});

const REVIEW_ASKS = Object.freeze({
  'of the uncommitted changes': { target: 'uncommitted' },
  'of the changes since a base ref': { target: 'base-ref' },
  'of two named files': { target: 'named-files' },
  'naming no target': { target: 'none' },
  'naming no model': {},
  'naming a model': { model: NAMED_MODEL },
  'naming a model and an effort': { model: NAMED_MODEL, effort: NAMED_EFFORT },
  'naming an effort and no model': { effort: NAMED_EFFORT },
  "stating a cap below the engine's minimum": { cap: CAP_BELOW_ENGINE_MINIMUM },
  'stating no cap': {},
  'in the background': { background: true },
  'in the foreground': {},
});

const FOLLOW_UP_ASKS = Object.freeze({
  "on that review's Copilot session": {},
  'naming no directory': {},
  'stating no cap': {},
});

const STATED_CAP = /^stating a cap of (\d+)$/;

const TARGET_NAMED = Object.freeze({
  'the uncommitted changes': 'uncommitted',
  'the changes since a base ref': 'base-ref',
  'two named files': 'named-files',
});

const MOVE_NAMED = Object.freeze({
  'that file': ['committed-file-changed', 'untracked-file-written', 'ignored-file-written', 'directory-file-written', 'directory-file-changed'],
  'the moved branch': ['commit-made'],
  'that branch': ['second-branch-moved'],
  'the staged file': ['change-staged'],
  'the stash': ['stash-dropped'],
});

const VALUE_NAMED = Object.freeze({
  session: 'session',
  'the session id': 'session',
  record: 'record',
  'the record location': 'record',
  model: 'model',
  'the model': 'model',
  tier: 'tier',
  'the tier': 'tier',
  credits: 'credits',
  'the credits': 'credits',
  tokens: 'tokens',
  'the tokens': 'tokens',
});

const COUNT_NAMED = Object.freeze({ two: 2, three: 3, four: 4 });

const SIGN_IN_READ_CAPPED = /^with its sign-in read capped at (\d+) credits$/;

const SETUP_STARTED_ENGINE = Object.freeze({
  "with only operating-system variables on the runtime's list": 'on-list',
  'with no variable the calling session set': 'omits-session',
  "with the caller's home, search path and Copilot home": 'keeps-callers-own',
});

const CONFIG_NAMED = Object.freeze({
  'a signed-in user': 'names-user',
  'no user': 'names-none',
});

const LET_READ = Object.freeze({
  'a sibling repository': ['repository'],
  'a plain sibling directory': ['plain'],
  'a sibling repository and a plain sibling directory': ['repository', 'plain'],
  'a sibling repository, naming it twice, once through a link': ['repository', 'link'],
  'a path that does not exist': ['missing'],
  'a path that is a file': ['file'],
});

export const VOCABULARY = Object.freeze({
  engineWill: Object.keys(ENGINE_WILL),
  reviewAsks: [...Object.keys(REVIEW_ASKS), STATED_CAP.source],
  followUpAsks: [...Object.keys(FOLLOW_UP_ASKS), STATED_CAP.source],
  targets: Object.keys(TARGET_NAMED),
  moved: Object.keys(MOVE_NAMED),
  values: Object.keys(VALUE_NAMED),
  counts: Object.keys(COUNT_NAMED),
  letRead: Object.keys(LET_READ),
  configNames: Object.keys(CONFIG_NAMED),
  setupStartedEngine: [...Object.keys(SETUP_STARTED_ENGINE), SIGN_IN_READ_CAPPED.source],
});

function lookup(table, phrase, what) {
  if (!Object.hasOwn(table, phrase)) throw new InstrumentError(`the FR-001 vocabulary has no ${what} "${phrase}"`);
  return table[phrase];
}

export function valuesNamed(list) {
  return list.split(/, | and /).map((name) => lookup(VALUE_NAMED, name.trim(), 'reported value'));
}

export function countNamed(word) {
  return lookup(COUNT_NAMED, word, 'count');
}

export class ReviewDsl {
  #driver;
  #workspaces = [];
  #reviewsByWorkspace = new Map();
  #pending = {};
  #letRead = [];
  #letReadPhrase = null;
  #readByCurrent = { phrase: null, directories: [] };
  #plantedMove = null;
  #refusedPath = null;
  #current = null;
  #earlier = null;
  #reading = null;
  #installed = null;
  #setup = null;
  #version = null;

  constructor(driver) {
    this.#driver = driver;
  }

  static async create() {
    return new ReviewDsl(await loadDriver(DRIVER_MODULES.review, ReviewDriver));
  }

  async close() {
    await this.#driver.close();
  }

  get #workspace() {
    if (this.#workspaces.length === 0) throw new InstrumentError('the scenario reviews before it has a workspace');
    return this.#workspaces[0];
  }

  #review() {
    if (!this.#current) throw new InstrumentError('the scenario confirms a review before one was requested');
    return this.#current;
  }

  async workspace({ clean = false } = {}) {
    const workspace = await this.#driver.createWorkspace({ clean, baseRef: mint('base') });
    this.#workspaces.push(workspace);
    this.#reviewsByWorkspace.set(workspace, []);
    return workspace;
  }

  engineWill(phrase) {
    const effect = lookup(ENGINE_WILL, phrase, 'engine behaviour');
    if (effect.inDirectory && this.#letRead.length === 0) throw new InstrumentError(`"${phrase}" needs a directory the caller lets the review read`);
    const omit = effect.omit ? [...(this.#pending.omit ?? []), effect.omit] : this.#pending.omit;
    this.#pending = { ...this.#pending, ...effect, ...(omit ? { omit } : {}) };
  }

  async letRead(phrase) {
    const directories = [];
    for (const kind of lookup(LET_READ, phrase, 'directory to read')) {
      if (kind === 'link') directories.push(await this.#driver.createLinkTo(directories.at(-1)));
      else if (kind === 'missing' || kind === 'file') directories.push((this.#refusedPath = await this.#driver.createNonDirectory(kind)));
      else directories.push(await this.#driver.createSiblingDirectory(kind));
    }
    this.#letRead = directories;
    this.#letReadPhrase = phrase;
  }

  #takeLetRead() {
    const taken = { phrase: this.#letReadPhrase, directories: this.#letRead };
    this.#letRead = [];
    this.#letReadPhrase = null;
    this.#readByCurrent = taken;
    return taken.directories;
  }

  #script({ route }) {
    const marker = mint('review');
    const pending = this.#pending;
    this.#pending = {};
    this.#plantedMove = pending.move ?? null;
    return {
      route,
      finalAnswer: mintedFinalAnswer(marker),
      earlierMessages: Array.from({ length: pending.earlierMessages ?? 1 }, (_, i) => `Reading the change before answering (${i + 1}) ${mint('note')}`),
      routedModel: mint('router-pick'),
      routedTier: ROUTED_TIER,
      usage: mintedUsage(),
      omit: pending.omit ?? [],
      move: pending.move ?? null,
      moveIn: pending.inDirectory ? this.#letRead[0] : null,
      refuse: pending.refuse ?? null,
      hold: pending.hold ?? null,
    };
  }

  #target(kind) {
    const workspace = this.#workspace;
    if (kind === 'base-ref') return { kind, ref: workspace.baseRef };
    if (kind === 'named-files') return { kind, files: workspace.reviewableFiles.slice(0, 2) };
    return { kind };
  }

  #askedFor(phrase, table) {
    const stated = phrase.match(STATED_CAP);
    if (stated) return { cap: Number(stated[1]) };
    return lookup(table, phrase, 'request');
  }

  async requestReview(phrase = 'of the uncommitted changes', { workspace = this.#workspace } = {}) {
    const ask = this.#askedFor(phrase, REVIEW_ASKS);
    const script = this.#script({ route: ask.model ? 'pinned' : 'router' });
    await this.#driver.programEngine(script);
    const review = await this.#driver.requestReview({
      workspace,
      target: this.#target(ask.target ?? 'uncommitted'),
      model: ask.model ?? null,
      effort: ask.effort ?? null,
      cap: ask.cap ?? null,
      directories: this.#takeLetRead(),
      background: ask.background ?? false,
      session: null,
    });
    this.#current = review;
    this.#reviewsByWorkspace.get(workspace)?.push(review);
    return review;
  }

  async requestFollowUp(phrase) {
    if (!this.#earlier) throw new InstrumentError('the scenario asks for a follow-up before any review finished');
    const ask = this.#askedFor(phrase, FOLLOW_UP_ASKS);
    await this.#driver.programEngine(this.#script({ route: 'router' }));
    this.#current = await this.#driver.requestFollowUp({
      earlier: this.#earlier,
      cap: ask.cap ?? null,
      directories: this.#takeLetRead(),
      background: false,
    });
    return this.#current;
  }

  async finishedReview({ phrase, letRead, engineWill } = {}) {
    if (this.#workspaces.length === 0) await this.workspace();
    if (letRead) await this.letRead(letRead);
    if (engineWill) this.engineWill(engineWill);
    const review = await this.requestReview(phrase);
    await this.#driver.awaitReviewEnd(review);
    this.#earlier = review;
    return review;
  }

  async finishedReviews(count, { workspace } = {}) {
    for (let i = 0; i < count; i += 1) {
      const review = await this.requestReview('of the uncommitted changes', { workspace });
      await this.#driver.awaitReviewEnd(review);
    }
  }

  async workspaceWithFinishedReviews(count) {
    await this.workspace();
    await this.finishedReviews(count, { workspace: this.#workspace });
  }

  async anotherWorkspaceWithFinishedReview() {
    const other = await this.workspace();
    await this.finishedReviews(1, { workspace: other });
  }

  async backgroundReviewStillWorking() {
    await this.workspace();
    this.engineWill('keep working until it is released');
    const review = await this.requestReview('in the background');
    await this.#driver.awaitEngineWorking(review);
    return review;
  }

  async backgroundReviewFinished() {
    const review = await this.backgroundReviewStillWorking();
    await this.#driver.releaseEngine(review);
    await this.#driver.awaitReviewEnd(review);
  }

  async stateBound(seconds) {
    await this.#driver.stateBound(seconds * 1000);
  }

  async foregroundReviewHandedBack() {
    await this.workspace();
    this.engineWill('keep working until it is released');
    await this.stateBound(STATED_BOUND_SECONDS);
    return this.requestReview('in the foreground');
  }

  async foregroundReviewHandedBackFinished() {
    const review = await this.foregroundReviewHandedBack();
    await this.#driver.releaseEngine(review);
    await this.#driver.awaitReviewEnd(review);
  }

  async readStatus({ ofCurrent = true } = {}) {
    this.#reading = await this.#driver.readStatus(this.#workspace, ofCurrent ? this.#review() : null);
  }

  async readResult({ ofCurrent = true, laterSession = false } = {}) {
    const session = laterSession ? await this.#driver.newSession() : null;
    this.#reading = await this.#driver.readResult(this.#workspace, ofCurrent ? this.#review() : null, session);
  }

  async cancel() {
    await this.#driver.cancel(this.#review());
  }

  async makeSubagentRead(command) {
    this.#reading = await this.#driver.runSubagentCommand(this.#review(), command);
  }

  async installCopilot({ signedIn, tier = SETUP_TIER }) {
    this.#installed = { version: `1.0.${randomInt(128, 999)}`, signedIn, tier };
    await this.#driver.installEngine(this.#installed);
  }

  async copilotConfigNames(phrase) {
    await this.#driver.leaveEngineConfig(lookup(CONFIG_NAMED, phrase, 'config file'));
  }

  async uninstallCopilot() {
    this.#installed = null;
    await this.#driver.removeEngine();
  }

  async runSetup() {
    this.#setup = await this.#driver.runSetup();
    this.#reading = this.#setup;
  }

  async manifestStatesOwnVersion() {
    this.#version = `${randomInt(2, 90)}.${randomInt(0, 90)}.${randomInt(0, 90)}`;
    await this.#driver.assemblePluginWithVersion(this.#version);
  }

  async askVersion() {
    this.#reading = await this.#driver.askRuntimeVersion();
  }

  async askHelp() {
    this.#reading = await this.#driver.askRuntimeHelp();
  }

  #setupReading() {
    if (!this.#setup) throw new InstrumentError('the scenario confirms setup before running it');
    return this.#setup;
  }

  #lastReading() {
    if (!this.#reading) throw new InstrumentError('the scenario confirms a reading before it took one');
    return this.#reading;
  }

  confirmFindingsAreFinalAnswer() {
    return this.#driver.confirmFindingsAreFinalAnswer(this.#review());
  }

  confirmEngineHandedTarget(targetPhrase) {
    return this.#driver.confirmEngineHandedTarget(this.#review(), this.#target(lookup(TARGET_NAMED, targetPhrase, 'target')));
  }

  confirmRefusedNothingToReview() {
    return this.#driver.confirmRefusedNothingToReview(this.#review());
  }

  confirmRefusedNamingPath() {
    if (!this.#refusedPath) throw new InstrumentError('the scenario confirms a refused path it never named');
    return this.#driver.confirmRefusedNamingPath(this.#review(), this.#refusedPath);
  }

  confirmNoEngineStarted() {
    return this.#driver.confirmNoEngineStarted(this.#review());
  }

  confirmReadableUnchanged() {
    return this.#driver.confirmReadableUnchanged(this.#review());
  }

  confirmFailedNaming(phrase) {
    const accepted = lookup(MOVE_NAMED, phrase, 'thing moved');
    if (!accepted.includes(this.#plantedMove)) throw new InstrumentError(`"${phrase}" does not name what the engine was told to move (${this.#plantedMove})`);
    return this.#driver.confirmFailedNaming(this.#review(), this.#plantedMove);
  }

  confirmEngineMayReadNothingOutside() {
    if (this.#readByCurrent.directories.length > 0) throw new InstrumentError('the scenario let the review read a directory, yet confirms it may read none');
    return this.#driver.confirmEngineMayRead(this.#review(), []);
  }

  confirmEngineMayReadOnly(phrase) {
    if (this.#readByCurrent.phrase !== phrase) throw new InstrumentError(`the scenario let the review read ${this.#readByCurrent.phrase ?? 'nothing'}, not ${phrase}`);
    return this.#driver.confirmEngineMayRead(this.#review(), this.#readByCurrent.directories);
  }

  confirmEngineMayReadLinkedOnce() {
    if (this.#readByCurrent.directories.length !== 2) throw new InstrumentError('the scenario did not name one directory twice, once through a link');
    return this.#driver.confirmEngineMayRead(this.#review(), this.#readByCurrent.directories);
  }

  confirmEngineOnlyReads() {
    return this.#driver.confirmEngineOnlyReads(this.#review());
  }

  confirmReportsEngineValues(list) {
    return this.#driver.confirmReportsEngineValues(this.#review(), valuesNamed(list));
  }

  confirmReportsNoTier() {
    return this.#driver.confirmReportsNoTier(this.#review());
  }

  confirmReportsUnreported(phrase) {
    return this.#driver.confirmReportsUnreported(this.#review(), lookup(VALUE_NAMED, phrase, 'reported value'));
  }

  confirmAskedForFusionWithNoEffort() {
    return this.#driver.confirmEngineAskedFor(this.#review(), FUSION, null);
  }

  confirmAskedForNamedModelAndEffort() {
    return this.#driver.confirmEngineAskedFor(this.#review(), NAMED_MODEL, NAMED_EFFORT);
  }

  confirmFailedWithEngineRefusal() {
    return this.#driver.confirmFailedWithEngineRefusal(this.#review());
  }

  confirmReviewAskedNoSettingChange() {
    return this.#driver.confirmReviewAskedNoSettingChange(this.#review());
  }

  confirmSetupAskedNoSettingChange() {
    return this.#driver.confirmSetupAskedNoSettingChange(this.#setupReading());
  }

  confirmCapCarried(credits) {
    return this.#driver.confirmCapCarried(this.#review(), credits);
  }

  confirmEngineEnvironmentOnList() {
    return this.#driver.confirmEngineEnvironmentOnList(this.#review());
  }

  confirmEngineEnvironmentOmitsSession() {
    return this.#driver.confirmEngineEnvironmentOmitsSession(this.#review());
  }

  confirmEngineEnvironmentKeepsCallersOwn() {
    return this.#driver.confirmEngineEnvironmentKeeps(this.#review(), ENGINE_ENVIRONMENT_KEPT);
  }

  confirmHandedBackWhileWorking() {
    return this.#driver.confirmHandedBackWhileWorking(this.#review());
  }

  confirmStatusReads(state) {
    return this.#driver.confirmStatusReads(this.#lastReading(), this.#review(), state);
  }

  confirmResultReadsFindings(state) {
    return this.#driver.confirmResultReadsFindings(this.#lastReading(), this.#review(), state);
  }

  confirmEngineEnded() {
    return this.#driver.confirmEngineEnded(this.#review());
  }

  confirmReadsCancelledAfterEngineGone() {
    return this.#driver.confirmReadsCancelledAfterEngineGone(this.#review());
  }

  confirmListsNewestFirst(count) {
    const reviews = this.#reviewsByWorkspace.get(this.#workspace);
    if (reviews.length !== count) throw new InstrumentError(`the scenario made ${reviews.length} reviews in the workspace, not ${count}`);
    return this.#driver.confirmListsNewestFirst(this.#lastReading(), [...reviews].reverse());
  }

  confirmShowsNewestResult() {
    return this.#driver.confirmShowsResultOf(this.#lastReading(), this.#reviewsByWorkspace.get(this.#workspace).at(-1));
  }

  #followUpAndEarlier() {
    if (!this.#earlier || this.#current === this.#earlier) throw new InstrumentError('the scenario confirms a follow-up it never requested');
    return [this.#current, this.#earlier];
  }

  confirmEngineResumed() {
    return this.#driver.confirmEngineResumed(...this.#followUpAndEarlier());
  }

  confirmOwnJobBeside() {
    return this.#driver.confirmOwnJobBeside(...this.#followUpAndEarlier());
  }

  confirmOwnSpend() {
    return this.#driver.confirmOwnSpend(...this.#followUpAndEarlier());
  }

  confirmSpendUnreported() {
    return this.#driver.confirmSpendUnreported(this.#followUpAndEarlier()[0]);
  }

  confirmHandedBackAtBound() {
    return this.#driver.confirmHandedBackAtBound(this.#review());
  }

  confirmHandBackCarriesStillRunningLine() {
    return this.#driver.confirmHandBackCarriesStillRunningLine(this.#review());
  }

  confirmHelpStatesDefaultBound() {
    return this.#driver.confirmHelpStatesDefaultBound(this.#lastReading());
  }

  confirmSetupReports(signedIn) {
    if (!this.#installed) throw new InstrumentError('the scenario confirms setup before installing a stand-in engine');
    if (this.#installed.signedIn !== signedIn) throw new InstrumentError('the scenario confirms another sign-in state than the one it installed');
    return this.#driver.confirmSetupReports(this.#lastReading(), this.#installed);
  }

  confirmSetupReportsNoTier() {
    if (!this.#installed) throw new InstrumentError('the scenario confirms setup before installing a stand-in engine');
    if (this.#installed.tier !== null) throw new InstrumentError('the scenario confirms no tier on an engine it installed with one');
    return this.#driver.confirmSetupReportsNoTier(this.#setupReading());
  }

  confirmSetupReportsNotInstalled() {
    return this.#driver.confirmSetupReportsNotInstalled(this.#lastReading());
  }

  confirmSetupReportsSignIn(signedIn) {
    if (!this.#installed) throw new InstrumentError('the scenario confirms setup before installing a stand-in engine');
    if (this.#installed.signedIn !== signedIn) throw new InstrumentError('the scenario confirms another sign-in state than the one it installed');
    return this.#driver.confirmSetupReportsSignIn(this.#setupReading(), signedIn);
  }

  confirmSignInReadCalledNoModel() {
    return this.#driver.confirmSignInReadCalledNoModel(this.#setupReading());
  }

  confirmSetupStartedEngine(phrase) {
    const reading = this.#setupReading();
    const capped = phrase.match(SIGN_IN_READ_CAPPED);
    if (capped) return this.#driver.confirmSignInReadCapCarried(reading, Number(capped[1]));
    const way = lookup(SETUP_STARTED_ENGINE, phrase, 'way setup starts the engine');
    if (way === 'on-list') return this.#driver.confirmSetupEnvironmentOnList(reading);
    if (way === 'omits-session') return this.#driver.confirmSetupEnvironmentOmitsSession(reading);
    return this.#driver.confirmSetupEnvironmentKeeps(reading, ENGINE_ENVIRONMENT_KEPT);
  }

  confirmVersionPrinted() {
    if (!this.#version) throw new InstrumentError('the scenario confirms a version it never set');
    return this.#driver.confirmVersionPrinted(this.#lastReading(), this.#version);
  }

}

export class PluginSourceDsl {
  #driver;

  constructor(driver) {
    this.#driver = driver;
  }

  static async create() {
    return new PluginSourceDsl(await loadDriver(DRIVER_MODULES.pluginSource, PluginSourceDriver));
  }

  async close() {
    await this.#driver.close();
  }

  read() {}

  confirmSubagentNamesCopilotAndReviews() {
    return this.#driver.confirmSubagentNamesCopilotAndReviews();
  }

  confirmSubagentDiffersFromSiblings() {
    return this.#driver.confirmSubagentDiffersFromSiblings();
  }

  confirmSubagentToolsAreBashOnly() {
    return this.#driver.confirmSubagentToolsAreBashOnly();
  }

  confirmSubagentForwardsOnce() {
    return this.#driver.confirmSubagentForwardsOnce();
  }

  confirmSubagentWaitsThenRepliesWithResult() {
    return this.#driver.confirmSubagentWaitsThenRepliesWithResult();
  }

  confirmRuntimeIsZeroDependencyNode() {
    return this.#driver.confirmRuntimeIsZeroDependencyNode();
  }

  confirmNoShellOrCommandLine() {
    return this.#driver.confirmNoShellOrCommandLine();
  }

  confirmNoShellScript() {
    return this.#driver.confirmNoShellScript();
  }

  confirmNoAgenticSdlcReach() {
    return this.#driver.confirmNoAgenticSdlcReach();
  }
}

export function createWorld(scenario) {
  return scenario.tags.includes(SPAWN_FREE) ? PluginSourceDsl.create() : ReviewDsl.create();
}
