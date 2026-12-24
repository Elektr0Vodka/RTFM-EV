/* global console, process */
// Start a new own buddy from the template preset.
//
//   cd frontend
//   npm run buddies:new -- <id> "<Name>"
//
// It only writes src/buddy/own/presets/<id>.json and prints what is left to
// do. See docs/features/making-a-buddy.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const presets = path.resolve(here, '../../src/buddy/own/presets');
const [id, name] = process.argv.slice(2);

if (!id || !/^[a-z][a-z0-9-]{0,23}$/.test(id) || !name || name.length > 24) {
  console.error('Usage: npm run buddies:new -- <id> "<Name>"');
  console.error('  id: lower-case letters, digits and "-", starts with a letter, at most 24');
  console.error('  name: at most 24 characters');
  process.exit(1);
}
const target = path.join(presets, `${id}.json`);
if (fs.existsSync(target)) {
  console.error(`${target} exists already.`);
  process.exit(1);
}
const preset = JSON.parse(fs.readFileSync(path.join(presets, '_template.json'), 'utf8'));
fs.writeFileSync(target, JSON.stringify({ ...preset, id, name }, null, 2) + '\n');

console.log(`Wrote ${path.relative(process.cwd(), target)}. Next:`);
console.log(`  1. Edit the preset: options, voice, habits (docs/features/making-a-buddy.md).`);
console.log(
  `  2. Add '${id}' with its name to src/buddy/own/evIds.ts and an entry to EV_CHARACTERS in evCharacters.ts.`
);
console.log(`  3. Look at it: npm run buddies`);
console.log(
  `  4. Lines in his own words (optional): buddy_<line>__${id} in en.json, nl.json, de.json.`
);
console.log(`  5. Check: npx vitest run src/test/evPresets.test.ts && npm run buddies:check`);
