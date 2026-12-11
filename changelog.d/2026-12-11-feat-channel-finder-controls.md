## Update 2026-12-11 (Channel Finder performance settings)

Branch `feat/channel-finder-controls`. No migration.

### Channel Finder
- New **Performance** block (folded away by default, also in the finder
  window): **GPU** Auto or Off (CPU only), **GPU intensity** Light (0.25 s per
  GPU batch), Normal (1 s, the default) or Turbo (10 s), and the number of
  **CPU workers** (Auto = logical cores minus one, up to the cores the browser
  reports). **Reset to defaults** puts them back. Remembered in the browser
  (`meshcore-finder-performance`). With the defaults the finder runs exactly
  as before: the GPU through the cracker library, same options.
- The **Turbo mode** checkbox is now the Turbo intensity.
- Without WebGPU the finder no longer refuses to start: it searches on CPU
  workers (Web Workers in the browser), much slower. GPU Off does the same on
  purpose. Found names are checked by the cracker library itself, so the
  timestamp, UTF-8 and sender checks are unchanged.
- While searching, the progress line shows what it runs on (GPU, or CPU with
  the worker count) next to the keys per second. GPU and worker settings are
  locked during a search; the intensity applies from the next packet.
