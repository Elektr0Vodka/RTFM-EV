import { describe, expect, it } from 'vitest';

import { CONTACT_TYPE_ROOM, type Channel, type Contact } from '../types';
import { getStateKey } from '../utils/conversationState';
import { buildQuickConversations } from '../utils/quickConversations';
import { isSidebarToggleShortcut } from '../utils/sidebarShortcut';

function channel(key: string, name: string, overrides: Partial<Channel> = {}): Channel {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
    ...overrides,
  };
}

function contact(public_key: string, name: string, overrides: Partial<Contact> = {}): Contact {
  return {
    public_key,
    name,
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: null,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
    ...overrides,
  };
}

const favChan = channel('AA'.repeat(16), '#fav', { favorite: true });
const busy = channel('BB'.repeat(16), '#busy');
const favAlice = contact('11'.repeat(32), 'Alice', { favorite: true });
const bob = contact('22'.repeat(32), 'Bob');
const board = contact('33'.repeat(32), 'Board', { type: CONTACT_TYPE_ROOM });

const times = {
  [getStateKey('channel', favChan.key)]: 10,
  [getStateKey('channel', busy.key)]: 50,
  [getStateKey('contact', favAlice.public_key)]: 20,
  [getStateKey('contact', bob.public_key)]: 40,
  [getStateKey('contact', board.public_key)]: 30,
};

function build(extra: Partial<Parameters<typeof buildQuickConversations>[0]> = {}) {
  return buildQuickConversations({
    contacts: [favAlice, bob, board],
    channels: [favChan, busy],
    lastMessageTimes: times,
    unreadCounts: {
      [getStateKey('contact', board.public_key)]: 2,
      [getStateKey('contact', bob.public_key)]: 1,
    },
    mentions: {},
    maxFavorites: 10,
    maxRecent: 10,
    ...extra,
  });
}

const names = (items: { name: string }[]) => items.map((i) => i.name);

describe('buildQuickConversations', () => {
  it('lists favourites by group order, then the other conversations newest first', () => {
    const lists = build();
    expect(names(lists.favorites)).toEqual(['#fav', 'Alice']);
    expect(names(lists.recent)).toEqual(['#busy', 'Bob', 'Board']);
  });

  it('marks a direct message red but a room only on a mention', () => {
    const { recent } = build();
    expect(recent.find((r) => r.name === 'Bob')?.highlight).toBe(true);
    expect(recent.find((r) => r.name === 'Board')?.highlight).toBe(false);
  });

  it('follows the Favorites Order and hidden favourite groups', () => {
    expect(names(build({ sidebarFavoritesOrder: ['companions', 'channels'] }).favorites)).toEqual([
      'Alice',
      '#fav',
    ]);
    expect(
      names(
        build({ sidebarHidden: { sections: [], tools: [], favorites: ['channels'] } }).favorites
      )
    ).toEqual(['Alice']);
    expect(
      build({ sidebarHidden: { sections: ['favorites'], tools: [], favorites: [] } }).favorites
    ).toEqual([]);
  });

  it('keeps hidden sections, blocked contacts and muted channels out of the recent list', () => {
    expect(
      names(build({ sidebarHidden: { sections: ['channels'], tools: [], favorites: [] } }).recent)
    ).toEqual(['Bob', 'Board']);
    expect(names(build({ blockedKeys: [bob.public_key] }).recent)).toEqual(['#busy', 'Board']);
    const muted = channel('CC'.repeat(16), '#muted', { muted: true });
    expect(
      names(
        build({
          channels: [favChan, busy, muted],
          lastMessageTimes: { ...times, [getStateKey('channel', muted.key)]: 99 },
        }).recent
      )
    ).toEqual(['#busy', 'Bob', 'Board']);
  });

  it('caps both lists', () => {
    const lists = build({ maxFavorites: 1, maxRecent: 2 });
    expect(names(lists.favorites)).toEqual(['#fav']);
    expect(names(lists.recent)).toEqual(['#busy', 'Bob']);
  });
});

describe('isSidebarToggleShortcut', () => {
  const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    return isSidebarToggleShortcut(event);
  };

  it('accepts a plain [ outside text fields', () => {
    expect(press({ key: '[' })).toBe(true);
    const button = document.createElement('button');
    expect(press({ key: '[' }, button)).toBe(true);
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    expect(press({ key: '[' }, checkbox)).toBe(true);
  });

  it('rejects other keys, modifiers and repeats', () => {
    expect(press({ key: ']' })).toBe(false);
    expect(press({ key: '[', ctrlKey: true })).toBe(false);
    expect(press({ key: '[', metaKey: true })).toBe(false);
    expect(press({ key: '[', altKey: true })).toBe(false);
    expect(press({ key: '[', repeat: true })).toBe(false);
  });

  it('rejects text fields, selects, editable content and dialogs', () => {
    expect(press({ key: '[' }, document.createElement('input'))).toBe(false);
    expect(press({ key: '[' }, document.createElement('textarea'))).toBe(false);
    expect(press({ key: '[' }, document.createElement('select'))).toBe(false);
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    editable.appendChild(inner);
    expect(press({ key: '[' }, inner)).toBe(false);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const insideDialog = document.createElement('button');
    dialog.appendChild(insideDialog);
    expect(press({ key: '[' }, insideDialog)).toBe(false);
  });
});
