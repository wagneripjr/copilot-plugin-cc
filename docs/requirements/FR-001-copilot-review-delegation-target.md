---
id: FR-001
type: Requirement
status: Approved
title: "FR-001: Copilot is a review delegation target beside Codex and Antigravity"
description: A session hands a review to the GitHub Copilot CLI through one plugin as a tracked, resumable job that leaves the workspace untouched, reads outside it only the directories the caller names, runs under a credit cap, and reports the session, model, tier, credits and tokens the engine itself reported.
derives-from: [hub:R-168]
adrs: [hub:ADR-014, ADR-001]
specs: [ci/features/FR-001-*.feature, ci/test-fr001-*.mjs]
---
# FR-001: Copilot is a review delegation target beside Codex and Antigravity

**Raised**: 2026-12-15

A Claude Code session that wants a second lens on a change has two managed targets, Codex and
Antigravity. This requirement makes the GitHub Copilot CLI (`copilot`) the third, for reviews only,
so Copilot Fusion can be tried on real reviews with every run's cost and routing on record.

## Source

Hub R-168, and the operator's rulings it carries:

- The plugin is like the Codex and the Antigravity ones, in a repository of its own and public.
- A review that names no model runs on Copilot Fusion at the tier `max`. The tier is the operator's
  user-level setting, which no run sets. A model and an effort the caller names pass through.
- The Codex plugin is a model and never a base, and a route native to the engine is preferred where
  one is better.
- Every executable is zero-dependency Node and none reaches a shell (hub ADR-014).
- A run whose caller states no credit cap is capped at 300 credits. Setup's sign-in read carries
  the engine's minimum cap of 30 credits, never 300.

The shape decisions are in ADR-001.

## Frozen interfaces

Read on `copilot` 1.0.127. The hub measured the run behaviour in a scratch repository. This
repository's session re-read the options and settings below from the installed engine's help and
found the version unchanged. If `copilot --version` reports another version, re-run the probes
ADR-001 lists before relying on any of this.

- **Headless run.** `copilot -p <prompt> --output-format json` writes one JSON event per line and
  ends with a result event that carries the session id and the exit code. Prompt mode denies any
  tool that no allow rule approves, and a deny rule wins over every allow.
- **Routing.** Fusion is the model named `fusion`, stored as `auto`. A routing event names the model
  the router chose and the tier. Fusion refuses a reasoning effort before the run starts. A pinned
  model accepts `--reasoning-effort`.
- **Tier.** The tier is the user-level setting `fusionTier` (`standard`, `high` or `max`), read with
  `copilot config fusionTier`. No option of a run sets it, and the repository-level settings file
  refuses it. `--auto-tier` is a different setting, the router's profile.
- **Spend.** `--max-ai-credits <n>` caps a run. The cap is soft: one model call can pass it before
  the engine stops. The engine's help states a minimum of 30. `--usage-output-file <file>` writes
  credits, premium requests and tokens per model and per agent when the session ends.
- **File access.** A run reads its working directory and the system temp directory.
  `--add-dir <directory>` adds a directory and also loads its `.github/skills` and `.github/agents`
  as trusted configuration. `--disallow-temp-dir` drops the temp directory, and `--allow-all-paths`
  removes the check.
- **Plan mode.** `--mode plan`. Two measured runs edited nothing in the workspace. Two runs do not
  establish that it never edits.
- **Resume.** `--resume <session-id>` continues a session headless, with its earlier turns in
  memory. `--trust-folder` is refused on a resumed session.
- **Session record.** Each session leaves a folder named by its id under the Copilot home. Its
  events file's first event carries the working directory.
- **Hooks.** User-level hooks run in every run and receive the environment of the process that
  started the engine. A repository's hooks run only in a trusted folder.
- **Typed findings.** No option types the final answer by a schema.

## Contract

1. **A review returns the engine's findings unchanged.** A review runs Copilot on the target the
   caller names and returns the engine's final answer as it arrived. The target is the uncommitted
   changes of the working tree, the changes against a base ref the caller names, or files the
   caller names. A review with no named target on a clean working tree is refused before any
   engine starts. Neither the runtime nor the forwarding subagent adds a finding, removes one,
   reorders, rewrites or answers anything of its own.
2. **A review changes nothing in the workspace it reviews.** After a review, every tracked file,
   every untracked file (ignored ones included) and the git state (HEAD, refs, index, stash) are
   as they were before it. Plan mode alone is not taken as proof of this. A review after which the
   workspace differs ends failed, and its result names what changed.
3. **A review reads outside its workspace only the directories the caller names.** A caller may
   name further directories a review may read, such as a sibling repository to verify a claim
   against. The review reads those and nothing else outside its workspace: not the temp directory,
   not any other path. A named directory that does not exist or is not a directory is refused before
   any engine starts. Clause 2 holds for every named directory as it does for the workspace. A
   follow-up reads only the directories it names itself.
4. **Every result says what ran and what it cost, from the engine's own output.** A result names
   the Copilot session id and where its record is, the model that answered, the tier when the router
   picked the model, and the credits and tokens the run spent. Each value is read from the engine's
   own output and never inferred. A value the engine did not report reads as unreported, never as
   zero and never as the value that was asked for.
5. **A named model and effort reach the engine unchanged, and its refusal reaches the caller.**
   A model and an effort the caller names are passed to the engine as written. A review that names
   no model asks for `fusion` and passes no effort of its own. What the engine refuses, such as an
   effort on Fusion, ends the job failed with the engine's own message. The plugin never sets the
   tier or any other Copilot setting.
6. **Every run carries a credit cap, and the caller can state one.** Every engine run, a resumed one
   included, is started with a credit cap. It is the caller's value when the caller states one, and
   300 otherwise. Setup's sign-in read carries the engine's minimum cap of 30 credits, never 300.
   A cap the engine refuses reaches the caller as the engine's refusal.
7. **The engine starts with nothing of the calling session's environment.** The engine process gets
   an environment the runtime builds from a fixed list of operating-system variables. No variable
   that Claude Code or the calling session set reaches the engine or a hook it runs: not the project
   directory, not the messaging token, not the plugin's own data or root.
8. **A review is a tracked job.** Every review gets a job record kept outside the workspace,
   with one terminal state: succeeded, failed or cancelled. A review can run in the background.
   Its status and result can be read later, from a later session included. Status with no job id
   lists the workspace's jobs newest first, and result with no job id shows the newest. A running
   job can be cancelled, which ends the engine process. A follow-up resumes a review by its Copilot
   session id and is a job of its own. A foreground review still running when a bound below 120
   seconds, Claude Code's default Bash timeout, passes hands back its job id and keeps running, and
   the forwarding subagent waits it out and replies with its result. The caller can state that
   bound to the runtime in the environment variable `COPILOT_PLUGIN_BOUND_MS`, in milliseconds; with
   none stated, the runtime applies its own, and its `--help` names that variable with its default.
9. **Setup reports and changes nothing.** A setup command reports whether `copilot` is installed,
   its version, whether it is signed in, and the Fusion tier. With no Fusion tier set, setup
   reports no tier. It installs nothing, signs in to nothing and changes no setting.
10. **The subagent is told apart from the other two.** The forwarding subagent's description is
   distinct from the Codex and the Antigravity ones: it names Copilot and reviews, so a session
   routes between the three on purpose.
11. **The plugin states its version.** The runtime's `--version` prints the version in the plugin's
    manifest.
12. **The runtime rule is hub ADR-014's.** The runtime is zero-dependency Node `.mjs`. Every process
    is started as an executable and an argv array. No `shell: true`, no `exec` or `execSync`, and no
    shell script in the plugin. The plugin has no runtime dependency on `agentic-sdlc`.
13. **The live proof is the item's graduation.** No suite in this repository calls the live service.
    Graduation is a review of a hub document through the installed plugin, once on the router and
    once on a pinned model, each result showing every value of clause 4. One graduation review is
    asked of the forwarding subagent, and its reply equals the runtime's output for that review; no
    suite in this repository starts Claude Code. [hub, graduation]

## Out of scope

- Coding tasks and rescue. The plugin delegates reviews only.
- Typing the findings by a schema. The engine has no option for it, and clause 1 returns its answer
  as it is.
- The engine's server mode (`--acp`) and its interactive review commands. ADR-001 records why.
- Setting, checking or defaulting the Fusion tier, and signing in or installing anything.

## Acceptance

Every check runs against a stand-in engine that replays event streams, usage files and session
records captured from a real `copilot` run on a synthetic repository, with every machine path and
identifier replaced.

- **Findings unchanged.** The result's findings text equals, byte for byte, the final answer of the
  replayed stream. The forwarding subagent's definition names one runtime command for a review,
  which carries the request as given, and tells the subagent to run it once and reply with its
  stdout unchanged.
- **Target.** Each target form reaches the engine as the caller named it. A review naming no target
  on a clean tree ends refused, and the stand-in records no start.
- **Workspace untouched.** A fingerprint of tracked content, untracked and ignored files, HEAD, refs,
  index and stash taken before and after a review is equal. A stand-in that writes a file, makes a
  commit or stages a change makes the job end failed, and its result names the change. The same
  holds for each directory the caller named.
- **Further directories.** Each directory the caller names reaches the engine once, as its real
  path, and no other directory outside the workspace does: the argv carries no `--allow-all-paths`
  and drops the temp directory. A named path that is missing or is a file ends refused, and the
  stand-in records no start. A follow-up naming no directory carries none.
- **Provenance of each value.** The session id, record location, model, tier, credits and tokens in
  a result equal the replayed engine output. A replay that omits one shows it as unreported.
- **Default model.** A review naming no model starts the engine with `--model fusion` and no
  `--reasoning-effort`.
- **Pass-through.** A named model and effort appear in the engine's argv unchanged. A replayed
  refusal ends the job failed with the engine's message verbatim.
- **Cap.** Every recorded engine run, a resumed one included, carries `--max-ai-credits` with the
  caller's value when given and 300 otherwise; setup's sign-in read carries the engine's minimum cap
  of 30 credits, never 300.
- **Environment.** The stand-in engine records its environment. Every name in it is on the runtime's
  list, and no variable set only in the caller's environment appears.
- **Job lifecycle.** A background review returns a job id at once. Status reads it running, then
  terminal. Result reads the same terminal record from a fresh process. Cancel on a live job ends the
  stand-in's process and the record reads cancelled.
- **Listing.** Status with no id lists the workspace's jobs newest first. Result with no id reads the
  newest.
- **Resume.** A follow-up naming a Copilot session id starts the engine with `--resume` and that id,
  and gets a job record of its own.
- **Bounded wait.** A foreground review still running at a bound the caller states prints its job id
  and the still-running line the forwarding subagent's definition waits on, and keeps running. The
  status and result commands that definition names read that job. With no bound stated, the
  runtime's help states a bound below 120 seconds.
- **Setup.** Setup reports installed, version, signed-in state and tier from a stand-in, and the
  stand-in records no write command. The signed-in state is the stand-in's answer to a run naming a
  model no engine offers, whatever Copilot's config file names, and that run is capped and starts
  with nothing of the calling session's environment.
- **Subagent description.** The description names Copilot and reviews, and differs from the Codex
  and the Antigravity subagents' descriptions.
- **Subagent.** The forwarding subagent's definition gives it Bash and no other tool, and tells it to
  wait out a handed-back review with the runtime's status command and reply with the result
  command's stdout unchanged.
- **Version.** `--version` prints the manifest's version.
- **Runtime rule.** A source scan finds no `shell: true`, `exec(`, `execSync(`, no `.sh` file and no
  npm dependency.

## Open for this repository

- **Probes before the spec**, each a cheap run: the names of the reading tools ADR-001's review leg
  keeps visible; whether a resumed session's cap counts the session's earlier spend; whether the
  usage file of a resumed run reports that run's spend or the session's; how the engine best
  receives the git context ADR-001's runtime collects; that a run reads a file in a named directory
  and is refused a file outside the workspace and the named set.
- **Fixture capture costs credits.** Recording the replayed shapes needs one real run on the router
  at `max` and one on a pinned model. That spend is the operator's call at the spec step.
