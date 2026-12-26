// The large panel behind the "+" of a chart has a Share button, and LAN observer data may
// not leave the app. So every chart wrapper in the folders that draw it says panel={false}.

import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = resolve(__dirname, '../components');
const WRAPPER = /<(ZoomableChart|ZoomableBinChart|ExpandableChart)\b[^]*?\n\s*>/g;
/** Charts of our own radio that open their own panel or share something. */
const SHARING =
  /from '[^']*(SnmpSeriesChart|ChartExpand|MeshTrends\w*|share\/[^']*|ShareCardDialog)'/;

const files = globSync('{lanObservers,lanPackets,viewpoint}/**/*.{ts,tsx}', { cwd: COMPONENTS });
const sources = files.map((path) => ({
  path: path.replace(/\\/g, '/'),
  text: readFileSync(resolve(COMPONENTS, path), 'utf8'),
}));

describe('charts of LAN observer data', () => {
  it('have no panel to share from', () => {
    const charts = sources.flatMap(({ path, text }) =>
      [...text.matchAll(WRAPPER)].map(([tag]) => ({ path, closed: /\bpanel=\{false\}/.test(tag) }))
    );
    expect(charts.filter(({ closed }) => !closed)).toEqual([]);
    expect(charts.map(({ path }) => path).sort()).toEqual([
      'lanObservers/LanTimeChart.tsx',
      'viewpoint/ViewpointTrafficChart.tsx',
    ]);
  });

  // "Mark this moment" would fill in an observer's key in an event of our own.
  it('only draw events, and make none', () => {
    const marks = sources.flatMap(({ path, text }) =>
      [...text.matchAll(/\bmarks=\{\{[^]*?\}\}/g)].map(([tag]) => ({ path, tag }))
    );
    expect(marks).toHaveLength(2);
    expect(marks.filter(({ tag }) => !/\bdrawOnly: true\b/.test(tag))).toEqual([]);
  });

  it('do not come from a component that shares', () => {
    expect(sources.filter(({ text }) => SHARING.test(text)).map(({ path }) => path)).toEqual([]);
  });
});
