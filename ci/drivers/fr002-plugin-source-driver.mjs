import { join } from 'node:path';

import { INSTRUCTION_PLACEHOLDERS } from '../lib/fr002-driver-contract.mjs';
import { PluginSourceDriverImpl } from './fr001-plugin-source-driver.mjs';
import { readInstructionCommands, sentenceCounts } from './lib/fr002-subagent.mjs';

class Refusal extends Error {}

const fail = (message) => {
  throw new Refusal(message);
};

class Fr002PluginSourceDriver extends PluginSourceDriverImpl {
  #pluginRoot;

  constructor(repoRoot) {
    super(repoRoot);
    this.#pluginRoot = join(repoRoot, 'plugins', 'copilot');
  }

  #definition() {
    const found = readInstructionCommands(this.#pluginRoot);
    if (found.count === 0) fail('the plugin ships no agent definition under agents');
    if (found.count > 1) fail(`the plugin ships ${found.count} agent definitions under agents, not one`);
    return found;
  }

  async confirmSubagentInstructionCommandCarriesInstructionAlone() {
    const { commands } = this.#definition();
    if (commands.length !== 1) fail(`the definition documents ${commands.length} instruction commands, not one`);
    const [command] = commands;
    const problems = [];
    if (!command.wordValid) problems.push('its here-document word is empty or holds whitespace');
    if (!command.quoted) problems.push('its opener is not quoted, so the shell expands the body');
    if (command.delimiter !== INSTRUCTION_PLACEHOLDERS.delimiter) problems.push(`its delimiter is ${JSON.stringify(command.delimiter)}, not ${INSTRUCTION_PLACEHOLDERS.delimiter}`);
    if (!command.delimiterPresent) problems.push('no line of the block equals its delimiter');
    else if (!command.tailClean) problems.push('a non-blank line follows its delimiter line');
    if (command.body.length !== 1 || command.body[0] !== INSTRUCTION_PLACEHOLDERS.instruction) problems.push(`its body is ${JSON.stringify(command.body)}, not exactly the one line ${INSTRUCTION_PLACEHOLDERS.instruction}`);
    if (problems.length > 0) fail(`the instruction command does not carry the instruction alone: ${problems.join('; ')}`);
  }

  async confirmSubagentToldToPickDelimiter() {
    const { sentences } = this.#definition();
    if (!sentences.some(sentenceCounts)) fail('no instruction of the definition tells the subagent to choose a delimiter that differs from every line of the caller\'s instruction');
  }
}

export async function createFr002PluginSourceDriver({ repoRoot }) {
  return new Fr002PluginSourceDriver(repoRoot);
}
