import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Channel, Contact, HealthStatus } from '../types';
import { CONTACT_TYPE_REPEATER } from '../types';
import type { BuddyTourStep } from '../buddy/buddyTourSteps';

const loadBuddyAgentMock = vi.fn();
vi.mock('../buddy/agents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../buddy/agents')>()),
  loadBuddyAgent: (...args: unknown[]) => loadBuddyAgentMock(...args),
}));

vi.mock('../api', () => ({
  api: {
    getLatestTelemetry: vi.fn().mockResolvedValue({}),
    snmpNodes: vi.fn().mockResolvedValue([]),
    getOpenHopStatus: vi.fn().mockResolvedValue({ configured: false }),
    getOpenHopUpdateStatus: vi.fn(),
    getMeshcomodConfig: vi.fn().mockResolvedValue({ cad_supported: false }),
  },
}));
vi.mock('../hooks/useUpdateStatus', () => ({ useUpdateStatus: () => ({ status: null }) }));

// The stops of the running build, so a test can bring an update.
const build = vi.hoisted(() => ({ stops: [] as BuddyTourStep[] }));
vi.mock('../buddy/whatsnew', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../buddy/whatsnew')>()),
  whatsNewStops: () => build.stops,
}));

import { BuddyHost, __resetBuddySessionState } from '../buddy/BuddyHost';
import {
  declineBuddyTourOffer,
  endBuddyTour,
  getBuddyTourOffer,
  getBuddyTourState,
  getWhatsNewCount,
  getWhatsNewRun,
  isBuddyTourAvailable,
  isWhatsNewOfferOn,
  moveBuddyTour,
  noteBuddyTourContext,
  noteBuddyTourRadio,
  pauseBuddyTour,
  resumeBuddyTour,
  setWhatsNewOfferOn,
  snoozeBuddyTourOffer,
  startBuddyTour,
  __resetBuddyTourForTests,
} from '../buddy/buddyTour';
import { BUDDY_TOUR_KEY, markBuddyTourInstall, WHATS_NEW_SEEN_KEY } from '../buddy/buddyTourBoot';
import { __resetBuddyMuteForTests } from '../buddy/buddyPrefs';
import { NO_BUDDY_TOUR_CONTEXT } from '../buddy/buddyTourSteps';
import { ManualView } from '../components/ManualView';
import { WhatsNewSetting } from '../components/settings/BuddySettings';
import { I18nProvider, useLocale } from '../i18n';
import { applyTheme } from '../utils/theme';

const REPEATER_KEY = 'd4'.repeat(32);
const CHANNEL_KEY = 'c1'.repeat(16);

function stop(day: number, extra: Partial<BuddyTourStep> = {}): BuddyTourStep {
  const name = `Change ${day}`;
  return {
    id: `2026-01-${String(day).padStart(2, '0')}-change`,
    page: null,
    anchors: [],
    title: { en: name, nl: `Wijziging ${day}`, de: `Änderung ${day}` },
    text: { en: `Text ${day}`, nl: `Tekst ${day}`, de: `Inhalt ${day}` },
    ...extra,
  };
}

function days(from: number, to: number): BuddyTourStep[] {
  return Array.from({ length: to - from + 1 }, (_, i) => stop(from + i));
}

function id(day: number): string {
  return stop(day).id;
}

function runIds(): string[] {
  return (getWhatsNewRun()?.steps ?? []).map((step) => step.id);
}

function seen(): string[] {
  return JSON.parse(localStorage.getItem(WHATS_NEW_SEEN_KEY) ?? '[]');
}

/** Go one stop on, as the panel's "Next" does. */
function next() {
  moveBuddyTour(getWhatsNewRun()?.steps ?? [], 1);
}

/** The page loads again, perhaps with a newer build, and the app's data is in. */
function reload(stops: BuddyTourStep[] = build.stops) {
  build.stops = stops;
  __resetBuddyTourForTests();
  noteBuddyTourContext(NO_BUDDY_TOUR_CONTEXT);
}

function existingUser() {
  localStorage.setItem('remoteterm-theme', 'light');
  markBuddyTourInstall(localStorage);
}

function hostProps(overrides: Partial<Parameters<typeof BuddyHost>[0]> = {}) {
  return {
    health: {} as HealthStatus | null,
    dataLoaded: true,
    contacts: [] as Contact[],
    channels: [{ key: CHANNEL_KEY, name: 'Public' } as Channel],
    activePage: null,
    onSelectConversation: vi.fn(),
    onOpenSettings: vi.fn(),
    onNavigateMentionToMessage: vi.fn(),
    ...overrides,
  };
}

function makeFakeAgent() {
  const el = document.createElement('div');
  const balloonEl = document.createElement('div');
  document.body.append(el, balloonEl);
  return {
    _el: el,
    _animator: { _data: { framesize: [124, 93] }, exitAnimation: vi.fn() },
    _balloon: {
      _balloon: balloonEl,
      CLOSE_BALLOON_DELAY: 2000,
      hide: vi.fn(),
      speak: vi.fn((complete: () => void) => complete()),
    },
    hasAnimation: () => false,
    _playInternal: vi.fn(),
    _getDirection: vi.fn(() => 'Left'),
    _addToQueue: vi.fn((fn: (complete: () => void) => void) => fn(() => {})),
    _onQueueEmpty: vi.fn(),
    stop: vi.fn(),
    show: vi.fn(),
    hide: vi.fn((_fast: boolean, cb?: () => void) => cb?.()),
    reposition: vi.fn(),
    animate: vi.fn(),
    dispose: vi.fn(() => {
      el.remove();
      balloonEl.remove();
    }),
  };
}

function SwitchToDutch() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('nl')}>switch language</button>;
}

function panel(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Guided walkthrough' });
}

async function waitForPanel(): Promise<void> {
  await waitFor(() => expect(panel().contains(document.activeElement)).toBe(true));
}

beforeEach(() => {
  localStorage.clear();
  applyTheme('original');
  reload(days(1, 3));
  __resetBuddySessionState();
  __resetBuddyMuteForTests();
  loadBuddyAgentMock.mockReset().mockResolvedValue(makeFakeAgent());
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  document.body.replaceChildren();
  localStorage.clear();
  __resetBuddyTourForTests();
});

describe("what's-new offer", () => {
  it('offers the stops that ship with it to a browser that was in use', () => {
    existingUser();
    expect(getBuddyTourOffer()).toBe('whatsnew');
    expect(getWhatsNewCount()).toBe(3);
  });

  it('counts everything as seen on a fresh install, and offers only what comes later', () => {
    localStorage.clear(); // a fresh browser
    markBuddyTourInstall(localStorage);
    reload();
    expect(getBuddyTourOffer()).toBe('main');
    expect(seen()).toEqual([id(1), id(2), id(3)]);
    declineBuddyTourOffer('main');
    reload();
    expect(getBuddyTourOffer()).toBeNull();
    reload(days(1, 4));
    expect(getBuddyTourOffer()).toBe('whatsnew');
    expect(getWhatsNewCount()).toBe(1);
  });

  it('turns the fresh-install marker into seen stops as soon as the app loads', async () => {
    localStorage.clear(); // a fresh browser
    markBuddyTourInstall(localStorage);
    vi.resetModules();
    await import('../buddy/buddyTour');
    expect(seen()).toEqual([id(1), id(2), id(3)]);
  });

  it('waits for the walkthrough card and shows one card per page load', () => {
    existingUser();
    localStorage.setItem(BUDDY_TOUR_KEY, JSON.stringify({ status: 'offer' }));
    expect(getBuddyTourOffer()).toBe('main');
    startBuddyTour('main', true);
    endBuddyTour();
    expect(getBuddyTourOffer()).toBeNull();
    reload();
    expect(getBuddyTourOffer()).toBe('whatsnew');
    // The radio answers while the card is on screen: the card stays.
    noteBuddyTourRadio({ cli: true, meshcomod: false, filter: false, cad: false });
    expect(getBuddyTourOffer()).toBe('whatsnew');
    declineBuddyTourOffer('whatsnew');
    expect(getBuddyTourOffer()).toBeNull();
    reload();
    noteBuddyTourRadio({ cli: true, meshcomod: false, filter: false, cad: false });
    expect(getBuddyTourOffer()).toBe('mc118');
  });

  it('comes back after "Not now" and not after "Skip this update"', () => {
    existingUser();
    snoozeBuddyTourOffer('whatsnew');
    expect(getBuddyTourOffer()).toBeNull();
    reload();
    expect(getBuddyTourOffer()).toBe('whatsnew');
    declineBuddyTourOffer('whatsnew');
    reload();
    expect(getBuddyTourOffer()).toBeNull();
    reload(days(1, 5));
    expect(getWhatsNewCount()).toBe(2);
  });

  it('is off with the switch, and nothing is lost meanwhile', () => {
    existingUser();
    expect(isWhatsNewOfferOn()).toBe(true);
    setWhatsNewOfferOn(false);
    expect(getBuddyTourOffer()).toBeNull();
    reload();
    expect(getBuddyTourOffer()).toBeNull();
    setWhatsNewOfferOn(true);
    expect(getBuddyTourOffer()).toBe('whatsnew');
  });

  it('leaves out what this setup cannot show, and offers it once it can', () => {
    existingUser();
    build.stops = [stop(1), stop(2, { needs: ['repeater'] })];
    expect(getWhatsNewCount()).toBe(1);
    declineBuddyTourOffer('whatsnew');
    expect(seen()).toEqual([id(1)]);
    reload();
    expect(getBuddyTourOffer()).toBeNull();
    noteBuddyTourContext({ ...NO_BUDDY_TOUR_CONTEXT, repeaterKey: REPEATER_KEY });
    expect(getBuddyTourOffer()).toBe('whatsnew');
    expect(getWhatsNewCount()).toBe(1);
  });

  it('waits until it is known what can be shown', () => {
    existingUser();
    build.stops = [stop(1), stop(2, { needs: ['channel'] })];
    __resetBuddyTourForTests();
    expect(getBuddyTourOffer()).toBeNull();
    noteBuddyTourContext({ ...NO_BUDDY_TOUR_CONTEXT, hasChannel: true });
    expect(getBuddyTourOffer()).toBe('whatsnew');
    declineBuddyTourOffer('whatsnew');
    expect(seen()).toEqual([id(1), id(2)]);
  });

  it('shows no card and starts no tour when nothing can be shown', () => {
    existingUser();
    build.stops = [stop(1, { needs: ['repeater'] })];
    expect(getBuddyTourOffer()).toBeNull();
    expect(isBuddyTourAvailable('whatsnew')).toBe(false);
    startBuddyTour('whatsnew');
    expect(getBuddyTourState('whatsnew').phase).toBe('idle');
  });

  it('survives malformed storage and drops ids that no longer exist', () => {
    existingUser();
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '{oops');
    expect(getWhatsNewCount()).toBe(3);
    localStorage.setItem(WHATS_NEW_SEEN_KEY, JSON.stringify([id(1), 7, '2020-01-01-gone']));
    reload();
    expect(getWhatsNewCount()).toBe(2);
    declineBuddyTourOffer('whatsnew');
    expect(seen()).toEqual([id(1), id(2), id(3)]);
  });

  it('offers nothing in a browser that cannot remember it', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    reload();
    expect(getBuddyTourOffer()).toBeNull();
    // The User Guide button still works.
    startBuddyTour('whatsnew');
    next();
    expect(getBuddyTourState('whatsnew')).toEqual({ phase: 'running', stepId: id(2) });
  });
});

describe("what's-new run", () => {
  beforeEach(existingUser);

  it('walks the unseen stops from the card and is done afterwards', () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, JSON.stringify([id(1)]));
    startBuddyTour('whatsnew', true);
    expect(runIds()).toEqual([id(2), id(3)]);
    next();
    next();
    expect(getBuddyTourState('whatsnew').phase).toBe('idle');
    expect(seen()).toEqual([id(1), id(2), id(3)]);
    reload();
    expect(getBuddyTourOffer()).toBeNull();
  });

  it('shows the newest eight of many, and counts the rest as seen at the end', () => {
    build.stops = days(1, 11);
    expect(getWhatsNewCount()).toBe(11);
    startBuddyTour('whatsnew', true);
    expect(runIds()).toEqual(days(4, 11).map((step) => step.id));
    expect(getWhatsNewRun()?.more).toHaveLength(3);
    endBuddyTour();
    reload();
    expect(getBuddyTourOffer()).toBeNull();
  });

  it('replays the newest eight at any time', () => {
    build.stops = days(1, 11);
    declineBuddyTourOffer('whatsnew');
    startBuddyTour('whatsnew');
    expect(runIds()).toEqual(days(4, 11).map((step) => step.id));
    // Older stops that were already seen are not announced as "more".
    expect(getWhatsNewRun()?.more).toEqual([]);
  });

  it('keeps its stops while it runs', () => {
    startBuddyTour('whatsnew', true);
    noteBuddyTourContext({ ...NO_BUDDY_TOUR_CONTEXT, hasChannel: true });
    build.stops = days(1, 5);
    expect(runIds()).toEqual([id(1), id(2), id(3)]);
  });

  it('comes back paused at the same stop after a reload, without a card', () => {
    startBuddyTour('whatsnew', true);
    next();
    reload();
    expect(getBuddyTourState('whatsnew')).toEqual({ phase: 'paused', stepId: id(2) });
    expect(getBuddyTourOffer()).toBeNull();
    resumeBuddyTour('whatsnew');
    expect(runIds()).toEqual([id(1), id(2), id(3)]);
    expect(getBuddyTourState('whatsnew')).toEqual({ phase: 'running', stepId: id(2) });
  });

  it('puts what was not passed and what is new together after an update', () => {
    startBuddyTour('whatsnew', true);
    next();
    pauseBuddyTour();
    expect(getBuddyTourOffer()).toBeNull();
    reload(days(1, 4));
    expect(getBuddyTourOffer()).toBe('whatsnew');
    expect(getWhatsNewCount()).toBe(3);
    // Also when it is resumed from the guide after "Not now".
    snoozeBuddyTourOffer('whatsnew');
    expect(getBuddyTourState('whatsnew').phase).toBe('paused');
    resumeBuddyTour('whatsnew');
    expect(runIds()).toEqual([id(2), id(3), id(4)]);
    expect(getBuddyTourState('whatsnew').stepId).toBe(id(2));
  });

  it('forgets a paused run when the update is skipped', () => {
    startBuddyTour('whatsnew', true);
    pauseBuddyTour();
    reload(days(1, 4));
    declineBuddyTourOffer('whatsnew');
    expect(getBuddyTourState('whatsnew').phase).toBe('idle');
    reload();
    expect(getBuddyTourOffer()).toBeNull();
  });

  it('resumes past a stop that can no longer be shown', () => {
    build.stops = [stop(1), stop(2, { needs: ['repeater'] }), stop(3)];
    noteBuddyTourContext({ ...NO_BUDDY_TOUR_CONTEXT, repeaterKey: REPEATER_KEY });
    startBuddyTour('whatsnew', true);
    next();
    reload();
    resumeBuddyTour('whatsnew');
    expect(runIds()).toEqual([id(1), id(3)]);
    expect(getBuddyTourState('whatsnew').stepId).toBe(id(3));
  });

  it('ends quietly when a paused run holds nothing this build has', () => {
    startBuddyTour('whatsnew', true);
    reload([stop(9, { needs: ['repeater'] })]);
    expect(getBuddyTourState('whatsnew').phase).toBe('idle');
    resumeBuddyTour('whatsnew');
    expect(getBuddyTourState('whatsnew').phase).toBe('idle');
  });

  it('does not offer again in a second tab after the first one ended the tour', () => {
    startBuddyTour('whatsnew', true);
    const other = JSON.stringify([id(1), id(2), id(3)]);
    // The other tab ended its run; this one then moves on and is reloaded.
    localStorage.setItem(WHATS_NEW_SEEN_KEY, other);
    next();
    expect(seen()).toEqual([id(1), id(2), id(3)]);
    reload();
    expect(getBuddyTourOffer()).toBeNull();
  });
});

describe("what's new on screen", () => {
  beforeEach(existingUser);

  it('shows the card with the number of changes and walks them in the app language', async () => {
    build.stops = [
      stop(1, { page: 'settings:chat' }),
      stop(2, { page: 'repeater', needs: ['repeater'] }),
      stop(3, { page: 'settings:integrations', needs: ['apprise'] }),
    ];
    const props = hostProps({
      contacts: [
        { public_key: REPEATER_KEY, name: 'Hill', type: CONTACT_TYPE_REPEATER } as Contact,
      ],
      health: {
        fanout_statuses: { a: { name: 'Phone', type: 'apprise', status: 'connected' } },
      } as unknown as HealthStatus,
    });
    render(
      <I18nProvider>
        <SwitchToDutch />
        <BuddyHost {...props} />
      </I18nProvider>
    );
    const card = await screen.findByRole('dialog', { name: 'RTFM-EV was updated' });
    expect(within(card).getByText(/3 changes/)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Skip this update' })).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Show me' }));

    await waitForPanel();
    expect(within(panel()).getByRole('heading', { name: 'Change 1' })).toBeInTheDocument();
    expect(within(panel()).getByText('Text 1')).toBeInTheDocument();
    expect(props.onOpenSettings).toHaveBeenLastCalledWith('chat');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(props.onSelectConversation).toHaveBeenLastCalledWith({
        type: 'contact',
        id: REPEATER_KEY,
        name: 'Hill',
      })
    );
    fireEvent.click(within(panel()).getByRole('button', { name: 'Next' }));
    expect(props.onOpenSettings).toHaveBeenLastCalledWith('integrations');
    expect(within(panel()).queryByText(/more/)).toBeNull();
    fireEvent.click(screen.getByText('switch language'));
    const dutch = screen.getByRole('dialog');
    expect(within(dutch).getByText('Tekst 3')).toBeInTheDocument();
    fireEvent.click(within(dutch).getByRole('button', { name: 'Afronden' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(seen()).toHaveLength(3);
  });

  it('shows the card once the chats and the radio status are loaded', async () => {
    __resetBuddyTourForTests();
    const props = hostProps();
    const { rerender } = render(<BuddyHost {...props} dataLoaded={false} channels={[]} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<BuddyHost {...props} health={null} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<BuddyHost {...props} />);
    expect(screen.getByRole('dialog', { name: 'RTFM-EV was updated' })).toBeInTheDocument();
  });

  it('says one change in the singular', async () => {
    build.stops = [stop(1)];
    render(<BuddyHost {...hostProps()} />);
    const card = await screen.findByRole('dialog', { name: 'RTFM-EV was updated' });
    expect(within(card).getByText(/1 change[^s]/)).toBeInTheDocument();
  });

  it('says on the last stop how many more there are and where to read them', async () => {
    build.stops = days(1, 10);
    render(<BuddyHost {...hostProps()} />);
    act(() => startBuddyTour('whatsnew', true));
    await waitForPanel();
    expect(within(panel()).queryByText(/2 more/)).toBeNull();
    for (let i = 0; i < 7; i += 1) act(next);
    await waitFor(() =>
      expect(within(panel()).getByText(/2 more .*Settings > About/)).toBeInTheDocument()
    );
  });

  it('is in the User Guide', () => {
    declineBuddyTourOffer('whatsnew');
    render(<ManualView />);
    fireEvent.click(screen.getByRole('button', { name: "What's new" }));
    expect(getBuddyTourState('whatsnew').phase).toBe('running');
    expect(screen.getByText("The what's-new tour is running")).toBeInTheDocument();
    act(() => pauseBuddyTour());
    expect(screen.getByRole('button', { name: "Resume what's new" })).toBeInTheDocument();
  });

  it('has a switch, also when no buddy is available', () => {
    render(<WhatsNewSetting />);
    const box = screen.getByRole('checkbox', { name: 'Offer a tour after an update' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(isWhatsNewOfferOn()).toBe(false);
  });
});
