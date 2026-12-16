const VALUED = { '--model': 'model', '--effort': 'effort', '--cap': 'cap' };

function valueOf(args, i) {
  const value = args[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${args[i]} needs a value`);
  return value;
}

export function parseReviewArgs(args) {
  const parsed = { target: { kind: 'uncommitted' }, model: null, effort: null, cap: null, directories: [], background: false, instruction: false };
  let targetFlags = 0;
  const named = (target) => {
    targetFlags += 1;
    if (targetFlags > 1 && !(target.kind === 'named-files' && parsed.target.kind === 'named-files')) {
      throw new Error('a review takes one target: --uncommitted, --base <ref> or --file <path>');
    }
    parsed.target = target;
  };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--uncommitted') {
      named({ kind: 'uncommitted' });
      continue;
    }
    if (flag === '--background') {
      parsed.background = true;
      continue;
    }
    if (flag === '--instruction-stdin') {
      parsed.instruction = true;
      continue;
    }
    if (flag === '--base') {
      const ref = valueOf(args, i);
      if (ref.startsWith('-')) throw new Error(`base ref ${JSON.stringify(ref)} cannot start with a dash`);
      named({ kind: 'base-ref', ref });
      i += 1;
      continue;
    }
    if (flag === '--file') {
      const path = valueOf(args, i);
      named({ kind: 'named-files', files: [...(parsed.target.files ?? []), path] });
      i += 1;
      continue;
    }
    if (flag === '--add-dir') {
      parsed.directories.push(valueOf(args, i));
      i += 1;
      continue;
    }
    const field = VALUED[flag];
    if (!field) throw new Error(`unknown review option ${JSON.stringify(flag)}`);
    parsed[field] = valueOf(args, i);
    i += 1;
  }
  return parsed;
}
