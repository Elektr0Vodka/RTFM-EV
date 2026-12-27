import { describe, expect, it } from 'vitest';

import {
  BANDS,
  MOODS,
  SECTIONS,
  SOUNDSCAPE_STORAGE_KEY,
  VOICES,
  VOICE_KEYS,
  bandStep,
  darkSection,
  euclid,
  freqOf,
  growArea,
  loadSoundSettings,
  loopNotes,
  moodOf,
  placeOf,
  saveSoundSettings,
  sectionOf,
  snrShare,
  soundOfPacket,
  stringFreq,
  technoSection,
  voiceOfType,
} from '../soundscape/rules';
import { KNOWN_PAYLOAD_TYPES } from '../utils/rawPacketStats';
import { packetToken } from '../utils/dataPalette';

const near = (a: number, b: number, eps = 0.01) => expect(Math.abs(a - b)).toBeLessThan(eps);
const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
  };
};

describe('soundscape voices', () => {
  it('has a voice per group of packet types, coloured like the packet type charts', () => {
    expect(VOICE_KEYS).toEqual(['advert', 'channel', 'direct', 'ack', 'route', 'request', 'other']);
    const tokens = VOICE_KEYS.map((k) => packetToken(VOICES[k].colorOf));
    expect(tokens).toEqual([
      'packet-advert',
      'packet-group-text',
      'packet-text-message',
      'packet-ack',
      'packet-path',
      'packet-request',
      'packet-control',
    ]);
  });

  it('maps every payload type to a voice, and anything unknown to other', () => {
    expect(voiceOfType('Advert')).toBe('advert');
    expect(voiceOfType('GroupText')).toBe('channel');
    expect(voiceOfType('TextMessage')).toBe('direct');
    expect(voiceOfType('Ack')).toBe('ack');
    expect(voiceOfType('Path')).toBe('route');
    expect(voiceOfType('Trace')).toBe('route');
    expect(voiceOfType('Request')).toBe('request');
    expect(voiceOfType('Response')).toBe('request');
    expect(voiceOfType('AnonRequest')).toBe('request');
    expect(voiceOfType('Control')).toBe('other');
    expect(voiceOfType('GroupData')).toBe('other');
    expect(voiceOfType('Unknown (0x0c)')).toBe('other');
    for (const t of KNOWN_PAYLOAD_TYPES) expect(VOICE_KEYS).toContain(voiceOfType(t));
  });

  it('gives the loops lengths that do not line up', () => {
    const loops = VOICE_KEYS.map((k) => VOICES[k].loop);
    expect(new Set(loops).size).toBe(loops.length);
    for (const a of loops)
      for (const b of loops)
        if (a < b) expect(Math.abs(b / a - Math.round(b / a))).toBeGreaterThan(0.01);
  });
});

describe('soundscape moods and notes', () => {
  it('has nine moods and an unknown id falls back to the first', () => {
    expect(MOODS.map((m) => m.id)).toEqual([
      'eno',
      'richter',
      'richter-beats',
      'kita',
      'lofi',
      'boc',
      'air',
      'garnier',
      'kangding',
    ]);
    expect(moodOf('nope').id).toBe('eno');
    expect(moodOf(null).id).toBe('eno');
    expect(moodOf('kita').name).toBe('Kita Kouhei');
    for (const m of MOODS) {
      expect(m.path).toHaveLength(4);
      // each mood has one bed that moves its chords, or none (Eno)
      expect([m.pulse, m.arp, m.beats, m.bandLevel].filter((v) => v > 0).length).toBeLessThan(2);
      expect(m.band !== null).toBe(m.bandLevel > 0);
      if (m.band) expect(BANDS[m.band]).toBeDefined();
    }
  });

  it('gives the notes of the key and follows the chord', () => {
    const r = moodOf('richter'); // B flat minor
    near(freqOf(r, 0, 0, 4), 466.16); // B flat 4
    near(freqOf(r, 0, 2, 4), 554.37); // D flat 5
    near(freqOf(r, 1, 0, 3), 349.23); // the v chord: F
    near(freqOf(r, 1, 0, 3, false), 233.08); // the key's root does not follow
    near(freqOf(r, 5, 0, 3), freqOf(r, 1, 0, 3)); // the path has four chords
    near(freqOf(r, 0, -1, 4), 415.3); // a degree below the root: A flat 4
    near(freqOf(moodOf('boc'), 0, 0, 3), 185); // F sharp under A
    near(freqOf(moodOf('eno'), 0, 0, 4), 293.66); // D
    near(freqOf(moodOf('lofi'), 2, 0, 3), 155.56); // the I chord of lofi: E flat
  });

  it('holds root and fifth under every chord in a drone mood', () => {
    const k = moodOf('kita');
    for (const idx of [0, 1, 2, 3]) {
      near(stringFreq(k, idx, 0, 3), 138.59); // C sharp
      near(stringFreq(k, idx, 2, 3), 207.65); // the third becomes the fifth
    }
    const r = moodOf('richter');
    expect(stringFreq(r, 0, 0, 3)).not.toBe(stringFreq(r, 1, 0, 3));
  });
});

describe('soundscape settings', () => {
  it('stores the settings and takes the default for a broken or missing value', () => {
    expect(loadSoundSettings(store())).toEqual({ mood: 'eno', volume: 0.75, bed: true });
    expect(loadSoundSettings(store({ [SOUNDSCAPE_STORAGE_KEY]: '{bad' }))).toEqual({
      mood: 'eno',
      volume: 0.75,
      bed: true,
    });
    expect(
      loadSoundSettings(store({ [SOUNDSCAPE_STORAGE_KEY]: '{"mood":"x","volume":7}' }))
    ).toEqual({ mood: 'eno', volume: 1, bed: true });
    const s = store();
    saveSoundSettings(s, { mood: 'kita', volume: 0.4, bed: false });
    expect(loadSoundSettings(s)).toEqual({ mood: 'kita', volume: 0.4, bed: false });
    // a blocked storage keeps the settings for this visit only
    expect(() =>
      saveSoundSettings(
        {
          setItem() {
            throw new Error('blocked');
          },
        },
        { mood: 'eno', volume: 1, bed: true }
      )
    ).not.toThrow();
  });
});

describe('soundscape events and places', () => {
  it('turns a heard packet into a sound event with the place of its sender', () => {
    const locate = (key: string) => (key === 'AB' ? { lat: 52, lon: 5 } : null);
    expect(
      soundOfPacket({ payloadType: 'Advert', snr: 6.5, pathTokenCount: 3, sourceKey: 'AB' }, locate)
    ).toEqual({ k: 'advert', lat: 52, lon: 5, snr: 6.5, hops: 3 });
    expect(
      soundOfPacket({ payloadType: 'GroupText', snr: null, pathTokenCount: 20, sourceKey: null })
    ).toEqual({ k: 'channel', lat: null, lon: null, snr: null, hops: 8 });
    expect(
      soundOfPacket(
        { payloadType: 'Ack', snr: Number.NaN, pathTokenCount: 0, sourceKey: 'CD' },
        locate
      )
    ).toEqual({ k: 'ack', lat: null, lon: null, snr: null, hops: 0 });
  });

  it('spreads the SNR over 0..1 with unknown in the middle', () => {
    expect(snrShare(-30)).toBe(0);
    expect(snrShare(10)).toBe(1);
    near(snrShare(-5), 0.5);
    expect(snrShare(null)).toBe(0.5);
  });

  it('places an event where it is in the area seen so far', () => {
    let area = growArea(null, 52, 5);
    area = growArea(area, 51, 4);
    area = growArea(area, 53, 6);
    area = growArea(area, null, null);
    expect(area).toEqual({ west: 4, east: 6, south: 51, north: 53 });
    const mid = placeOf(area, 52, 5, [0, 0]);
    near(mid.pan, 0);
    near(mid.x, 0.5);
    near(mid.y, 0.5);
    expect(placeOf(area, 52, 4, [0, 0]).pan).toBeLessThan(-0.8); // west is left
    expect(placeOf(area, 53, 5, [0, 0]).y).toBeLessThan(0.1); // north is up
    const none = placeOf(area, null, null, [0.25, 0.75]);
    near(none.x, 0.05 + 0.9 * 0.25);
    near(none.y, 0.06 + 0.88 * 0.75);
  });

  it('plays more notes for more packets, up to the voice maximum', () => {
    expect(loopNotes(0, 3)).toBe(0);
    expect(loopNotes(1, 3)).toBe(1);
    expect(loopNotes(3, 3)).toBe(2);
    expect(loopNotes(100, 3)).toBe(3);
  });
});

describe('soundscape patterns', () => {
  it('walks the sections of the beats mood and loops from B', () => {
    expect([0, 4, 8, 12, 16, 20, 24].map(sectionOf)).toEqual([...SECTIONS, 'B']);
  });

  it('spreads Euclidean hits evenly', () => {
    const hits = Array.from({ length: 16 }, (_, i) => euclid(i, 4, 16, 0)).filter(Boolean);
    expect(hits).toHaveLength(4);
  });

  it('keeps a bar its length under the swing of every band', () => {
    for (const band of Object.keys(BANDS) as (keyof typeof BANDS)[]) {
      let bar = 0;
      for (let n = 0; n < 16; n++) bar += bandStep(band, n);
      near(bar, (60 / BANDS[band].bpm) * 4, 1e-9);
    }
    expect(bandStep('lofi', 0)).toBeGreaterThan(bandStep('lofi', 1));
    expect(bandStep('haze', 0)).toBe(bandStep('haze', 1));
  });

  it('opens, grooves, breaks and loops in the techno and dark moods', () => {
    expect([0, 8, 16, 24, 32, 40, 48, 56].map((b) => technoSection(b).sec)).toEqual([
      0, 1, 2, 3, 1, 2, 3, 1,
    ]);
    expect(technoSection(28).brk).toBe(true);
    expect(technoSection(32).brk).toBe(false);
    expect(darkSection(24).brk).toBe(true);
    expect(darkSection(28).brk).toBe(false);
  });
});
