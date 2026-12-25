// Every chart with a time axis must go through a wrapper of components/charts
// (ZoomableChart, ZoomableBinChart, ExpandableChart), which draws the events of
// the Event log on it. A chart outside one, or one that passes `marks={null}`,
// must be listed here with the reason. A new time chart that skips the wrappers
// fails this test.

import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const WRAPPERS = new Set(['ZoomableChart', 'ZoomableBinChart', 'ExpandableChart']);
/** Modules whose charts are drawn by hand; their parts must be in a wrapper too. */
const HAND_DRAWN = /(mynode\/charts|charts\/useChartSize|\.\/useChartSize)$/;

/** `marks={null}`: file, how many, why. */
const WITHOUT_MARKS: Record<string, [count: number, reason: string]> = {
  'components/ChannelHopWidthChart.tsx': [1, 'Pie: shares, no time axis'],
  'components/MeshRelayDetail.tsx': [1, 'Receptions per hop count, no time axis'],
  'components/MeshTrendsHistoricalPanel.tsx': [
    2,
    'Path hash width and busiest channels: totals, no time axis',
  ],
  'components/PacketFeedStatsPanel.tsx': [1, 'Ranked bar lists, no time axis'],
  'components/MeshAdvertsPanel.tsx': [1, 'Mesh Health scatter: marks come in a later phase'],
  'components/NewNodesSection.tsx': [1, 'Mesh Health bars: marks come in a later phase'],
  'components/charts/ZoomableChart.tsx': [1, 'The large panel: marks come in a later phase'],
  'components/charts/ZoomableBinChart.tsx': [1, 'The large panel: marks come in a later phase'],
};

/** Charts outside a wrapper: file, why. */
const OUTSIDE: Record<string, string> = {
  'los/LineOfSightPanel.tsx': 'Height over distance, no time axis',
  'components/lanObservers/LanSignal.tsx': 'RSSI against SNR, no time axis',
  'components/charts/ResponsiveContainer.tsx': 'The shared container itself',
};

interface Scan {
  /** Charts that are not inside a wrapper. */
  bypasses: string[];
  /** Number of `marks={null}`. */
  nulls: number;
}

function scanCharts(source: string): Scan {
  const file = ts.createSourceFile(
    'x.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  /** Names of chart elements: from recharts, our container, or drawn by hand. */
  const chartNames = new Set<string>();
  let sized = false;
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const from = (statement.moduleSpecifier as ts.StringLiteral).text;
    const named = statement.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named) || statement.importClause?.isTypeOnly) continue;
    for (const { name, propertyName, isTypeOnly } of named.elements) {
      if (isTypeOnly) continue;
      const original = (propertyName ?? name).text;
      if (from === 'recharts' && /(Chart|ResponsiveContainer)$/.test(original)) {
        chartNames.add(name.text);
      }
      if (/charts\/ResponsiveContainer$/.test(from)) chartNames.add(name.text);
      if (HAND_DRAWN.test(from) && /Chart$/.test(original)) chartNames.add(name.text);
      if (HAND_DRAWN.test(from) && original === 'useChartSize') sized = true;
    }
  }

  const tagOf = (node: ts.Node): string | null =>
    ts.isJsxElement(node)
      ? node.openingElement.tagName.getText(file)
      : ts.isJsxSelfClosingElement(node)
        ? node.tagName.getText(file)
        : null;
  const inWrapper = (node: ts.Node): boolean => {
    for (let at = node.parent; at; at = at.parent) {
      if (WRAPPERS.has(tagOf(at) ?? '')) return true;
    }
    return false;
  };
  const componentOf = (node: ts.Node): string | null => {
    let name: string | null = null;
    for (let at: ts.Node | undefined = node; at; at = at.parent) {
      if (ts.isFunctionDeclaration(at) && at.name) name = at.name.text;
      if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name) && /^[A-Z]/.test(at.name.text)) {
        name = at.name.text;
      }
    }
    return name;
  };

  let nulls = 0;
  /** Uses of each element name, and whether every one is inside a wrapper. */
  const wrapped = new Map<string, boolean>();
  const loose: { tag: string; component: string | null }[] = [];
  const visit = (node: ts.Node): void => {
    const tag = tagOf(node);
    if (tag) {
      const inside = inWrapper(node);
      wrapped.set(tag, (wrapped.get(tag) ?? true) && inside);
      if (chartNames.has(tag) && !inside) loose.push({ tag, component: componentOf(node) });
    }
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText(file) === 'marks' &&
      node.initializer &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression?.kind === ts.SyntaxKind.NullKeyword
    ) {
      nulls += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  // A part of the same file is fine when the wrapper is around the part.
  const bypasses = loose
    .filter(({ component }) => !(component && wrapped.get(component)))
    .map(({ tag, component }) => `${component ?? '?'}: <${tag}>`);
  if (sized && ![...WRAPPERS].some((name) => wrapped.has(name))) bypasses.push('useChartSize');
  return { bypasses, nulls };
}

describe('event marks reach every time chart', () => {
  const files = globSync('**/*.tsx', { cwd: SRC })
    .map((path) => path.replace(/\\/g, '/'))
    .filter((path) => !path.startsWith('test/'));
  const scans = new Map(
    files.map((path) => [path, scanCharts(readFileSync(resolve(SRC, path), 'utf8'))])
  );

  it('has no chart outside the wrappers', () => {
    const bypassing = Object.fromEntries(
      [...scans]
        .filter(([path, s]) => s.bypasses.length > 0 && !(path in OUTSIDE))
        .map(([path, s]) => [path, s.bypasses])
    );
    expect(bypassing).toEqual({});
  });

  it('knows why each chart without marks has none', () => {
    const found = Object.fromEntries(
      [...scans].filter(([, s]) => s.nulls > 0).map(([path, s]) => [path, s.nulls])
    );
    expect(found).toEqual(
      Object.fromEntries(Object.entries(WITHOUT_MARKS).map(([path, [count]]) => [path, count]))
    );
  });

  it('lists no exception that is not needed any more', () => {
    const unused = Object.keys(OUTSIDE).filter((path) => !scans.get(path)?.bypasses.length);
    expect(unused).toEqual([]);
  });

  it('catches a chart beside a wrapper, in a part of its own, or drawn by hand', () => {
    const imports = `import { LineChart } from 'recharts';\nimport { ZoomableChart } from './charts/ZoomableChart';\n`;
    const scan = (code: string) => scanCharts(imports + code).bypasses;
    expect(scan(`const A = () => <ZoomableChart>{() => <LineChart />}</ZoomableChart>;`)).toEqual(
      []
    );
    expect(
      scan(
        `function P() { return <LineChart />; }\nconst A = () => <ZoomableChart><P /></ZoomableChart>;`
      )
    ).toEqual([]);
    expect(scan(`const A = () => <><ZoomableChart /><LineChart /></>;`)).toEqual([
      'A: <LineChart>',
    ]);
    expect(
      scan(
        `function P() { return <LineChart />; }\nconst A = () => <><P /><ZoomableChart><P /></ZoomableChart></>;`
      )
    ).toEqual(['P: <LineChart>']);
    expect(
      scanCharts(`import { useChartSize } from './charts/useChartSize';\nconst A = () => <svg />;`)
        .bypasses
    ).toEqual(['useChartSize']);
  });
});
