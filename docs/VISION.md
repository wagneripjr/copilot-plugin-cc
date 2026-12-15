---
type: Vision
title: Vision
description: GitHub Copilot becomes a review delegation target for Claude Code sessions beside Codex and Antigravity, so Copilot Fusion can be tried as a second lens with every run's model, tier and spend on record.
---
# Vision

## Purpose

A Claude Code session has two managed delegation targets, Codex and Antigravity, each through its
own plugin, with tracked jobs, background runs, status, result, cancel and resume. GitHub Copilot is
reached only by a raw CLI call from the model's shell. That leaves no job record, no proof of what
ran, and no account of what the run cost.

This plugin gives the Copilot CLI (`copilot`) the same footing for reviews. Copilot Fusion routes a
prompt to a model of its own choosing, and at its highest tier it answers with a different engine
than Claude, GPT through Codex, or Gemini through Antigravity. That is what a review's second lens
needs, and its price is high enough that every run must say what it spent.

## Target users

- **The operator**, who wants Copilot Fusion tried in reviews and who sets its tier.
- **Claude Code sessions.** A session that wants a second lens chooses between this plugin, the
  Codex one and the Antigravity one on purpose.

## Success criteria

- A review runs Copilot on the target the caller names, returns the engine's findings unchanged and
  leaves the reviewed workspace exactly as it found it.
- Every run is a tracked job whose session, model, tier, credits and tokens are read back from the
  engine's own output after it ends, including from a later session.
- No run spends without a cap.
- The plugin ships standalone, as zero-dependency Node with no shell. It installs nothing into
  Copilot and changes none of its settings.
