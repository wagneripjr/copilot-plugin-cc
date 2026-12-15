//status: Approved
// sdlc-proves: FR-001
import { runFeatures } from './lib/feature-runner.mjs';
import { SCENARIO_TIMEOUT_MS } from './lib/fr001-driver-contract.mjs';
import { FR001_FEATURES, REPO_ROOT, SPAWN_FREE, createWorld } from './lib/fr001-dsl.mjs';
import { fr001Steps } from './lib/fr001-steps.mjs';

const counts = await runFeatures({
  root: REPO_ROOT,
  features: FR001_FEATURES,
  bindings: fr001Steps,
  createWorld,
  select: (scenario) => !scenario.tags.includes(SPAWN_FREE),
  concurrency: 4,
  timeoutMs: SCENARIO_TIMEOUT_MS,
});
process.exitCode = counts.failed + counts.errored === 0 ? 0 : 1;
