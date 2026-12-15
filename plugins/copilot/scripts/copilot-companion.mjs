#!/usr/bin/env node
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readManifestVersion } from './lib/manifest.mjs';
import { helpText } from './lib/bound.mjs';
import { runReview } from './lib/review.mjs';
import { formatSetup, runSetup } from './lib/setup.mjs';

const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const commands = {
  '--version': () => `${readManifestVersion(pluginRoot)}\n`,
  '--help': () => helpText(),
  '-h': () => helpText(),
  setup: async (args) => formatSetup(await runSetup({ source: process.env, cwd: process.cwd() }), { json: args.includes('--json') }),
  review: (args) => runReview({ args, source: process.env, cwd: process.cwd() }),
};

async function main(argv) {
  const handler = commands[argv[0] ?? '--help'];
  if (!handler) {
    process.stderr.write(`unknown command ${JSON.stringify(argv[0])}; run with --help\n`);
    return 2;
  }
  try {
    process.stdout.write(await handler(argv.slice(1)));
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
