//status: Draft
// sdlc-proves: FR-002
import { runFeatures } from './lib/feature-runner.mjs';
import { SCENARIO_TIMEOUT_MS } from './lib/fr001-driver-contract.mjs';
import { FR002_FEATURES, REPO_ROOT, createWorld } from './lib/fr002-dsl.mjs';
import { fr002Steps } from './lib/fr002-steps.mjs';

const counts = await runFeatures({
  root: REPO_ROOT,
  features: FR002_FEATURES,
  bindings: fr002Steps,
  createWorld,
  concurrency: 4,
  timeoutMs: SCENARIO_TIMEOUT_MS,
});
process.exitCode = counts.failed + counts.errored === 0 ? 0 : 1;
