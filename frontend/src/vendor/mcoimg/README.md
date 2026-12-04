# Vendored MCOimg v3 encoder

Upstream: HDDen/meshcore-open, `docs/mcoimg-js/`, commit
`1f32893cff2b34bd792ab242a11fd03a00647364` (2026-11-28). Licence: MIT, see
`LICENSE` (copied from the upstream repository root at the same commit).

| File | SHA256 (matches upstream `SHA256SUMS`) |
| --- | --- |
| `mcoimg-v3-codec.global.js` | `462e8fec269272ee553b22cc513b008bc2c30b61fe5dc3b06bdcf66ea09c66a1` |
| `mcoimg-v3-worker.global.js` | `e328e60bbf7279b2eb12f039e4d0ef44b279ede709542adc476f315daef8c65c` |

The files are unchanged. They are not bundled into the app: the picture dialog
loads them with a dynamic `?url&no-inline` import (never a data: URL) and runs the encoder in a classic Web
Worker (`src/utils/mcoimgEncode.ts`), so they are only downloaded when the user
opens the dialog. `mcoimg-browser.global.js` and the v1/v2 codec are not used:
RGBA to palette mapping is done in `mcoimgEncode.ts` with the palettes from
`app/mcoimg_palettes.py`.

The backend checks every body with its own decoder (`app/mcoimg_v3.py`) before
sending. To update: fetch the files at a newer commit, check them against that
commit's `SHA256SUMS`, update this README, and run the encoder output through
`tests/test_mcoimg_send.py` style checks.
