import { describe, expect, it } from 'vitest';

import type { ContactGroup } from '../types';
import {
  addGroupMember,
  createContactGroup,
  findGroupByName,
  GROUP_NAME_MAX_LENGTH,
  mergeContactGroups,
  normalizeGroupName,
  renameContactGroup,
} from '../utils/sidebarLayout';

const group = (id: string, name: string, over: Partial<ContactGroup> = {}): ContactGroup => ({
  id,
  name,
  contact_keys: [],
  channel_keys: [],
  ...over,
});

describe('contact group names', () => {
  it('trims and cuts a name at the limit, without splitting an emoji', () => {
    expect(normalizeGroupName('  Friends  ')).toBe('Friends');
    expect(normalizeGroupName('   ')).toBe('');
    expect(Array.from(normalizeGroupName('a'.repeat(200)))).toHaveLength(GROUP_NAME_MAX_LENGTH);
    const long = 'a'.repeat(GROUP_NAME_MAX_LENGTH - 1) + '📡📡';
    expect(normalizeGroupName(long)).toBe('a'.repeat(GROUP_NAME_MAX_LENGTH - 1) + '📡');
    // A cut that lands on a space leaves no trailing space.
    expect(normalizeGroupName('a'.repeat(GROUP_NAME_MAX_LENGTH - 1) + ' b')).toBe(
      'a'.repeat(GROUP_NAME_MAX_LENGTH - 1)
    );
  });

  it('finds a group whatever the case or surrounding spaces', () => {
    const groups = [group('1', 'Friends'), group('2', 'Repeaters')];
    expect(findGroupByName(groups, '  friends ')?.id).toBe('1');
    expect(findGroupByName(groups, 'FRIENDS', '1')).toBeUndefined();
    expect(findGroupByName(groups, 'Other')).toBeUndefined();
    expect(findGroupByName(groups, '  ')).toBeUndefined();
  });

  it('creates and renames with the trimmed, limited name', () => {
    expect(createContactGroup('  A  ').name).toBe('A');
    expect(createContactGroup('a'.repeat(99)).name).toHaveLength(GROUP_NAME_MAX_LENGTH);
    const groups = [group('1', 'Old', { contact_keys: ['aa'] })];
    expect(renameContactGroup(groups, '1', '  New ')[0]).toEqual({ ...groups[0], name: 'New' });
    expect(renameContactGroup(groups, '1', '   ')).toBe(groups);
  });

  it('merges one group into another and drops the source', () => {
    const groups = [
      group('1', 'Friends', { contact_keys: ['aa', 'bb'], channel_keys: ['C1'] }),
      group('2', 'Mates', {
        contact_keys: ['bb', 'cc'],
        channel_keys: ['C2'],
        sort_order: 'recent',
      }),
      group('3', 'Other'),
    ];
    const next = mergeContactGroups(groups, '1', '2');
    expect(next.map((g) => g.id)).toEqual(['2', '3']);
    expect(next[0]).toEqual({
      id: '2',
      name: 'Mates',
      contact_keys: ['bb', 'cc', 'aa'],
      channel_keys: ['C2', 'C1'],
      sort_order: 'recent',
    });
    expect(mergeContactGroups(groups, '1', '1')).toBe(groups);
    expect(mergeContactGroups(groups, '1', 'nope')).toBe(groups);
  });

  it('adds a member once, lowercasing contact keys', () => {
    const groups = [group('1', 'A', { contact_keys: ['aa'] })];
    expect(addGroupMember(groups, '1', 'contact', 'AA')[0].contact_keys).toEqual(['aa']);
    expect(addGroupMember(groups, '1', 'contact', 'BB')[0].contact_keys).toEqual(['aa', 'bb']);
    expect(addGroupMember(groups, '1', 'channel', 'AB')[0].channel_keys).toEqual(['AB']);
  });
});
