import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyTemplate,
  checkFilterTemplate,
  loadTemplateUndo,
  ORDINARY_STOPPED,
  parseFilterTemplate,
  PERSONA_NAME_PATTERNS,
  SPAM_TEMPLATE_FILES,
  SPAM_TEMPLATES,
  storeTemplateUndo,
  templateText,
  type FilterBlock,
} from '../filterTemplates/filterTemplates';

const file = (settings: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  $schema: './schema.json',
  type: 'dmc-filter-template',
  version: 1,
  id: 'my-hilltop',
  name: 'Hilltop',
  description: { en: 'For a high repeater.' },
  author: 'Someone',
  minFirmware: 'v1.19.0.1-dev',
  tags: ['hilltop'],
  settings: { enabled: true, ...settings },
  ...extra,
});

const current: FilterBlock = {
  filter_enabled: true,
  filter_dryrun: false,
  filter_min_hash_bytes: 3,
  filter_malformed: true,
  filter_types: { GRP_TXT: { hops_max: 5, rate_limit: 1, rate_secs: 9, soft: 0 } },
  filter_channels: [{ hash: 'ab', label: '', name: '' }],
  filter_advert_hours: 24,
  filter_age_minutes: 60,
  filter_snr_min: -5,
  filter_paths: ['A1'],
  filter_sender_rules: [{ pattern: 'Mine*', secs: 0, prob: 100 }],
  filter_text_rules: [{ pattern: 'mine', secs: 0, prob: 100 }],
  filter_watch: ['secret'],
  filter_allow: [{ pattern: 'Friend', channel: '' }],
};

describe('filter templates', () => {
  beforeEach(() => localStorage.clear());

  it('ships seven valid templates with a tested share of ordinary traffic', () => {
    expect(SPAM_TEMPLATE_FILES.flatMap((f) => checkFilterTemplate(f).problems)).toEqual([]);
    expect(SPAM_TEMPLATES).toHaveLength(7);
    expect(Object.keys(ORDINARY_STOPPED).sort()).toEqual(SPAM_TEMPLATES.map((t) => t.id).sort());
    for (const template of SPAM_TEMPLATES) {
      expect(template.unsupported.filter((key) => key !== 'loopCheck')).toEqual([]);
      for (const lang of ['en', 'nl', 'de']) {
        expect(templateText(template.description, lang)).not.toMatch(/\u2014/);
      }
    }
  });

  it('raises the hop limit of every packet type that defaults to 8', () => {
    for (const template of SPAM_TEMPLATES) {
      const types = applyTemplate(template, current, true).filter_types;
      expect(Object.keys(types)).toHaveLength(12);
      for (const limits of Object.values(types)) expect(limits.hops_max).toBeGreaterThan(8);
    }
  });

  it('replaces the whole filter but keeps watched channels and exceptions', () => {
    const { template } = checkFilterTemplate(
      file({
        perType: [null, { hops: 20 }, { rateLimit: 10, rateSecs: 30, soft: 6 }],
        senders: [{ pattern: 'DeBaron*' }],
        channels: ['#busy'],
        paths: ['a1b2'],
        watch: ['#test'],
        allows: [{ sender: 'Friend' }, { sender: 'Other', channel: '#test' }],
      })
    );
    const next = applyTemplate(template!, current, true);
    expect(next).toMatchObject({
      filter_enabled: true,
      filter_dryrun: true,
      filter_min_hash_bytes: 1,
      filter_malformed: false,
      filter_channels: [{ hash: '', label: '', name: '#busy' }],
      filter_advert_hours: 0,
      filter_age_minutes: 0,
      filter_snr_min: null,
      filter_paths: ['A1B2'],
      filter_sender_rules: [{ pattern: 'DeBaron*', secs: 0, prob: 100 }],
      filter_text_rules: [],
      filter_watch: ['secret', '#test'],
      filter_allow: [
        { pattern: 'Friend', channel: '' },
        { pattern: 'Other', channel: '#test' },
      ],
    });
    expect(next.filter_types.REQ).toEqual({ hops_max: 8, rate_limit: 5, rate_secs: 60, soft: 0 });
    expect(next.filter_types.RESPONSE.hops_max).toBe(20);
    expect(next.filter_types.TXT_MSG).toEqual({
      hops_max: 8,
      rate_limit: 10,
      rate_secs: 30,
      soft: 6,
    });
    expect(next.filter_types.GRP_TXT.hops_max).toBe(32);
    expect(applyTemplate(template!, current, false).filter_dryrun).toBe(false);
  });

  it.each([
    ['another file type', file({}, { type: 'something' }), 'type'],
    ['a newer version', file({}, { version: 2 }), 'version'],
    ['an unknown field', file({}, { extra: 1 }), 'extra'],
    ['an unknown setting', file({ constructor: true }), 'settings.constructor'],
    ['a missing switch', file({ enabled: undefined }), 'settings.enabled'],
    ['a hop limit out of range', file({ perType: [{ hops: 65 }] }), 'settings.perType'],
    [
      'a rule that is too long',
      file({ senders: [{ pattern: 'x'.repeat(16) }] }),
      'settings.senders',
    ],
    ['a rule with a space', file({ texts: [{ pattern: 'a b' }] }), 'settings.texts'],
    ['a private channel to block', file({ channels: ['secret'] }), 'settings.channels'],
    ['no object', [], 'JSON'],
  ])('refuses %s', (_label, data, problem) => {
    const result = checkFilterTemplate(data);
    expect(result.template).toBeNull();
    expect(result.problems).toContain(problem);
  });

  it('refuses text that is not JSON', () => {
    expect(parseFilterTemplate('{').problems).toEqual(['JSON']);
  });

  it('names what the host repeater does not have, only when the file uses it', () => {
    const used = checkFilterTemplate(file({ loopCheck: true, pathFirst: 1, watch: ['secret'] }));
    expect(used.template?.unsupported).toEqual(['loopCheck', 'pathFirst', 'watchKeys']);
    expect(
      applyTemplate(used.template!, { ...current, filter_watch: [] }, true).filter_watch
    ).toEqual([]);
    const unused = checkFilterTemplate(file({ loopCheck: false, flow: { enabled: false } }));
    expect(unused.template?.unsupported).toEqual([]);
  });

  it('remembers the filter before a template, and ignores a damaged entry', () => {
    expect(loadTemplateUndo()).toBeNull();
    storeTemplateUndo({ name: 'Hilltop', before: current });
    expect(loadTemplateUndo()).toEqual({ name: 'Hilltop', before: current });
    localStorage.setItem('remoteterm-host-repeater-template-undo', '{"name":"x","before":{}}');
    expect(loadTemplateUndo()).toBeNull();
  });

  it('turns the persona rules into whole-name patterns', () => {
    const hidden = (name: string) =>
      PERSONA_NAME_PATTERNS.some((p) => new RegExp(`^(?:${p})$`, 'i').test(name));
    expect(PERSONA_NAME_PATTERNS).toHaveLength(6);
    for (const name of ['DeBaron12', 'VluggeJapie', 'ClownBassie7', 'Robin12', 'Adriaan3', 'B2-1'])
      expect(hidden(name)).toBe(true);
    for (const name of ['Robin', 'Adriaan', 'Robin PA1', 'B2-', 'MyRobin12'])
      expect(hidden(name)).toBe(false);
  });
});
