// Runs an n8n Code node script outside n8n with the few globals it uses:
// $input.all() and $('Node name').first() / .all().
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const nodeCode = (file) => readFileSync(join(root, 'nodes', file), 'utf8');
export const sample = (name) => JSON.parse(readFileSync(join(root, 'samples', name), 'utf8'));

export function runAll(file, items, refs = {}) {
  const $ = (name) => {
    if (!(name in refs)) throw new Error(`no stub for node "${name}"`);
    const list = refs[name].map((json) => ({ json }));
    return { first: () => list[0], all: () => list };
  };
  const fn = new Function('$input', '$', nodeCode(file));
  return fn({ all: () => items.map((json) => ({ json })) }, $).map((i) => i.json);
}
