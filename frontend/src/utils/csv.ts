/** Quote a CSV cell when it holds a quote, a comma or a line break. */
export function escapeCsvValue(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Strip float representation noise without clamping small magnitudes the way
 *  a fixed decimal count would (`toFixed(4)` would flatten 0.000012 to 0). */
export function csvNumber(value: number): string {
  if (Number.isInteger(value)) return `${value}`;
  return `${Number(value.toPrecision(12))}`;
}
