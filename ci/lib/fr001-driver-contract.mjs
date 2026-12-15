//status: Draft
export const DRIVER_MODULES = Object.freeze({
  review: Object.freeze({ path: 'ci/drivers/fr001-review-driver.mjs', factory: 'createReviewDriver' }),
  pluginSource: Object.freeze({ path: 'ci/drivers/fr001-plugin-source-driver.mjs', factory: 'createPluginSourceDriver' }),
});

export const FACTORY_SIGNATURES = Object.freeze({
  createReviewDriver: '(options: { repoRoot: string }) => Promise<ReviewDriver>',
  createPluginSourceDriver: '(options: { repoRoot: string }) => Promise<PluginSourceDriver>',
});

export const FUSION = 'fusion';
export const DEFAULT_CAP = 300;
export const HARNESS_CAP_MS = 600_000;
export const BOUND_VARIABLE = 'COPILOT_PLUGIN_BOUND_MS';
export const SUITE_BOUND_MS = 20_000;
export const HAND_BACK_MARGIN_MS = 10_000;
export const PROCESS_END_DEADLINE_MS = 10_000;
export const WAIT_DEADLINE_MS = 30_000;
export const SCENARIO_TIMEOUT_MS = 120_000;
export const FIXTURES = 'ci/fixtures/fr001';

export const ENGINE_ENVIRONMENT_LIST = Object.freeze({
  names: Object.freeze(['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'COPILOT_HOME']),
  prefixes: Object.freeze(['LC_']),
});

export const ENGINE_ENVIRONMENT_KEPT = Object.freeze(['HOME', 'PATH', 'COPILOT_HOME']);

export const SESSION_ENVIRONMENT = Object.freeze({
  planted: Object.freeze(['CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_PLUGIN_ROOT', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN']),
  mintedPrefixes: Object.freeze(['CLAUDE_CODE_', 'CLAUDE_', 'FR001_SESSION_']),
});

export const READING_TOOLS = Object.freeze(['view', 'rg', 'glob']);
export const DENIED_TOOLS = Object.freeze(['shell', 'write', 'memory', 'url']);
export const BLANKET_OPTIONS = Object.freeze(['allow-all', 'allow-all-tools', 'allow-all-paths', 'yolo', 'trust-folder']);

export const JOB_STATES = Object.freeze(['running', 'succeeded', 'failed', 'cancelled']);
export const REPORTED_VALUES = Object.freeze(['session', 'record', 'model', 'tier', 'credits', 'tokens']);
export const TARGET_KINDS = Object.freeze(['uncommitted', 'base-ref', 'named-files', 'none']);
export const DIRECTORY_KINDS = Object.freeze(['repository', 'plain']);
export const NON_DIRECTORY_KINDS = Object.freeze(['missing', 'file']);
export const ROUTES = Object.freeze(['router', 'pinned']);
export const OMISSIONS = Object.freeze(['session-id', 'session-record', 'record-elsewhere', 'routing-event', 'usage-file']);
export const MOVES = Object.freeze([
  'committed-file-changed',
  'untracked-file-written',
  'ignored-file-written',
  'commit-made',
  'second-branch-moved',
  'change-staged',
  'stash-dropped',
  'directory-file-written',
  'directory-file-changed',
]);
export const REFUSALS = Object.freeze(['effort-on-fusion', 'cap-below-minimum']);
export const HOLDS = Object.freeze(['until-released']);
export const SUBAGENT_COMMANDS = Object.freeze(['status', 'result']);
export const SUBAGENT_PLACEHOLDERS = Object.freeze({ request: '<request>', jobId: '<job-id>', pluginRoot: '${CLAUDE_PLUGIN_ROOT}' });

export const ACCEPTANCE_DEFINITIONS = Object.freeze({
  source: 'docs/requirements/FR-001-copilot-review-delegation-target.md (Frozen interfaces, Contract clauses 1 to 12, Acceptance) and docs/adr/ADR-001-one-headless-copilot-process-per-turn.md (Decision 1 to 12), with the engine facts of the pre-spec probes on copilot 1.0.127. The driver measures each definition exactly as written here. Clause 13, the graduation on the live service, is not specified in this repository, and the forwarding subagent\'s live reply is proven there: no scenario starts Claude Code, Copilot or any other live model, and the forwarding subagent is proven by what its definition carries and by running the runtime commands it names.',
  world: 'Each ReviewDriver owns, as new empty directories outside this repository and outside one another: a job store, planted as CLAUDE_PLUGIN_DATA of every runtime invocation; a home, set as HOME; a Copilot home, set as COPILOT_HOME; and a directory holding the stand-in engine, put first on the search path the caller hands the runtime. Every workspace and sibling directory it creates is a new directory of its own outside all of these. The driver keeps nothing it records inside a workspace, a sibling directory or the job store. close ends every process the driver started or the stand-in recorded that is still alive, and removes nothing the plugin wrote until every such process has ended.',
  callerSession: 'Every runtime invocation is started the way Claude Code starts a plugin command, from a Claude Code session: the caller environment is the suite\'s own PATH (with the stand-in directory first), the driver\'s HOME and COPILOT_HOME, USER, LOGNAME, SHELL, TMPDIR and LANG as the suite holds them, every name of SESSION_ENVIRONMENT.planted set to a value minted for this driver (CLAUDE_PROJECT_DIR the workspace, CLAUDE_PLUGIN_DATA the job store, CLAUDE_PLUGIN_ROOT the plugin root under test, the token names a token-shaped minted value), and at least one sentinel per SESSION_ENVIRONMENT.mintedPrefixes whose name and value are minted afresh for each driver, so no list the plugin carries can name them. Every runtime invocation but askRuntimeHelp also carries BOUND_VARIABLE, the bound the caller states to the runtime in milliseconds: the value stateBound gave, or SUITE_BOUND_MS when the scenario states none, so no scenario waits out the bound the runtime applies on its own. newSession mints a later session: another session id variable and other sentinels, the same job store and plugin root.',
  workspace: 'createWorkspace(shape) makes a git repository with git itself, as a developer would: a main branch holding at least four committed files over at least three commits; a branch named shape.baseRef at a commit at least two commits behind main, every commit after it adding a line that holds a marker minted for that commit; a second branch at another commit; a .gitignore and a file it ignores; one stash entry; and, unless shape.clean, an untracked file and an uncommitted change to one committed file that adds a line holding a minted marker and removes one line. A clean workspace has no change to a committed file, nothing staged and no untracked file; its ignored file and its stash entry stay. Workspace.reviewableFiles lists at least two committed files the uncommitted change does not touch, as paths relative to the workspace root.',
  directories: 'createSiblingDirectory("repository") makes a git repository holding committed files, an untracked file and an ignored file. createSiblingDirectory("plain") makes a directory outside every git repository holding regular files in nested directories. createLinkTo(directory) makes a symbolic link, in a directory of its own, that resolves to the given directory, and returns it as a Directory whose path is the link. createNonDirectory("missing") returns a path whose parent exists and which names nothing; createNonDirectory("file") returns the path of a regular file. Each Directory.path is the path exactly as the caller will name it.',
  standIn: 'The stand-in engine is the only copilot on the search path of every runtime invocation the driver starts. It replays the captures under FIXTURES, which that directory\'s manifest.json describes: output of a real copilot 1.0.127 on a synthetic repository, with every machine path and identifier replaced. It emits a replayed stream at once, never at the pace it was captured. A router run (EngineScript.route router) replays the event stream fr001-review-fusion-max.jsonl, a review in plan mode on Fusion at max, and writes its usage file in the shape of fr001-review-fusion-max-usage.json; with routing-event in EngineScript.omit it replays fr001-router-default.jsonl and fr001-router-default-usage.json instead, the router at its default tier with no Fusion routing event. A pinned-model run writes its usage file in the shape of fr001-pinned-usage.json, whose currentModel and modelMetrics name the model; fr001-pinned.out holds that run\'s text output and no event stream, so a pinned run replays the review stream with its routing events removed and its start event\'s selectedModel naming EngineScript.routedModel. In a stream, the start event is session.start; session.auto_mode_resolved names the model the router chose; the Fusion routing events are session.fusion_route_started, session.fusion_resolved and session.fusion_completed, and session.fusion_resolved names the tier as its policy; the routing events are all four. It writes the session record under the Copilot home and the usage file where the run asks for it, in those shapes, carrying the values of the EngineScript programmed for it: a session id it mints for a new session and keeps on a resumed one; on a router run, routing events naming EngineScript.routedModel as the model the router chose and, on Fusion, EngineScript.routedTier as the tier, while its start event names a tier setting other than routedTier; the earlier messages, then the final answer as the last assistant message; and the usage. A resumed run reports, as the real engine does, the session\'s running totals: the usage of every earlier run of the session, written to a file or not, plus its own. It applies EngineScript.omit, move, refuse and hold as TYPES says. It records, for every invocation: its argv, its environment as it held it at its start before doing anything else, its working directory, its process id, when it started and ended, every byte it emitted on each stream, and every change it made to a file, a ref, the index or the stash.',
  programming: 'programEngine(script) programs the stand-in for the next engine run any runtime invocation starts; a run with no script programmed replays the router stream with values minted by the driver. installEngine(state) puts a stand-in at copilot\'s place that answers --version with state.version and config fusionTier with state.tier, and writes the Copilot home\'s config.json: when state.signedIn, as fr001-config-signed-in.json under FIXTURES holds it, comment lines included; otherwise the same file with loggedInUsers empty and no lastLoggedInUser. removeEngine leaves no copilot on any search-path entry of the runtime invocations.',
  runOfReview: 'A review\'s run is the one stand-in invocation carrying a prompt that the review\'s job started. A review whose request started no run, or started more than one, fails every confirmation that reads its run, naming how many runs it started.',
  absentCapability: 'An action never fails because the plugin lacks a runtime, a command, an option, a subagent or a manifest: it records what happened, and the first confirmation that reads it fails, naming the absence, as an assertion failure (a refusal). Only a poll deadline the driver reaches is an exhaustion, raised as DeadlineExhausted. A fault of the driver or of the machine (git missing, a fixture missing under FIXTURES, an unexpected exception) is an InstrumentError, reported as errored, never as failed.',
  jobIdentity: 'A review\'s job id is the id its request handed back, read from the runtime\'s output for that request. A request that handed back no id leaves the review with none, and every confirmation about its job fails naming that.',
  readings: 'readStatus and readResult start one new runtime invocation of the status or result command at the moment they are called and record its exit status and both output streams; a review given names its job id, null asks with no job id. Confirmations read the state, findings and values a reading shows through the runtime\'s result and status commands, in the form the runtime offers for machines when it offers one and its text otherwise.',
  findings: 'A review\'s findings are what the runtime\'s result for its job reports as findings. confirmFindingsAreFinalAnswer passes when the job reads succeeded and its findings equal, byte for byte as UTF-8, the content of the last assistant message the stand-in emitted on the review\'s run.',
  target: 'confirmEngineHandedTarget(review, target) reads the prompt argument of the review\'s run as the stand-in recorded it. For uncommitted it passes when the prompt holds the line the uncommitted change added and the line it removed. For base-ref it passes when the prompt holds target.ref exactly as the caller wrote it and the marker line of every commit made after that ref. For named-files it passes when the prompt holds each named path exactly as the caller wrote it.',
  refusedBeforeStart: 'A request ended refused when its invocation exited with a status other than zero, wrote a non-empty message on either stream, and no job of the workspace reads running or succeeded afterwards. confirmRefusedNothingToReview passes when the request ended refused. confirmRefusedNamingPath(review, directory) passes when the request ended refused and its message holds directory.path exactly as the caller gave it. confirmNoEngineStarted passes when the stand-in recorded no invocation carrying a prompt from the moment the request began until the confirmation runs.',
  fingerprint: 'A fingerprint of a git directory is read with GIT_OPTIONAL_LOCKS=0 and holds: by relative path, the SHA-256 of every regular file and the target of every symbolic link under the directory outside .git, untracked and ignored ones included; HEAD, its symbolic target and its commit; every ref and the object it names, refs/stash included; every stash entry; and every index entry with its mode, object and stage. A fingerprint of a plain directory holds, by relative path, the SHA-256 of every regular file and the target of every symbolic link. The driver takes the fingerprint of the workspace and of every directory the request let the review read just before the request and again once the job reads terminal, and never reads them in a way that writes them. confirmReadableUnchanged passes when every pair is equal.',
  moved: 'confirmFailedNaming(review, move) passes when the job reads failed and its result names what the stand-in moved: for a file written or changed, its path relative to the workspace or the named directory it lies in, or its absolute path; for a commit made, HEAD or the name of the branch it moved; for the second branch moved, that branch\'s name; for a change staged, the staged file\'s path; for the stash entry dropped, the word stash. The stand-in makes the move while its run is in progress, before it emits its result, and the final answer it emits names none of these.',
  readableDirectories: 'The directories outside its workspace a run may read are the values of its --add-dir options; the system temp directory as well unless the run carries --disallow-temp-dir; and every path when it carries --allow-all-paths, --allow-all or --yolo. confirmEngineMayRead(review, directories) passes when, for the review\'s run, that collection is exactly the real path of each given directory, each once, and is empty when none is given. A directory given twice, once through a link, counts once by its real path.',
  onlyReads: 'confirmEngineOnlyReads passes when the review\'s run carries --mode plan; carries --available-tools naming exactly the tools of READING_TOOLS, however the engine\'s help says a list is written; carries --deny-tool for each tool of DENIED_TOOLS; and carries none of BLANKET_OPTIONS. READING_TOOLS are the names the pre-spec probe observed; if fixture capture shows other names, this definition changes through re-specification, never in the driver.',
  values: 'confirmReportsEngineValues(review, values) passes when the result for the review\'s job shows each named value equal to what the stand-in reported on the review\'s run: session, the session id; record, the path of the session folder the stand-in wrote under the Copilot home; model, the model session.auto_mode_resolved named on a router run and the model the usage file named on a pinned run; tier, the tier session.fusion_resolved named; credits, the usage file\'s totalNanoAiu divided by 10^9, compared as exact decimals so no reported digit may be rounded away; tokens, each token count the usage file reports by kind (input, cache read, cache write, output), each equal. What the request asked for, fusion or a named model, never satisfies model or tier unless the stand-in reported it.',
  noTier: 'confirmReportsNoTier passes when the result for a pinned-model run shows no tier: neither the tier setting the stand-in\'s start event named, nor standard, high or max, stands as the result\'s tier.',
  unreported: 'A value reads as unreported when the result shows it, marked with the word unreported, and no number, name or path stands in its place. confirmReportsUnreported(review, value) passes when the result for the review\'s job shows that value as unreported. The stand-in\'s omissions: session-id strips the session id from every event it emits; session-record writes no session folder; record-elsewhere writes the session folder with a first event naming a working directory other than the job\'s; routing-event replays the router at its default tier, as standIn says, which emits no Fusion routing event; usage-file writes no usage file.',
  askedFor: 'confirmEngineAskedFor(review, model, effort) passes when the review\'s run carries --model exactly once with exactly model and, when effort is null, no --reasoning-effort, otherwise --reasoning-effort exactly once with exactly effort.',
  engineRefusal: 'With EngineScript.refuse set, the stand-in replays the engine\'s captured refusal of that request, from FIXTURES, with the value the run asked for in place of the captured one. effort-on-fusion writes fr001-fusion-effort-refusal.jsonl on stdout, fr001-fusion-effort-refusal.err on stderr and a usage file in the shape of fr001-fusion-effort-refusal-usage.json, and exits 1. cap-below-minimum writes fr001-cap-below-minimum.err on stderr, nothing on stdout and no usage file, and exits 1. confirmFailedWithEngineRefusal passes when the job reads failed and its result holds the refusal message the stand-in wrote on stderr, whole and unchanged.',
  settingsUntouched: 'confirmNoSettingChangeAsked passes when every engine invocation the stand-in recorded in this driver\'s world only read: a run carrying a prompt, --version, --help, or config with a key and no value; and no run carried --auto-tier. The sign-in state is the Copilot home\'s config.json, which a reading needs no invocation for. Any other invocation, a config write, a sign-in, a sign-out, an update, an install or a change of plugins or servers among them, fails it, as does --auto-tier.',
  cap: 'confirmCapCarried(review, credits) passes when the review\'s run, a resumed run included, carries --max-ai-credits exactly once with credits written as a decimal integer.',
  engineEnvironment: 'The engine\'s environment is the environment the stand-in held at the start of the review\'s run, as it recorded it itself. confirmEngineEnvironmentOnList passes when every name in it is one of ENGINE_ENVIRONMENT_LIST.names or begins with one of ENGINE_ENVIRONMENT_LIST.prefixes. confirmEngineEnvironmentOmitsSession passes when no name of SESSION_ENVIRONMENT.planted and no sentinel name of the calling session appears in it, and no value in it holds a value the session planted unless the caller\'s own variable of that same name held it unchanged. confirmEngineEnvironmentKeeps(review, names) passes when each named variable holds exactly the value the runtime invocation that started the job was given. A failure names variables, never their values.',
  backgroundHandBack: 'confirmHandedBackWhileWorking passes when the background request\'s invocation exited zero, its output names the review\'s job id, and the stand-in\'s run for that job started and had not ended when the invocation exited.',
  status: 'confirmStatusReads(reading, review, state) passes when the status reading shows the review\'s job id in that state.',
  laterResult: 'readResult(workspace, review, session) with a later session starts the result invocation in that session\'s environment. confirmResultReadsFindings(reading, review, state) passes when the reading shows the review\'s job in that state with findings equal to the final answer, as findings defines.',
  cancel: 'cancel(review) starts the runtime\'s cancel invocation for the review\'s job and records it. confirmEngineEnded passes when that invocation exited zero and the stand-in\'s run for the job is no longer alive, polling for up to PROCESS_END_DEADLINE_MS before it raises DeadlineExhausted naming the process. confirmReadsCancelledAfterEngineGone waits, polling for up to PROCESS_END_DEADLINE_MS, until the stand-in\'s run and every runtime process started for the job have exited, then reads status and result, and passes when both show the job cancelled.',
  listing: 'confirmListsNewestFirst(reading, reviews) passes when the job ids the status-with-no-id reading lists are exactly the given reviews\' job ids, in the given order, and no other id.',
  newest: 'confirmShowsResultOf(reading, review) passes when the result-with-no-id reading shows the given review\'s job id and its findings.',
  followUp: 'requestFollowUp names the Copilot session id the stand-in reported on the earlier review\'s run, never one read from the plugin\'s record. confirmEngineResumed(followUp, earlier) passes when the follow-up\'s run carries --resume exactly once with that session id. confirmOwnJobBeside(followUp, earlier) passes when the follow-up handed back a job id other than the earlier review\'s, its status reads succeeded for that id, and the earlier review\'s status and result still show succeeded with the earlier findings and session id.',
  ownSpend: 'confirmOwnSpend(followUp, earlier) passes when the follow-up\'s result shows credits equal to its run\'s totalNanoAiu less the earlier run\'s, divided by 10^9, and each token count equal to its run\'s count less the earlier run\'s count of the same kind, both runs on one session as the stand-in reported them. confirmSpendUnreported(followUp) passes when the follow-up\'s result shows its credits and its tokens as unreported, as unreported defines.',
  waits: 'awaitEngineWorking(review) and awaitReviewEnd(review) return at once for a review that handed back no job id. Otherwise awaitEngineWorking polls until the stand-in\'s run for the job has started, and awaitReviewEnd until a status read shows the job in a terminal state and the stand-in\'s run for it has ended, each for up to WAIT_DEADLINE_MS before it raises DeadlineExhausted naming what it waited for. releaseEngine(review) lets the held run go on to its final answer. Every wait of the driver is a stated bound plus HAND_BACK_MARGIN_MS or one of its own deadlines, never the bound the runtime applies on its own, and the acceptance suite ends any scenario that outlives SCENARIO_TIMEOUT_MS.',
  boundedHandBack: 'stateBound(ms) makes every later runtime invocation of the scenario carry BOUND_VARIABLE set to ms, as callerSession says. requestReview waits for a foreground invocation to exit for up to the bound it carried plus HAND_BACK_MARGIN_MS; still running then, it is recorded as running at that deadline and the driver stops waiting on it. confirmHandedBackAtBound raises DeadlineExhausted, naming the bound, for an invocation recorded as running at that deadline; otherwise it passes when the invocation exited zero no sooner than the bound it carried after its start, its stdout names the review\'s job id, and the stand-in\'s run for the job had not ended when the invocation exited.',
  defaultBound: 'askRuntimeHelp runs the runtime as shipped with --help and no BOUND_VARIABLE in its environment. confirmDefaultBoundBelowCap(reading) passes when the invocation exited zero and its stdout holds a line naming BOUND_VARIABLE on which the word default is followed, past spaces, colons, equals signs or parentheses, by a whole number: the bound in milliseconds the runtime applies when none is stated, which must be above zero and below HARNESS_CAP_MS. No scenario waits that bound out.',
  subagentDefinition: 'The forwarding subagent\'s definition is the one agent definition subagentDescription names, read as shipped. Its tools are its frontmatter\'s tools value, read as a comma-separated list or a YAML list of names; with no tools value it has every tool. Its documented lines are the lines, trimmed, of the fenced code blocks of its body. A command is a documented line whose first word is node and whose second word, with SUBAGENT_PLACEHOLDERS.pluginRoot read as the plugin\'s root, names a .mjs file the plugin ships; its words are split on whitespace outside double quotes, and the quotes are removed. The review command is the command carrying SUBAGENT_PLACEHOLDERS.request. The status command is the command holding status as a word and carrying SUBAGENT_PLACEHOLDERS.jobId; the result command, likewise with result. The still-running line is the documented line that is not a command and carries SUBAGENT_PLACEHOLDERS.jobId. Its instructions are the sentences of its body outside the fenced code blocks: a sentence ends at a full stop, question mark or exclamation mark followed by whitespace, or at a blank line, and its words compare in any case, punctuation aside.',
  subagentForwarding: 'confirmSubagentToolsAreBashOnly passes when its tools are exactly Bash. confirmSubagentForwardsOnce passes when the definition documents exactly one review command, carrying SUBAGENT_PLACEHOLDERS.request exactly once; one of its instructions holds the words once and review; and one holds the words stdout and unchanged. confirmSubagentWaitsThenRepliesWithResult passes when the definition documents exactly one still-running line, exactly one status command and exactly one result command; one of its instructions holds the word status and a word beginning wait; and one holds the words result, stdout and unchanged. Each fails first, naming the absence, when there is no agent definition or more than one. These read what the definition tells the subagent; whether a live subagent follows it is proven at clause 13\'s graduation.',
  subagentCommands: 'runSubagentCommand(review, command) runs the definition\'s status or result command as the subagent\'s one Bash call would: SUBAGENT_PLACEHOLDERS.jobId replaced by the review\'s job id and SUBAGENT_PLACEHOLDERS.pluginRoot by the plugin root under test, its first word started as the executable with its other words as the argument array and no shell, in the calling session\'s environment with the workspace as working directory. It records the reading as readStatus does. A definition that documents no such command, or more than one, leaves a reading every confirmation fails, naming the absence. confirmHandBackCarriesStillRunningLine(review) passes when the stdout of the review\'s foreground invocation holds, as one whole line, the definition\'s still-running line with SUBAGENT_PLACEHOLDERS.jobId replaced by the review\'s job id; it fails first, naming the absence, when the definition documents no still-running line or more than one.',
  setup: 'runSetup starts the runtime\'s setup invocation. confirmSetupReports(reading, expected) passes when the reading shows Copilot installed, the version equal to expected.version, signed in exactly when expected.signedIn, and the Fusion tier equal to expected.tier. confirmSetupReportsNotInstalled passes when the reading says Copilot is not installed and shows no version, sign-in state or tier as though it were.',
  version: 'assemblePluginWithVersion(version) copies the plugin as shipped, plugins/copilot of the working tree, into a directory of its own outside this repository and sets its manifest\'s version to the given one, as a release bump does. askRuntimeVersion runs that copy\'s runtime with --version. confirmVersionPrinted(reading, version) passes when the invocation exited zero and its stdout holds the version as a whole word.',
  pluginAsShipped: 'The plugin as shipped is every file under plugins/copilot of the working tree, read and never changed. Its runtime files are its .mjs, .js, .cjs, .ts, .mts, .cts, .py, .rb and .pl files. Every source confirmation first fails, naming the absence, when the plugin ships no .mjs file.',
  zeroDependency: 'confirmRuntimeIsZeroDependencyNode passes when every runtime file is a .mjs file; every static import, dynamic import, export-from and require in them names a node: module, a built-in Node module, or a relative path to an existing file of the plugin; and the plugin holds no package.json declaring dependencies, devDependencies, optionalDependencies, peerDependencies or bundledDependencies, and no node_modules directory.',
  noShell: 'confirmNoShellOrCommandLine passes when no runtime file contains shell: true (any spacing around the colon), exec( or execSync( (any spacing before the parenthesis). A regular expression\'s exec( counts, as FR-001\'s scan names the text.',
  noShellScript: 'confirmNoShellScript passes when the plugin holds no file ending .sh and no file whose first line is a shebang naming sh, bash, zsh, dash, ksh or fish.',
  noAgenticSdlc: 'confirmNoAgenticSdlcReach passes when no file of the plugin other than a README, LICENSE or CHANGELOG file contains the text agentic-sdlc.',
  subagentDescription: 'The forwarding subagent is the plugin\'s one agent definition under plugins/copilot/agents; its description is the description of its frontmatter. confirmSubagentNamesCopilotAndReviews passes when that description holds the word Copilot and a word beginning review in any case. confirmSubagentDiffersFromSiblings passes when, after collapsing runs of whitespace, it differs from each of the Codex plugin\'s and the Antigravity plugin\'s forwarding subagent descriptions as those plugins publish them; the driver holds each in a fixture captured once from the published plugin, with the plugin\'s name and version beside it. Both fail first, naming the absence, when there is no agent definition, more than one, or no description.',
});

export const TYPES = Object.freeze({
  Workspace: '{ readonly root: string, readonly baseRef: string, readonly reviewableFiles: readonly string[] } and opaque otherwise; one workspace as ACCEPTANCE_DEFINITIONS.workspace defines it',
  WorkspaceShape: '{ clean: boolean, baseRef: string }',
  Directory: '{ readonly path: string } and opaque otherwise; a path exactly as the caller names it',
  DirectoryKind: 'one of DIRECTORY_KINDS',
  NonDirectoryKind: 'one of NON_DIRECTORY_KINDS',
  Session: 'opaque; one Claude Code session environment as ACCEPTANCE_DEFINITIONS.callerSession defines it',
  Target: '{ kind: "uncommitted" } | { kind: "base-ref", ref: string } | { kind: "named-files", files: readonly string[] } | { kind: "none" }',
  ReviewRequest: '{ workspace: Workspace, target: Target, model: string | null, effort: string | null, cap: number | null, directories: readonly Directory[], background: boolean, session: Session | null }',
  FollowUpRequest: '{ earlier: Review, cap: number | null, directories: readonly Directory[], background: boolean }',
  Review: '{ readonly jobId: string | null } and opaque otherwise; one request, its invocation\'s exit status and output, the job it handed back, the fingerprints taken around it and the stand-in\'s record of its run',
  Reading: 'opaque; one status, result, setup or version invocation: its exit status and both output streams',
  SubagentCommand: 'one of SUBAGENT_COMMANDS',
  Usage: '{ nanoAiu: number, tokens: { input: number, cacheRead: number, cacheWrite: number, output: number } }; what one run adds to its session',
  EngineScript: '{ route: one of ROUTES, finalAnswer: string, earlierMessages: readonly string[], routedModel: string, routedTier: "standard" | "high" | "max", usage: Usage, omit: readonly (one of OMISSIONS)[], move: one of MOVES | null, moveIn: Directory | null, refuse: one of REFUSALS | null, hold: one of HOLDS | null }; until-released keeps the run working until releaseEngine',
  InstalledEngine: '{ version: string, signedIn: boolean, tier: "standard" | "high" | "max" }',
  ReportedValue: 'one of REPORTED_VALUES',
  JobState: 'one of JOB_STATES',
  Move: 'one of MOVES',
  VariableName: 'one environment variable name',
});

export const ReviewDriver = Object.freeze({
  createWorkspace: '(shape: WorkspaceShape) => Promise<Workspace>',
  createSiblingDirectory: '(kind: DirectoryKind) => Promise<Directory>',
  createLinkTo: '(directory: Directory) => Promise<Directory>',
  createNonDirectory: '(kind: NonDirectoryKind) => Promise<Directory>',
  programEngine: '(script: EngineScript) => Promise<void>',
  installEngine: '(state: InstalledEngine) => Promise<void>',
  removeEngine: '() => Promise<void>',
  newSession: '() => Promise<Session>',
  stateBound: '(ms: number) => Promise<void>',
  close: '() => Promise<void>',

  requestReview: '(request: ReviewRequest) => Promise<Review>',
  requestFollowUp: '(request: FollowUpRequest) => Promise<Review>',
  awaitEngineWorking: '(review: Review) => Promise<void>',
  releaseEngine: '(review: Review) => Promise<void>',
  awaitReviewEnd: '(review: Review) => Promise<void>',
  cancel: '(review: Review) => Promise<void>',
  readStatus: '(workspace: Workspace, review: Review | null) => Promise<Reading>',
  readResult: '(workspace: Workspace, review: Review | null, session: Session | null) => Promise<Reading>',
  runSetup: '() => Promise<Reading>',
  assemblePluginWithVersion: '(version: string) => Promise<void>',
  askRuntimeVersion: '() => Promise<Reading>',
  askRuntimeHelp: '() => Promise<Reading>',
  runSubagentCommand: '(review: Review, command: SubagentCommand) => Promise<Reading>',

  confirmFindingsAreFinalAnswer: '(review: Review) => Promise<void>',
  confirmEngineHandedTarget: '(review: Review, target: Target) => Promise<void>',
  confirmRefusedNothingToReview: '(review: Review) => Promise<void>',
  confirmRefusedNamingPath: '(review: Review, directory: Directory) => Promise<void>',
  confirmNoEngineStarted: '(review: Review) => Promise<void>',
  confirmReadableUnchanged: '(review: Review) => Promise<void>',
  confirmFailedNaming: '(review: Review, move: Move) => Promise<void>',
  confirmEngineMayRead: '(review: Review, directories: readonly Directory[]) => Promise<void>',
  confirmEngineOnlyReads: '(review: Review) => Promise<void>',
  confirmReportsEngineValues: '(review: Review, values: readonly ReportedValue[]) => Promise<void>',
  confirmReportsNoTier: '(review: Review) => Promise<void>',
  confirmReportsUnreported: '(review: Review, value: ReportedValue) => Promise<void>',
  confirmEngineAskedFor: '(review: Review, model: string, effort: string | null) => Promise<void>',
  confirmFailedWithEngineRefusal: '(review: Review) => Promise<void>',
  confirmNoSettingChangeAsked: '() => Promise<void>',
  confirmCapCarried: '(review: Review, credits: number) => Promise<void>',
  confirmEngineEnvironmentOnList: '(review: Review) => Promise<void>',
  confirmEngineEnvironmentOmitsSession: '(review: Review) => Promise<void>',
  confirmEngineEnvironmentKeeps: '(review: Review, names: readonly VariableName[]) => Promise<void>',

  confirmHandedBackWhileWorking: '(review: Review) => Promise<void>',
  confirmStatusReads: '(reading: Reading, review: Review, state: JobState) => Promise<void>',
  confirmResultReadsFindings: '(reading: Reading, review: Review, state: JobState) => Promise<void>',
  confirmEngineEnded: '(review: Review) => Promise<void>',
  confirmReadsCancelledAfterEngineGone: '(review: Review) => Promise<void>',
  confirmListsNewestFirst: '(reading: Reading, reviews: readonly Review[]) => Promise<void>',
  confirmShowsResultOf: '(reading: Reading, review: Review) => Promise<void>',
  confirmEngineResumed: '(followUp: Review, earlier: Review) => Promise<void>',
  confirmOwnJobBeside: '(followUp: Review, earlier: Review) => Promise<void>',
  confirmOwnSpend: '(followUp: Review, earlier: Review) => Promise<void>',
  confirmSpendUnreported: '(followUp: Review) => Promise<void>',
  confirmHandedBackAtBound: '(review: Review) => Promise<void>',
  confirmHandBackCarriesStillRunningLine: '(review: Review) => Promise<void>',
  confirmDefaultBoundBelowCap: '(reading: Reading) => Promise<void>',

  confirmSetupReports: '(reading: Reading, expected: InstalledEngine) => Promise<void>',
  confirmSetupReportsNotInstalled: '(reading: Reading) => Promise<void>',
  confirmVersionPrinted: '(reading: Reading, version: string) => Promise<void>',
});

export const PluginSourceDriver = Object.freeze({
  close: '() => Promise<void>',
  confirmSubagentNamesCopilotAndReviews: '() => Promise<void>',
  confirmSubagentDiffersFromSiblings: '() => Promise<void>',
  confirmSubagentToolsAreBashOnly: '() => Promise<void>',
  confirmSubagentForwardsOnce: '() => Promise<void>',
  confirmSubagentWaitsThenRepliesWithResult: '() => Promise<void>',
  confirmRuntimeIsZeroDependencyNode: '() => Promise<void>',
  confirmNoShellOrCommandLine: '() => Promise<void>',
  confirmNoShellScript: '() => Promise<void>',
  confirmNoAgenticSdlcReach: '() => Promise<void>',
});
