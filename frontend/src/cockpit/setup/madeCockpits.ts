import { api } from '../../api';
import { checkCockpit, type CockpitDocument } from './parseCockpit';

/**
 * Saved cockpits on the server (`/api/cockpits/made`). This is the cockpit's
 * own store: a layout and a look, nothing from the mesh, and none of these
 * calls reaches the radio. What the server returns is read through
 * `checkCockpit` like any other cockpit file.
 */
export interface SavedCockpit {
  id: string;
  /** Goes up with every save on the server; a save names the one it changes. */
  revision: number;
  cockpit: CockpitDocument;
  /** What this version left out of it (a hull or an instrument of a newer app, a number out of range). */
  ignored: string[];
}

function read(made: { id: string; cockpit: unknown; revision: number }): SavedCockpit | null {
  const result = checkCockpit(made.cockpit);
  return result.ok
    ? { id: made.id, revision: made.revision, cockpit: result.cockpit, ignored: result.ignored }
    : null;
}

export interface SavedCockpits {
  saved: SavedCockpit[];
  /**
   * Ids of stored cockpits this version cannot read (from a newer app, or
   * damaged). They count towards the limit, so they are shown to be deleted.
   */
  unreadable: string[];
}

export async function listSavedCockpits(): Promise<SavedCockpits> {
  const made = await api.listMadeCockpits();
  const saved: SavedCockpit[] = [];
  const unreadable: string[] = [];
  for (const each of made) {
    const one = read(each);
    if (one) saved.push(one);
    else unreadable.push(each.id);
  }
  return { saved, unreadable };
}

/**
 * How a save went. `stale`: another browser saved this cockpit since this one
 * read it, and nothing was written. `full`: the list holds as many as it takes.
 */
export type SaveOutcome =
  { kind: 'saved'; saved: SavedCockpit } | { kind: 'stale' } | { kind: 'full' };

/** The server says 409 for both "full" (a new one) and "changed elsewhere" (a save over one). */
const refused = (error: unknown) => (error as { status?: unknown } | null)?.status === 409;

/** Store a cockpit: a new one, or over `over.revision` of the saved one `over.id`. */
export async function saveCockpit(
  cockpit: CockpitDocument,
  over: { id: string; revision: number } | null
): Promise<SaveOutcome> {
  try {
    const made =
      over === null
        ? await api.createMadeCockpit(cockpit)
        : await api.saveMadeCockpit(over.id, cockpit, over.revision);
    const saved = read(made);
    if (!saved) throw new Error('The server returned a cockpit that cannot be read');
    return { kind: 'saved', saved };
  } catch (error) {
    if (refused(error)) return { kind: over === null ? 'full' : 'stale' };
    throw error;
  }
}

export async function deleteSavedCockpit(id: string): Promise<void> {
  await api.deleteMadeCockpit(id);
}
