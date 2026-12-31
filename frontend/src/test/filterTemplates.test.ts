import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyTemplate,
  checkFilterTemplate,
  defaultFilter,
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
  filter_channels: [{ hash: 'ab', label: '', name: '', hash_only: false }],
  filter_advert_hours: 24,
  filter_age_minutes: 60,
  filter_snr_min: -5,
  filter_paths: ['A1'],
  filter_sender_rules: [{ pattern: 'Mine*', secs: 0, prob: 100 }],
  filter_text_rules: [{ pattern: 'mine', secs: 0, prob: 100 }],
  filter_watch: ['secret'],
  filter_allow: [{ pattern: 'Friend', channel: '' }],
  filter_loop_check: false,
  filter_path_first: 2,
  filter_forged_hops: ['BEEF'],
  filter_forged_run: 5,
  filter_forged_dm: true,
  filter_air_gate: true,
  filter_air_limit: 7,
  filter_keys: [{ prefix: 'BEEFBEEF', secs: 0 }],
  filter_flow: true,
  filter_flow_direct: true,
  filter_flow_acl: 2,
  filter_flow_classes: {
    req: { burst: 1, secs: 1 },
    conv: { burst: 1, secs: 1 },
    group: { burst: 0, secs: 1 },
    anon: { burst: 1, secs: 1 },
  },
  filter_sweep_targets: 2,
  filter_sweep_minutes: 5,
  filter_dead_requests: 9,
  filter_dead_minutes: 99,
  filter_unscoped_hops: { ADVERT: 3 },
  filter_advert_time: true,
  filter_advert_skew_minutes: 5,
  filter_whitelist_enabled: true,
  filter_whitelist: [{ hash: '', label: '', name: '#mine', hash_only: false }],
  filter_whitelist_limit: 50,
  filter_whitelist_limit_hour: 4,
};

describe('filter templates', () => {
  beforeEach(() => localStorage.clear());

  it('ships seven valid templates with a tested share of ordinary traffic', () => {
    expect(SPAM_TEMPLATE_FILES.flatMap((f) => checkFilterTemplate(f).problems)).toEqual([]);
    expect(SPAM_TEMPLATES).toHaveLength(7);
    expect(Object.keys(ORDINARY_STOPPED).sort()).toEqual(SPAM_TEMPLATES.map((t) => t.id).sort());
    for (const template of SPAM_TEMPLATES) {
      expect(template.unsupported).toEqual([]);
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

  it('turns the loop check on where the template asks for it', () => {
    const on = SPAM_TEMPLATES.filter((t) => applyTemplate(t, current, true).filter_loop_check);
    expect(on.map((t) => t.id).sort()).toEqual([
      'spam-city-hub',
      'spam-dm-floods',
      'spam-entry-area',
      'spam-high-site',
      'spam-rural-relay',
    ]);
  });

  it('puts the newer toolbox settings in the filter, and resets them when left out', () => {
    const unscopedHops = [null, null, null, null, 4, 0, null, null, null, null, null, null];
    const { template } = checkFilterTemplate(
      file({
        loopCheck: true,
        pathFirst: 1,
        paths: Array.from({ length: 16 }, (_, i) => `a${i.toString(16)}`),
        unscopedHops,
        advertTime: true,
        advertSkewMins: 30,
        whitelistEnabled: true,
        whitelist: ['Public', '#test', '0x5A', 'c3'],
        whitelistHashOnly: ['0x5A', 'c3'],
        whitelistLimit: 20,
        whitelistLimitHour: 3,
      })
    );
    expect(template?.unsupported).toEqual([]);
    const next = applyTemplate(template!, current, true);
    expect(next.filter_paths).toHaveLength(16);
    expect(next).toMatchObject({
      filter_loop_check: true,
      filter_path_first: 1,
      filter_unscoped_hops: { ADVERT: 4, GRP_TXT: 0 },
      filter_advert_time: true,
      filter_advert_skew_minutes: 30,
      filter_whitelist_enabled: true,
      filter_whitelist: [
        { hash: '', label: '', name: 'Public', hash_only: false },
        { hash: '', label: '', name: '#test', hash_only: false },
        { hash: '5a', label: '', name: '', hash_only: false },
        { hash: 'c3', label: '', name: '', hash_only: false },
      ],
      filter_whitelist_limit: 20,
      filter_whitelist_limit_hour: 3,
    });

    const plain = applyTemplate(checkFilterTemplate(file({})).template!, current, true);
    expect(plain).toMatchObject({
      filter_loop_check: false,
      filter_path_first: 0,
      filter_forged_hops: [],
      filter_forged_run: 3,
      filter_forged_dm: false,
      filter_air_gate: false,
      filter_air_limit: 0,
      filter_keys: [],
      filter_flow: false,
      filter_flow_direct: false,
      filter_flow_acl: 4,
      filter_flow_classes: {
        req: { burst: 3, secs: 60 },
        conv: { burst: 6, secs: 20 },
        group: { burst: 10, secs: 12 },
        anon: { burst: 4, secs: 150 },
      },
      filter_sweep_targets: 0,
      filter_sweep_minutes: 60,
      filter_dead_requests: 0,
      filter_dead_minutes: 10,
      filter_unscoped_hops: {},
      filter_advert_time: false,
      filter_advert_skew_minutes: 60,
      filter_whitelist_enabled: false,
      filter_whitelist: [],
      filter_whitelist_limit: 0,
      filter_whitelist_limit_hour: 0,
    });
  });

  it('takes over made-up hops, the airtime gate and names on their hash byte', () => {
    const { template } = checkFilterTemplate(
      file({
        forgedHops: ['011e', '011E', 'a1b2c3'],
        forgedRun: 4,
        forgedDm: true,
        airGate: true,
        airLimit: 10,
        channels: ['#busy', '#exact'],
        hashOnly: ['#busy'],
        whitelist: ['#mine'],
        whitelistHashOnly: ['#mine'],
        perType: [{ rateLimit: 5, rateSecs: 0 }],
      })
    );
    expect(template?.unsupported).toEqual([]);
    const next = applyTemplate(template!, current, true);
    expect(next).toMatchObject({
      filter_forged_hops: ['011E', 'A1B2C3'],
      filter_forged_run: 4,
      filter_forged_dm: true,
      filter_air_gate: true,
      filter_air_limit: 10,
      filter_channels: [
        { hash: '', label: '', name: '#busy', hash_only: true },
        { hash: '', label: '', name: '#exact', hash_only: false },
      ],
      filter_whitelist: [{ hash: '', label: '', name: '#mine', hash_only: true }],
    });
    expect(next.filter_types.REQ.rate_secs).toBe(0);
  });

  it('leaves direct messages alone when the template does not name them', () => {
    const { template } = checkFilterTemplate(file({ forgedHops: ['011e'], forgedRun: 3 }));
    expect(applyTemplate(template!, current, true).filter_forged_dm).toBe(false);
  });

  it('takes over the rules by public key and the checks per conversation', () => {
    const { template, problems } = checkFilterTemplate(
      file({
        keyRules: [{ prefix: 'a1b2c3d4' }, { prefix: 'A1B2C3D4E5F6', secs: 60 }],
        flow: {
          enabled: true,
          direct: true,
          acl: 8,
          sweepTargets: 3,
          sweepMins: 30,
          deadRequests: 5,
          classes: { req: { burst: 2, secs: 90 }, group: { burst: 0 } },
        },
      })
    );
    expect(problems).toEqual([]);
    expect(template?.unsupported).toEqual([]);
    expect(applyTemplate(template!, current, true)).toMatchObject({
      filter_keys: [
        { prefix: 'A1B2C3D4', secs: 0 },
        { prefix: 'A1B2C3D4E5F6', secs: 60 },
      ],
      filter_flow: true,
      filter_flow_direct: true,
      filter_flow_acl: 8,
      filter_flow_classes: {
        req: { burst: 2, secs: 90 },
        conv: { burst: 6, secs: 20 },
        group: { burst: 0, secs: 12 },
        anon: { burst: 4, secs: 150 },
      },
      filter_sweep_targets: 3,
      filter_sweep_minutes: 30,
      filter_dead_requests: 5,
      filter_dead_minutes: 10,
    });
  });

  it.each([
    [{ keyRules: [{ prefix: 'A1B2C3' }] }, 'keyRules'],
    [{ keyRules: [{ prefix: 'A1B2C3D4', secs: 65536 }] }, 'keyRules'],
    [{ flow: { acl: 17 } }, 'flow'],
    [{ flow: { sweepTargets: 9 } }, 'flow'],
    [{ flow: { classes: { other: { burst: 1, secs: 1 } } } }, 'flow'],
    [{ flow: { classes: { req: { burst: 256, secs: 1 } } } }, 'flow'],
  ])('refuses %j', (settings, field) => {
    expect(checkFilterTemplate(file(settings)).problems).toEqual([`settings.${field}`]);
  });

  it('leaves alone what the radio could not send whole', () => {
    const { template } = checkFilterTemplate(
      file({
        clipped: ['paths', 'forged', 'keys'],
        paths: ['c1'],
        forgedHops: ['011e'],
        perType: [null, null, null, null, null, { hops: 9, rateUnread: true }],
      })
    );
    const next = applyTemplate(template!, current, true);
    expect(next.filter_paths).toEqual(['A1']);
    expect(next.filter_forged_hops).toEqual(['BEEF']);
    expect(next.filter_keys).toEqual([{ prefix: 'BEEFBEEF', secs: 0 }]);
    expect(next.filter_types.GRP_TXT).toEqual({
      hops_max: 9,
      rate_limit: 1,
      rate_secs: 9,
      soft: 0,
    });
  });

  it('goes back to the defaults, watched channels and exceptions included', () => {
    expect(defaultFilter(current)).toMatchObject({
      filter_enabled: false,
      filter_dryrun: false,
      filter_watch: [],
      filter_allow: [],
      filter_channels: [],
      filter_forged_hops: [],
      filter_forged_run: 3,
      filter_forged_dm: false,
      filter_air_gate: false,
      filter_air_limit: 0,
      filter_keys: [],
      filter_flow: false,
      filter_flow_direct: false,
      filter_flow_acl: 4,
      filter_flow_classes: {
        req: { burst: 3, secs: 60 },
        conv: { burst: 6, secs: 20 },
        group: { burst: 10, secs: 12 },
        anon: { burst: 4, secs: 150 },
      },
      filter_sweep_targets: 0,
      filter_sweep_minutes: 60,
      filter_dead_requests: 0,
      filter_dead_minutes: 10,
    });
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
      filter_channels: [{ hash: '', label: '', name: '#busy', hash_only: false }],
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
    ['a whitelist name without #', file({ whitelist: ['secret'] }), 'settings.whitelist'],
    ['a path mode out of range', file({ pathFirst: 4 }), 'settings.pathFirst'],
    ['a direct message switch that is no switch', file({ forgedDm: 1 }), 'settings.forgedDm'],
    ['a made-up hop of one byte', file({ forgedHops: ['01'] }), 'settings.forgedHops'],
    ['an airtime limit out of range', file({ airLimit: 101 }), 'settings.airLimit'],
    ['an unknown clipped list', file({ clipped: ['x'] }), 'settings.clipped'],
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
    const used = checkFilterTemplate(file({ multipart: true, watch: ['secret'] }));
    expect(used.template?.unsupported).toEqual(['multipart', 'watchKeys']);
    expect(
      applyTemplate(used.template!, { ...current, filter_watch: [] }, true).filter_watch
    ).toEqual([]);
    const unused = checkFilterTemplate(file({ multipart: false, flow: { enabled: false } }));
    expect(unused.template?.unsupported).toEqual([]);
  });

  it('remembers the filter before a template, and ignores a damaged entry', () => {
    expect(loadTemplateUndo()).toBeNull();
    storeTemplateUndo({ name: 'Hilltop', before: current });
    expect(loadTemplateUndo()).toEqual({ name: 'Hilltop', before: current });
    localStorage.setItem('remoteterm-host-repeater-template-undo', '{"name":"x","before":{}}');
    expect(loadTemplateUndo()).toBeNull();
  });

  it('reads an undo record from before the newer checks as having them off', () => {
    const older = Object.fromEntries(
      Object.entries(current).filter(
        ([key]) =>
          !/loop_check|path_first|forged|air_|keys$|flow|sweep|dead|unscoped|advert_(time|skew)|whitelist/.test(
            key
          )
      )
    );
    localStorage.setItem(
      'remoteterm-host-repeater-template-undo',
      JSON.stringify({ name: 'Hilltop', before: older })
    );
    expect(loadTemplateUndo()?.before).toEqual({
      ...older,
      filter_loop_check: false,
      filter_path_first: 0,
      filter_forged_hops: [],
      filter_forged_run: 3,
      filter_forged_dm: false,
      filter_air_gate: false,
      filter_air_limit: 0,
      filter_keys: [],
      filter_flow: false,
      filter_flow_direct: false,
      filter_flow_acl: 4,
      filter_flow_classes: {
        req: { burst: 3, secs: 60 },
        conv: { burst: 6, secs: 20 },
        group: { burst: 10, secs: 12 },
        anon: { burst: 4, secs: 150 },
      },
      filter_sweep_targets: 0,
      filter_sweep_minutes: 60,
      filter_dead_requests: 0,
      filter_dead_minutes: 10,
      filter_unscoped_hops: {},
      filter_advert_time: false,
      filter_advert_skew_minutes: 60,
      filter_whitelist_enabled: false,
      filter_whitelist: [],
      filter_whitelist_limit: 0,
      filter_whitelist_limit_hour: 0,
    });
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
