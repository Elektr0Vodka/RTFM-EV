// One Channel Finder CPU worker: holds the wordlist and scans the slices the
// pool in lib/finderCpuEngine.ts hands it. Reads nothing, sends nothing.

import {
  handleScanRequest,
  type ScanRequestSlice,
  type ScanRequestWords,
  type ScanState,
} from '../lib/finderCpuScan';

const state: ScanState = { words: [], short: [] };

self.onmessage = (event: MessageEvent<ScanRequestWords | ScanRequestSlice>) => {
  const reply = handleScanRequest(state, event.data);
  if (reply) (self as unknown as Worker).postMessage(reply);
};
