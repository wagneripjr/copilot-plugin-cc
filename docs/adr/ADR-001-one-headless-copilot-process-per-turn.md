---
id: ADR-001
type: ADR
status: Accepted
title: "ADR-001: One headless copilot process per turn, with a review leg whose tools the run fixes"
description: The plugin starts one prompt-mode copilot process per turn with no server, fixes the review leg's tools on the command line instead of trusting saved permissions, collects git context itself, opens only the directories the caller names, checks the workspace and those directories by a before-and-after fingerprint and warns when they moved, hands the caller's instruction to the engine from standard input, and reads every reported value from the engine's own output.
date: 2026-12-15
tags:
  - runtime
  - delegation
supersedes: null
superseded_by: null
---
# ADR-001: One headless copilot process per turn, with a review leg whose tools the run fixes

## Status

**Accepted**. Drafted with FR-001 from the hub's measurement for hub R-168 and from this
repository's reading of the `copilot` 1.0.127 help, and accepted with FR-001's approval on
2026-12-15. Amended for FR-002 on 2026-12-16: decision 4 warns where it failed, decision 3's prompt
carries the caller's instruction, and decision 13 says how the instruction arrives. Amended again
the same day, after FR-002's spec review: decision 4 fixes the warning's entries to the
fingerprint's own difference lines, so every view can be checked entry for entry.

## Context

FR-001 asks for reviews delegated to the GitHub Copilot CLI as tracked jobs that change nothing in
the workspace, run under a credit cap, start with none of the calling session's environment, and
report the session, model, tier, credits and tokens from the engine's own output.

`copilot` offers three routes: prompt mode (`-p`) with a JSON event stream, a server that speaks
the Agent Client Protocol (`--acp`), and interactive mode with its own review commands. Only prompt
mode was exercised. It ends in a result event carrying the session id and exit code, emits a routing
event naming the model and tier, resumes headless by session id, and writes a usage file on request.

Four facts shape the review leg:

- Prompt mode denies a tool no allow rule approves, and the saved default permission mode is
  ignored outside interactive runs. Approvals the operator saved for a repository or a directory
  still exist beside a run's own rules, and whether a prompt-mode run honours them is unprobed.
- The hub's review practice names the files under review and a sibling repository to verify them
  against, read-only. A run reads only its working directory and the temp directory unless it is
  given more, so FR-001 lets a caller name further directories and confines the run to them.
- Plan mode edited nothing in two runs. Two runs are not a guarantee.
- User-level hooks run in every run and receive the starter's environment. Started from a Claude
  session, a hook received that session's project directory and messaging token.

## Decision

1. **One prompt-mode process per turn, and no server.** Each turn is one `copilot -p <prompt>
   --output-format json` process. A follow-up turn is a new process with `--resume <session-id>`.
   Every run, a foreground one included, goes through a detached worker that owns the engine
   process, as in both model plugins.
2. **The run fixes the review leg's tools.** A review runs with `--mode plan`. `--available-tools`
   names only the engine's reading tools, which also hides every MCP and plugin tool. `--deny-tool`
   denies `shell`, `write`, `memory` and `url`, and a deny rule wins over any saved allow.
   `--disallow-temp-dir` drops the temp directory. A run never gets `--allow-all`,
   `--allow-all-tools`, `--allow-all-paths`, `--yolo` or `--trust-folder`, so a reviewed
   repository's own hooks and settings stay off.
3. **The runtime collects the git context.** The engine runs no git. The runtime reads the target
   itself: status, the uncommitted diff, or the diff against the named base. It hands that to the
   engine in the prompt argument, since `copilot -p` does not read standard input, and the engine
   reads files with its reading tools. A caller's instruction goes in the same argument, after the
   runtime's own request for findings only and before the git context, under a line that names it
   as the caller's, and as the caller wrote it. A follow-up's prompt carries it after its fixed
   text the same way. With no instruction, the prompt is the one FR-001 shipped.
4. **A fingerprint checks the workspace, and a difference is a warning.** Before and after a review, the runtime records
   tracked content, untracked and ignored files, HEAD, refs, index and stash. It reads git with
   `GIT_OPTIONAL_LOCKS=0`, so the reading itself never rewrites the index. It records every named
   directory the same way, and a named directory outside git by every file's path and content hash.
   When the two differ after an engine run that ended without error, the job ends succeeded with
   its findings and report, and carries a warning. The warning is the fingerprint's own list of
   differences, one entry per difference, worded as the fingerprint module writes them:
   `<path> was added`, `was removed` or `was changed`; `<path> staged entry added`, `removed` or
   `changed`; `HEAD moved`; `branch <name> added`, `removed` or `changed`, and `ref <name> …` the same
   way; `stash changed`; and `the git directory appeared or disappeared`. Past the fixed count in one
   place, `MAX_LISTED` in `plugins/copilot/scripts/lib/fingerprint.mjs`, the list ends with one
   `and <N> more`. A named directory's entries carry the prefix
   `<directory>: `. The job record keeps that list. Every JSON view carries it as one array of those
   strings, and every text view prints them one per line under a warning label. Nothing else is
   added to an entry, so a reader compares whole entries instead of reading prose. The
   fingerprint cannot tell the engine's write from another process's, so it reports and never
   judges. An engine run that ended in error ends failed whatever the tree reads, and a fingerprint
   that cannot be taken before or after ends the job failed.
5. **A further directory is added with `--add-dir`, and nothing else is.** The caller names each
   directory with the plugin's repeatable `--add-dir <directory>`. The runtime resolves each to its
   real path, refuses the job before any engine starts when one is missing or is not a directory,
   records the set in the job, and passes each once as the engine's `--add-dir <real path>`. The
   engine's own `--add-dir` is the native route, and it opens a directory to every reading tool,
   search included. The git context of decision 3 covers only the workspace target. A follow-up
   carries only the directories it names.
6. **Model and effort pass through, and the tier is never touched.** `--model` carries the caller's
   model, or `fusion` when the caller names none. `--reasoning-effort` is passed only when the
   caller names one. The runtime never passes `--auto-tier` and never runs a `copilot config` write.
   Setup reads the tier with `copilot config fusionTier`. It reads the sign-in from a prompt run
   that names a model no engine offers: a signed-in engine ends it with a session error naming the
   model, a signed-out one with `No authentication information found`, and neither calls a model.
   Setup never reads the sign-in from the Copilot home's `config.json`, which can name no user
   while the engine is signed in.
7. **Every run is capped.** Every engine run, a resumed one included, carries `--max-ai-credits`
   with the caller's value, or 300 when the caller states none. Setup's sign-in read carries the
   engine's minimum, 30, never 300, so a model name that someday exists bounds what it can spend.
8. **The engine's environment is an allowlist.** The runtime builds it from `PATH`, `HOME`, `USER`,
   `LOGNAME`, `SHELL`, `TMPDIR`, `LANG`, `LC_*` and, when set, `COPILOT_HOME`. No token variable
   is passed. The engine signs in with the credentials it finds itself, in its own store or, as a
   run with an empty Copilot home showed, elsewhere under `HOME`.
9. **Every reported value comes from the engine.** The session id comes from the result event. The
   record location is the session's folder under the Copilot home, whose first event's working
   directory the runtime checks against the job's. The model and tier come from the routing event,
   or from the usage file for a pinned model. Credits and tokens come from a `--usage-output-file`
   written into the job's own directory. A missing value is recorded as unreported.
10. **The job key is the plugin's.** A job id names the record. The Copilot session id is a field of
   the job, and a follow-up names that session id. No run passes `--trust-folder`, so a resumed run
   never meets its refusal.
11. **The findings are the final answer.** The engine's final answer is stored and returned
    verbatim. Nothing parses or types it.
12. **Runtime rule and subagent.** The runtime follows hub ADR-014: zero-dependency Node, every
    process an executable plus an argv array, no shell. A thin subagent with only `Bash` forwards a
    request to the runtime and replies with its output. When a foreground run outlasts the bound,
    the subagent waits it out with bounded status calls and then reads the result once. The
    runtime's default bound is 100 seconds, below Claude Code's default Bash timeout of 120 seconds
    with headroom to spare, so the hand-back reaches the subagent whatever timeout its Bash call
    asks for.
13. **The caller's instruction arrives on standard input.** `review` and `follow-up` take
    `--instruction-stdin`, and only then does the runtime read standard input, whole, as UTF-8.
    It removes one trailing line break, the one a here-document adds, and takes the rest as the
    instruction. An instruction left empty is refused before any engine starts, as is one holding
    a NUL character, which no process argument can carry. The forwarding subagent passes an
    instruction in a here-document whose delimiter is quoted, so the shell its Bash call runs in
    expands nothing in it, and picks a delimiter that no line of the instruction equals.

## Consequences

### Positive

- **POS-001**: The review leg's safety does not depend on the operator's saved permissions or on
  plan mode holding. It holds through what the run passes, and the fingerprint shows any write
  that happened anyway.
- **POS-002**: Every interface used was measured headless or read from the installed help, and
  none needs a long-lived process.
- **POS-003**: Hooks and the engine see no Claude session variable, so a delegated run cannot reach
  the caller's transcript, messaging channel or plugin data through its environment.
- **POS-004**: Cost, model and tier are on every job record, so trying Fusion in reviews produces
  its own evidence.
- **POS-005**: A review can verify the files under review against a sibling repository it reads
  read-only, so the plugin carries the hub's own review practice.

### Negative

- **NEG-001**: The engine cannot run git, so history beyond what the runtime collects is out of its
  reach.
- **NEG-002**: An operator who signs in to Copilot only through a token variable cannot run the
  plugin until the engine stores a sign-in of its own.
- **NEG-003**: The cap is soft. One model call can pass it.
- **NEG-004**: The operator's own user-level instructions and hooks reach every review, and a
  review does not switch them off. A `sessionStart` hook receives the whole prompt, git context
  included. An instruction can send the model after a file outside the workspace, which the
  engine's path check refuses, and a hook that writes the workspace draws decision 4's warning
  instead of being prevented.
- **NEG-005**: Fingerprinting ignored files costs time in a large tree, and each named directory
  adds its own.
- **NEG-006**: The engine's `--add-dir` also loads the directory's `.github/skills` and
  `.github/agents` as trusted configuration. Decision 2 keeps the tool set fixed, but their
  instructions reach the engine.
- **NEG-007**: A fingerprint sees writes, not reads. Confinement to the named directories rests on
  the engine's path check, which a probe on 1.0.127 confirmed.
- **NEG-008**: Known ceiling. The git context travels in the prompt argument, so a target whose
  collected context passes the operating system's argument limit cannot start the engine, and its
  review ends failed. This is accepted: nothing refuses such a target earlier and no suite holds it.
- **NEG-009**: Setup's sign-in read starts an engine session, which the engine records in the
  Copilot home, though it calls no model and spends nothing.
- **NEG-010**: Known ceiling. A job whose detached worker was killed, by a crash or a reboot, reads
  running for ever, because nothing checks that the worker's process is alive. This is accepted
  until a scenario or an incident needs a liveness check.
- **NEG-011**: Nothing fails a review whose engine did write. Decision 2's tool set is what keeps
  the engine from writing, and decision 4's warning is what shows a write that happened anyway.
- **NEG-012**: The caller's instruction travels in the prompt argument with the git context, so
  NEG-008's argument limit counts it too.

## Alternatives Considered

### Alternative 1: Drive Copilot through its Agent Client Protocol server

**Description**: Start `copilot --acp` and create, load and close sessions over stdio, with a model
and a mode per session.

**Rejected because**: It was read from the help and one handshake, never exercised. Nothing FR-001
asks for needs it: resume, cancel and every reported value work headless. A server per job adds a
lifetime to manage. Revisit if a probe shows it offers typed findings, a cleaner cancel or per-turn
usage that prompt mode lacks.

### Alternative 2: Use Copilot's interactive review commands

**Description**: Run the engine's own review command instead of a review prompt.

**Rejected because**: Whether a headless run reaches them is unprobed, and interactive mode needs a
terminal.

### Alternative 3: Trust plan mode to keep a review read-only

**Description**: Run reviews in plan mode with no other tool rules.

**Rejected because**: Two clean runs do not establish that plan mode never edits, and an approval
the operator saved for the repository may approve a tool the run did not ask for.

### Alternative 4: Let the engine run read-only git commands

**Description**: Allow `shell(git diff)`, `shell(git log)` and `shell(git show)` and deny `write`.

**Rejected because**: An allow rule adds to what saved approvals may already grant, so a command
once approved for the repository and missed by the deny list runs. Shell rules match only a first
subcommand, and no deny list names every command that writes.

### Alternative 5: Fork the Codex or the Antigravity plugin

**Description**: Start from either plugin's runtime and adapt it.

**Rejected because**: The operator ruled that the model plugins are models and never bases.

### Alternative 6: Pass the calling environment through

**Description**: Start the engine with the runtime's own environment, as the Codex plugin does.

**Rejected because**: FR-001 clause 7 forbids it, and the hub measured a user-level hook receiving
the calling session's project directory and messaging token.

### Alternative 7: Grant a named directory with a read allow rule

**Description**: Pass `--allow-tool 'read(<directory>/**)'` instead of `--add-dir`, so the
directory's skills and agents are not loaded.

**Rejected because**: Whether a read rule passes the engine's path check, and whether the search
tools honour it, is unprobed. `--add-dir` is the engine's native route. Revisit if NEG-006 proves to
matter and a probe shows the rule confines every reading tool.

### Alternative 8: Turn the path check off

**Description**: Pass `--allow-all-paths` so a review can read any sibling.

**Rejected because**: It opens every path on the machine, the Copilot home and the plugin's job
store included, which FR-001 clause 3 forbids.

### Alternative 9: Keep failing a review whose tree moved

**Description**: Leave decision 4 as FR-001 shipped it, failing the job on any difference.

**Rejected because**: The operator ruled that nothing a review found or spent is dropped because the
tree moved. The fingerprint cannot tell the engine's write from another process's, and on a
workstation that runs several sessions a tree moves for reasons a review has no part in.

### Alternative 10: Take the instruction as an option value

**Description**: `--instruction <text>`, the text in the argument that follows it.

**Rejected because**: The forwarding subagent's Bash call runs in a shell, which expands dollar
signs and backticks and consumes quotes in an argument unless the subagent escapes each one, and the
runtime's option reader refuses a value that starts with `--`. A here-document with a quoted
delimiter on standard input carries the text as written with no escaping.

## Implementation Notes

- Probed on 1.0.127 before the spec: the reading tools are `view`, `rg` and `glob`; `copilot -p`
  ignores standard input; on a resumed session the usage file and the result event are cumulative
  for the session, as is the cap; a run reads a file in an added directory and is refused one
  outside the workspace and the added set. Still unprobed: whether a prompt-mode run honours
  approvals saved for the repository.
- The job store lives under the plugin's data directory, never inside the workspace.
- If `copilot --version` moves, re-run the probes above and FR-001's frozen interfaces.

## References

- hub R-168 (roadmap item), hub ADR-014 (runtime rule)
- FR-001
- FR-002
