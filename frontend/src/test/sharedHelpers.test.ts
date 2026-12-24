import { afterEach, describe, expect, it, vi } from 'vitest';
import { csvNumber, escapeCsvValue } from '../utils/csv';
import { downloadBlob } from '../utils/download';
import { haversineKm } from '../utils/geo';
import { distanceKm } from '../map/screensaver';
import { bytesToHex } from '../utils/hex';
import { fileStamp, pad2, toLocalIsoString } from '../utils/timeStamp';

describe('timeStamp', () => {
  it('pads date parts to two digits', () => {
    expect(pad2(0)).toBe('00');
    expect(pad2(7)).toBe('07');
    expect(pad2(12)).toBe('12');
    expect(pad2(123)).toBe('123');
  });

  it('builds a local YYYYMMDD_HHMMSS stamp', () => {
    expect(fileStamp(new Date(2026, 0, 5, 3, 4, 9))).toBe('20260105_030409');
    expect(fileStamp(new Date(2026, 11, 31, 23, 59, 58))).toBe('20261231_235958');
  });

  it('writes local ISO 8601 with the offset', () => {
    const d = new Date(2026, 6, 1, 8, 30, 15);
    const offset = -d.getTimezoneOffset();
    const sign = offset >= 0 ? '+' : '-';
    const abs = Math.abs(offset);
    expect(toLocalIsoString(d)).toBe(
      `2026-07-01T08:30:15${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`
    );
  });
});

describe('csv', () => {
  it('quotes only cells that need it', () => {
    expect(escapeCsvValue('plain')).toBe('plain');
    expect(escapeCsvValue('a,b')).toBe('"a,b"');
    expect(escapeCsvValue('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvValue('two\nlines')).toBe('"two\nlines"');
  });

  it('marks a text a spreadsheet could read as a formula', () => {
    expect(escapeCsvValue('=1+1')).toBe("'=1+1");
    expect(escapeCsvValue('+31 6')).toBe("'+31 6");
    expect(escapeCsvValue('-cmd')).toBe("'-cmd");
    expect(escapeCsvValue('@name')).toBe("'@name");
    expect(escapeCsvValue('\ttab')).toBe("'\ttab");
    expect(escapeCsvValue('=a,"b"')).toBe(`"'=a,""b"""`);
  });

  it('leaves plain numbers as they are', () => {
    expect(escapeCsvValue('-95')).toBe('-95');
    expect(escapeCsvValue('-4.25')).toBe('-4.25');
    expect(escapeCsvValue('-1.2e-7')).toBe('-1.2e-7');
  });

  it('strips float noise but keeps small values', () => {
    expect(csvNumber(3)).toBe('3');
    expect(csvNumber(0.1 + 0.2)).toBe('0.3');
    expect(csvNumber(0.000012)).toBe('0.000012');
  });
});

describe('bytesToHex', () => {
  it('writes two lower-case digits per byte', () => {
    expect(bytesToHex(new Uint8Array([0, 1, 0xab, 0xff]))).toBe('0001abff');
    expect(bytesToHex(new Uint8Array([]))).toBe('');
  });
});

describe('haversineKm', () => {
  it('is zero for the same point and symmetric', () => {
    expect(haversineKm(52, 5, 52, 5)).toBe(0);
    expect(haversineKm(52, 5, 51, 4)).toBe(haversineKm(51, 4, 52, 5));
  });

  it('gives exactly what the screensaver copy it replaced gave', () => {
    // The removed map/screensaver.ts formula, [lng, lat] points.
    const toRad = (d: number) => (d * Math.PI) / 180;
    const old = (a: [number, number], b: [number, number]) => {
      const dLat = toRad(b[1] - a[1]);
      const dLon = toRad(b[0] - a[0]);
      const s =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
    };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < 2000; i++) {
      const a: [number, number] = [rnd() * 180, rnd() * 90];
      const b: [number, number] = [rnd() * 180, rnd() * 90];
      expect(haversineKm(a[1], a[0], b[1], b[0])).toBe(old(a, b));
      expect(distanceKm(a, b)).toBe(old(a, b));
    }
  });

  it('matches a known distance (Amsterdam to Utrecht, about 35 km)', () => {
    const km = haversineKm(52.3676, 4.9041, 52.0907, 5.1214);
    expect(km).toBeGreaterThan(33);
    expect(km).toBeLessThan(36);
  });
});

describe('downloadBlob', () => {
  afterEach(() => vi.restoreAllMocks());

  it('clicks a link to an object URL and revokes it', () => {
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      expect(this.href).toBe('blob:x');
      expect(this.download).toBe('out.txt');
    });
    const blob = new Blob(['hi']);
    downloadBlob(blob, 'out.txt');
    expect(create).toHaveBeenCalledWith(blob);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });
});
