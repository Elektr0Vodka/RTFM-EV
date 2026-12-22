/** "52.1, 5.2" or "52.1 5.2" to a position. */
export function parseLatLon(text: string, maxLat = 90): { lat: number; lon: number } | null {
  const parts = text
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length !== 2 || parts.some((v) => !Number.isFinite(v))) return null;
  const [lat, lon] = parts;
  if (Math.abs(lat) > maxLat || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
