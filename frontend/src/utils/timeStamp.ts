/** Zero-pad a date part to two digits. */
export const pad2 = (n: number) => String(n).padStart(2, '0');

/** `YYYYMMDD_HHMMSS` in local time, for export file names. */
export function fileStamp(at: Date): string {
  return (
    `${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}` +
    `_${pad2(at.getHours())}${pad2(at.getMinutes())}${pad2(at.getSeconds())}`
  );
}

/** Local-time ISO 8601 with offset, so a wall-clock time survives the trip
 *  into a spreadsheet without the reader having to know our timezone. */
export function toLocalIsoString(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}` +
    `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`
  );
}
