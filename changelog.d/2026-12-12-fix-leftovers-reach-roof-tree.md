## Update 2026-12-12 (Reach forecast: a site under a tree is not indoors)

Branch `fix/leftovers-reach-roof-tree`. No migration.

### Reach forecast

- **Buildings source: a site under a tree no longer counts as indoors.** AHN
  does not tell a roof from a tree crown, so a site antenna below the surface
  always got the building entry loss (14 dB). The forecast now asks 3D BAG once
  which building stands at such a site. Below the roof of a building within one
  grid cell (2 to 5 m) nothing changes. Otherwise there is no building loss:
  the trees next to the site are no obstacle and each direction gets the ITU-R
  P.833-10 vegetation loss for the metres under them (about 1 dB for a single
  crown, at most 25 dB, at 869 MHz). At 10 m under a 19 m tree in a Utrecht park
  the share of a 2 km disc in reach goes from 44.9 % to 86.2 %. Sites in a
  building, on a street and in open ground give the same result as before.
- The panel says which case applied: indoors (building), under trees, or that
  the building check was not available (then the site counts as indoors, with a
  **Try again** button).
- An antenna above the roof of its building but below a tree that overhangs it
  counts as under trees, not as indoors.
- The answer is kept per site position while the page is open and shared with
  the rooftop pick, so changing heights or radio settings does not ask again.
  Sites in the open make no 3D BAG request.
- The docs and the share note now list the hosts that see the area you study
  (terrain tiles, PDOK, 3D BAG).
