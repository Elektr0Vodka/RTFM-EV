import { afterEach, describe, expect, it } from 'vitest';
import { getConversationHash, parseHashConversation } from '../utils/urlHash';
import { ALL_TOOL_KEYS, resolveToolOrder } from '../utils/sidebarLayout';

afterEach(() => {
  window.location.hash = '';
});

describe('dashboard routes', () => {
  it('parses #dashboards as the list page', () => {
    window.location.hash = '#dashboards';
    expect(parseHashConversation()).toEqual({ type: 'dashboard', name: 'dashboards' });
  });

  it('parses #dashboard/<id> as one dashboard', () => {
    window.location.hash = '#dashboard/abc';
    expect(parseHashConversation()).toEqual({ type: 'dashboard', name: 'abc' });
  });

  it('decodes an encoded id and treats an empty id as the list', () => {
    window.location.hash = '#dashboard/a%2Fb';
    expect(parseHashConversation()).toEqual({ type: 'dashboard', name: 'a/b' });
    window.location.hash = '#dashboard/';
    expect(parseHashConversation()).toEqual({ type: 'dashboard', name: 'dashboards' });
  });

  it('builds the hash back, encoding the id', () => {
    expect(getConversationHash({ type: 'dashboard', id: 'abc', name: 'Shack' })).toBe(
      '#dashboard/abc'
    );
    expect(getConversationHash({ type: 'dashboard', id: 'a/b', name: 'X' })).toBe(
      '#dashboard/a%2Fb'
    );
    expect(getConversationHash({ type: 'dashboard', id: 'dashboards', name: 'Dashboards' })).toBe(
      '#dashboards'
    );
  });
});

describe('dashboards tool row', () => {
  it('comes right after My Node, also in a stored order', () => {
    expect(ALL_TOOL_KEYS.indexOf('dashboards')).toBe(ALL_TOOL_KEYS.indexOf('my-node') + 1);
    const out = resolveToolOrder(['map', 'my-node', 'raw']);
    expect(out.indexOf('dashboards')).toBe(out.indexOf('my-node') + 1);
  });
});
