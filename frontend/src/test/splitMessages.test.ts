import { afterEach, describe, expect, it } from 'vitest';

import type { Message } from '../types';
import {
  SPLIT_GROUP_WINDOW_SECONDS,
  getSavedSplitGrouping,
  getSavedSplitGroupingBare,
  groupSplitMessages,
  parseSplitMarker,
  setSavedSplitGrouping,
  setSavedSplitGroupingBare,
} from '../utils/splitMessages';

let nextId = 1;
function msg(text: string, at: number, overrides: Partial<Message> = {}): Message {
  return {
    id: nextId++,
    type: 'CHAN',
    conversation_key: 'C3B889530D4F02DB5662EA13C417F530',
    text,
    sender_timestamp: at,
    received_at: at,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: text.includes(': ') ? text.slice(0, text.indexOf(': ')) : null,
    ...overrides,
  };
}

const on = { enabled: true };

describe('parseSplitMarker', () => {
  it('reads the mesh-client "[i/N] " prefix', () => {
    expect(parseSplitMarker('[1/2] accu er in')).toEqual({
      index: 1,
      total: 2,
      body: 'accu er in',
      format: 'prefix-bracket',
    });
  });

  it('reads the meshmonitor "(i/N) " prefix', () => {
    expect(parseSplitMarker('(3/3) Hash!**')).toEqual({
      index: 3,
      total: 3,
      body: 'Hash!**',
      format: 'prefix-paren',
    });
  });

  it('reads the meshcore-bot " (i/N)" suffix', () => {
    expect(parseSplitMarker('joke pun, joke misc (3/3)')).toEqual({
      index: 3,
      total: 3,
      body: 'joke pun, joke misc',
      format: 'suffix-paren',
    });
  });

  it('reads the bare " i/N" suffix only when asked to', () => {
    expect(parseSplitMarker('as it was the case 2/2')).toBeNull();
    expect(parseSplitMarker('as it was the case 2/2', { bareSuffix: true })).toEqual({
      index: 2,
      total: 2,
      body: 'as it was the case',
      format: 'suffix-bare',
    });
  });

  it('ignores numbers that are not a part marker', () => {
    expect(parseSplitMarker('meeting on 1/2 at noon')).toBeNull();
    expect(parseSplitMarker('1/2 of the pizza is left')).toBeNull();
    expect(parseSplitMarker('10/11 hops', { bareSuffix: true })).toBeNull();
    expect(parseSplitMarker('(11.8 Db SNR) copy')).toBeNull();
    expect(parseSplitMarker('[3/2] more than the total')).toBeNull();
    expect(parseSplitMarker('(0/2) zero')).toBeNull();
    expect(parseSplitMarker('(1/1) single')).toBeNull();
    expect(parseSplitMarker('(01/02) leading zero')).toBeNull();
    expect(parseSplitMarker('(1/2)')).toBeNull();
    expect(parseSplitMarker('(1/2)glued')).toBeNull();
  });
});

describe('groupSplitMessages', () => {
  it('groups a complete series and joins the text without the markers', () => {
    const a = msg('ESBOT: (1/3) Copy, 24 hops', 1000);
    const b = msg('ESBOT: (2/3) via,b4be→0a14**2Byte', 1004);
    const c = msg('ESBOT: (3/3) Hash!**', 1008);
    const { rows, groups, leadOf } = groupSplitMessages([a, b, c], on);
    expect(rows).toEqual([a]);
    const g = groups.get(a.id)!;
    expect(g.text).toBe('Copy, 24 hops via,b4be→0a14**2Byte Hash!**');
    expect(g.received).toBe(3);
    expect(g.missing).toEqual([]);
    expect(leadOf.get(c.id)).toBe(a.id);
  });

  it('groups each recognised format', () => {
    const bracket = groupSplitMessages(
      [msg('Erik: [1/2] first half', 10), msg('Erik: [2/2] second half', 20)],
      on
    );
    expect([...bracket.groups.values()][0].text).toBe('first half second half');
    const suffix = groupSplitMessages(
      [msg('BOT: hfcond, prefix (1/2)', 10), msg('BOT: joke pun (2/2)', 16)],
      on
    );
    expect([...suffix.groups.values()][0].text).toBe('hfcond, prefix joke pun');
    const bare = groupSplitMessages(
      [msg('Bob: hey this is long 1/2', 10), msg('Bob: as it was 2/2', 20)],
      { enabled: true, bareSuffix: true }
    );
    expect([...bare.groups.values()][0].text).toBe('hey this is long as it was');
  });

  it('groups parts that arrive out of order, led by the lowest part', () => {
    const two = msg('A: (2/2) second', 100);
    const one = msg('A: (1/2) first', 105);
    const { rows, groups } = groupSplitMessages([two, one], on);
    expect(rows).toEqual([one]);
    expect(groups.get(one.id)!.text).toBe('first second');
    expect(groups.get(one.id)!.parts.map((p) => p.index)).toEqual([1, 2]);
  });

  it('shows a missing part as missing', () => {
    const one = msg('A: (1/3) first', 100);
    const three = msg('A: (3/3) third', 110);
    const g = groupSplitMessages([one, three], on).groups.get(one.id)!;
    expect(g.received).toBe(2);
    expect(g.missing).toEqual([2]);
    expect(g.text).toBe('first … third');
  });

  it('ignores a repeated copy of a part', () => {
    const one = msg('A: (1/2) first', 100);
    const oneAgain = msg('A: (1/2) first', 130);
    const two = msg('A: (2/2) second', 140);
    const { rows, groups } = groupSplitMessages([one, oneAgain, two], on);
    expect(rows).toEqual([one]);
    const g = groups.get(one.id)!;
    expect(g.received).toBe(2);
    expect(g.text).toBe('first second');
    expect(g.parts.filter((p) => p.duplicate).map((p) => p.message.id)).toEqual([oneAgain.id]);
  });

  it('does not group parts further apart than the window', () => {
    const one = msg('A: (1/2) first', 100);
    const two = msg('A: (2/2) second', 100 + SPLIT_GROUP_WINDOW_SECONDS + 1);
    const result = groupSplitMessages([one, two], on);
    expect(result.groups.size).toBe(0);
    expect(result.rows).toEqual([one, two]);
  });

  it('starts a new series when a part number repeats with other text', () => {
    const a1 = msg('ESBOT: (1/2) Copy, Edgar', 100);
    const b1 = msg('ESBOT: (1/2) Copy, Storm', 160);
    const b2 = msg('ESBOT: (2/2) via,b181', 165);
    const { rows, groups } = groupSplitMessages([a1, b1, b2], on);
    expect(rows).toEqual([a1, b1]);
    expect(groups.has(a1.id)).toBe(false);
    expect(groups.get(b1.id)!.text).toBe('Copy, Storm via,b181');
  });

  it('keeps other senders, conversations, totals and formats apart', () => {
    const a = msg('A: (1/2) from A', 100);
    const b = msg('B: (2/2) from B', 101);
    const otherChan = msg('A: (2/2) other channel', 102, { conversation_key: 'FFFF' });
    const otherTotal = msg('A: (2/3) other total', 103);
    const otherFormat = msg('A: [2/2] other format', 104);
    const list = [a, b, otherChan, otherTotal, otherFormat];
    const result = groupSplitMessages(list, on);
    expect(result.groups.size).toBe(0);
    expect(result.rows).toBe(list);
  });

  it('never groups a lone part or ordinary text with numbers in it', () => {
    const list = [
      msg('A: (1/2) only the first arrived', 100),
      msg('A: meeting on 1/2 at noon', 101),
      msg('A: score was 2/2', 102),
    ];
    const result = groupSplitMessages(list, on);
    expect(result.groups.size).toBe(0);
    expect(result.rows).toBe(list);
  });

  it('leaves the bare suffix alone by default (battery alerts use it)', () => {
    const list = [
      msg('NL-ASD: Batt 18% | alert 1/3', 100),
      msg('NL-ASD: Batt 16% | alert 2/3', 280),
      msg('NL-ASD: Batt 13% | alert 3/3', 460),
    ];
    expect(groupSplitMessages(list, on).groups.size).toBe(0);
  });

  it('skips outgoing messages and non-text payloads', () => {
    const list = [
      msg('(1/2) mine', 100, { outgoing: true }),
      msg('(2/2) mine', 101, { outgoing: true }),
      msg('A: (1/2) data', 102, { txt_type: 0x40 }),
      msg('A: (2/2) data', 103, { txt_type: 0x40 }),
    ];
    expect(groupSplitMessages(list, on).groups.size).toBe(0);
  });

  it('groups direct messages by contact', () => {
    const one = msg('(1/2) dm first', 100, { type: 'PRIV', conversation_key: 'ab'.repeat(32) });
    const two = msg('(2/2) dm second', 101, { type: 'PRIV', conversation_key: 'ab'.repeat(32) });
    expect(groupSplitMessages([one, two], on).groups.get(one.id)!.text).toBe('dm first dm second');
  });

  it('does nothing when switched off', () => {
    const list = [msg('A: (1/2) first', 100), msg('A: (2/2) second', 101)];
    const result = groupSplitMessages(list, { enabled: false });
    expect(result.rows).toBe(list);
    expect(result.groups.size).toBe(0);
  });
});

describe('split grouping settings', () => {
  afterEach(() => localStorage.clear());

  it('groups by default and stores only the off state', () => {
    expect(getSavedSplitGrouping()).toBe(true);
    setSavedSplitGrouping(false);
    expect(getSavedSplitGrouping()).toBe(false);
    setSavedSplitGrouping(true);
    expect(localStorage.getItem('remoteterm-split-grouping')).toBeNull();
  });

  it('leaves the bare suffix off by default', () => {
    expect(getSavedSplitGroupingBare()).toBe(false);
    setSavedSplitGroupingBare(true);
    expect(getSavedSplitGroupingBare()).toBe(true);
  });
});
