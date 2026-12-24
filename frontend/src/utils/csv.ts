const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

/**
 * Make one CSV cell. Names and message text are chosen by other people, so a
 * text a spreadsheet could read as a formula gets a leading apostrophe; a plain
 * number (a negative RSSI) is left as it is. Cells holding a quote, a comma or
 * a line break are quoted.
 */
export function escapeCsvValue(value: string): string {
  const safe = FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Strip float representation noise without clamping small magnitudes the way
 *  a fixed decimal count would (`toFixed(4)` would flatten 0.000012 to 0). */
export function csvNumber(value: number): string {
  if (Number.isInteger(value)) return `${value}`;
  return `${Number(value.toPrecision(12))}`;
}
