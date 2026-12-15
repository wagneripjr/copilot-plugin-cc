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

The repository is at the requirement stage: the plugin is not built yet, and there is nothing to
install. The contract is FR-001 and the shape decision is ADR-001, both under `docs/`.

## Requirements

- Claude Code with plugin support
- The GitHub Copilot CLI `copilot`, signed in. It was measured on 1.0.127.
- Node.js. The runtime will have no npm dependencies.

## Repository

- `plugins/copilot/` is the plugin. It holds only its manifest so far.
- `docs/` holds the vision, the requirements, the ADRs and the traceability matrix.

## License

MIT. See [LICENSE](LICENSE).
