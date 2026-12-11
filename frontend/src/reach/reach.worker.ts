// Reach forecast worker: runs the sweep (sweep.ts) for a range of bearings.
// It never touches the network or the radio; the terrain grid comes from the
// page in the first message and stays here for the passes that follow.

import { sweepRadials, type SweepLayout, type SweepMode, type SweepParams } from './sweep';
import type { GridPlan, TerrainGrid } from './terrainGrid';

export type ReachWorkerRequest =
  | { type: 'grid'; plan: GridPlan; elev: Float32Array; ground?: Float32Array }
  | {
      type: 'run';
      id: number;
      params: SweepParams;
      layout: SweepLayout;
      mode: SweepMode;
      r0: number;
      r1: number;
    };

export type ReachWorkerReply =
  | { type: 'progress'; id: number; done: number }
  | { type: 'done'; id: number; r0: number; r1: number; loss: Float32Array }
  | { type: 'error'; id: number; message: string };

let grid: TerrainGrid | null = null;

const post = (msg: ReachWorkerReply, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = (event: MessageEvent<ReachWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'grid') {
    grid = { plan: msg.plan, elev: msg.elev, ground: msg.ground };
    return;
  }
  try {
    if (!grid) throw new Error('no terrain grid');
    const { id, params, layout, mode, r0, r1 } = msg;
    const loss = new Float32Array((r1 - r0) * layout.steps);
    // About 20 progress messages per run.
    const every = Math.max(1, Math.floor((r1 - r0) / 20));
    sweepRadials(grid, params, layout, mode, r0, r1, loss, (done) => {
      if (done % every === 0) post({ type: 'progress', id, done });
    });
    post({ type: 'done', id, r0, r1, loss }, [loss.buffer]);
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
