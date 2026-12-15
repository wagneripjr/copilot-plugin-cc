const FUSION = 'fusion';
const DEFAULT_CAP = '300';
const READING_TOOLS = ['view', 'rg', 'glob'];
const DENIED_TOOLS = ['shell', 'write', 'memory', 'url'];

export function buildEngineArgv({ prompt, model, effort, cap, directories = [] }) {
  const argv = [
    '-p', prompt,
    '--output-format', 'json',
    '--mode', 'plan',
    '--available-tools', ...READING_TOOLS,
    ...DENIED_TOOLS.flatMap((tool) => ['--deny-tool', tool]),
    '--disallow-temp-dir',
    ...directories.flatMap((directory) => ['--add-dir', directory]),
    '--model', model ?? FUSION,
    '--max-ai-credits', cap ?? DEFAULT_CAP,
  ];
  if (effort !== null) argv.push('--reasoning-effort', effort);
  return argv;
}

export function withUsageFile(argv, path) {
  return [...argv, '--usage-output-file', path];
}
