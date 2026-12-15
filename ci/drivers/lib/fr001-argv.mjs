export function isOption(token) {
  return typeof token === 'string' && token.length > 1 && token.startsWith('-');
}

export function occurrences(argv, name) {
  let count = 0;
  for (const token of argv) {
    if (token === `--${name}` || token.startsWith(`--${name}=`)) count += 1;
  }
  return count;
}

export function valuesOf(argv, name, { single = false } = {}) {
  const values = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith(`--${name}=`)) {
      values.push(token.slice(name.length + 3));
      continue;
    }
    if (token !== `--${name}`) continue;
    if (single) {
      if (i + 1 < argv.length) values.push(argv[i + 1]);
      continue;
    }
    for (let j = i + 1; j < argv.length; j += 1) {
      if (isOption(argv[j])) break;
      values.push(argv[j]);
    }
  }
  return values;
}

export function listOf(argv, name) {
  return valuesOf(argv, name).flatMap((value) => value.split(/[,\s]+/)).filter(Boolean);
}

export function promptOf(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if ((argv[i] === '-p' || argv[i] === '--prompt') && i + 1 < argv.length) return argv[i + 1];
    if (argv[i].startsWith('--prompt=')) return argv[i].slice('--prompt='.length);
  }
  return null;
}

export function carries(argv, name) {
  return occurrences(argv, name) > 0;
}
