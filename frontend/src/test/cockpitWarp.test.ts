import { describe, expect, it } from 'vitest';

import {
  MIN_BRIGHTNESS,
  PacketRate,
  packetBrightness,
  packetKindOf,
} from '../cockpit/data/packetKinds';
import { WarpSampler, type WarpPacket } from '../cockpit/data/warpSampler';

const packet = (kind: WarpPacket['kind'] = 'advert', brightness = 0.8): WarpPacket => ({
  kind,
  brightness,
});

describe('packet kinds', () => {
  it('names the five kinds, however the type is spelled', () => {
    expect(packetKindOf('ADVERT')).toBe('advert');
    expect(packetKindOf('Advert')).toBe('advert');
    expect(packetKindOf('GROUP_TEXT')).toBe('channel');
    expect(packetKindOf('GroupText')).toBe('channel');
    expect(packetKindOf('GROUP_DATA')).toBe('channel');
    expect(packetKindOf('TEXT_MESSAGE')).toBe('direct');
    expect(packetKindOf('REQUEST')).toBe('request');
    expect(packetKindOf('ANON_REQUEST')).toBe('request');
    expect(packetKindOf('RESPONSE')).toBe('request');
    expect(packetKindOf('ACK')).toBe('other');
    expect(packetKindOf('TRACE')).toBe('other');
    expect(packetKindOf(null)).toBe('other');
    expect(packetKindOf('')).toBe('other');
  });

  it('a stronger signal is a brighter streak', () => {
    expect(packetBrightness(-25, null)).toBeCloseTo(MIN_BRIGHTNESS);
    expect(packetBrightness(10, null)).toBeCloseTo(1);
    expect(packetBrightness(-5, null)).toBeGreaterThan(packetBrightness(-12, null));
    // RSSI when there is no SNR.
    expect(packetBrightness(null, -60)).toBeCloseTo(1);
    expect(packetBrightness(null, -130)).toBeCloseTo(MIN_BRIGHTNESS);
    // Neither: the middle, never invisible.
    expect(packetBrightness(null, null)).toBeGreaterThan(MIN_BRIGHTNESS);
    expect(packetBrightness(Number.NaN, null)).toBeGreaterThan(MIN_BRIGHTNESS);
  });

  it('counts packets a minute by kind', () => {
    const rate = new PacketRate(60);
    for (let i = 0; i < 6; i++) rate.add('advert', i);
    rate.add('channel', 10);
    rate.add('direct', 20);
    expect(rate.perMinute(30)).toEqual({
      total: 8,
      byKind: { advert: 6, channel: 1, direct: 1, request: 0, other: 0 },
    });
    // The adverts are older than a minute now.
    expect(rate.perMinute(69).byKind.advert).toBe(0);
    expect(rate.perMinute(69).total).toBe(2);
    expect(rate.perMinute(200).total).toBe(0);
  });
});

describe('warp sampler', () => {
  it('gives every packet of a trickle its own streak, kind and brightness kept', () => {
    const sampler = new WarpSampler({ maxPerSecond: 20 });
    sampler.step(0);
    const spawned: WarpPacket[] = [];
    for (let i = 1; i <= 10; i++) {
      sampler.push(packet(i % 2 ? 'advert' : 'direct', i / 10));
      spawned.push(...sampler.step(i * 0.5).spawn);
    }
    expect(spawned).toHaveLength(10);
    expect(spawned[0]).toEqual({ kind: 'advert', brightness: 0.1 });
    expect(spawned[1]).toEqual({ kind: 'direct', brightness: 0.2 });
    expect(sampler.sampledAway).toBe(0);
  });

  it('caps the streaks of a flood and shows the rest as intensity', () => {
    const sampler = new WarpSampler({ maxPerSecond: 20 });
    sampler.step(0);
    let streaks = 0;
    // 600 packets in two seconds, drawn at 30 frames a second.
    for (let frame = 1; frame <= 60; frame++) {
      for (let i = 0; i < 10; i++) sampler.push(packet());
      streaks += sampler.step(frame / 30).spawn.length;
    }
    expect(streaks).toBeLessThanOrEqual(20 * 2 + 6);
    expect(streaks).toBeGreaterThan(20);
    expect(sampler.sampledAway).toBeGreaterThan(500);
  });

  it('intensity never jumps: a flood fills the tunnel slowly', () => {
    const sampler = new WarpSampler({ maxPerSecond: 20, maxSlewPerS: 0.3 });
    let last = sampler.step(0).intensity;
    expect(last).toBe(0);
    let largest = 0;
    for (let frame = 1; frame <= 150; frame++) {
      for (let i = 0; i < 30; i++) sampler.push(packet());
      const { intensity } = sampler.step(frame / 30);
      largest = Math.max(largest, Math.abs(intensity - last));
      last = intensity;
    }
    // At most 0.3 a second, so a thirtieth of that per frame.
    expect(largest).toBeLessThanOrEqual(0.3 / 30 + 1e-9);
    expect(last).toBeGreaterThan(0.9);
  });

  it('a quiet mesh drifts: intensity falls back to nothing', () => {
    const sampler = new WarpSampler({ maxPerSecond: 20 });
    sampler.step(0);
    for (let i = 0; i < 100; i++) sampler.push(packet());
    for (let frame = 1; frame <= 90; frame++) sampler.step(frame / 30);
    const busy = sampler.step(3.05).intensity;
    expect(busy).toBeGreaterThan(0.3);
    let quiet = busy;
    for (let frame = 1; frame <= 30 * 60; frame++)
      quiet = sampler.step(3.05 + frame / 30).intensity;
    expect(quiet).toBeLessThan(0.01);
  });

  it('a long pause between frames is not a burst', () => {
    const sampler = new WarpSampler({ maxPerSecond: 20 });
    sampler.step(0);
    for (let i = 0; i < 500; i++) sampler.push(packet());
    // The tab was hidden for a minute.
    const { spawn, intensity } = sampler.step(60);
    expect(spawn.length).toBeLessThanOrEqual(6);
    expect(intensity).toBeLessThanOrEqual(0.3);
  });
});
