import { describe, expect, it } from 'vitest';
import { CLI_COMMANDS, commandPrefix, matchCliCommands } from '../utils/cliCommands';

describe('commandPrefix', () => {
  it('is the whole syntax for a command without parameters', () => {
    expect(commandPrefix('clock sync')).toBe('clock sync');
  });

  it('stops at the first parameter', () => {
    expect(commandPrefix('set radio <freq>,<bw>,<sf>,<cr>')).toBe('set radio');
    expect(commandPrefix('region load <name> [flood_flag]')).toBe('region load');
    expect(commandPrefix('region default {name|<null>}')).toBe('region default');
  });

  it('does not keep words that belong to an optional parameter list', () => {
    // "[<token> ...]" is two words; the second is not part of the command.
    expect(commandPrefix('region def <token> [<token> ...]')).toBe('region def');
  });

  it('is never empty and never contains parameter marks, for every command', () => {
    for (const cmd of CLI_COMMANDS) {
      const prefix = commandPrefix(cmd.syntax);
      expect(prefix.length, cmd.syntax).toBeGreaterThan(0);
      expect(prefix, cmd.syntax).not.toMatch(/[<>[\]{}]/);
    }
  });
});

describe('matchCliCommands', () => {
  const syntaxes = (input: string, limit?: number) =>
    matchCliCommands(input, limit).map((cmd) => cmd.syntax);

  it('returns nothing for empty input', () => {
    expect(matchCliCommands('')).toEqual([]);
    expect(matchCliCommands('   ')).toEqual([]);
  });

  it('returns nothing for a line that starts with a space', () => {
    // A `region load` line: the leading spaces are the nesting depth.
    expect(matchCliCommands(' set tx')).toEqual([]);
    expect(matchCliCommands('  region')).toEqual([]);
  });

  it('suggests completions for a partial command name', () => {
    const matches = syntaxes('set r', 50);
    expect(matches).toContain('set radio <freq>,<bw>,<sf>,<cr>');
    expect(matches).toContain('set repeat <state>');
    expect(matches.every((s) => s.startsWith('set r'))).toBe(true);
  });

  it('ignores case and repeated spaces', () => {
    expect(syntaxes('SET   NAME')).toEqual(syntaxes('set name'));
  });

  it('keeps the parameter signature visible while parameters are typed', () => {
    expect(syntaxes('set tx 20')).toEqual(['set tx <dbm>']);
  });

  it('puts the command typed exactly first', () => {
    expect(syntaxes('gps')[0]).toBe('gps');
  });

  it('prefers the most specific command once parameters are being typed', () => {
    // "region" (the dump) also fits, but "region home" is what is being typed.
    const matches = syntaxes('region home nl');
    expect(matches.slice(0, 2)).toEqual(['region home', 'region home <name>']);
    expect(matches[matches.length - 1]).toBe('region');
  });

  it('caps the result', () => {
    expect(matchCliCommands('g', 3)).toHaveLength(3);
    expect(matchCliCommands('g').length).toBeLessThanOrEqual(8);
  });

  it('matches nothing for unknown text', () => {
    expect(matchCliCommands('xyzzy')).toEqual([]);
  });
});

describe('CLI_COMMANDS', () => {
  it('has no duplicate syntax (each is used as a list key)', () => {
    const seen = new Set<string>();
    for (const cmd of CLI_COMMANDS) {
      expect(seen.has(cmd.syntax), cmd.syntax).toBe(false);
      seen.add(cmd.syntax);
    }
  });

  it('flags the commands the firmware only accepts on a serial connection', () => {
    // CommonCLI.cpp gates these on sender_timestamp == 0.
    const serialOnly = [
      'erase',
      'log',
      'stats-core',
      'stats-radio',
      'stats-packets',
      'set freq <frequency>',
      'get prv.key',
      'set prv.key <private_key>',
    ];
    for (const syntax of serialOnly) {
      const cmd = CLI_COMMANDS.find((c) => c.syntax === syntax);
      expect(cmd, syntax).toBeDefined();
      expect(cmd!.description, syntax).toMatch(/serial only/);
    }
  });

  it('does not flag the log commands that do work over RF', () => {
    for (const syntax of ['log start', 'log stop', 'log erase']) {
      const cmd = CLI_COMMANDS.find((c) => c.syntax === syntax);
      expect(cmd!.description, syntax).not.toMatch(/serial only/);
    }
  });
});

describe('DMC firmware commands', () => {
  const find = (syntax: string) => CLI_COMMANDS.find((c) => c.syntax === syntax);

  it('covers SNMP, duty gate, packet filter, MQTT, alerts and OTA', () => {
    for (const syntax of [
      'set snmp <on|off>',
      'set snmp.community <string>',
      'set dc.gate <on|off>',
      'get dc.gate.status',
      'filter rate <type> <limit> <secs> [soft]',
      'filter stats <hops|rate|channel|hash|malformed|top|advert|path|air|sender|text|allow|age|snr|loop|whitelist|unscoped|multipart|flow|sweep|dead|key|forged|air gate>',
      'filter watch add <#name>',
      'set mqtt.tx <on|off|advert>',
      'set mqtt1.preset <name>',
      'set alert.interval <60-10080>',
      'ota branch <prod|beta|poll|default>',
      'start webconfig [ap]',
      'room.post <message>',
    ]) {
      expect(find(syntax), syntax).toBeDefined();
    }
  });

  it('says which firmware a DMC-only command needs', () => {
    for (const cmd of CLI_COMMANDS.filter((c) => c.category.startsWith('DMC'))) {
      expect(cmd.description, cmd.syntax).toMatch(/\(DMC/);
    }
  });

  it('flags the DMC commands that only answer on serial', () => {
    for (const syntax of ['stats-radio-diag', 'get mqtt.owner', 'get alert.psk']) {
      expect(find(syntax)!.description, syntax).toMatch(/serial only/);
    }
  });

  it('suggests the duty gate commands', () => {
    const hits = matchCliCommands('set dc.gate', 8).map((c) => c.syntax);
    expect(hits).toEqual(
      expect.arrayContaining([
        'set dc.gate <on|off>',
        'set dc.gate.thresh <1-100>',
        'set dc.gate.hyst <0-50>',
      ])
    );
  });

  // Dutch-MeshCore dmc-dev 0ecf6d4c: MyMesh.cpp, Filter.cpp, Fleet.cpp,
  // src/helpers/Radio2.h and CommonRadioPrefs.cpp.
  it('has the commands added up to dmc-dev 0ecf6d4c', () => {
    for (const syntax of [
      'clock mesh',
      'clock mesh on',
      'clock mesh off',
      'clock mesh quorum <3-16>',
      'clock mesh window <10-3600>',
      'clock mesh timeout <10-1440>',
      'get bat.gate',
      'set bat.gate <on|off>',
      'get bat.gate.cut',
      'set bat.gate.cut <mV>',
      'get bat.gate.resume',
      'set bat.gate.resume <mV>',
      'get bat.gate.status',
      'radio2',
      'radio2 params <freq>,<bw>,<sf>,<cr>',
      'radio2 on',
      'radio2 off',
      'radio2 period <10-3600>',
      'radio2 window <500-60000>',
      'radio2 wait <0-30000>',
      'radio2 ttl <0-7200>',
      'radio2 tx <on|off>',
      'radio2 cross <none|adverts|channels|all>',
      'radio2 dir <in|out|both>',
      'radio2 status',
      'radio2 stats',
      'radio2 stats reset',
      'fleet',
      'fleet status',
      'fleet stats',
      'fleet on',
      'fleet off',
      'fleet channel <hex_secret|#name>',
      'fleet key',
      'fleet key set <0|1> <pubkey> <read|config|admin|keys>',
      'fleet key del <0|1>',
      'fleet tags',
      'fleet tags <a,b,c|->',
      'fleet maxlevel <read|config|admin|keys>',
      'fleet ack.spread <0-600>',
      'filter channel add hash <#name|Public>',
      'filter watch add <name> <hex_key>',
      'filter watch remove <name>',
      'filter allow list',
      'filter allow add <sender> [channel]',
      'filter allow remove <sender> [channel]',
      'filter snr',
      'filter snr <dB|off>',
      'get radio.rxps',
      'set radio.rxps <off|1|2|3>',
      'get cpu.freq',
      'set cpu.freq <default|80|160|240>',
    ]) {
      expect(find(syntax), syntax).toBeDefined();
    }
    expect(find('filter watch remove <#name>')).toBeUndefined();
  });

  // Dutch-MeshCore dmc-dev bd30f19b: Filter.cpp.
  it('has the packet filter commands added up to dmc-dev bd30f19b', () => {
    for (const syntax of [
      'filter help <limits|route|channels|content>',
      'filter hops unscoped',
      'filter hops unscoped <type> <max_hops|off>',
      'filter multipart <on|off>',
      'filter loop <on|off>',
      'filter path first <1-3|off>',
      'filter advert time <on|off>',
      'filter advert time <1-10080>',
      'filter whitelist <on|off>',
      'filter whitelist list',
      'filter whitelist add <#name|Public|hex_byte>',
      'filter whitelist add hash <#name|Public>',
      'filter whitelist remove <#name|Public|hex_byte>',
      'filter whitelist limit <1-9999|off>',
      'filter whitelist limit hour <0-23>',
      'filter whitelist limit list',
      'filter whitelist limit reset',
      'filter flow <on|off>',
      'filter flow <req|conv|group|anon> <burst> <secs>',
      'filter flow direct <on|off>',
      'filter flow acl <1-16>',
      'filter flow clear',
      'filter flow sweep <targets> <minutes>',
      'filter flow dead <requests> <minutes>',
      'filter key list [from]',
      'filter key add <hex> [secs]',
      'filter key remove <hex>',
      'filter key clear',
      'filter forged list [from]',
      'filter forged add <hash,hash,...>',
      'filter forged run <2-8>',
      'filter forged dm <on|off>',
      'filter air',
      'filter air gate <on|off>',
      'filter air limit <1-100|auto>',
      'filter air clear',
    ]) {
      expect(find(syntax), syntax).toBeDefined();
    }
  });

  it('suggests the whitelist limit commands', () => {
    const hits = matchCliCommands('filter whitelist limit', 8).map((c) => c.syntax);
    expect(hits).toContain('filter whitelist limit <1-9999|off>');
    expect(hits).toContain('filter whitelist limit hour <0-23>');
  });

  // Dutch-MeshCore dmc-observer-dev 9805f288: src/helpers/ObserverCLI.cpp.
  it('has the observer commands added up to dmc-observer-dev 9805f288', () => {
    for (const syntax of [
      'set mqtt.neighbors <auto|on|off>',
      'get mqtt1.neighbors',
      'set mqtt1.neighbors <auto|on|off>',
      'get mqtt1.iata',
      'set mqtt1.iata [code]',
      'get mqtt.breaker.interval',
      'set mqtt.breaker.interval <10-30>',
      'get mqtt.selfheal',
      'set mqtt.selfheal <on|off>',
      'get mqtt.stacks',
      'get crash',
      'clear crash',
      'get wifi.txpower',
      'set wifi.txpower <default|2-20>',
      'get wifi.ipv6',
      'set wifi.ipv6 <on|off>',
    ]) {
      expect(find(syntax), syntax).toBeDefined();
    }
  });

  it('gives the duty gate as TX duty with the current defaults', () => {
    expect(find('set dc.gate.thresh <1-100>')!.description).toMatch(/last 60 s.*default 5/);
    expect(find('set dc.gate.hyst <0-50>')!.description).toMatch(/default 2/);
    expect(find('get dc.gate.status')!.description).toMatch(/last 60 s/);
  });

  it('marks what only the observer branch still has', () => {
    for (const syntax of ['start ota ap', 'stop ota', 'memory', 'stats-radio-diag']) {
      expect(find(syntax)!.description, syntax).toMatch(/\(DMC observer/);
    }
  });
});
