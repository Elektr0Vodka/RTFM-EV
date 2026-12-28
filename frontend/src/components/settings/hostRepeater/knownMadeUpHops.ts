/**
 * The first hops of the spam generator on the Dutch mesh, as listed under "Made-Up Hops" in
 * the DMC firmware documentation (`docs/packet_filter_reference.md`, 25 December 2026).
 * They are hashes of real repeaters that had nothing to do with the spam. The generator
 * also uses 6ED2 and 9DF4; the documentation leaves those out because genuine routes in
 * Noord-Holland start with them.
 */
export const KNOWN_MADE_UP_HOPS: readonly string[] = `
  011E 01C8 0490 055F 0990 0C1E 1113 133E 238F 2519 3131 38C9 4747
  47DD 54B7 5531 57BA 5A1C 64D4 66C2 6767 6A61 7167 77A8 79E9 7D01
  7E57 8364 8888 89E4 8B47 94F0 9633 985D 9A31 A299 A303 AD3F B133
  B464 B4F5 BF0C CCE5 D2AF D2DE DED4 E280 F0CB F1E4 F4CD F6C1 FB74
`
  .trim()
  .split(/\s+/);
