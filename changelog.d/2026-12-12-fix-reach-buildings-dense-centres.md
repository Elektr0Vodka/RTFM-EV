## Update 2026-12-12 (Reach forecast: an antenna inside a building)

Branch `fix/reach-buildings-dense-centres`. No migration, no backend change.

### Frontend
- **Reach forecast, Netherlands buildings source: an antenna lower than the
  roof at its own point now counts as indoors.** Before, the AHN surface of
  that building walled the antenna in: at 10 m inside the Utrecht Dom tower
  the forecast reached 2.3 % of a 2 km disc. Now that building is no
  obstacle and every point gets the ITU-R P.2109 median building entry loss
  instead (about 14 dB at 869 MHz): 29.8 % at 10 m, 58.6 % at 30 m (was
  3.2 %). The panel says so under the site. Sites on open ground, receivers
  and the terrain-tiles source are unchanged.
- The dense-town-centre warning is reworded to what the numbers show: a
  street site in the Utrecht centre gives 78 % at 10 m and 95 % at 30 m; the
  model only counts diffraction over roofs, so with the antenna below the
  rooftops it is on the low side. A multiple knife-edge method was tried on
  failing paths and gave more loss, not less.

### Docs
- User Guide (EN/NL/DE), `docs/features/map.md`, `frontend/AGENTS.md`.
