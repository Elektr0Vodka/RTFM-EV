## Update 2026-12-07 (line of sight: image and elevation sources)

Branch `feat/los-share-image`. Migration `_186` (four `app_settings` columns
for the line of sight elevation source).

### Line of sight
- **Share the result as an image.** The line of sight window (from a
  contact's info or a hop in the path view) has a **Share** button that opens
  the usual share dialog: preview, Share, Copy image and Download image. The
  picture shows both ends, the verdict with the worst point, distance,
  free-space path loss, antenna heights, frequency, the elevation profile
  with its legend, and the notes with the elevation source. **Hide my
  position** leaves the coordinates out. A still picture only, no animation.
  The map tool's floating panel has no Share button.
- **Choose the elevation source** in Settings > Map > Line of sight
  elevation: the worldwide terrain (as before), AHN ground or AHN surface
  (0.5 m, Netherlands, from PDOK), AHN ground plus 3D BAG buildings (highest
  roof point of every building the path crosses), or your own XYZ elevation
  tiles (terrarium or Mapbox Terrain-RGB). Points without AHN data (abroad,
  water) use the worldwide terrain; the notes say how many. The browser
  fetches the data, so the chosen host sees the area you check.
- **Very short paths show "Too short to check".** Below four elevation
  pixels of the source in use (about 93 m with the worldwide terrain) or ten
  radio wavelengths (about 3.4 m at 869 MHz), the window and the share image
  give no verdict, worst point or Fresnel percentage. Short distances on the
  chart axis and in the notes now have decimals, so the axis no longer reads
  "0m, 1m, 1m, 2m, 2m" and the sample spacing no longer reads "0 m".
- The error line no longer names AWS as the only source.
