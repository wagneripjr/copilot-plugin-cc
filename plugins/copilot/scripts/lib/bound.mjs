export const DEFAULT_BOUND_MS = 100_000;
export const BOUND_VARIABLE = 'COPILOT_PLUGIN_BOUND_MS';

export function boundFromEnvironment(environment) {
  const stated = environment[BOUND_VARIABLE];
  if (stated === undefined || stated === '') return DEFAULT_BOUND_MS;
  if (!/^[1-9]\d*$/.test(stated)) {
    throw new Error(`${BOUND_VARIABLE} must be a positive whole number of milliseconds, got ${JSON.stringify(stated)}`);
  }
  return Number(stated);
}

export function helpText() {
  return [
    'copilot-companion: delegate a review to GitHub Copilot as a tracked job',
    '',
    'Usage: copilot-companion <command> [options]',
    '',
    'Commands:',
    '  setup [--json]',
    '  review [--uncommitted | --base <ref> | --file <path>] [--add-dir <dir>] [--model <name>] [--effort <level>] [--cap <credits>] [--background] [--instruction-stdin]',
    '  status [<job-id>] [--json]',
    '  result [<job-id>] [--json]',
    '  cancel <job-id>',
    '  follow-up --session <session-id> [--add-dir <dir>] [--cap <credits>] [--background] [--instruction-stdin]',
    '',
    'Options:',
    '  --version  print the plugin version',
    '  --help     print this help',
    '',
    'Environment:',
    `  ${BOUND_VARIABLE}  foreground wait in milliseconds (default ${DEFAULT_BOUND_MS}, which is ${DEFAULT_BOUND_MS / 1000} seconds)`,
    '',
  ].join('\n');
}
