import { chmod, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import { InstrumentError } from '../../lib/feature-runner.mjs';
import { ENGINE_CONFIG_KINDS } from '../../lib/fr001-driver-contract.mjs';

const STAND_IN_MODULE = new URL('./fr001-stand-in.mjs', import.meta.url);
const CONFIG_FIXTURES = Object.freeze({ 'names-user': 'fr001-config-signed-in.json', 'names-none': 'fr001-config-fresh-home.json' });

export class StandIn {
  #dir;
  #fixtures;
  #copilotHome;

  constructor({ dir, fixtures, copilotHome }) {
    this.#dir = dir;
    this.#fixtures = fixtures;
    this.#copilotHome = copilotHome;
  }

  get dir() {
    return this.#dir;
  }

  get executable() {
    return join(this.#dir, 'copilot');
  }

  async #writeAtomic(path, text) {
    const temporary = join(this.#dir, 'control', `.${randomBytes(6).toString('hex')}.tmp`);
    await writeFile(temporary, text);
    await rename(temporary, path);
  }

  async install(state) {
    await mkdir(join(this.#dir, 'control', 'release'), { recursive: true });
    await mkdir(join(this.#dir, 'records'), { recursive: true });
    await this.#writeAtomic(join(this.#dir, 'control', 'state.json'), JSON.stringify({ ...state, fixtures: this.#fixtures }));
    const launcher = `#!/usr/bin/env node\nimport(${JSON.stringify(pathToFileURL(STAND_IN_MODULE.pathname).href)}).then((module) => module.main(${JSON.stringify(this.#dir)})).catch((error) => {\n  process.stderr.write(String((error && error.stack) || error) + '\\n');\n  process.exitCode = 70;\n});\n`;
    await writeFile(this.executable, launcher);
    await chmod(this.executable, 0o755);
  }

  async remove() {
    await rm(this.executable, { force: true });
  }

  async program(script) {
    await this.#writeAtomic(join(this.#dir, 'control', 'next-script.json'), JSON.stringify(script));
  }

  async setDefault(script) {
    await this.#writeAtomic(join(this.#dir, 'control', 'default-script.json'), JSON.stringify(script));
  }

  async leaveConfig(kind) {
    if (!ENGINE_CONFIG_KINDS.includes(kind)) throw new InstrumentError(`the stand-in has no engine config kind "${kind}"`);
    await mkdir(this.#copilotHome, { recursive: true });
    await copyFile(join(this.#fixtures, CONFIG_FIXTURES[kind]), join(this.#copilotHome, 'config.json'));
  }

  async release(pid) {
    await writeFile(join(this.#dir, 'control', 'release', String(pid)), '');
  }

  async runs() {
    let names;
    try {
      names = await readdir(join(this.#dir, 'records'));
    } catch {
      return [];
    }
    const runs = [];
    for (const name of names.filter((entry) => entry.endsWith('.json') && !entry.startsWith('.')).sort()) {
      try {
        runs.push(JSON.parse(await readFile(join(this.#dir, 'records', name), 'utf8')));
      } catch {
        continue;
      }
    }
    return runs;
  }
}
