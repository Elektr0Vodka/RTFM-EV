/**
 * The image build copies only frontend/ before it type-checks and bundles, so a
 * static import of a file outside frontend/ passes in a full checkout and then
 * fails that build. Shared fixtures are read with readFileSync when a test runs.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const FRONTEND = resolve(SRC, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

/** Module paths of `import ... from '<path>'`, `import '<path>'` and `import('<path>')`. */
function importedPaths(source: string): string[] {
  const pattern = /(?:\bfrom\s+|\bimport\s+|\bimport\(\s*)(['"])(\.{1,2}\/[^'"\n]+)\1/g;
  return [...source.matchAll(pattern)].map((match) => match[2]);
}

describe('frontend sources', () => {
  it('import nothing from outside frontend/', () => {
    const outside: string[] = [];
    for (const file of sourceFiles(SRC)) {
      // This file holds such imports as text, in the examples below.
      if (file === __filename) continue;
      for (const path of importedPaths(readFileSync(file, 'utf-8'))) {
        const target = resolve(dirname(file), path);
        if (target !== FRONTEND && !target.startsWith(FRONTEND + sep)) {
          outside.push(`${relative(FRONTEND, file)} imports ${path}`);
        }
      }
    }
    expect(outside).toEqual([]);
  });

  it('finds an import that leaves frontend/', () => {
    expect(importedPaths("import x from '../../../tests/fixtures/a.json';")).toEqual([
      '../../../tests/fixtures/a.json',
    ]);
    expect(importedPaths("const x = await import('../../../tests/a');")).toEqual([
      '../../../tests/a',
    ]);
    expect(importedPaths("readFileSync(resolve(__dirname, '../../../tests/a.json'))")).toEqual([]);
  });
});
