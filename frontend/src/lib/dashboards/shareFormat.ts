/**
 * Dashboard share format: the stored dashboard document plus a name, as a
 * `.json` file or a `RTFMDASH1:` text code (deflate-raw + base64url).
 *
 * Validation mirrors the server rules (`/api/dashboards`) so a bad file is
 * refused before any request. Unknown card types pass: a layout from a newer
 * install keeps them and re-exports them unchanged.
 */
import type { DashboardCard, DashboardDoc, DashboardTimeRange } from '../../types';
import { fileSlug } from '../../utils/download';
import { packText, unpackText } from '../textCode';

export const DASHBOARD_FORMAT = 'rtfm-ev-dashboard';
export const DASHBOARD_FORMAT_VERSION = 1;
export const DASHBOARD_GRID_COLUMNS = 12;
export const DASHBOARD_MAX_CARDS = 60;
export const DASHBOARD_CONFIG_MAX_BYTES = 8192;
export const DASHBOARD_NAME_MAX = 60;
export const TEXT_CODE_PREFIX = 'RTFMDASH1:';
/** Unpacked size a text code may have: the fullest valid dashboard is about half. */
export const TEXT_CODE_MAX_BYTES = 1024 * 1024;

const CARD_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const CARD_TYPE_RE = /^[a-z][a-z0-9_]*\.[a-z0-9_.]{1,60}$/;

export interface DashboardExport extends DashboardDoc {
  name: string;
}

export type ImportErrorKey =
  | 'dashboards_import_error_format'
  | 'dashboards_import_error_newer'
  | 'dashboards_import_error_invalid';

export type ParsedImport =
  { ok: true; name: string; doc: DashboardDoc } | { ok: false; errorKey: ImportErrorKey };

/** A new, empty dashboard document. */
export function emptyDoc(): DashboardDoc {
  return {
    format: DASHBOARD_FORMAT,
    version: DASHBOARD_FORMAT_VERSION,
    time_range: { window: '1h', start: null, end: null },
    cards: [],
  };
}

export function buildExport(
  name: string,
  doc: DashboardDoc,
  exportConfig: (card: DashboardCard) => Record<string, unknown>
): DashboardExport {
  return {
    format: DASHBOARD_FORMAT,
    version: doc.version,
    name,
    time_range: { ...doc.time_range },
    cards: doc.cards.map((card) => ({ ...card, config: exportConfig(card) })),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Size of `config` as the server measures it: compact JSON, UTF-8 encoded. */
export function configJsonBytes(config: Record<string, unknown>): number {
  return new TextEncoder().encode(JSON.stringify(config)).length;
}

function parseTimeRange(raw: unknown): DashboardTimeRange | null {
  if (raw === undefined || raw === null) return { window: '1h', start: null, end: null };
  if (!isPlainObject(raw)) return null;
  const window = raw.window ?? '1h';
  if (typeof window !== 'string' || window.length < 1 || window.length > 32) return null;
  const start = raw.start ?? null;
  const end = raw.end ?? null;
  if (start !== null && !isInt(start, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (end !== null && !isInt(end, 0, Number.MAX_SAFE_INTEGER)) return null;
  return { window, start, end };
}

function parseCard(raw: unknown): DashboardCard | null {
  if (!isPlainObject(raw)) return null;
  const { id, type, x, y, w, h, config } = raw;
  if (typeof id !== 'string' || !CARD_ID_RE.test(id)) return null;
  if (typeof type !== 'string' || !CARD_TYPE_RE.test(type)) return null;
  if (!isInt(w, 1, DASHBOARD_GRID_COLUMNS)) return null;
  if (!isInt(x, 0, DASHBOARD_GRID_COLUMNS - 1) || x + w > DASHBOARD_GRID_COLUMNS) return null;
  if (!isInt(y, 0, 10000)) return null;
  if (!isInt(h, 1, 40)) return null;
  const cfg = config ?? {};
  if (!isPlainObject(cfg)) return null;
  if (configJsonBytes(cfg) > DASHBOARD_CONFIG_MAX_BYTES) return null;
  return { id, type, x, y, w, h, config: cfg };
}

/** Validate an imported file or decoded text code. */
export function parseImport(json: unknown): ParsedImport {
  if (!isPlainObject(json) || json.format !== DASHBOARD_FORMAT) {
    return { ok: false, errorKey: 'dashboards_import_error_format' };
  }
  const invalid: ParsedImport = { ok: false, errorKey: 'dashboards_import_error_invalid' };
  const { version } = json;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return invalid;
  if (version > DASHBOARD_FORMAT_VERSION) {
    return { ok: false, errorKey: 'dashboards_import_error_newer' };
  }
  const name = typeof json.name === 'string' ? json.name.trim() : '';
  if (name.length < 1 || name.length > DASHBOARD_NAME_MAX) return invalid;
  const timeRange = parseTimeRange(json.time_range);
  if (!timeRange) return invalid;
  if (!Array.isArray(json.cards) || json.cards.length > DASHBOARD_MAX_CARDS) return invalid;
  const cards: DashboardCard[] = [];
  const seen = new Set<string>();
  for (const raw of json.cards) {
    const card = parseCard(raw);
    if (!card || seen.has(card.id)) return invalid;
    seen.add(card.id);
    cards.push(card);
  }
  return {
    ok: true,
    name,
    doc: { format: DASHBOARD_FORMAT, version, time_range: timeRange, cards },
  };
}

/** `RTFMDASH1:` + base64url(deflate-raw(UTF-8 JSON)). */
export function encodeTextCode(exp: DashboardExport): Promise<string> {
  return packText(TEXT_CODE_PREFIX, JSON.stringify(exp));
}

/** Decode a text code to its JSON value. Throws on a bad prefix or bad data. */
export async function decodeTextCode(code: string): Promise<unknown> {
  return JSON.parse(await unpackText(TEXT_CODE_PREFIX, code, TEXT_CODE_MAX_BYTES)) as unknown;
}

/** Save an export as `dashboard-<slug>.json`. */
export function downloadExport(exp: DashboardExport): void {
  const blob = new Blob([JSON.stringify(exp, null, 2) + '\n'], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `dashboard-${fileSlug(exp.name, 'dashboard')}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
