---
id: FR-002
type: Requirement
status: Approved
title: "FR-002: A Copilot review keeps what it found when its tree moves, and takes the caller's instruction"
description: A review after which the workspace or a named directory differs ends succeeded with its findings and its whole report and a warning naming what differs, and a review or follow-up request may carry the caller's instruction, which reaches the engine whole and changes nothing else of the run.
derives-from: [hub:R-168]
amends: [FR-001]
adrs: [hub:ADR-014, ADR-001]
specs: [ci/features/FR-002-*.feature, ci/test-fr002-*.mjs]
---
# FR-002: A Copilot review keeps what it found when its tree moves, and takes the caller's instruction

**Raised**: 2026-12-16

FR-001 fails a review whose tree differs after it, and a failed result carries the error alone. On a
workstation that runs several sessions a tree moves for reasons a review has no part in, so a review
that found something and spent credits hands back nothing of either. A review request also takes no
text of the caller's, so a caller cannot say what a target is verified against or how its findings
are listed. This requirement keeps what a review found and spent when its tree moves, and lets the
caller's instruction reach the engine.

## Source

Hub R-168, and the operator's rulings it carries:

- A review whose workspace differs after it still returns what it found and what it cost. It reads
  succeeded, carries its findings and its whole report, and names what differs as a warning. Nothing
  a review found or spent is dropped because the tree moved.
- A review request may carry the caller's instruction: what to verify the target against and how to
  list the findings. The plugin takes that text and hands it to Copilot with the target.

## Measured

Read on plugin 0.1.0: the first two by the hub on the installed plugin, the rest from this
repository's runtime.

- A review on the router, run while another process appended to one file of its tree, ended failed
  as FR-001 clause 2 asks. The engine's own record of that run named no file modified and reading
  tools only, and it held the findings and the spend. The job's result carried the error and
  nothing else: no finding, session, record, model, credits or tokens.
- The before-and-after check cannot tell the engine's write from another process's.
- `review` takes a target, further directories, a model, an effort, a cap and the background switch,
  and no text of the caller's. `follow-up` takes a session, further directories, a cap and the
  background switch, and sends the engine a fixed prompt with no text of the caller's.
- The runtime's `--help` names `--version`, `--help` and the bound variable, and no command. The
  README's usage table is the only place the commands and their options are listed.

## Contract

1. **A moved tree is a warning, not a failure.** A review whose engine run ends without error, and
   after which the workspace or a directory the caller named differs, ends succeeded. Its result
   carries the findings unchanged and every value FR-001 clause 4 asks for, read as FR-001 reads
   them, and a warning. The warning names each path that differs, under the directory it belongs to
   when that is a named directory, and says when the git state differs (HEAD, refs, index or stash).
   A long list may stop after a fixed number of entries, and then states how many more differ. The
   warning is part of the result in every form the runtime prints it: the review's own output, and
   `result` and `status` for the job, in text and in JSON. The forwarding subagent's reply therefore
   carries it. The same holds for a follow-up.
2. **A review that changed nothing carries no warning.** The result of a review whose workspace and
   named directories are as they were reads as it does at 0.1.0, in every form.
3. **A review request may carry the caller's instruction.** `review` takes an instruction, text the
   caller writes, and the engine receives it with the target as the caller wrote it, byte for byte,
   whatever characters it holds: quotes, dollar signs, backticks, backslashes and line breaks
   included. The instruction changes nothing else of the run: the tools the engine is started with,
   the mode, the cap, the model, the effort, the directories it may read and the environment are as
   FR-001 states them, and the runtime still asks for findings only. An instruction with no text is
   refused before any engine starts. A request without an instruction starts the engine as it does
   at 0.1.0.
4. **A follow-up may carry the caller's instruction.** `follow-up` takes an instruction under clause
   3's terms, and the resumed engine receives it as the caller wrote it. A follow-up without one
   starts the engine as it does at 0.1.0.
5. **The forwarding subagent hands the instruction through.** A request the subagent is given with
   an instruction reaches the runtime with that instruction whole, whatever characters it holds. The
   subagent writes nothing of its own into it and does not shorten, quote-escape or rephrase it.
6. **The runtime's help names its commands.** `--help` names every command and every option each
   takes, the instruction included, beside what FR-001 clause 8 asks it to name.

## What it amends, and what stands

- **FR-001 clause 2 is amended in the consequence of a difference, and nowhere else.** Its last
  sentence, "A review after which the workspace differs ends failed, and its result names what
  changed", is replaced by clause 1 above. A review still starts an engine able only to read, and a
  difference is still detected and named. FR-001's acceptance item **Workspace untouched** changes
  with it: a stand-in that writes a file, makes a commit or stages a change makes the job end
  succeeded with a warning that names the change.
- **FR-001 clause 3 follows clause 2 for every named directory**, as it already states.
- **FR-001 clauses 1 and 4 to 13 stand as written.** An engine run that ends in error still ends the
  job failed with the engine's message, whatever the tree reads after it, and a tree that cannot be
  read before or after a review still ends it failed.
- **ADR-001 decision 4 and NEG-004 follow clause 1.** Their statement that a difference fails the job
  is changed by the design step, before the spec. With this change nothing fails a review whose
  engine did write: the tool set of ADR-001 decision 2 is what keeps the engine from writing, and
  the warning is what shows a write that happened anyway.

## Out of scope

- Telling the engine's write from another process's. The check cannot, and this requirement does
  not ask it to.
- Typing, filtering or reordering the findings on the instruction's say. Clause 1 of FR-001 stands:
  the instruction reaches the engine, and the engine's answer returns unchanged.
- A caller's instruction to setup, status, result or cancel.

## Acceptance

Every check runs against FR-001's stand-in engine and drivers, replaying the captured event streams,
usage files and session records. No suite calls the live service and none starts Claude Code.

- **Moved tree.** A stand-in that writes a file, makes a commit or stages a change in the workspace,
  and one that writes a file in a named directory, each make the job end succeeded with exit 0. The
  findings equal the replayed final answer byte for byte, and the session, record, model, tier,
  credits and tokens equal the replayed engine output. The warning names each change, the named
  directory's under that directory, and names the git state change for the commit and the staged
  change. The review's output, `result` and `status` for the job, each in text and in JSON, carry
  the same warning. A follow-up whose stand-in writes a file ends the same way.
- **Unchanged tree.** A review and a follow-up whose stand-in writes nothing carry no warning in any
  form, and FR-001's suites pass unchanged except for the scenarios its amended acceptance item
  names.
- **Engine error stands.** A replayed refusal whose stand-in also writes a file ends the job failed
  with the engine's message verbatim.
- **Instruction.** A review naming an instruction that holds quotes, a dollar sign, backticks,
  backslashes and line breaks starts the stand-in with a prompt that contains that instruction byte
  for byte. Every other argument the stand-in records, and its environment, equal those of the same
  request without the instruction. A request without an instruction records the argv a 0.1.0 run
  records. An instruction with no text ends refused, and the stand-in records no start. The same
  holds for a follow-up, whose recorded argv still carries `--resume` and the session id.
- **Subagent.** The forwarding subagent's definition still gives it Bash and no other tool. The
  command it names for a request with an instruction, run as its Bash tool runs a command, hands the
  runtime an instruction holding quotes, a dollar sign, backticks, backslashes and line breaks byte
  for byte.
- **Help.** `--help` names `setup`, `review`, `status`, `result`, `cancel` and `follow-up`, every
  option of each, the instruction included, and the bound variable with its default.

## Open for this repository

- **How the instruction is passed.** Whether the runtime takes the instruction as an option value or
  from standard input is the design's call. The subagent's Bash call is the hard part: an argument a
  shell parses can lose or expand the characters clause 5 names, and the choice is made against
  that.
- **The live proof stays the hub's**, as FR-001 clause 13 states it: one review on a tree another
  process writes to, carrying an instruction, through the installed plugin.
