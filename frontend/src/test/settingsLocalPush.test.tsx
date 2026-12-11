// Characterisation tests for the push device list and the theme preview in
// Settings > Local, written before both moved into settings/local/.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
}));

vi.mock('../contexts/PushSubscriptionContext', () => ({
  usePush: () => push.state,
}));

import { SettingsLocalSection } from '../components/settings/SettingsLocalSection';
import type { Channel, Contact } from '../types';

const contact = { public_key: 'ab'.repeat(32), name: 'Alice' } as Contact;
const channel = { key: 'CD'.repeat(16), name: 'ops' } as Channel;

function pushState(over: Record<string, unknown> = {}) {
  return {
    isSupported: true,
    isSubscribed: true,
    currentSubscriptionId: 'dev-1',
    allSubscriptions: [
      {
        id: 'dev-1',
        endpoint: 'https://push/1',
        p256dh: '',
        auth: '',
        label: 'Laptop',
        created_at: 1_700_000_000,
        last_success_at: null,
        failure_count: 0,
      },
      {
        id: 'dev-2',
        endpoint: 'https://push/2',
        p256dh: '',
        auth: '',
        label: '',
        created_at: 1_700_000_000,
        last_success_at: null,
        failure_count: 2,
      },
    ],
    pushConversations: [`contact-${contact.public_key}`, `channel-${channel.key}`, 'channel-ZZ'],
    loading: false,
    subscribe: vi.fn(async () => 'dev-1'),
    unsubscribe: vi.fn(async () => {}),
    toggleConversation: vi.fn(async () => {}),
    isConversationPushEnabled: () => false,
    deleteSubscription: vi.fn(async () => {}),
    testPush: vi.fn(async () => {}),
    refreshSubscriptions: vi.fn(async () => []),
    refreshConversations: vi.fn(async () => {}),
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  push.state = pushState();
});

describe('Settings > Local: push devices (characterisation)', () => {
  it('names push conversations from contacts and channels and removes one', () => {
    render(<SettingsLocalSection contacts={[contact]} channels={[channel]} />);
    expect(push.state.refreshSubscriptions).toHaveBeenCalled();
    const list = screen.getByText('Push-enabled conversations').parentElement!;
    expect(within(list).getByText('Alice')).toBeInTheDocument();
    expect(within(list).getByText('#ops')).toBeInTheDocument();
    expect(within(list).getByText('#ZZ')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove #ops from push' }));
    expect(push.state.toggleConversation).toHaveBeenCalledWith(`channel-${channel.key}`);
  });

  it('lists devices, marks the current one and sends a test push', () => {
    render(<SettingsLocalSection contacts={[contact]} channels={[channel]} />);
    const devices = screen.getByText('Registered devices').parentElement!;
    expect(within(devices).getByText('Laptop')).toBeInTheDocument();
    expect(within(devices).getByText('Current device')).toBeInTheDocument();
    fireEvent.click(within(devices).getAllByRole('button', { name: 'Test' })[0]);
    expect(push.state.testPush).toHaveBeenCalledWith('dev-1');
  });

  it('offers to subscribe when this browser has no subscription', () => {
    push.state = pushState({ currentSubscriptionId: null, allSubscriptions: [] });
    render(<SettingsLocalSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe this browser' }));
    expect(push.state.subscribe).toHaveBeenCalled();
  });

  it('explains when push is not supported', () => {
    push.state = pushState({ isSupported: false });
    render(<SettingsLocalSection />);
    expect(screen.getByText('Web Push notifications')).toBeInTheDocument();
    expect(screen.queryByText('Registered devices')).not.toBeInTheDocument();
  });
});
