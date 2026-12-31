/** A frequency error with its sign, as "+210 Hz". */
export function hertz(value: number): string {
  const rounded = Math.round(value) || 0; // no -0
  return `${rounded > 0 ? '+' : ''}${rounded} Hz`;
}
