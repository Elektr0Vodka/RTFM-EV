/**
 * Dashboard share format: the stored dashboard document plus a name, as a
 * `.json` file or a `RTFMDASH1:` text code (deflate-raw + base64url).
 *
 * Validation mirrors the server rules (`/api/dashboards`) so a bad file is
 * refused before any request. Unknown card types pass: a layout from a newer
 * install keeps them and re-exports them unchanged.
 */
import type { DashboardCard, DashboardDoc, DashboardTimeRange } from '../../types';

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

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Not a dashboard code');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Run `bytes` through `stream`; throws as soon as the output passes `maxBytes`. */
async function pipeBytes(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  maxBytes = Infinity
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // A corrupt input rejects these too; the read below reports it once.
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = (stream.readable as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      reader.cancel().catch(() => undefined);
      throw new Error('Too large for a dashboard code');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** `RTFMDASH1:` + base64url(deflate-raw(UTF-8 JSON)). */
export async function encodeTextCode(exp: DashboardExport): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(exp));
  const packed = await pipeBytes(json, new CompressionStream('deflate-raw'));
  return TEXT_CODE_PREFIX + bytesToBase64Url(packed);
}

/** Decode a text code to its JSON value. Throws on a bad prefix or bad data. */
export async function decodeTextCode(code: string): Promise<unknown> {
  const trimmed = code.trim();
  if (!trimmed.startsWith(TEXT_CODE_PREFIX)) throw new Error('Not a dashboard code');
  const packed = base64UrlToBytes(trimmed.slice(TEXT_CODE_PREFIX.length));
  const json = await pipeBytes(packed, new DecompressionStream('deflate-raw'), TEXT_CODE_MAX_BYTES);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)) as unknown;
}

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'dashboard';
}

/** Save an export as `dashboard-<slug>.json`. */
export function downloadExport(exp: DashboardExport): void {
  const blob = new Blob([JSON.stringify(exp, null, 2) + '\n'], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `dashboard-${slugify(exp.name)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
