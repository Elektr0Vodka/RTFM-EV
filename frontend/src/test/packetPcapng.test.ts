import { describe, it, expect } from 'vitest';

import { buildPacketPcapng } from '../utils/packetPcapng';
import { packetCsvFilename } from '../utils/packetCsv';
import type { RawPacket } from '../types';

function pkt(overrides: Partial<RawPacket> = {}): RawPacket {
  return {
    id: 1,
    timestamp: 1_700_000_000,
    data: 'abcd',
    payload_type: 'ADVERT',
    snr: null,
    rssi: null,
    decrypted: false,
    decrypted_info: null,
    ...overrides,
  } as RawPacket;
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

describe('buildPacketPcapng', () => {
  it('writes the exact bytes for two fixed packets', () => {
    const bytes = buildPacketPcapng([
      // 3-byte packet -> 9-byte frame -> 3 padding bytes. SNR 7.25 dB -> 725 = 0x02d5.
      pkt({ timestamp: 1_700_000_000, data: '1122AA', snr: 7.25 }),
      // 2-byte packet -> 8-byte frame -> no padding. SNR unknown -> 0.
      pkt({ timestamp: 1_700_000_001, data: 'beef', snr: null }),
    ]);

    // 1_700_000_000 s = 1_700_000_000_000_000 us = 0x00060a24_181e4000
    // 1_700_000_001 s = 1_700_000_001_000_000 us = 0x00060a24_182d8240
    const expected =
      // SHB: type, length 28, magic, v1.0, section length -1, length 28
      '0a0d0d0a' +
      '1c000000' +
      '4d3c2b1a' +
      '0100' +
      '0000' +
      'ffffffffffffffff' +
      '1c000000' +
      // IDB: type 1, length 20, linktype 147, reserved, snaplen 65535, length 20
      '01000000' +
      '14000000' +
      '9300' +
      '0000' +
      'ffff0000' +
      '14000000' +
      // EPB 1: type 6, length 32+12=44, if 0, ts high, ts low, cap 9, orig 9
      '06000000' +
      '2c000000' +
      '00000000' +
      '240a0600' +
      '00401e18' +
      '09000000' +
      '09000000' +
      // frame: version 0, pad 0, header length 6, SNR 725, packet, 3 pad bytes
      '0000' +
      '0600' +
      'd502' +
      '1122aa' +
      '000000' +
      '2c000000' +
      // EPB 2: length 32+8=40, cap 8, orig 8, SNR 0, no padding
      '06000000' +
      '28000000' +
      '00000000' +
      '240a0600' +
      '40822d18' +
      '08000000' +
      '08000000' +
      '0000' +
      '0600' +
      '0000' +
      'beef' +
      '28000000';

    expect(hex(bytes)).toBe(expected);
    expect(bytes.length % 4).toBe(0);
  });

  it('writes a negative SNR as a signed int16 and rounds to centi-dB', () => {
    const bytes = buildPacketPcapng([pkt({ data: '00', snr: -12.344 })]);
    const view = new DataView(bytes.buffer);
    const frameStart = 28 + 20 + 28;
    expect(view.getInt16(frameStart + 4, true)).toBe(-1234);
  });

  it('walks as a chain of blocks whose leading and trailing lengths match', () => {
    const packets = [1, 2, 3, 4, 5].map((n) =>
      pkt({ timestamp: 1_700_000_000 + n, data: 'ab'.repeat(n), snr: n })
    );
    const bytes = buildPacketPcapng(packets);
    const view = new DataView(bytes.buffer);
    const types: number[] = [];
    let o = 0;
    while (o < bytes.length) {
      const len = view.getUint32(o + 4, true);
      expect(len % 4).toBe(0);
      expect(view.getUint32(o + len - 4, true)).toBe(len);
      types.push(view.getUint32(o, true));
      o += len;
    }
    expect(o).toBe(bytes.length);
    expect(types).toEqual([0x0a0d0d0a, 1, 6, 6, 6, 6, 6]);
  });

  it('keeps row order, not timestamp order', () => {
    const bytes = buildPacketPcapng([
      pkt({ timestamp: 1_700_000_005, data: '01' }),
      pkt({ timestamp: 1_700_000_001, data: '02' }),
    ]);
    // Each frame is 7 bytes -> EPB length 40; packet byte sits after the 6-byte header.
    const firstFrame = 28 + 20 + 28;
    expect(bytes[firstFrame + 6]).toBe(0x01);
    expect(bytes[firstFrame + 40 + 6]).toBe(0x02);
  });

  it('writes only the headers for an empty list', () => {
    expect(buildPacketPcapng([]).length).toBe(48);
  });
});

describe('packetCsvFilename with an extension', () => {
  it('names a pcapng export like the CSV one', () => {
    expect(packetCsvFilename(new Date(2026, 8, 19, 22, 40, 5), 'pcapng')).toBe(
      'packet-history_20260919_224005.pcapng'
    );
  });
});
