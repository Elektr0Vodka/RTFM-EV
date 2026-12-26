import { describe, expect, it } from 'vitest';
import { layoutMarks, FLAG_WIDTH } from '../components/charts/markLayout';
import { eventSubject, eventWhen } from '../eventMarks/labels';
import type { TFn } from '../i18n';
import { binScale, binSeconds, indexScale, timeScale } from '../components/charts/markScale';
import {
  categoriesOnGraph,
  marksOnGraph,
  setCategoryOnGraph,
  type MarksSettings,
} from '../eventMarks/choices';
import { readSetting } from '../utils/sharedSettings';
import { contactSubject, eventFitsSubject, INSTALL } from '../eventMarks/subject';
import type { EventCategory, EventMark } from '../types';

const NODE = 'ab'.repeat(32);
const OTHER = 'cd'.repeat(32);

function event(id: number, starts_at: number, patch: Partial<EventMark> = {}): EventMark {
  return {
    id,
    category_id: 1,
    title: `E${id}`,
    note: null,
    starts_at,
    ends_at: null,
    subject_type: 'install',
    subject_key: null,
    subject_name: null,
    hidden: false,
    ...patch,
  } as EventMark;
}

describe('mark scale', () => {
  it('places a moment on a time axis and drops one outside it', () => {
    const scale = timeScale([1000, 2000])!;
    expect(scale.at(1500)).toBe(0.5);
    expect(scale.at(999)).toBeNull();
    expect(scale.at(2001)).toBeNull();
    expect(scale.span(500, 1250)).toEqual([0, 0.25]);
    expect(scale.span(2500, 2600)).toBeNull();
    expect(timeScale([1000, 1000])).toBeNull();
  });

  it('puts a moment in the middle of the bin that holds it', () => {
    const bins = { starts: [0, 60, 120, 180] };
    const scale = binScale(bins, 'band')!;
    expect(scale.at(0)).toBe(0.125);
    expect(scale.at(59)).toBe(0.125);
    expect(scale.at(60)).toBe(0.375);
    // The last bin runs to its end, not to its start.
    expect(scale.at(239)).toBe(0.875);
    expect(scale.at(240)).toBeNull();
    // A period covers whole bins.
    expect(scale.span(70, 130)).toEqual([0.25, 0.75]);
    expect(scale.span(-100, 1000)).toEqual([0, 1]);
  });

  it('finds the length of a bin when the data has a gap', () => {
    expect(binSeconds({ starts: [0, 60, 120, 900, 960] })).toBe(60);
    // A moment in the gap sits between its neighbours, not on a bin it is not in.
    const scale = binScale({ starts: [0, 60, 120, 900, 960] }, 'band')!;
    expect(scale.at(500)).toBeCloseTo((2.5 + 0.5) / 5);
  });

  it('follows the zoom of an index axis', () => {
    const bins = { starts: [0, 60, 120, 180, 240] };
    const scale = indexScale([1, 3], bins)!;
    expect(scale.at(120)).toBe(0.5);
    expect(scale.at(10)).toBeNull();
    expect([scale.from, scale.to]).toEqual([60, 240]);
  });
});

describe('mark layout', () => {
  const scale = timeScale([0, 1000])!;

  it('joins marks that would overlap into one with a count', () => {
    const { flags } = layoutMarks([event(1, 100), event(2, 105), event(3, 800)], scale, 400);
    expect(flags.map((f) => f.events.map((e) => e.id))).toEqual([[1, 2], [3]]);
  });

  it('never puts two flags closer than one flag is wide', () => {
    const many = Array.from({ length: 500 }, (_, i) => event(i, i * 2));
    for (const width of [90, 400, 1600]) {
      const { flags } = layoutMarks(many, scale, width);
      expect(flags.reduce((n, f) => n + f.events.length, 0)).toBe(500);
      for (let i = 1; i < flags.length; i += 1) {
        expect(flags[i].x - flags[i - 1].x).toBeGreaterThanOrEqual(FLAG_WIDTH);
      }
      expect(flags.length).toBeLessThanOrEqual(25);
    }
  });

  it('gives a period a band and a flag on the edge when it began earlier', () => {
    const { flags, bands } = layoutMarks([event(1, -50, { ends_at: 250 })], scale, 400);
    expect(flags[0].x).toBe(0);
    expect(bands).toEqual([{ event: expect.anything(), x: 0, width: 100 }]);
  });

  it('draws a period still going on up to now, also when it began earlier', () => {
    const ongoing = event(1, -5000, { ongoing: true });
    expect(layoutMarks([ongoing], scale, 400, 500).bands).toEqual([
      { event: ongoing, x: 0, width: 200 },
    ]);
    expect(layoutMarks([ongoing], scale, 400, 5000).bands[0].width).toBe(400);
  });
});

describe('when an event was', () => {
  const t = ((key: string) => key) as unknown as TFn;

  it('says that a period is still going on', () => {
    expect(eventWhen(event(1, 100, { ongoing: true }), t)).toBe('event_ongoing');
    expect(eventWhen(event(1, 100), t)).not.toBe('event_ongoing');
  });
});

describe('which graph an event belongs on', () => {
  const aboutNode = event(1, 0, { subject_type: 'contact', subject_key: NODE });

  it('shows an event about a node on that node and on the whole install only', () => {
    expect(eventFitsSubject(aboutNode, contactSubject(NODE))).toBe(true);
    expect(eventFitsSubject(aboutNode, contactSubject(NODE.toUpperCase()))).toBe(true);
    expect(eventFitsSubject(aboutNode, INSTALL)).toBe(true);
    expect(eventFitsSubject(aboutNode, contactSubject(OTHER))).toBe(false);
    expect(eventFitsSubject(aboutNode, contactSubject(null))).toBe(false);
    expect(eventFitsSubject(aboutNode, { type: 'channel', keys: [NODE] })).toBe(false);
    // A link shows both of its ends.
    expect(eventFitsSubject(aboutNode, contactSubject(OTHER, NODE))).toBe(true);
  });

  it('shows an event about the whole install everywhere', () => {
    expect(eventFitsSubject(event(1, 0), contactSubject(OTHER))).toBe(true);
    expect(eventFitsSubject(event(1, 0), { type: 'radio' })).toBe(true);
  });
});

describe('which graph draws which categories', () => {
  const category = (id: number, patch: Partial<EventCategory> = {}): EventCategory => ({
    id,
    builtin: null,
    name: `C${id}`,
    colour: 'sky',
    shape: 'circle',
    shown_by_default: true,
    hidden: false,
    event_count: 1,
    sort: id,
    ...patch,
  });
  const settings = (patch: Partial<MarksSettings> = {}): MarksSettings => ({
    enabled: true,
    allGraphs: false,
    graphs: {},
    ...patch,
  });

  it('draws nothing until it is switched on', () => {
    expect(marksOnGraph(settings(), 'snmp')).toBe(false);
    expect(marksOnGraph(settings({ graphs: { snmp: { on: true } } }), 'snmp')).toBe(true);
    expect(marksOnGraph(settings({ allGraphs: true }), 'snmp')).toBe(true);
    expect(
      marksOnGraph(settings({ allGraphs: true, graphs: { snmp: { on: false } } }), 'snmp')
    ).toBe(false);
    expect(marksOnGraph(settings({ allGraphs: true, enabled: false }), 'snmp')).toBe(false);
  });

  it('starts with the default categories and never draws a hidden one', () => {
    const all = [
      category(1),
      category(2, { shown_by_default: false }),
      category(3, { hidden: true }),
    ];
    expect([...categoriesOnGraph(settings(), 'snmp', all)]).toEqual([1]);
    const own = settings({ graphs: { snmp: { on: true, show: [2, 3], hide: [1] } } });
    expect([...categoriesOnGraph(own, 'snmp', all)]).toEqual([2]);
  });

  it('keeps following the defaults of the categories nobody touched on the graph', () => {
    localStorage.clear();
    const choice = () => JSON.parse(readSetting('event_marks', 'graphs')!).snmp;
    const drawn = (all: EventCategory[]) => [
      ...categoriesOnGraph(settings({ graphs: { snmp: choice() } }), 'snmp', all),
    ];
    const note = category(1);
    const spam = category(2);
    // Note goes off on this graph while Spam is hidden everywhere.
    setCategoryOnGraph('snmp', note, false);
    expect(drawn([note, { ...spam, hidden: true }])).toEqual([]);
    // Spam comes back, and a new category is made.
    expect(drawn([note, spam, category(3)])).toEqual([2, 3]);
    expect(drawn([note, spam, category(4, { shown_by_default: false })])).toEqual([2]);
    // Back to the default is no choice any more.
    setCategoryOnGraph('snmp', note, true);
    expect(choice()).toEqual({ show: null, hide: null });
    // One that is off by default and picked here.
    setCategoryOnGraph('snmp', category(4, { shown_by_default: false }), true);
    expect(choice()).toEqual({ show: [4], hide: null });
  });
});

describe('events of the spam site', () => {
  const imported = event(9, 100, { subject_type: 'region', subject_key: 'nl' });

  it('belong on every graph, like events about the whole install', () => {
    expect(eventFitsSubject(imported, INSTALL)).toBe(true);
    expect(eventFitsSubject(imported, contactSubject(NODE))).toBe(true);
  });

  it('are named as what the site saw', () => {
    const t = ((key: string) => key) as TFn;
    expect(eventSubject(imported, t)).toBe('event_subject_spam_site');
  });
});
