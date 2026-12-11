// @vitest-environment node
//
// Reach forecast: an opt-in offline harness for real sites. Skipped unless
// REACH_HARNESS_DIR names a folder. The first run downloads the AHN blocks
// (PDOK), the terrain tiles and the 3D BAG answer for each site into that folder; later runs read
// them from there, so they are repeatable and need no network. Nothing from the
// folder belongs in the repository.
//
//   REACH_HARNESS_DIR=G:/scratch/reach npx vitest run src/test/reachSiteHarness.test.ts --silent=false
//
// REACH_HARNESS_SITES=name,name limits the run to some of HARNESS_SITES.
//
// A site under trees gets two rows per height: cover 'building' (every covered
// site counted as indoors, as before 3D BAG was asked) and cover 'trees'.
//
// It prints, per site, source and antenna height: the share of the disc in
// reach, the farthest point in reach and the sweep time on one core, and
// writes the same as JSON (REACH_HARNESS_LABEL names the file).

import fs from 'fs';
import path from 'path';
import { describe, it } from 'vitest';
import type { TerrainGrid } from '../reach/terrainGrid';
import { coverFromBuildings } from '../reach/siteCover';
import {
  siteCovered,
  siteGroundM,
  splatLosses,
  sweepLayout,
  sweepRadials,
  type SweepParams,
} from '../reach/sweep';
import { reachStats } from '../reach/paint';
import {
  ahnGrid,
  BUDGET,
  DIR,
  FREQ_MHZ,
  HARNESS_SITES,
  LABEL,
  RADIUS_M,
  rooftopM,
  siteBuildings,
  tilesGrid,
} from './helpers/reachHarnessData';

function run(grid: TerrainGrid, params: SweepParams) {
  const layout = sweepLayout(grid, params);
  const loss = new Float32Array(layout.radialCount * layout.steps);
  const t0 = performance.now();
  sweepRadials(grid, params, layout, 'full', 0, layout.radialCount, loss);
  const ms = performance.now() - t0;
  const pathLoss = splatLosses(grid, params, layout, [{ r0: 0, r1: layout.radialCount, loss }]);
  const stats = reachStats(grid.plan, pathLoss, BUDGET);
  return { ms, stats, cells: layout.radialCount * layout.steps };
}

describe.skipIf(!DIR)('reach forecast site harness (opt-in, REACH_HARNESS_DIR)', () => {
  it(
    'runs both sites at 10 m, 30 m and rooftop with both sources',
    { timeout: 1_800_000 },
    async () => {
      fs.mkdirSync(DIR, { recursive: true });
      const rows: Array<Record<string, string | number>> = [];
      const only = (process.env.REACH_HARNESS_SITES ?? '').split(',').filter(Boolean);
      for (const s of HARNESS_SITES.filter((x) => only.length === 0 || only.includes(x.name))) {
        const sources: Array<[string, TerrainGrid]> = [
          ['tiles', await tilesGrid(s)],
          ['ahn', await ahnGrid(s)],
        ];
        const roof = rooftopM(sources[1][1]);
        for (const [source, grid] of sources) {
          for (const [label, h] of [
            ['10 m', 10],
            ['30 m', 30],
            [`rooftop ${roof.toFixed(0)} m`, roof],
          ] as const) {
            const covers: Array<'building' | 'trees' | undefined> = [];
            if (!siteCovered(grid, h)) covers.push(undefined);
            else {
              const cover = coverFromBuildings(
                await siteBuildings(s),
                s.site,
                siteGroundM(grid) + h,
                grid.plan.metresPerPixel
              );
              covers.push('building', ...(cover === 'trees' ? [cover] : []));
            }
            for (const siteCover of covers) {
              const params: SweepParams = {
                site: s.site,
                radiusM: RADIUS_M,
                txHeightM: h,
                rxHeightM: 1.5,
                freqMhz: FREQ_MHZ,
                siteCover,
              };
              const { ms, stats, cells } = run(grid, params);
              rows.push({
                site: s.name,
                source,
                height: label,
                cover: siteCover ?? '',
                cellM: Number(grid.plan.metresPerPixel.toFixed(2)),
                siteGround: Number(siteGroundM(grid).toFixed(1)),
                inReachPct: Number((stats.reachable * 100).toFixed(1)),
                farthestM: Math.round(stats.farthestM),
                ms: Math.round(ms),
                samples: cells,
              });
            }
          }
        }
      }
      console.table(rows);
      fs.writeFileSync(path.join(DIR, `results-${LABEL}.json`), JSON.stringify(rows, null, 2));
    }
  );
});
