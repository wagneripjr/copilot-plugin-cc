import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readManifestVersion } from './manifest.mjs';

function pluginWith(manifestText) {
  const root = mkdtempSync(join(tmpdir(), 'manifest-unit-'));
  mkdirSync(join(root, '.claude-plugin'));
  if (manifestText !== null) writeFileSync(join(root, '.claude-plugin', 'plugin.json'), manifestText);
  return root;
}

test('reads the version from the manifest beside the scripts folder', () => {
  const root = pluginWith(JSON.stringify({ name: 'copilot', version: '7.8.9' }));
  try {
    assert.equal(readManifestVersion(root), '7.8.9');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a manifest that holds no version', () => {
  const root = pluginWith(JSON.stringify({ name: 'copilot' }));
  try {
    assert.throws(() => readManifestVersion(root), /version/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a missing manifest', () => {
  const root = pluginWith(null);
  try {
    assert.throws(() => readManifestVersion(root), /plugin\.json/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
