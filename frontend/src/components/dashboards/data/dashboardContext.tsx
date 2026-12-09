/**
 * What a dashboard hands its cards besides the card config and time range:
 * the radio picked in the header (own-radio cards follow it) and the app's
 * contacts and map link, which the My Node cards used as page props.
 */
import { createContext, useContext } from 'react';
import type { Contact, RadioStatFilter } from '../../../types';

export interface DashboardContextValue {
  radioFilter: RadioStatFilter;
  contacts: Contact[];
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
}

const EMPTY: DashboardContextValue = { radioFilter: null, contacts: [] };

export const DashboardContext = createContext<DashboardContextValue>(EMPTY);

export function useDashboardContext(): DashboardContextValue {
  return useContext(DashboardContext);
}

/** Shared-query key part for a radio pick: own-radio data differs per radio. */
export function radioKey(filter: RadioStatFilter): string {
  if (filter === null) return 'all';
  return 'unassigned' in filter ? 'u' : `r${filter.radioId}`;
}
