const NAMES = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'COPILOT_HOME'];
const PREFIXES = ['LC_'];

export function buildEngineEnvironment(source) {
  const environment = {};
  for (const [name, value] of Object.entries(source)) {
    if (typeof value !== 'string') continue;
    if (NAMES.includes(name) || PREFIXES.some((prefix) => name.startsWith(prefix))) environment[name] = value;
  }
  return environment;
}
