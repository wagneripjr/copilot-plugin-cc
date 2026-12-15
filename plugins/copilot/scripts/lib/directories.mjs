import { realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

function refusalFor(path, cwd) {
  let real;
  try {
    real = realpathSync(resolve(cwd, path));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return { reason: `${path} does not exist` };
    return { reason: `${path} cannot be read: ${error.message}` };
  }
  if (!statSync(real).isDirectory()) return { reason: `${path} is not a directory` };
  return { real };
}

export function resolveDirectories(paths, cwd) {
  const reals = [];
  const refused = [];
  for (const path of paths) {
    const { real, reason } = refusalFor(path, cwd);
    if (reason) refused.push(reason);
    else if (!reals.includes(real)) reals.push(real);
  }
  if (refused.length > 0) throw new Error(`a directory the review was to read cannot be used: ${refused.join('; ')}`);
  return reals;
}
