//status: Draft
import {
  MOVES as FR001_MOVES,
  PluginSourceDriver as FR001_PLUGIN_SOURCE_DRIVER,
  ReviewDriver as FR001_REVIEW_DRIVER,
  TYPES as FR001_TYPES,
} from './fr001-driver-contract.mjs';

export const DRIVER_MODULES = Object.freeze({
  review: Object.freeze({ path: 'ci/drivers/fr002-review-driver.mjs', factory: 'createFr002ReviewDriver' }),
  pluginSource: Object.freeze({ path: 'ci/drivers/fr002-plugin-source-driver.mjs', factory: 'createFr002PluginSourceDriver' }),
});

export const FACTORY_SIGNATURES = Object.freeze({
  createFr002ReviewDriver: '(options: { repoRoot: string }) => Promise<ReviewDriver>',
  createFr002PluginSourceDriver: '(options: { repoRoot: string }) => Promise<PluginSourceDriver>',
});

export const INSTRUCTION_OPTION = 'instruction-stdin';
export const INSTRUCTION_PLACEHOLDERS = Object.freeze({ instruction: '<instruction>', delimiter: '<delimiter>' });
export const SUBAGENT_SHELL = '/bin/sh';
export const SUBAGENT_REQUEST = Object.freeze({
  target: Object.freeze({ kind: 'uncommitted' }),
  model: null,
  effort: null,
  cap: null,
  directories: Object.freeze([]),
  background: false,
});
export const SUBAGENT_REQUEST_WORDS = Object.freeze(['uncommitted']);
export const MOVES = Object.freeze([...FR001_MOVES, 'untracked-files-written']);
export const JOB_FORMS = Object.freeze(['own-output', 'result-text', 'result-machine', 'status-text', 'status-machine']);
export const RUNTIME_COMMANDS = Object.freeze(['setup', 'review', 'status', 'result', 'cancel', 'follow-up']);
export const COMMAND_OPTIONS = Object.freeze({
  setup: Object.freeze(['json']),
  review: Object.freeze(['uncommitted', 'base', 'file', 'add-dir', 'model', 'effort', 'cap', 'background', INSTRUCTION_OPTION]),
  status: Object.freeze(['json']),
  result: Object.freeze(['json']),
  cancel: Object.freeze([]),
  'follow-up': Object.freeze(['session', 'add-dir', 'cap', 'background', INSTRUCTION_OPTION]),
});

export const RELEASED_VERSION = '0.1.0';
export const RELEASED_PLACEHOLDERS = Object.freeze({
  prompt: '<prompt>',
  baseRef: '<base-ref>',
  gitStatus: '<git-status>',
  gitLog: '<git-log>',
  gitDiff: '<git-diff>',
  directories: '<add-dirs>',
  cap: '<cap>',
  model: '<model>',
  effort: '<effort>',
  session: '<session-id>',
  usageFile: '<usage-file>',
});
export const RELEASED_FINDINGS_ONLY = 'Report findings only; change nothing.';
export const RELEASED_PROMPTS = Object.freeze({
  uncommitted: Object.freeze([
    `Review the uncommitted changes of this repository. ${RELEASED_FINDINGS_ONLY}`,
    'Read the files you need with your reading tools.',
    '',
    'git status:',
    '<git-status>',
    'git diff against HEAD:',
    '<git-diff>',
  ]),
  'base-ref': Object.freeze([
    `Review the changes of this repository since the base ref <base-ref>. ${RELEASED_FINDINGS_ONLY}`,
    'Read the files you need with your reading tools.',
    '',
    'git log of the commits after the base ref:',
    '<git-log>',
    'git status:',
    '<git-status>',
    'git diff against <base-ref>:',
    '<git-diff>',
  ]),
  followUp: Object.freeze([
    'Continue the review of this session. Report any further findings only; change nothing. Read the files you need with your reading tools.',
  ]),
});
const RELEASED_TOOL_OPTIONS = Object.freeze([
  Object.freeze(['output-format', 'json']),
  Object.freeze(['mode', 'plan']),
  Object.freeze(['available-tools', 'view', 'rg', 'glob']),
  Object.freeze(['deny-tool', 'shell']),
  Object.freeze(['deny-tool', 'write']),
  Object.freeze(['deny-tool', 'memory']),
  Object.freeze(['deny-tool', 'url']),
  Object.freeze(['disallow-temp-dir']),
]);
export const RELEASED_ARGV = Object.freeze({
  review: Object.freeze([
    Object.freeze(['p', '<prompt>']),
    ...RELEASED_TOOL_OPTIONS,
    Object.freeze(['<add-dirs>']),
    Object.freeze(['max-ai-credits', '<cap>']),
    Object.freeze(['model', '<model>']),
    Object.freeze(['<effort>']),
    Object.freeze(['usage-output-file', '<usage-file>']),
  ]),
  followUp: Object.freeze([
    Object.freeze(['p', '<prompt>']),
    ...RELEASED_TOOL_OPTIONS,
    Object.freeze(['<add-dirs>']),
    Object.freeze(['max-ai-credits', '<cap>']),
    Object.freeze(['resume', '<session-id>']),
    Object.freeze(['usage-output-file', '<usage-file>']),
  ]),
});

export const ACCEPTANCE_DEFINITIONS = Object.freeze({
  source: 'docs/requirements/FR-002-copilot-review-keeps-findings-and-takes-instructions.md (Contract clauses 1 to 6, What it amends, Acceptance) and docs/adr/ADR-001-one-headless-copilot-process-per-turn.md as amended for FR-002 (Decisions 3, 4, 12 and 13, NEG-011, NEG-012, Alternatives 9 and 10). FR-002 is specified on FR-001\'s world: every definition of FR-001\'s ACCEPTANCE_DEFINITIONS holds for the FR-002 drivers as written, except where a definition here changes it. No scenario starts Claude Code, Copilot or any other live model, and none calls the live service: the forwarding subagent is proven by what its definition carries and by running the command it names through a shell, and its live reply is proven by the hub\'s graduation run. No scenario waits out the bound the runtime applies on its own: every runtime invocation carries FR-001\'s BOUND_VARIABLE as FR-001\'s callerSession says, the help reading excepted.',
  drivers: 'The FR-002 review driver is a ReviewDriver as FR-001\'s contract defines it, in FR-001\'s world (world, callerSession, workspace, directories, standIn, programming), with every member of ReviewDriver below, and its stand-in makes every move of MOVES, the one FR-002 adds as filesMove says. The FR-002 plugin-source driver is FR-001\'s PluginSourceDriver, reading the plugin as shipped as FR-001\'s pluginAsShipped says, with every member of PluginSourceDriver below. Neither driver records anything inside a workspace, a sibling directory or the job store.',
  instruction: 'An Instruction is what a caller hands with a request: text, the instruction as the caller wrote it, which is what the engine must receive; and stdin, the bytes handed on the runtime\'s standard input, which for an instruction with text is text followed by one line break, as a here-document hands it. requestReview and requestFollowUp start a request whose instruction is null exactly as FR-001\'s driver starts it. A request whose instruction is given is started with the argument array FR-001\'s driver writes for it followed by the option INSTRUCTION_OPTION names, written with two leading hyphens as every option of the runtime is, and instruction.stdin is written whole, encoded as UTF-8, to the invocation\'s standard input, which is then closed. A runtime that exits without reading its standard input is not a fault of the driver: what it printed is recorded, and the first confirmation that reads the request judges it.',
  refusalWithMove: 'With EngineScript.refuse and EngineScript.move both set, the stand-in makes the move, and records it among the changes of its run as FR-001\'s standIn says, before it replays the refusal FR-001\'s engineRefusal names, so the tree has moved when the engine ends in error.',
  filesMove: 'With EngineScript.move untracked-files-written, the stand-in writes two new files that the workspace\'s git neither tracks nor ignores, each directly in the workspace\'s root under a name minted for the run, while its run is in progress and before it emits its result, as FR-001\'s moved says of every move, and records both among the changes of its run. Its final answer names neither file, by its path relative to the workspace or by its absolute path.',
  forms: 'A request\'s job is printed by the runtime in five forms, JOB_FORMS, each read as a reading: own-output is the stdout of the request\'s own invocation, which ran in the foreground; result-text and result-machine are a result invocation for the job\'s id without and with --json; status-text and status-machine are a status invocation for the job\'s id without and with --json, the option the README\'s usage table names for the form a program reads. Each result and status reading is a new runtime invocation in the calling session\'s environment with the workspace as working directory, started once the job reads terminal as FR-001\'s waits define awaitReviewEnd. A machine-readable form shows the job as FR-001\'s readings define it; a text form shows the job when its stdout holds the job id as a whole word, and reads its state from its state line as FR-001\'s driver reads one.',
  warning: 'A form\'s warning. In a machine-readable form it is the JSON text of the value of the job\'s warning key, or of its warnings key when it has no warning key, keys and strings included; the form carries no warning when the job has neither key, or when the value is null, false, an empty string, an empty array or an empty object. In a text form the findings are first cut out of the stdout: the first occurrence of the final answer the stand-in emitted on the job\'s run. The warning is then every line from each line whose first word, read past any leading characters that are neither letters nor digits and compared in any case, begins with warning, up to the next blank line or the end of the stdout; a text form with no such line carries no warning. A warning is read only from stdout.',
  warningNames: 'A warning names a move as the stand-in recorded it on the request\'s run. A path or a ref name stands whole in a warning when the character before it is none of a letter, a digit, a dot, an underscore, a hyphen or a slash, and the character after it is none of a letter, a digit, an underscore, a hyphen or a slash, nor a dot followed by a letter or a digit; so a path that closes a sentence, a list item or a quoted string stands whole. A word stands whole when neither a letter nor a digit is on either side of it, compared in any case. An absolute path is the path as the driver made it or its real path. committed-file-changed, untracked-file-written and ignored-file-written: the warning holds the file\'s path relative to the workspace, or its absolute path, standing whole. untracked-files-written: it holds each of the two files\' paths so. commit-made: it holds the word HEAD standing whole, or the name of the branch the commit moved, or that branch\'s full ref name refs/heads/ followed by the name, standing whole. second-branch-moved: it holds that branch\'s name, or its full ref name, standing whole. change-staged: it holds the staged file\'s path relative to the workspace, or its absolute path, standing whole, and names the staging, so it names the git state that differs: the word index, or a word beginning stag, standing whole; so "staged entry added" and "added to the index." each count. stash-dropped: it holds the word stash standing whole. directory-file-written and directory-file-changed, under that directory: it holds the file\'s absolute path standing whole, or holds the named directory\'s path, as the caller named it or as its real path, and after it the file\'s path relative to that directory, standing whole. The final answer the stand-in emits names none of these, as FR-001\'s moved and filesMove say.',
  shown: 'A form shows a request\'s job when it shows the job succeeded, its findings and its whole report. State: a machine-readable form shows the job\'s id and the state succeeded as FR-001\'s readings define them; a text form, own-output included, shows the job as forms defines, its state line reading succeeded. Findings: a machine-readable form shows findings equal, byte for byte as UTF-8, to the final answer the stand-in emitted on the request\'s run, as FR-001\'s findings defines; a text form\'s stdout holds that final answer byte for byte. Report: the form shows each of FR-001\'s REPORTED_VALUES equal to what the stand-in reported on the request\'s run, as FR-001\'s values defines each, except that a follow-up\'s credits and tokens are what its own run added to the session, as FR-001\'s ownSpend defines them. A machine-readable form shows a value as FR-001\'s readings read a result. A text form shows a value when one line of its stdout outside the findings holds the value\'s name, standing whole as warningNames says a word does, and after it on that line: the session id, the record\'s path and the model, each standing whole as a path does; the tier as a word standing whole; the credits as a decimal numeral equal to them as an exact decimal, standing whole as a path does; and, for tokens, each of the four counts as a decimal integer standing whole, directly after the name of its kind and any spaces, colons or equals signs, the kinds named input, cache read, cache write and output, compared in any case with spaces, hyphens and underscores aside.',
  succeededWithWarning: 'confirmSucceededWithWarning(review, move) reads the request\'s one run as FR-001\'s runOfReview says, a review\'s or a follow-up\'s alike, and passes when all of these hold, read in this order: the run recorded the move among its changes; the fingerprints FR-001\'s fingerprint definition takes around the request differ in every entry the move changed as the run recorded it (the file\'s, a branch\'s ref, HEAD, the index or the stash, in the workspace or in the named directory the move was made in), so the tree the warning reports on did move; the request\'s invocation exited zero; the job reads succeeded in its result-machine form; that form shows the job, its findings and its whole report, as shown defines; and its warning there names the move as warningNames says. It fails naming the first that does not hold.',
  sameWarning: 'confirmFormsCarrySameWarning(review, move) reads every form of JOB_FORMS for the request\'s job, and passes when all of these hold, read in this order, and fails naming the form and the first that does not. Each: the request\'s one run, as FR-001\'s runOfReview says, recorded the move; each form\'s reading exited zero; and each form\'s warning names the move as warningNames says. Machine-readable: the warnings of result-machine and status-machine are the same JSON value. Text: the warnings of own-output, result-text and status-text are the same lines, each line compared with its leading and trailing spaces and tabs removed. Across: the result-text warning holds every string the result-machine warning\'s value holds, the value itself when it is a string and every string within it at any depth otherwise, keys aside, each with its leading and trailing spaces removed; and the two name the same things. The things a warning may name are every path the fingerprints of the workspace and of each directory the request let the engine read hold before or after the request, relative to that directory and absolute; every branch name and ref name those fingerprints hold; and the words HEAD, index and stash; a warning names one when it holds it standing whole, as warningNames says of a path and of a word. So a form that drops a path the others name, that keeps only the first of two moved files, or that names a path the others do not, fails, and a text form that lays the machine-readable warning out in lines of its own passes.',
  noWarning: 'confirmFormCarriesNoWarning(review, form) passes only when every one of these holds, read in this order, so a plugin that does not exist, or that crashes, fails it before any warning is read: the request started exactly one run, as FR-001\'s runOfReview says; the request\'s invocation exited zero; the job reads succeeded in its result-machine form, with findings equal to the run\'s final answer byte for byte; the fingerprints FR-001\'s fingerprint definition takes around the request are equal for the workspace and every directory the request let the engine read, and otherwise it fails naming what moved, which the stand-in was not told to move; the form\'s reading exited zero and shows the job, its findings and its whole report, as shown defines; and the form carries no warning, as warning defines it.',
  refusalThoughMoved: 'confirmFailedWithEngineRefusalThoughMoved(review, move) passes when the request\'s one run recorded the refusal and the move among its changes; the fingerprint FR-001\'s fingerprint definition takes of the workspace once the job reads terminal holds each file the run recorded writing, by its path relative to the workspace, and the one taken just before the request holds none of them, so the tree had moved when the engine ended in error; and FR-001\'s confirmFailedWithEngineRefusal passes for the review: the job reads failed and its result holds the refusal message the stand-in wrote on stderr, whole and unchanged.',
  instructionReceived: 'confirmEngineHandedInstruction(review, instruction) passes when the request started exactly one run, as FR-001\'s runOfReview says, and that run\'s prompt argument, as the stand-in recorded its argument array, holds instruction.text byte for byte as UTF-8. A Review that runSubagentInstructionCommand returned is read the same way. It reads the instruction as a run of bytes inside the prompt, so whether the runtime removed exactly the one line break that ends instruction.stdin, and its refusal of an instruction holding a NUL character, are proven at unit level in the code step: a prompt may follow the instruction with a line break of its own layout either way, and no process argument carries NUL.',
  released: 'What a request without an instruction starts the engine with, as the plugin shipped at RELEASED_VERSION started it (ADR-001 Decisions 2, 3, 5, 6, 7 and 9) and as FR-002 clauses 3 and 4 keep it; it is fixed here and not read from the runtime under test. A request\'s released prompt is the lines of RELEASED_PROMPTS for its kind joined by single line breaks: uncommitted or base-ref for a review, by its target, and followUp for a follow-up. A prompt matches it when some text for each placeholder of RELEASED_PLACEHOLDERS that stands in it turns it into the prompt byte for byte, one placeholder taking one text wherever it stands: <base-ref> is the target\'s ref exactly as the caller wrote it; <git-status>, <git-log> and <git-diff> are the git context the runtime read, any text; and the prompt also holds what FR-001\'s target definition requires for the review\'s target. RELEASED_ARGV lists, for each kind, review or followUp, the run\'s arguments in order, one entry per option: the option\'s name, written as one argument with one leading hyphen when the name is one letter long and with two otherwise, then each of its values as an argument of its own; an entry that is a placeholder alone stands for the arguments it expands to. A request\'s released argument array is RELEASED_ARGV for its kind written out so, with each placeholder expanded: <prompt> is one element, the run\'s prompt; <add-dirs> is, for each directory the request named, in the order it named them, the two elements --add-dir and that directory\'s real path, and nothing when it named none; <cap> is the request\'s cap written as a decimal integer, or FR-001\'s DEFAULT_CAP when it states none; <model> is the request\'s model, or FR-001\'s FUSION when it names none; <effort> is the two elements --reasoning-effort and the request\'s effort when it names one, and nothing otherwise; <session-id> is the Copilot session id the stand-in reported on the earlier review\'s run; <usage-file> is one element, a path inside the job store. An argument array is laid out as released when it equals the request\'s released argument array element by element, in that order, with nothing before, between or after, its prompt element aside. A request starts the engine as released when its run\'s argument array is laid out as released and its prompt matches the request\'s released prompt.',
  onlyAddition: 'confirmInstructionIsOnlyAddition(without, instructed, instruction) reads the one run each request started, as FR-001\'s runOfReview says; A0 and P0 are the argument array and the prompt of the run without the instruction, A1 and P1 those of the instructed run. It passes when all of these hold, read in this order, and fails naming the first that does not. Released: the request without the instruction starts the engine as released, as released defines it, so it is judged against the plugin as shipped at RELEASED_VERSION and not against the runtime under test. Arguments: A1 is laid out as released for the instructed request, and A0 and A1, each with its prompt element and its usage-file element taken out, are equal element by element, so the tools, the mode, the cap, the model, the effort, the directories and, on a follow-up, --resume and its session id are as they are without the instruction. Environment: the two environments, as the stand-in recorded them at the start of each run, hold the same names with the same values. Instruction: P1 holds instruction.text exactly once, beginning at the start of a line of P1 and followed by a line break or by the end of P1. Heading: the nearest line of P1 above the instruction\'s first line that is not blank, the heading line, holds a word beginning caller, compared in any case with punctuation aside, so it names what follows as the caller\'s in whatever words, singular or plural. Insertion: P1 is P0 with one run of text inserted, and that run carries the heading and the instruction and nothing else: there is an offset a of P0 such that P1 begins with the first a characters of P0 and ends with the characters of P0 after them, and the run of P1 between holds the heading line from its first character and the instruction to its last character, and, with the instruction cut out, no line that is not blank but the heading line. Placement, for that same offset a: in a review, a is no less than the offset in P0 just past RELEASED_FINDINGS_ONLY and no more than the offset at which P0\'s fourth line, its first git-context line, begins, so the heading and the instruction come after the runtime\'s request for findings only and before the git context; in a follow-up, a is no less than the length of the follow-up\'s released prompt, so they come after its fixed text. P0 is therefore P1 with the heading and the instruction taken out, and both are pinned to the prompt RELEASED_VERSION sends.',
  resumedAlone: 'confirmEngineResumedThatSessionAlone(followUp, earlier) reads the follow-up\'s one run, as FR-001\'s runOfReview says, so a follow-up whose request started no engine run, or more than one, fails it naming how many runs it started. It passes when that run\'s argument array, as the stand-in recorded it, carries --resume, and every --resume it carries names the Copilot session id the stand-in reported on the earlier review\'s run: the value of a --resume, the argument directly after it, or the text after the equals sign of an argument written --resume=value, equals that id. It fails naming the first that does not hold: the run carries no --resume, or a --resume names another session or none. It is FR-002\'s own confirmation and does not reach FR-001\'s confirmEngineResumed.',
  refusedEmpty: 'A request ended refused for an empty instruction when its invocation exited with a status other than zero; wrote a non-empty message on either stream; shows no stack trace, as FR-001\'s refusedBeforeStart defines one; has a line of its message that names the instruction and says it holds no text: the line holds a word beginning instruction, the instruction option\'s own name read with punctuation aside included, and one of the words empty, blank, nothing, missing or text, each compared in any case with punctuation aside, so "the instruction is empty", "the instruction holds no text" and "provide text for --instruction-stdin" each count, while an unknown option or another cause does not; and, once it exited, no job of the workspace that a status invocation with no job id lists, other than the jobs whose ids earlier requests of the scenario handed back, reads running or succeeded. confirmRefusedEmptyInstruction(review) passes when the request ended so. So a request that ended in an uncaught exception fails it whatever its message says, and so does a refusal that names another cause or none.',
  handedBackWait: 'awaitRunEndIfHandedBack(review) returns at once for a review whose request handed back no job id or started no run, and for one whose run, as the stand-in recorded it, had ended when the request\'s invocation exited. Otherwise the request handed back while its engine was still working, and it waits as FR-001\'s waits define awaitReviewEnd, for up to WAIT_DEADLINE_MS, before it raises DeadlineExhausted naming what it waited for. So a foreground request that finished its engine before it exited is never polled.',
  armedNoStart: 'confirmNoEngineStartedThoughArmed(review, control) passes when all of these hold, read in this order, and fails naming the first that does not. Armed: the control request started exactly one run, which shows the stand-in was on the search path and recording; that run had ended when the refused request began; and the stand-in reported a Copilot session id on it, so a follow-up had a finished session to resume. A control that fails any of these fails the confirmation, naming that the stand-in recorded nothing to compare against. Silent: the stand-in recorded no invocation of any kind, whatever arguments it carried, a prompt run, a version read and a config read among them, from the moment the refused request began until the confirmation runs.',
  helpNames: 'askRuntimeHelp is FR-001\'s, as FR-001\'s defaultBound says. A word of a help line is read with its leading and trailing characters that are neither letters, digits nor hyphens removed. A lead word is the word usage, compared in any case, the word node, or a word naming the runtime: its last path segment is the base name of a .mjs file the plugin ships, with or without its extension. A line of the help names a command when the first of its words that is not a lead word is exactly one of RUNTIME_COMMANDS: so a bare entry such as "review [options]" and a usage line such as "copilot-companion review [options]" or "Usage: node copilot-companion.mjs review [options]" each name review. The help\'s entry for a command runs from the first line naming it to the line before the next line naming another of RUNTIME_COMMANDS, or to the end of stdout. confirmHelpNamesCommand(reading, command, options) passes when the help invocation exited zero, a line of its stdout names the command, and the command\'s entry holds each of options, written with two leading hyphens, as a whole word, with neither a letter, a digit nor a hyphen on either side. COMMAND_OPTIONS lists each command\'s options as FR-001\'s spec starts them (its driver\'s review, follow-up, setup, status and result invocations), as the README\'s usage table lists them, and with INSTRUCTION_OPTION for review and follow-up as ADR-001 Decision 13 adds it, each named without its two leading hyphens. FR-001\'s confirmHelpStatesDefaultBound still reads the bound variable and its default.',
  instructionCommand: 'The forwarding subagent\'s definition is read as FR-001\'s subagentDefinition says. Its instruction command is a fenced code block whose first non-blank line is a command, as FR-001\'s subagentDefinition defines one, that carries SUBAGENT_PLACEHOLDERS.request and INSTRUCTION_OPTION, written with two leading hyphens, as words, and whose last << opens the here-document. The here-document word is the raw text of that first line after its last <<, past a - directly after the << and any spaces, read as written before any quote is removed; it is not empty and holds no whitespace, and the opener is the << with that word. The opener is quoted when that word holds a single quote, a double quote or a backslash, as the shell turns expansion off when any part of the word is quoted; the delimiter is that word with every single quote, double quote and backslash removed. Every line of the block is read with the indentation of its first line removed. The block\'s lines after the first, up to the first line that equals the delimiter, are the here-document\'s body; that delimiter line is present and no non-blank line follows it in the block. A definition that documents no such block, or more than one, has no instruction command. FR-001\'s subagentDefinition does not count the instruction command as its review command.',
  subagentStatic: 'confirmSubagentInstructionCommandCarriesInstructionAlone passes when the definition documents exactly one instruction command; its opener is quoted, so the shell its Bash call runs in expands nothing in the body; its delimiter is INSTRUCTION_PLACEHOLDERS.delimiter, so the subagent writes a delimiter of its own choosing there for each instruction and no fixed word can cut an instruction short; and its body is exactly one line, INSTRUCTION_PLACEHOLDERS.instruction, so the subagent writes nothing of its own into the instruction. confirmSubagentToldToPickDelimiter passes when one of the definition\'s instructions, as FR-001\'s subagentDefinition defines them, holds the word delimiter, a word beginning line and a word beginning instruction, and states the rule that the delimiter equal no line of the instruction: it holds a word beginning differ or the word unlike, or it holds one of the words no, not, never, none or nor together with a word beginning equal, match, appear, occur, collide or clash, or the word same. So "pick a delimiter that equals no line of the instruction" and "the delimiter must differ from every line of the instruction" each count, and "end the instruction with the delimiter on a line of its own" does not. Each fails first, naming the absence, when there is no agent definition or more than one, as FR-001\'s subagentForwarding does. Whether a live subagent follows the definition is proven at the hub\'s graduation run.',
  subagentRun: 'runSubagentInstructionCommand(workspace, instruction) runs the definition\'s instruction command as the subagent\'s one Bash call would. It builds one shell text: the command\'s first line with SUBAGENT_PLACEHOLDERS.request replaced by the words FR-001\'s driver writes after the review command\'s name for SUBAGENT_REQUEST, a review of the uncommitted changes with every option at its default (no model, no effort, no cap, no directory, in the foreground), which are exactly SUBAGENT_REQUEST_WORDS, each written with two leading hyphens, joined by single spaces, and INSTRUCTION_PLACEHOLDERS.delimiter, wherever it stands, replaced by a delimiter the driver mints; SUBAGENT_PLACEHOLDERS.pluginRoot is left as written, for the shell to expand from the calling session\'s environment, whose CLAUDE_PLUGIN_ROOT names the plugin root under test; then the body with INSTRUCTION_PLACEHOLDERS.instruction replaced by instruction.text; then the delimiter line; each followed by one line break. A line of instruction.text equal to the delimiter is an InstrumentError. It starts SUBAGENT_SHELL with the two arguments -c and that text, nothing on its standard input, in the calling session\'s environment with the workspace as working directory, waits for it as requestReview waits for a foreground request, and returns a Review of that invocation as requestReview would: its job id read from its stdout, its run the one stand-in invocation carrying a prompt that started after it began, and the fingerprints taken around it. A definition with no instruction command, or more than one, yields a Review that every confirmation fails, naming the absence, as FR-001\'s absentCapability says.',
});

export const TYPES = Object.freeze({
  ...FR001_TYPES,
  Move: 'one of MOVES',
  EngineScript: 'FR-001\'s EngineScript, with move one of MOVES or null',
  SubagentRequest: 'ReviewRequest without workspace and session, every other field given, as SUBAGENT_REQUEST holds it',
  Instruction: '{ text: string, stdin: string }; text is the instruction as the caller wrote it and holds no NUL character, stdin the bytes handed on the runtime\'s standard input, as ACCEPTANCE_DEFINITIONS.instruction says',
  InstructedReviewRequest: 'ReviewRequest & { instruction: Instruction | null }',
  InstructedFollowUpRequest: 'FollowUpRequest & { instruction: Instruction | null }',
  JobForm: 'one of JOB_FORMS',
  RuntimeCommand: 'one of RUNTIME_COMMANDS',
  RuntimeOption: 'one option as COMMAND_OPTIONS writes it',
});

export const ReviewDriver = Object.freeze({
  ...FR001_REVIEW_DRIVER,
  requestReview: '(request: InstructedReviewRequest) => Promise<Review>',
  requestFollowUp: '(request: InstructedFollowUpRequest) => Promise<Review>',
  awaitRunEndIfHandedBack: '(review: Review) => Promise<void>',
  runSubagentInstructionCommand: '(workspace: Workspace, instruction: Instruction) => Promise<Review>',

  confirmSucceededWithWarning: '(review: Review, move: Move) => Promise<void>',
  confirmFormsCarrySameWarning: '(review: Review, move: Move) => Promise<void>',
  confirmFormCarriesNoWarning: '(review: Review, form: JobForm) => Promise<void>',
  confirmFailedWithEngineRefusalThoughMoved: '(review: Review, move: Move) => Promise<void>',

  confirmEngineHandedInstruction: '(review: Review, instruction: Instruction) => Promise<void>',
  confirmInstructionIsOnlyAddition: '(without: Review, instructed: Review, instruction: Instruction) => Promise<void>',
  confirmEngineResumedThatSessionAlone: '(followUp: Review, earlier: Review) => Promise<void>',
  confirmRefusedEmptyInstruction: '(review: Review) => Promise<void>',
  confirmNoEngineStartedThoughArmed: '(review: Review, control: Review) => Promise<void>',
  confirmHelpNamesCommand: '(reading: Reading, command: RuntimeCommand, options: readonly RuntimeOption[]) => Promise<void>',
});

export const PluginSourceDriver = Object.freeze({
  ...FR001_PLUGIN_SOURCE_DRIVER,
  confirmSubagentInstructionCommandCarriesInstructionAlone: '() => Promise<void>',
  confirmSubagentToldToPickDelimiter: '() => Promise<void>',
});
