## Update 2026-12-11 (Colour rule: Reach forecast pin, codemod regex)

Branch `fix/colour-rule-after-reach`. No migration. Nothing changes on screen.

### Developers
- The Reach forecast site pin (`src/reach/useReachMapLayer.ts`) is listed in
  `frontend/colour-tokens.json` as a map marker drawn over the tiles. Reach
  forecast and the colour tokens merged at the same time, so the colour lint
  rule flagged its three classes on main.
- `scripts/colour_tokens.py`: the pattern that finds chart series arrays no
  longer has two adjacent optional whitespace runs (CodeQL `py/redos`). It
  matches the same arrays.
