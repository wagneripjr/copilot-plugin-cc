import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readManifestVersion(pluginRoot) {
  const path = join(pluginRoot, '.claude-plugin', 'plugin.json');
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read the plugin manifest at ${path}: ${error.message}`);
  }
  if (typeof manifest.version !== 'string' || manifest.version === '') {
    throw new Error(`the plugin manifest at ${path} holds no version`);
  }
  return manifest.version;
}
