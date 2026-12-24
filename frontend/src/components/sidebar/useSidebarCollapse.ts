import { useEffect, useMemo, useRef, useState } from 'react';

import { loadCollapsedState, saveCollapsedState, type CollapseState } from './sidebarStorage';

/**
 * Which sections are folded (kept in this browser). While a search runs every
 * section is open; the folds from before it come back when it ends.
 */
export function useSidebarCollapse(isSearching: boolean): {
  collapsed: CollapseState;
  toggle: (section: keyof CollapseState) => void;
} {
  const initialCollapsedState = useMemo(loadCollapsedState, []);
  const [toolsCollapsed, setToolsCollapsed] = useState(initialCollapsedState.tools);
  const [favoritesCollapsed, setFavoritesCollapsed] = useState(initialCollapsedState.favorites);
  const [channelsCollapsed, setChannelsCollapsed] = useState(initialCollapsedState.channels);
  const [contactsCollapsed, setContactsCollapsed] = useState(initialCollapsedState.contacts);
  const [roomsCollapsed, setRoomsCollapsed] = useState(initialCollapsedState.rooms);
  const [ownedCollapsed, setOwnedCollapsed] = useState(initialCollapsedState.owned);
  const [repeatersCollapsed, setRepeatersCollapsed] = useState(initialCollapsedState.repeaters);
  const [favChannelsCollapsed, setFavChannelsCollapsed] = useState(
    initialCollapsedState.favChannels
  );
  const [favContactsCollapsed, setFavContactsCollapsed] = useState(
    initialCollapsedState.favContacts
  );
  const [favRoomsCollapsed, setFavRoomsCollapsed] = useState(initialCollapsedState.favRooms);
  const [favRepeatersCollapsed, setFavRepeatersCollapsed] = useState(
    initialCollapsedState.favRepeaters
  );
  const [favSensorsCollapsed, setFavSensorsCollapsed] = useState(initialCollapsedState.favSensors);
  const [favToolsCollapsed, setFavToolsCollapsed] = useState(initialCollapsedState.favTools);
  const collapseSnapshotRef = useRef<CollapseState | null>(null);

  // Expand sections while searching; restore prior collapse state when search ends.
  useEffect(() => {
    if (isSearching) {
      if (!collapseSnapshotRef.current) {
        collapseSnapshotRef.current = {
          tools: toolsCollapsed,
          favorites: favoritesCollapsed,
          channels: channelsCollapsed,
          contacts: contactsCollapsed,
          rooms: roomsCollapsed,
          owned: ownedCollapsed,
          repeaters: repeatersCollapsed,
          favChannels: favChannelsCollapsed,
          favContacts: favContactsCollapsed,
          favRooms: favRoomsCollapsed,
          favRepeaters: favRepeatersCollapsed,
          favSensors: favSensorsCollapsed,
          favTools: favToolsCollapsed,
        };
      }

      if (
        toolsCollapsed ||
        favoritesCollapsed ||
        channelsCollapsed ||
        contactsCollapsed ||
        roomsCollapsed ||
        ownedCollapsed ||
        repeatersCollapsed ||
        favChannelsCollapsed ||
        favContactsCollapsed ||
        favRoomsCollapsed ||
        favRepeatersCollapsed ||
        favSensorsCollapsed ||
        favToolsCollapsed
      ) {
        setToolsCollapsed(false);
        setFavoritesCollapsed(false);
        setChannelsCollapsed(false);
        setContactsCollapsed(false);
        setRoomsCollapsed(false);
        setOwnedCollapsed(false);
        setRepeatersCollapsed(false);
        setFavChannelsCollapsed(false);
        setFavContactsCollapsed(false);
        setFavRoomsCollapsed(false);
        setFavRepeatersCollapsed(false);
        setFavSensorsCollapsed(false);
        setFavToolsCollapsed(false);
      }
      return;
    }

    if (collapseSnapshotRef.current) {
      const prev = collapseSnapshotRef.current;
      collapseSnapshotRef.current = null;
      setToolsCollapsed(prev.tools);
      setFavoritesCollapsed(prev.favorites);
      setChannelsCollapsed(prev.channels);
      setContactsCollapsed(prev.contacts);
      setRoomsCollapsed(prev.rooms);
      setOwnedCollapsed(prev.owned);
      setRepeatersCollapsed(prev.repeaters);
      setFavChannelsCollapsed(prev.favChannels);
      setFavContactsCollapsed(prev.favContacts);
      setFavRoomsCollapsed(prev.favRooms);
      setFavRepeatersCollapsed(prev.favRepeaters);
      setFavSensorsCollapsed(prev.favSensors);
      setFavToolsCollapsed(prev.favTools);
    }
  }, [
    isSearching,
    toolsCollapsed,
    favoritesCollapsed,
    channelsCollapsed,
    contactsCollapsed,
    roomsCollapsed,
    ownedCollapsed,
    repeatersCollapsed,
    favChannelsCollapsed,
    favContactsCollapsed,
    favRoomsCollapsed,
    favRepeatersCollapsed,
    favSensorsCollapsed,
    favToolsCollapsed,
  ]);

  useEffect(() => {
    if (isSearching) return;

    const state: CollapseState = {
      tools: toolsCollapsed,
      favorites: favoritesCollapsed,
      channels: channelsCollapsed,
      contacts: contactsCollapsed,
      rooms: roomsCollapsed,
      owned: ownedCollapsed,
      repeaters: repeatersCollapsed,
      favChannels: favChannelsCollapsed,
      favContacts: favContactsCollapsed,
      favRooms: favRoomsCollapsed,
      favRepeaters: favRepeatersCollapsed,
      favSensors: favSensorsCollapsed,
      favTools: favToolsCollapsed,
    };

    saveCollapsedState(state);
  }, [
    isSearching,
    toolsCollapsed,
    favoritesCollapsed,
    channelsCollapsed,
    contactsCollapsed,
    roomsCollapsed,
    ownedCollapsed,
    repeatersCollapsed,
    favChannelsCollapsed,
    favContactsCollapsed,
    favRoomsCollapsed,
    favRepeatersCollapsed,
    favSensorsCollapsed,
    favToolsCollapsed,
  ]);

  const collapsed: CollapseState = {
    tools: toolsCollapsed,
    favorites: favoritesCollapsed,
    channels: channelsCollapsed,
    contacts: contactsCollapsed,
    rooms: roomsCollapsed,
    owned: ownedCollapsed,
    repeaters: repeatersCollapsed,
    favChannels: favChannelsCollapsed,
    favContacts: favContactsCollapsed,
    favRooms: favRoomsCollapsed,
    favRepeaters: favRepeatersCollapsed,
    favSensors: favSensorsCollapsed,
    favTools: favToolsCollapsed,
  };
  const setters = {
    tools: setToolsCollapsed,
    favorites: setFavoritesCollapsed,
    channels: setChannelsCollapsed,
    contacts: setContactsCollapsed,
    rooms: setRoomsCollapsed,
    owned: setOwnedCollapsed,
    repeaters: setRepeatersCollapsed,
    favChannels: setFavChannelsCollapsed,
    favContacts: setFavContactsCollapsed,
    favRooms: setFavRoomsCollapsed,
    favRepeaters: setFavRepeatersCollapsed,
    favSensors: setFavSensorsCollapsed,
    favTools: setFavToolsCollapsed,
  };
  return { collapsed, toggle: (section) => setters[section]((prev) => !prev) };
}
