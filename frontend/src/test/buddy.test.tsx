import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Contact, HealthStatus } from '../types';

const loadBuddyAgentMock = vi.fn();
vi.mock('../buddy/agents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../buddy/agents')>()),
  loadBuddyAgent: (...args: unknown[]) => loadBuddyAgentMock(...args),
}));

const apiMock = vi.hoisted(() => ({
  getLatestTelemetry: vi.fn(),
  snmpNodes: vi.fn(),
  getOpenHopStatus: vi.fn(),
  getOpenHopUpdateStatus: vi.fn(),
}));
vi.mock('../api', () => ({ api: apiMock }));

const useUpdateStatusMock = vi.fn();
vi.mock('../hooks/useUpdateStatus', () => ({
  useUpdateStatus: () => useUpdateStatusMock(),
}));

// The changes of this build have tests of their own (buddyWhatsNew*.test).
vi.mock('../buddy/whatsnew', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../buddy/whatsnew')>()),
  whatsNewStops: () => [],
}));

import { BuddyHost, __resetBuddySessionState } from '../buddy/BuddyHost';
import { BUDDY_ANCHOR_ATTR, conversationAnchor } from '../buddy/buddyAnchors';
import { describeBuddyEvent } from '../buddy/buddyCatalog';
import { clearBuddyHistory, getBuddyHistory } from '../buddy/buddyHistory';
import { BuddySettings } from '../components/settings/BuddySettings';
import { BatteryWatch, pageTipKey } from '../buddy/buddyLogic';
import { emitBuddyEvent } from '../buddy/buddyEvents';
import {
  DEFAULT_BATTERY_THRESHOLD,
  getBuddyAgent,
  getBuddyBatteryThreshold,
  getBuddyLook,
  getBuddyMute,
  getBuddyPosition,
  getBuddyQuietHours,
  getWarnedBatteries,
  getWarnedServices,
  isBuddyGroupOn,
  isBuddyAvailable,
  isBuddyDiscovered,
  markBuddyDiscovered,
  muteBuddyUntilReload,
  setBuddyAgent,
  setBuddyBatteryThreshold,
  setBuddyGroupOn,
  setBuddyMotion,
  setBuddySize,
  unmuteBuddy,
  __resetBuddyMuteForTests,
} from '../buddy/buddyPrefs';
import { setMadeTheme } from '../lib/themes/madeThemes';
import { THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme, previewTheme, tryTheme } from '../utils/theme';
import { setThisDeviceOnly } from '../utils/sharedSettings';
import { takeManualSection } from '../utils/manualNavigation';
import { makeFakeBuddy } from './helpers/fakeBuddy';
import { drag } from './helpers/pointer';

const ALICE_KEY = 'a1'.repeat(32);
const BOB_KEY = 'b2'.repeat(32);

function contact(publicKey: string, name: string, extra: Partial<Contact> = {}): Contact {
  return { public_key: publicKey, name, last_advert: 1, ...extra } as Contact;
}

const madeWindows95: MadeTheme = {
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'From a friend',
  variants: { dark: { base: 'windows-95', colors: {} } },
};

/** Puts an element the buddy can point at on screen. */
function addAnchor(anchor: string): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute(BUDDY_ANCHOR_ATTR, anchor);
  el.getBoundingClientRect = () => ({ left: 0, top: 100, width: 200, height: 40 }) as DOMRect;
  document.body.append(el);
  return el;
}

function hostProps(overrides: Partial<Parameters<typeof BuddyHost>[0]> = {}) {
  return {
    health: null as HealthStatus | null,
    contacts: [contact(ALICE_KEY, 'Alice'), contact(BOB_KEY, 'Bob', { power_source: 'mains' })],
    channels: [],
    activePage: null,
    onSelectConversation: vi.fn(),
    onOpenSettings: vi.fn(),
    onNavigateMentionToMessage: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetSharedSettingsForTests();
  // A browser with its own theme and buddy (following is in sharedSettings.test.ts).
  localStorage.setItem('rtfm-own-settings', JSON.stringify({ own: ['theme', 'buddy'] }));
  applyTheme('original');
  __resetBuddySessionState();
  __resetBuddyMuteForTests();
  clearBuddyHistory();
  loadBuddyAgentMock.mockReset();
  apiMock.getLatestTelemetry.mockReset().mockResolvedValue({});
  apiMock.snmpNodes.mockReset().mockResolvedValue([]);
  apiMock.getOpenHopStatus.mockReset().mockResolvedValue({ configured: false });
  apiMock.getOpenHopUpdateStatus.mockReset();
  useUpdateStatusMock.mockReset().mockReturnValue({ status: null });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  document.body.replaceChildren();
  localStorage.clear();
});

describe('buddy prefs', () => {
  it('defaults to Clippy under Windows 95 until the user picks another buddy or Off', () => {
    expect(getBuddyAgent('windows-95')).toBe('clippy');
    localStorage.setItem('rtfm-buddy-agent', 'not-a-buddy');
    expect(getBuddyAgent('windows-95')).toBe('clippy');
    setBuddyAgent('merlin');
    expect(getBuddyAgent('windows-95')).toBe('merlin');
    setBuddyAgent(null);
    expect(localStorage.getItem('rtfm-buddy-agent')).toBe('off');
    expect(getBuddyAgent('windows-95')).toBeNull();
  });

  it('keeps other themes buddy-free until Windows 95 was used, then defaults them to Off', () => {
    setBuddyAgent('merlin');
    expect(isBuddyAvailable('original')).toBe(false);
    expect(getBuddyAgent('original')).toBeNull();

    markBuddyDiscovered();
    expect(isBuddyAvailable('original')).toBe(true);
    expect(getBuddyAgent('original')).toBe('merlin');

    localStorage.removeItem('rtfm-buddy-agent');
    expect(getBuddyAgent('original')).toBeNull();
    expect(getBuddyAgent('windows-95')).toBe('clippy');
  });

  it('falls back to the normal look when what is stored is not known', () => {
    localStorage.setItem('rtfm-buddy-size', 'huge');
    localStorage.setItem('rtfm-buddy-motion', 'wild');
    expect(getBuddyLook()).toEqual({ size: 'normal', motion: 'system' });
    setBuddySize('large');
    setBuddyMotion('calm');
    expect(getBuddyLook()).toEqual({ size: 'large', motion: 'calm' });
    setBuddySize('normal');
    setBuddyMotion('system');
    expect(localStorage.getItem('rtfm-buddy-size')).toBeNull();
    expect(localStorage.getItem('rtfm-buddy-motion')).toBeNull();
  });

  it('clamps the battery threshold', () => {
    expect(getBuddyBatteryThreshold()).toBe(DEFAULT_BATTERY_THRESHOLD);
    setBuddyBatteryThreshold(150);
    expect(getBuddyBatteryThreshold()).toBe(95);
    setBuddyBatteryThreshold(0);
    expect(getBuddyBatteryThreshold()).toBe(1);
    localStorage.setItem('rtfm-buddy-battery-threshold', 'junk');
    expect(getBuddyBatteryThreshold()).toBe(DEFAULT_BATTERY_THRESHOLD);
  });
});

describe('BatteryWatch', () => {
  it('warns once per drop and re-arms 5 points above the threshold', () => {
    const watch = new BatteryWatch();
    expect(watch.observe('n', 25, 20)).toBe(false);
    expect(watch.observe('n', 19, 20)).toBe(true);
    expect(watch.observe('n', 10, 20)).toBe(false);
    expect(watch.observe('n', 24, 20)).toBe(false);
    expect(watch.observe('n', 18, 20)).toBe(false);
    expect(watch.observe('n', 25, 20)).toBe(false); // re-armed
    expect(watch.observe('n', 15, 20)).toBe(true);
  });
});

describe('pageTipKey', () => {
  it('maps pages to tips and returns null for pages without one', () => {
    expect(pageTipKey('map')).toBe('buddy_tip_map');
    expect(pageTipKey('settings')).toBe('buddy_tip_settings');
    expect(pageTipKey('snmp')).toBe('buddy_tip_snmp');
    expect(pageTipKey('link')).toBeNull();
    expect(pageTipKey(null)).toBeNull();
  });
});

describe('describeBuddyEvent', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    `${key}${params ? JSON.stringify(params) : ''}`;
  const contacts = [contact(ALICE_KEY, 'Alice')];

  it('targets the new node, or Mesh Health for a batch', () => {
    const single = describeBuddyEvent(
      { kind: 'new-node', count: 1, publicKey: ALICE_KEY, name: 'Alice' },
      t,
      contacts,
      []
    );
    expect(single?.target).toEqual({
      kind: 'conversation',
      conversation: { type: 'contact-info', id: ALICE_KEY, name: 'Alice' },
    });
    const batch = describeBuddyEvent(
      { kind: 'new-node', count: 4, publicKey: null, name: null },
      t,
      contacts,
      []
    );
    expect(batch?.text).toBe('buddy_new_nodes{"count":4}');
    expect(batch?.target).toMatchObject({ conversation: { type: 'mesh-health' } });
  });

  it('sends a radio disconnect to the radio settings', () => {
    const line = describeBuddyEvent({ kind: 'radio', state: 'disconnected' }, t, [], []);
    expect(line?.target).toEqual({ kind: 'settings', section: 'radio' });
  });

  it('jumps to the mentioned message', () => {
    const line = describeBuddyEvent(
      { kind: 'mention', channelKey: 'CHAN1', messageId: 42, senderName: 'Bob' },
      t,
      [],
      [{ key: 'CHAN1', name: '#test' } as never]
    );
    expect(line?.text).toBe('buddy_mention{"name":"Bob","channel":"#test"}');
    expect(line?.target).toEqual({ kind: 'mention', channelKey: 'CHAN1', messageId: 42 });
  });
});

describe('BuddyHost', () => {
  it('stays unloaded on other themes until Windows 95 was used', async () => {
    setBuddyAgent('clippy');
    render(<BuddyHost {...hostProps()} />);
    await act(async () => {});
    expect(loadBuddyAgentMock).not.toHaveBeenCalled();
  });

  it('keeps a followed buddy on offer when it becomes this device only', async () => {
    localStorage.setItem('rtfm-own-settings', '{"own":[],"ask":false}');
    localStorage.setItem('rtfm-shared-settings', '{"buddy":"merlin"}');
    loadBuddyAgentMock.mockResolvedValue(makeFakeBuddy().agent);
    render(<BuddyHost {...hostProps()} />);
    await act(async () => setThisDeviceOnly('buddy', true));
    expect(isBuddyAvailable('original')).toBe(true);
    expect(getBuddyAgent('original')).toBe('merlin');
  });

  it('shows Clippy by default under Windows 95 when nothing was chosen', async () => {
    applyTheme('windows-95');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());
    expect(loadBuddyAgentMock).toHaveBeenCalledWith('clippy', expect.anything());
    // Below the CRT scanline/vignette overlays (themes.css), above app layers.
    expect(fake.el.style.zIndex).toBe('9996');
    expect(fake.balloonEl.style.zIndex).toBe('9996');
  });

  it('is not unlocked by a theme that is only tried or edited', async () => {
    const { dark: version } = madeWindows95.variants;
    const edit = (t: MadeTheme | null) => previewTheme(t && version ? { theme: t, version } : null);
    loadBuddyAgentMock.mockResolvedValue(makeFakeBuddy().agent);
    render(<BuddyHost {...hostProps()} />);
    const before = JSON.stringify({ ...localStorage });
    for (const show of [tryTheme, edit]) {
      await act(async () => show(madeWindows95));
      // It is part of the look, so it is there meanwhile.
      expect(getBuddyAgent()).toBe('clippy');
      await act(async () => show(null));
      expect(getBuddyAgent()).toBeNull();
      expect(isBuddyDiscovered()).toBe(false);
      expect(JSON.stringify({ ...localStorage })).toBe(before);
    }
    await act(async () => applyTheme('windows-95'));
    expect(isBuddyDiscovered()).toBe(true);
  });

  it('is unlocked by a made theme that is chosen', async () => {
    setMadeTheme('made:n1', madeWindows95);
    loadBuddyAgentMock.mockResolvedValue(makeFakeBuddy().agent);
    render(<BuddyHost {...hostProps()} />);
    await act(async () => applyTheme('made:n1'));
    expect(isBuddyDiscovered()).toBe(true);
  });

  it('stays unloaded when the user turned the buddy off', async () => {
    applyTheme('windows-95');
    setBuddyAgent(null);
    render(<BuddyHost {...hostProps()} />);
    await act(async () => {});
    expect(loadBuddyAgentMock).not.toHaveBeenCalled();
  });

  it('says the page tip, announces a DM and jumps to it on balloon click', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    const props = hostProps({ activePage: 'map' });
    render(<BuddyHost {...props} />);

    // The host shows the agent first and only then puts it in React state; the
    // tip is said by an effect after that render. Wait for the tip itself, not
    // for show(): on a slow machine the effect has not run yet when show() has.
    await waitFor(() =>
      expect(fake.spoken).toContain(
        "It looks like you're looking at the map. Drag to pan, scroll to zoom."
      )
    );
    expect(loadBuddyAgentMock).toHaveBeenCalledWith('clippy', expect.anything());

    act(() => {
      emitBuddyEvent({ kind: 'dm', publicKey: ALICE_KEY, senderName: null });
    });
    expect(fake.spoken).toContain('Alice sent you a direct message. Click to read it.');

    fireEvent.click(fake.balloonEl);
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: ALICE_KEY,
      name: 'Alice',
    });
  });

  it('skips a queued tip for a page the user already left, and says it on a later visit', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const fake = makeFakeBuddy();
    fake.queue.held = true;
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    const props = hostProps({ activePage: 'map' });
    const { rerender } = render(<BuddyHost {...props} />);
    // Wait until the map tip sits in the held queue (see the test above), so
    // leaving the page really happens while that tip is still waiting.
    await waitFor(() => expect(fake.agent.enqueue).toHaveBeenCalled());

    rerender(<BuddyHost {...props} activePage="search" />);
    act(() => fake.release());
    expect(fake.spoken).toEqual(['Search through all stored messages from here.']);
    // The skipped map tip did not get its animation either.
    expect(fake.actions).toEqual([
      'play:Explain',
      'say:Search through all stored messages from here.',
    ]);

    rerender(<BuddyHost {...props} activePage="map" />);
    expect(fake.spoken).toContain(
      "It looks like you're looking at the map. Drag to pan, scroll to zoom."
    );
  });

  it('warns once about a low node battery and skips mains-powered nodes', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const now = Math.floor(Date.now() / 1000);
    apiMock.getLatestTelemetry.mockResolvedValue({
      [ALICE_KEY]: { timestamp: now, battery_volts: 3.3, source: 'repeater' },
      [BOB_KEY]: { timestamp: now, battery_volts: 3.3, source: 'repeater' },
    });
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);

    await waitFor(() =>
      expect(fake.spoken.some((line) => line.startsWith('Alice is running low on battery'))).toBe(
        true
      )
    );
    expect(fake.spoken.some((line) => line.startsWith('Bob'))).toBe(false);
  });

  it('ignores stale node telemetry', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const old = Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
    apiMock.getLatestTelemetry.mockResolvedValue({
      [ALICE_KEY]: { timestamp: old, battery_volts: 3.3, source: 'repeater' },
    });
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(apiMock.getLatestTelemetry).toHaveBeenCalled());
    await act(async () => {});
    expect(fake.spoken.some((line) => line.includes('battery'))).toBe(false);
  });

  it("warns about the own radio's battery and opens My Node", async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    const props = hostProps({
      health: { radio_stats: { battery_mv: 3300 } } as unknown as HealthStatus,
    });
    render(<BuddyHost {...props} />);
    await waitFor(() =>
      expect(
        fake.spoken.some((line) => line.startsWith("It looks like your radio's battery"))
      ).toBe(true)
    );
    fireEvent.click(fake.balloonEl);
    expect(props.onSelectConversation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'node' })
    );
  });

  it('announces an available app update once and opens About', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    useUpdateStatusMock.mockReturnValue({ status: { update_available: true, commits_behind: 3 } });
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    const props = hostProps();
    render(<BuddyHost {...props} />);
    await waitFor(() =>
      expect(fake.spoken).toContain('A new RTFM-EV version is available. Click to see the details.')
    );
    fireEvent.click(fake.balloonEl);
    expect(props.onOpenSettings).toHaveBeenCalledWith('about');
  });

  const DM_LINE = 'Alice sent you a direct message. Click to read it.';

  async function showBuddy(fake: ReturnType<typeof makeFakeBuddy>, props = hostProps()) {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    const view = render(<BuddyHost {...props} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());
    // The agent reaches React state one render after show(); let that settle.
    await act(async () => {});
    return view;
  }

  function emitDm() {
    act(() => {
      emitBuddyEvent({ kind: 'dm', publicKey: ALICE_KEY, senderName: null });
    });
  }

  it('plays the mood animation before the line', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    emitDm();
    expect(fake.actions).toEqual(['play:GetAttention', `say:${DM_LINE}`]);
  });

  it('gestures toward the sidebar row of the sender when it is on screen', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    addAnchor(conversationAnchor('contact', ALICE_KEY));
    emitDm();
    expect(fake.agent.pointAt).toHaveBeenCalledWith({ x: 100, y: 120 }, expect.anything());
    expect(fake.actions).toEqual(['play:GetAttention', 'play:GestureLeft', `say:${DM_LINE}`]);
  });

  it('speaks while it gestures, and only moves on when both are done', async () => {
    const fake = makeFakeBuddy();
    // The mood animation ends at once; the gesture takes a while.
    let endGesture = () => {};
    fake.playback.run = (name, end) => {
      if (name.startsWith('Gesture')) endGesture = end;
      else end();
    };
    await showBuddy(fake);
    addAnchor(conversationAnchor('contact', ALICE_KEY));
    vi.useFakeTimers();
    emitDm();
    expect(fake.actions).toEqual(['play:GetAttention', 'play:GestureLeft', `say:${DM_LINE}`]);
    expect(fake.done.count).toBe(0);
    act(() => endGesture());
    expect(fake.done.count).toBe(1);
  });

  it('does not keep the text back for a mood that takes long', async () => {
    const fake = makeFakeBuddy();
    let endMood = () => {};
    fake.playback.run = (_name, end) => {
      endMood = end;
    };
    await showBuddy(fake);
    vi.useFakeTimers();
    emitDm();
    expect(fake.spoken).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(fake.spoken).toEqual([DM_LINE]);
    expect(fake.done.count).toBe(0);
    act(() => endMood());
    expect(fake.spoken).toHaveLength(1);
    expect(fake.done.count).toBe(1);
  });

  it('just speaks when the character has no fitting animation', async () => {
    const fake = makeFakeBuddy([]);
    await showBuddy(fake);
    addAnchor(conversationAnchor('contact', ALICE_KEY));
    emitDm();
    expect(fake.actions).toEqual([`say:${DM_LINE}`]);
  });

  it('does a trick now and then, but not while a line waits', async () => {
    vi.useFakeTimers();
    const fake = makeFakeBuddy();
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await act(async () => {});
    expect(fake.agent.show).toHaveBeenCalled();

    fake.queue.held = true;
    emitDm();
    act(() => {
      vi.advanceTimersByTime(6 * 60 * 1000);
    });
    expect(fake.agent.trick).not.toHaveBeenCalled();
    act(() => fake.release());
    act(() => {
      vi.advanceTimersByTime(6 * 60 * 1000);
    });
    expect(fake.agent.trick).toHaveBeenCalled();
  });

  it('says nothing about a group that is switched off', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    act(() => setBuddyGroupOn('messages', false));
    emitDm();
    expect(fake.actions).toEqual([]);
    expect(getBuddyHistory()).toEqual([]);
  });

  it('keeps lines back while muted and sums them up when the mute ends', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    act(() => muteBuddyUntilReload());
    emitDm();
    act(() => {
      emitBuddyEvent({ kind: 'new-node', count: 3, publicKey: null, name: null });
    });
    expect(fake.actions).toEqual([]);
    expect(getBuddyHistory().map((entry) => [entry.kind, entry.shown])).toEqual([
      ['dm', false],
      ['new-node', false],
    ]);

    act(() => unmuteBuddy());
    // One held-back line about three nodes counts as three.
    expect(fake.spoken).toEqual(['While I was quiet: 1 message, 3 new nodes. Click to see them.']);

    emitDm();
    expect(fake.spoken).toContain(DM_LINE);
    expect(getBuddyHistory().slice(-1)[0]).toMatchObject({ kind: 'dm', shown: true });
  });

  it('says no summary when nothing was kept back', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    act(() => muteBuddyUntilReload());
    act(() => unmuteBuddy());
    expect(fake.spoken).toEqual([]);
  });

  it('drops a page tip while muted and gives it on a later visit', async () => {
    const fake = makeFakeBuddy();
    act(() => muteBuddyUntilReload());
    const props = hostProps({ activePage: 'map' });
    const { rerender } = await showBuddy(fake, props);
    expect(fake.spoken).toEqual([]);

    act(() => unmuteBuddy());
    expect(fake.spoken).toEqual([]); // tips are not part of the summary
    rerender(<BuddyHost {...props} activePage="search" />);
    rerender(<BuddyHost {...props} activePage="map" />);
    expect(fake.spoken).toContain(
      "It looks like you're looking at the map. Drag to pan, scroll to zoom."
    );
  });

  it('does not repeat a battery warning after a reload', async () => {
    const props = hostProps({
      health: { radio_stats: { battery_mv: 3300 } } as unknown as HealthStatus,
    });
    const first = makeFakeBuddy();
    const view = await showBuddy(first, props);
    expect(first.spoken.some((line) => line.includes("radio's battery"))).toBe(true);
    expect(getWarnedBatteries()).toEqual(['self']);
    view.unmount();

    const second = makeFakeBuddy();
    await showBuddy(second, props);
    expect(second.spoken.some((line) => line.includes("radio's battery"))).toBe(false);
  });

  it('forgets a warned node once its telemetry is gone', async () => {
    localStorage.setItem('rtfm-buddy-battery-warned', JSON.stringify(['self', ALICE_KEY]));
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    await waitFor(() => expect(getWarnedBatteries()).toEqual(['self']));
  });

  /** A single click on the buddy; the menu opens once a double-click is ruled out. */
  function clickBuddy(fake: ReturnType<typeof makeFakeBuddy>) {
    vi.useFakeTimers();
    fireEvent.mouseDown(fake.el, { clientX: 50, clientY: 50 });
    fireEvent.mouseUp(window);
    fireEvent.click(fake.el, { clientX: 50, clientY: 50, detail: 1 });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    vi.useRealTimers();
  }

  it('opens a menu on a single click', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    expect(screen.queryByRole('menu')).toBeNull();
    clickBuddy(fake);
    const menu = screen.getByRole('menu', { name: 'Desktop buddy menu' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    ).toEqual([
      'What did I miss?',
      'Guided walkthrough',
      'Mute for 15 minutes',
      'Mute for 1 hour',
      'Mute until reload',
      'Choose another buddy',
      'Hide until reload',
    ]);
  });

  it('keeps the menu closed for a double-click or a drag', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    vi.useFakeTimers();

    // Double-click: the second click arrives before the menu would open.
    fireEvent.mouseDown(fake.el, { clientX: 50, clientY: 50 });
    fireEvent.click(fake.el, { clientX: 50, clientY: 50, detail: 1 });
    fireEvent.click(fake.el, { clientX: 50, clientY: 50, detail: 2 });
    fireEvent.dblClick(fake.el);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole('menu')).toBeNull();

    // Drag: the pointer ends somewhere else.
    fireEvent.mouseDown(fake.el, { clientX: 50, clientY: 50 });
    fireEvent.mouseUp(window);
    fireEvent.click(fake.el, { clientX: 90, clientY: 120, detail: 1 });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the menu with Escape, a click elsewhere or a click on the buddy', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);

    clickBuddy(fake);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    clickBuddy(fake);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    clickBuddy(fake);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    clickBuddy(fake);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the menu when the buddy starts to speak', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    clickBuddy(fake);
    emitDm();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('lists what it said and kept back, newest first, and opens an entry', async () => {
    const fake = makeFakeBuddy();
    const props = hostProps();
    await showBuddy(fake, props);
    emitDm();
    act(() => muteBuddyUntilReload());
    act(() => {
      emitBuddyEvent({ kind: 'radio', state: 'paused' });
    });

    clickBuddy(fake);
    fireEvent.click(screen.getByRole('menuitem', { name: 'What did I miss?' }));
    const entries = screen.getAllByTestId('buddy-recap-entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('The radio connection is paused.');
    expect(entries[0]).toHaveTextContent('kept back');
    expect(entries[1]).toHaveTextContent(DM_LINE);
    expect(entries[1]).not.toHaveTextContent('kept back');

    fireEvent.click(within(entries[1]).getByRole('button'));
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: ALICE_KEY,
      name: 'Alice',
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('says so when there is nothing to recap, and goes back to the menu', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    clickBuddy(fake);
    fireEvent.click(screen.getByRole('menuitem', { name: 'What did I miss?' }));
    expect(screen.getByText('Nothing yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('menuitem', { name: 'Hide until reload' })).toBeInTheDocument();
  });

  it('opens the recap from the summary line', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    act(() => muteBuddyUntilReload());
    emitDm();
    act(() => unmuteBuddy());
    fireEvent.click(fake.balloonEl);
    expect(screen.getAllByTestId('buddy-recap-entry')[1]).toHaveTextContent(DM_LINE);
  });

  it('mutes from the menu and offers to end the mute', async () => {
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    clickBuddy(fake);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mute for 15 minutes' }));
    expect(getBuddyMute()?.kind).toBe('until');
    expect(screen.queryByRole('menu')).toBeNull();

    clickBuddy(fake);
    expect(screen.queryByRole('menuitem', { name: 'Mute for 1 hour' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'End mute' }));
    expect(getBuddyMute()).toBeNull();
  });

  it('opens the manual at the section for the page on screen', async () => {
    const fake = makeFakeBuddy();
    const props = hostProps({ activePage: 'map' });
    await showBuddy(fake, props);
    clickBuddy(fake);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Help for this page' }));
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'manual',
      id: 'manual',
      name: 'User Guide',
    });
    expect(takeManualSection()).toBe('map');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens the buddy settings and hides the buddy from the menu', async () => {
    const fake = makeFakeBuddy();
    const props = hostProps();
    await showBuddy(fake, props);

    clickBuddy(fake);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose another buddy' }));
    expect(props.onOpenSettings).toHaveBeenCalledWith('appearance');

    clickBuddy(fake);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide until reload' }));
    expect(fake.agent.hide).toHaveBeenCalled();
    await waitFor(() => expect(fake.agent.dispose).toHaveBeenCalled());
    expect(screen.queryByRole('menu')).toBeNull();
  });

  const MQTT_DOWN_LINE =
    'The Home MQTT integration has lost its connection. Click to open its settings.';

  function healthWithFanout(status: string): HealthStatus {
    return {
      fanout_statuses: { m1: { name: 'Home MQTT', type: 'mqtt_private', status } },
    } as unknown as HealthStatus;
  }

  it('announces an integration that stays disconnected for a minute', async () => {
    const fake = makeFakeBuddy();
    const props = hostProps({ health: healthWithFanout('disconnected') });
    const { rerender } = await showBuddy(fake, props);
    vi.useFakeTimers();
    // A fresh health object restarts the check under the fake clock.
    rerender(<BuddyHost {...props} health={healthWithFanout('disconnected')} />);
    act(() => {
      vi.advanceTimersByTime(45_000);
    });
    expect(fake.spoken).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(45_000);
    });
    expect(fake.spoken).toEqual([MQTT_DOWN_LINE]);
    expect(getWarnedServices()).toEqual(['fanout:m1']);

    fireEvent.click(fake.balloonEl);
    expect(props.onOpenSettings).toHaveBeenCalledWith('integrations');

    // Still down: said once.
    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    expect(fake.spoken).toEqual([MQTT_DOWN_LINE]);
  });

  it('stays quiet about an integration that reconnects within the minute', async () => {
    const fake = makeFakeBuddy();
    const props = hostProps({ health: healthWithFanout('error') });
    const { rerender } = await showBuddy(fake, props);
    vi.useFakeTimers();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    rerender(<BuddyHost {...props} health={healthWithFanout('connected')} />);
    act(() => {
      vi.advanceTimersByTime(180_000);
    });
    expect(fake.spoken).toEqual([]);
    expect(getWarnedServices()).toEqual([]);
  });

  it('does not repeat an integration warning after a reload', async () => {
    localStorage.setItem('rtfm-buddy-services-warned', JSON.stringify(['fanout:m1']));
    const fake = makeFakeBuddy();
    const props = hostProps({ health: healthWithFanout('disconnected') });
    const { rerender } = await showBuddy(fake, props);
    vi.useFakeTimers();
    rerender(<BuddyHost {...props} health={healthWithFanout('disconnected')} />);
    act(() => {
      vi.advanceTimersByTime(180_000);
    });
    expect(fake.spoken).toEqual([]);
  });

  function snmpNode(publicKey: string, name: string, lastError: string | null) {
    return {
      public_key: publicKey,
      name,
      poll_enabled: true,
      last_ok_at: 1,
      last_error: lastError,
      last_error_at: lastError ? 2 : null,
    };
  }

  it('announces an SNMP node that stopped answering and opens its page', async () => {
    apiMock.snmpNodes.mockResolvedValue([
      snmpNode(ALICE_KEY, 'Alice', 'timeout'),
      snmpNode(BOB_KEY, 'Bob', null),
    ]);
    const fake = makeFakeBuddy();
    const props = hostProps();
    await showBuddy(fake, props);
    await waitFor(() =>
      expect(fake.spoken).toEqual(['Alice stopped answering SNMP. Click to open it.'])
    );
    expect(getWarnedServices()).toEqual([`snmp:${ALICE_KEY}`]);
    fireEvent.click(fake.balloonEl);
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'snmp',
      id: ALICE_KEY,
      name: 'Alice',
    });
  });

  it('ignores SNMP nodes whose polling is switched off', async () => {
    apiMock.snmpNodes.mockResolvedValue([
      { ...snmpNode(ALICE_KEY, 'Alice', 'timeout'), poll_enabled: false },
    ]);
    const fake = makeFakeBuddy();
    await showBuddy(fake);
    await waitFor(() => expect(apiMock.snmpNodes).toHaveBeenCalled());
    await act(async () => {});
    expect(fake.spoken).toEqual([]);
  });

  it('does not ask for SNMP nodes while that topic is switched off', async () => {
    setBuddyGroupOn('services', false);
    const fake = makeFakeBuddy();
    const props = hostProps({ health: healthWithFanout('disconnected') });
    const { rerender } = await showBuddy(fake, props);
    await act(async () => {});
    expect(apiMock.snmpNodes).not.toHaveBeenCalled();
    vi.useFakeTimers();
    rerender(<BuddyHost {...props} health={healthWithFanout('disconnected')} />);
    act(() => {
      vi.advanceTimersByTime(180_000);
    });
    expect(fake.spoken).toEqual([]);
    // Nothing was said, so it may still be said once the topic is back on.
    expect(getWarnedServices()).toEqual([]);
  });

  it('tells about a direct message that got no acknowledgement', async () => {
    const fake = makeFakeBuddy();
    const props = hostProps();
    await showBuddy(fake, props);
    act(() => {
      emitBuddyEvent({ kind: 'send-failed', publicKey: ALICE_KEY, name: null });
    });
    expect(fake.spoken).toEqual([
      'Your message to Alice got no acknowledgement. Click to open the chat.',
    ]);
    fireEvent.click(fake.balloonEl);
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: ALICE_KEY,
      name: 'Alice',
    });
  });

  it('saves the dragged position', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());

    fake.el.style.left = '100px';
    fake.el.style.top = '300px';
    drag(fake.el, 20, 40);
    expect(getBuddyPosition()).toEqual({ x: 120, y: 340 });
  });

  it('loads the buddy again when its size or motion is changed, and only then', async () => {
    applyTheme('windows-95');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());
    expect(loadBuddyAgentMock.mock.calls).toEqual([
      ['clippy', { size: 'normal', motion: 'system' }],
    ]);

    const large = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(large.agent);
    act(() => setBuddySize('large'));
    await waitFor(() => expect(large.agent.show).toHaveBeenCalled());
    expect(fake.agent.dispose).toHaveBeenCalled();
    act(() => setBuddyMotion('calm'));
    await act(async () => {});
    expect(loadBuddyAgentMock).toHaveBeenLastCalledWith('clippy', {
      size: 'large',
      motion: 'calm',
    });

    act(() => setBuddyBatteryThreshold(35));
    act(() => setBuddySize('large'));
    await act(async () => {});
    expect(loadBuddyAgentMock).toHaveBeenCalledTimes(3);
  });

  it('right-click sends the buddy away until a different buddy is picked', async () => {
    applyTheme('windows-95');
    setBuddyAgent('clippy');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());

    fireEvent.contextMenu(fake.el);
    expect(fake.agent.hide).toHaveBeenCalled();
    await waitFor(() => expect(fake.agent.dispose).toHaveBeenCalled());

    const next = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(next.agent);
    act(() => setBuddyAgent('merlin'));
    await waitFor(() => expect(next.agent.show).toHaveBeenCalled());
    expect(loadBuddyAgentMock).toHaveBeenLastCalledWith('merlin', expect.anything());
  });

  it('disposes the default Clippy when leaving Windows 95 for another theme', async () => {
    applyTheme('windows-95');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());
    act(() => applyTheme('original'));
    expect(fake.agent.dispose).toHaveBeenCalled();
    expect(isBuddyDiscovered()).toBe(true);
  });

  it('keeps a chosen buddy on other themes once Windows 95 was used', async () => {
    applyTheme('windows-95');
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(fake.agent);
    render(<BuddyHost {...hostProps()} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());
    act(() => applyTheme('original'));

    const next = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValue(next.agent);
    act(() => setBuddyAgent('rover'));
    await waitFor(() => expect(next.agent.show).toHaveBeenCalled());
    expect(loadBuddyAgentMock).toHaveBeenLastCalledWith('rover', expect.anything());
  });
});

describe('BuddySettings', () => {
  it('is hidden on other themes until Windows 95 was used', () => {
    render(<BuddySettings />);
    expect(screen.queryByTestId('buddy-settings')).toBeNull();
  });

  it('is offered on other themes after Windows 95 was used, starting at Off', () => {
    markBuddyDiscovered();
    render(<BuddySettings />);
    expect(screen.getByLabelText('Desktop buddy')).toHaveValue('off');
  });

  it('picks a buddy and saves the battery threshold', () => {
    applyTheme('windows-95');
    render(<BuddySettings />);
    const select = screen.getByLabelText('Desktop buddy');
    expect(select).toHaveValue('clippy');
    expect(screen.getByLabelText(/Battery warning below/)).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'merlin' } });
    expect(getBuddyAgent()).toBe('merlin');

    const threshold = screen.getByLabelText(/Battery warning below/);
    fireEvent.change(threshold, { target: { value: '35' } });
    fireEvent.blur(threshold);
    expect(getBuddyBatteryThreshold()).toBe(35);

    fireEvent.change(select, { target: { value: 'off' } });
    expect(getBuddyAgent()).toBeNull();
    expect(select).toHaveValue('off');
    expect(screen.queryByLabelText(/Battery warning below/)).toBeNull();
    expect(screen.queryByText('Tell me about')).toBeNull();
  });

  it('sets the size and the motion', () => {
    applyTheme('windows-95');
    render(<BuddySettings />);
    const size = screen.getByLabelText('Size');
    const motion = screen.getByLabelText('Movement');
    expect(size).toHaveValue('normal');
    expect(motion).toHaveValue('system');

    fireEvent.change(size, { target: { value: 'small' } });
    fireEvent.change(motion, { target: { value: 'full' } });
    expect(getBuddyLook()).toEqual({ size: 'small', motion: 'full' });
    expect(size).toHaveValue('small');
    expect(motion).toHaveValue('full');
  });

  it('switches a group of lines off and on again', () => {
    applyTheme('windows-95');
    render(<BuddySettings />);
    const tips = screen.getByRole('checkbox', { name: 'Page tips' });
    expect(tips).toBeChecked();
    // Eight switches, and "This device only".
    expect(screen.getAllByRole('checkbox')).toHaveLength(9);
    expect(screen.getByRole('checkbox', { name: 'Integrations and SNMP' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Watched nodes and routes' })).toBeChecked();

    fireEvent.click(tips);
    expect(isBuddyGroupOn('tips')).toBe(false);
    expect(tips).not.toBeChecked();

    fireEvent.click(tips);
    expect(isBuddyGroupOn('tips')).toBe(true);
  });

  it('mutes for a while, shows until when, and ends the mute', () => {
    applyTheme('windows-95');
    render(<BuddySettings />);
    const before = Date.now();
    fireEvent.click(screen.getByRole('button', { name: '1 hour' }));

    const mute = getBuddyMute();
    expect(mute?.kind).toBe('until');
    expect(mute?.kind === 'until' ? mute.until - before : 0).toBeGreaterThanOrEqual(3_600_000);
    expect(screen.getByText(/^Muted until \d/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '1 hour' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'End now' }));
    expect(getBuddyMute()).toBeNull();
    expect(screen.getByRole('button', { name: '15 minutes' })).toBeInTheDocument();
  });

  it('mutes until the page is reloaded', () => {
    applyTheme('windows-95');
    render(<BuddySettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Until reload' }));
    expect(getBuddyMute()).toEqual({ kind: 'reload' });
    expect(screen.getByText('Muted until you reload the page.')).toBeInTheDocument();
  });

  it('saves quiet hours once both times are set, and clears them', () => {
    applyTheme('windows-95');
    render(<BuddySettings />);
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();

    fireEvent.change(from, { target: { value: '22:00' } });
    expect(getBuddyQuietHours()).toBeNull();
    fireEvent.change(to, { target: { value: '07:00' } });
    expect(getBuddyQuietHours()).toEqual({ from: '22:00', to: '07:00' });

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(getBuddyQuietHours()).toBeNull();
    expect(from).toHaveValue('');
    expect(to).toHaveValue('');
  });

  it('shows stored quiet hours', () => {
    applyTheme('windows-95');
    localStorage.setItem('rtfm-buddy-quiet-hours', '{"from":"23:30","to":"06:15"}');
    render(<BuddySettings />);
    expect(screen.getByLabelText('From')).toHaveValue('23:30');
    expect(screen.getByLabelText('To')).toHaveValue('06:15');
  });

  it('keeps the compact copy to the picker and the battery threshold', () => {
    applyTheme('windows-95');
    render(<BuddySettings compact />);
    expect(screen.getByLabelText('Desktop buddy')).toHaveValue('clippy');
    expect(screen.getByLabelText(/Battery warning below/)).toBeInTheDocument();
    expect(screen.queryByText('Tell me about')).toBeNull();
    expect(screen.queryByLabelText('Size')).toBeNull();
    expect(screen.queryByLabelText('Movement')).toBeNull();
    expect(screen.queryByRole('button', { name: '15 minutes' })).toBeNull();
    expect(screen.queryByLabelText('From')).toBeNull();
  });
});
