import { spawn } from 'node:child_process';
import { buildEngineEnvironment } from './engine-env.mjs';

const ENGINE = 'copilot';
const DEFAULT_TIMEOUT_MS = 30_000;

export function startEngine({ argv, source, cwd, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  return new Promise((resolve) => {
    const result = { started: true, exitCode: null, signal: null, stdout: '', stderr: '', timedOut: false };
    const child = spawn(ENGINE, argv, { cwd, env: buildEngineEnvironment(source), stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      result.timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      result.stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      result.stderr += chunk;
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({ ...result, started: false, error: error.code ?? error.message });
    });
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer);
      resolve({ ...result, exitCode, signal });
    });
  });
}
