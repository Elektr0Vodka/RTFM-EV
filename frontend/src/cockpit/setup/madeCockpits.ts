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
  cockpit: CockpitDocument;
}

function read(made: { id: string; cockpit: unknown }): SavedCockpit | null {
  const result = checkCockpit(made.cockpit);
  return result.ok ? { id: made.id, cockpit: result.cockpit } : null;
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

/** Store a cockpit: a new one, or over the saved one with this id. */
export async function saveCockpit(
  cockpit: CockpitDocument,
  id: string | null
): Promise<SavedCockpit | null> {
  const made =
    id === null ? await api.createMadeCockpit(cockpit) : await api.saveMadeCockpit(id, cockpit);
  return read(made);
}

export async function deleteSavedCockpit(id: string): Promise<void> {
  await api.deleteMadeCockpit(id);
}
