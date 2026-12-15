const VALUED = { '--model': 'model', '--effort': 'effort', '--cap': 'cap' };

export function parseReviewArgs(args) {
  const parsed = { target: { kind: 'uncommitted' }, model: null, effort: null, cap: null };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--uncommitted') continue;
    const field = VALUED[flag];
    if (!field) throw new Error(`unknown review option ${JSON.stringify(flag)}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    parsed[field] = value;
    i += 1;
  }
  return parsed;
}
