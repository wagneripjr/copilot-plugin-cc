---
type: Readme
title: copilot-plugin-cc
description: A Claude Code plugin that makes GitHub Copilot a review delegation target beside Codex and Antigravity, with tracked, resumable jobs that report their model, tier and spend.
---
# copilot-plugin-cc

A Claude Code plugin marketplace with one plugin, `copilot`. The plugin hands a review to the GitHub
Copilot CLI (`copilot`) and gets back a tracked, resumable job: a second lens from a different
engine than Claude, with the model that answered, the Fusion tier and the credits and tokens spent
read from the engine's own output.

## Requirements

- Claude Code with plugin support
- The GitHub Copilot CLI `copilot`, signed in. It was measured on 1.0.127.
- Node.js. The runtime has no npm dependencies.

## Install

```bash
claude plugin marketplace add wagneripjr/copilot-plugin-cc
claude plugin install copilot@copilot-plugin-cc
```

Then run the setup command once to see that Copilot is installed, its version, whether it is signed
in and its Fusion tier.

## Usage

The runtime is `plugins/copilot/scripts/copilot-companion.mjs`. Inside Claude Code, the `copilot-review`
subagent runs it for you: hand it a review request and it replies with the runtime's output unchanged.

| Command | What it does |
| --- | --- |
| `setup [--json]` | Reports Copilot installed, its version, sign-in state and Fusion tier. |
| `review [--uncommitted \| --base <ref> \| --file <path>] [--add-dir <dir>] [--model <name>] [--effort <level>] [--cap <credits>] [--background] [--instruction-stdin]` | Reviews the target and returns the engine's final answer. Defaults to uncommitted changes. |
| `status [<job-id>] [--json]` | Reads one job's state, or lists this workspace's jobs. |
| `result [<job-id>] [--json]` | Reads a finished job's findings, session, model, tier, credits and tokens. |
| `follow-up --session <session-id> [--add-dir <dir>] [--cap <credits>] [--background] [--instruction-stdin]` | Resumes a named Copilot session as a job of its own. |
| `cancel <job-id>` | Ends the engine and the worker the job recorded; the job reads cancelled. |
| `--version` | Prints the plugin version. |

A foreground review waits up to a bound, 100 seconds by default and set in milliseconds by
`COPILOT_PLUGIN_BOUND_MS`. A review still running then is handed back as a job, and `status` and
`result` read it.

`--instruction-stdin` on `review` and `follow-up` reads the caller's instruction from standard input and
puts it in the prompt as written, under its own heading. An instruction with no text, or with a NUL
character, is refused before any job or engine exists. In a shell, pass it through a quoted here-document:

```bash
node plugins/copilot/scripts/copilot-companion.mjs review --uncommitted --instruction-stdin <<'INSTRUCTION'
Focus on error handling in the retry loop.
INSTRUCTION
```

## Guarantees

- One `copilot -p` process per turn and no server. A follow-up resumes with `--resume <session-id>`.
- A review is read-only: plan mode, reading tools only, shell, write, memory and URL denied. The
  workspace is fingerprinted before and after, and a job whose workspace moved keeps its findings
  and report and carries a warning naming what differs, shown by `result` and `status` too.
- Outside the workspace, a review reads only the directories the caller names with `--add-dir`.
- With no model named, the run uses `--model fusion` and no effort. Every run carries a credit cap.
- The engine's environment is an allowlist: no Claude session variable and no token reaches it.
- Every reported value comes from the engine's own output. A value it does not report reads as
  unreported.

## Repository

- `plugins/copilot/` is the plugin: its manifest, the forwarding subagent and the runtime.
- `docs/` holds the vision, the requirements, the ADRs and the traceability matrix.
- `ci/` holds the executable specifications and their drivers. No suite calls the live Copilot service.

## License

MIT. See [LICENSE](LICENSE).
