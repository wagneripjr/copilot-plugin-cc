import { startEngine } from './engine-process.mjs';

const SIGN_IN_PROBE_MODEL = 'copilot-plugin-sign-in-probe-no-such-model';
const SIGN_IN_PROBE_CAP = '30';
const SIGNED_OUT_TEXT = 'No authentication information found';
const VERSION_PATTERN = /\d+\.\d+\.\d+/;

function versionOf(read) {
  return read.exitCode === 0 ? read.stdout.match(VERSION_PATTERN)?.[0] ?? null : null;
}

function tierOf(read) {
  if (read.exitCode !== 0) return null;
  const tier = read.stdout.trim();
  return tier === '' ? null : tier;
}

function namesProbeModel(line) {
  try {
    const event = JSON.parse(line);
    return event.type === 'session.error' && String(event.data?.message ?? '').includes(SIGN_IN_PROBE_MODEL);
  } catch {
    return false;
  }
}

function signedInOf(read) {
  if (read.stdout.includes(SIGNED_OUT_TEXT) || read.stderr.includes(SIGNED_OUT_TEXT)) return false;
  return read.stdout.split('\n').some(namesProbeModel) ? true : null;
}

export async function runSetup({ source, cwd, engine = startEngine }) {
  const start = (argv) => engine({ argv, source, cwd });
  const version = await start(['--version']);
  if (!version.started) return { installed: false, version: null, signedIn: null, fusionTier: null };
  const [tier, signIn] = await Promise.all([
    start(['config', 'fusionTier']),
    start(['-p', 'sign-in check', '--model', SIGN_IN_PROBE_MODEL, '--max-ai-credits', SIGN_IN_PROBE_CAP, '--output-format', 'json']),
  ]);
  return { installed: true, version: versionOf(version), signedIn: signedInOf(signIn), fusionTier: tierOf(tier) };
}

export function formatSetup(report, { json }) {
  if (json) return `${JSON.stringify(report)}\n`;
  if (!report.installed) return 'Copilot: not installed\n';
  const signedIn = report.signedIn === null ? 'unreported' : report.signedIn ? 'yes' : 'no';
  return [
    'Copilot: installed',
    `Version: ${report.version ?? 'unreported'}`,
    `Signed in: ${signedIn}`,
    `Fusion tier: ${report.fusionTier ?? 'none set'}`,
    '',
  ].join('\n');
}
