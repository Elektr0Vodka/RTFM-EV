import { describe, expect, it } from 'vitest';

import {
  buildAnalyzerLookupUrl,
  buildChannelLookupUrl,
  buildNodeLookupUrl,
  buildPacketLookupUrl,
  matchNodeLookupUrl,
  parseContactPaste,
} from '../utils/analyzerLink';
import type { AnalyzerSite } from '../types';

const PUBKEY = 'a'.repeat(64);

describe('buildAnalyzerLookupUrl', () => {
  it('substitutes the placeholder into an http(s) template', () => {
    expect(
      buildAnalyzerLookupUrl('https://mc-radar.woodwar.com/node/{pubkey}', '{pubkey}', PUBKEY)
    ).toBe(`https://mc-radar.woodwar.com/node/${PUBKEY}`);
  });

  it('substitutes into a fragment-style template', () => {
    expect(
      buildAnalyzerLookupUrl('https://cornmeister.nl/#node?id={pubkey}', '{pubkey}', PUBKEY)
    ).toBe(`https://cornmeister.nl/#node?id=${PUBKEY}`);
  });

  it('trims surrounding whitespace in the template', () => {
    expect(buildAnalyzerLookupUrl('  https://x.test/{pubkey}  ', '{pubkey}', PUBKEY)).toBe(
      `https://x.test/${PUBKEY}`
    );
  });

  it('rejects a non-http(s) scheme', () => {
    expect(buildAnalyzerLookupUrl("javascript:alert('{pubkey}')", '{pubkey}', PUBKEY)).toBeNull();
    expect(buildAnalyzerLookupUrl('ftp://x.test/{pubkey}', '{pubkey}', PUBKEY)).toBeNull();
  });

  it('rejects a template missing the placeholder', () => {
    expect(buildAnalyzerLookupUrl('https://x.test/node', '{pubkey}', PUBKEY)).toBeNull();
  });

  it('rejects an empty value', () => {
    expect(buildAnalyzerLookupUrl('https://x.test/{pubkey}', '{pubkey}', '')).toBeNull();
  });
});

describe('buildNodeLookupUrl / buildPacketLookupUrl', () => {
  const site: AnalyzerSite = {
    name: 'cornmeister',
    node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
    packet_url_template: 'https://cornmeister.nl/#packets?hash={hash}',
  };

  it('builds a node URL from a site', () => {
    expect(buildNodeLookupUrl(site, PUBKEY)).toBe(`https://cornmeister.nl/#node?id=${PUBKEY}`);
  });

  it('builds a packet URL when the site has a packet template', () => {
    expect(buildPacketLookupUrl(site, 'deadbeef')).toBe(
      'https://cornmeister.nl/#packets?hash=deadbeef'
    );
  });

  it('returns null for packet lookup when no packet template is configured', () => {
    const nodeOnly: AnalyzerSite = {
      name: 'mc-radar',
      node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}',
    };
    expect(buildPacketLookupUrl(nodeOnly, 'deadbeef')).toBeNull();
  });
});

describe('buildChannelLookupUrl', () => {
  const nameSite: AnalyzerSite = {
    name: 'meshcore-analyzer.eu',
    node_url_template: 'https://meshcore-analyzer.eu/#node?id={pubkey}',
    channel_url_template: 'https://meshcore-analyzer.eu/#channels?channel={name}',
  };

  it('substitutes the channel display name into a {name} template', () => {
    expect(buildChannelLookupUrl(nameSite, { name: 'Public', key: 'a'.repeat(32) })).toBe(
      'https://meshcore-analyzer.eu/#channels?channel=Public'
    );
  });

  it('lowercases the default Public channel for the meshcore-analyzer.eu family', () => {
    const publicChannel = { name: 'Public', key: '8b3387e9c5cdea6ac9e5edbaa115cd72' };
    expect(buildChannelLookupUrl(nameSite, publicChannel)).toBe(
      'https://meshcore-analyzer.eu/#channels?channel=public'
    );
    const on8ar: AnalyzerSite = {
      name: 'on8ar',
      node_url_template: 'https://analyzer.on8ar.eu/#/nodes/{pubkey}',
      channel_url_template: 'https://analyzer.on8ar.eu/#/channels/{name}',
    };
    expect(buildChannelLookupUrl(on8ar, publicChannel)).toBe(
      'https://analyzer.on8ar.eu/#/channels/Public'
    );
    // The #public hashtag channel is a different channel and keeps its name.
    expect(buildChannelLookupUrl(nameSite, { name: '#public', key: 'b'.repeat(32) })).toBe(
      'https://meshcore-analyzer.eu/#channels?channel=%23public'
    );
  });

  it('url-encodes a hashtag channel name (# -> %23)', () => {
    expect(buildChannelLookupUrl(nameSite, { name: '#test', key: 'a'.repeat(32) })).toBe(
      'https://meshcore-analyzer.eu/#channels?channel=%23test'
    );
  });

  it('substitutes the channel key into a {channel} template', () => {
    const keySite: AnalyzerSite = {
      name: 'custom',
      node_url_template: 'https://x.test/{pubkey}',
      channel_url_template: 'https://x.test/ch/{channel}',
    };
    expect(buildChannelLookupUrl(keySite, { name: 'Public', key: 'DEAD' })).toBe(
      'https://x.test/ch/DEAD'
    );
  });

  it('returns null when the site has no channel template', () => {
    const noChannel: AnalyzerSite = {
      name: 'mc-radar',
      node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}',
    };
    expect(buildChannelLookupUrl(noChannel, { name: 'Public', key: 'DEAD' })).toBeNull();
  });

  it('rejects a non-http(s) channel template', () => {
    const bad: AnalyzerSite = {
      name: 'bad',
      node_url_template: 'https://x.test/{pubkey}',
      channel_url_template: 'javascript:alert({name})',
    };
    expect(buildChannelLookupUrl(bad, { name: 'Public', key: 'DEAD' })).toBeNull();
  });

  it('rejects a template with neither {name} nor {channel}', () => {
    const bad: AnalyzerSite = {
      name: 'bad',
      node_url_template: 'https://x.test/{pubkey}',
      channel_url_template: 'https://x.test/channels',
    };
    expect(buildChannelLookupUrl(bad, { name: 'Public', key: 'DEAD' })).toBeNull();
  });

  it('returns null when a required value is empty', () => {
    expect(buildChannelLookupUrl(nameSite, { name: '', key: 'DEAD' })).toBeNull();
  });
});

describe('matchNodeLookupUrl', () => {
  const KEY = '0123456789abcdef'.repeat(4);
  const radar: AnalyzerSite = {
    name: 'mc-radar',
    node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}',
  };
  const fragment: AnalyzerSite = {
    name: 'cornmeister',
    node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
  };

  it('reads the key from a path-style node link', () => {
    expect(matchNodeLookupUrl(radar, `https://mc-radar.woodwar.com/node/${KEY}`)).toBe(KEY);
  });

  it('reads the key from a fragment-style node link', () => {
    expect(matchNodeLookupUrl(fragment, `https://cornmeister.nl/#node?id=${KEY}`)).toBe(KEY);
  });

  it('round-trips every link buildNodeLookupUrl makes', () => {
    for (const site of [radar, fragment]) {
      const url = buildNodeLookupUrl(site, KEY);
      expect(url).not.toBeNull();
      expect(matchNodeLookupUrl(site, url as string)).toBe(KEY);
    }
  });

  it('lowercases an uppercase key and accepts http, a trailing slash or extra query', () => {
    const upper = KEY.toUpperCase();
    expect(matchNodeLookupUrl(radar, `http://MC-RADAR.woodwar.com/node/${upper}/`)).toBe(KEY);
    expect(matchNodeLookupUrl(fragment, `https://cornmeister.nl/#node?id=${KEY}&tab=paths`)).toBe(
      KEY
    );
  });

  it('rejects another host, a short key or a key with extra hex digits', () => {
    expect(matchNodeLookupUrl(radar, `https://evil.example/node/${KEY}`)).toBeNull();
    expect(matchNodeLookupUrl(radar, `https://mc-radar.woodwar.com/node/${KEY.slice(0, 12)}`)).toBe(
      null
    );
    expect(matchNodeLookupUrl(radar, `https://mc-radar.woodwar.com/node/${KEY}ab`)).toBeNull();
    // A host that only starts like the configured one is not that host.
    expect(
      matchNodeLookupUrl(radar, `https://mc-radar.woodwar.com.evil.example/node/${KEY}`)
    ).toBeNull();
  });

  it('treats template text as literal, not as a pattern', () => {
    // '.' in the host must not match any character.
    expect(matchNodeLookupUrl(radar, `https://mc-radarXwoodwar.com/node/${KEY}`)).toBeNull();
  });

  it('needs the same key in every placeholder of a template that repeats it', () => {
    const twice: AnalyzerSite = {
      name: 'twice',
      node_url_template: 'https://a.example/n/{pubkey}?k={pubkey}',
    };
    expect(matchNodeLookupUrl(twice, `https://a.example/n/${KEY}?k=${KEY}`)).toBe(KEY);
    expect(matchNodeLookupUrl(twice, `https://a.example/n/${KEY}?k=${'f'.repeat(64)}`)).toBeNull();
  });

  it('ignores an unusable template', () => {
    expect(
      matchNodeLookupUrl(
        { name: 'x', node_url_template: 'javascript:{pubkey}' },
        `javascript:${KEY}`
      )
    ).toBeNull();
    expect(
      matchNodeLookupUrl(
        { name: 'x', node_url_template: 'https://a.example/n/' },
        'https://a.example/n/'
      )
    ).toBeNull();
  });
});

describe('parseContactPaste', () => {
  const KEY = 'ab'.repeat(32);
  const sites: AnalyzerSite[] = [
    { name: 'mc-radar', node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}' },
    { name: 'cornmeister', node_url_template: 'https://cornmeister.nl/#node?id={pubkey}' },
  ];

  it('accepts a bare 64-hex key, trimmed and lowercased', () => {
    expect(parseContactPaste(`  ${KEY.toUpperCase()}\n`, sites)).toEqual({
      ok: true,
      publicKey: KEY,
      name: null,
      siteName: null,
    });
  });

  it('accepts a node link of each configured site and names the site', () => {
    expect(parseContactPaste(`https://mc-radar.woodwar.com/node/${KEY}`, sites)).toEqual({
      ok: true,
      publicKey: KEY,
      name: null,
      siteName: 'mc-radar',
    });
    expect(parseContactPaste(`https://cornmeister.nl/#node?id=${KEY}`, sites)).toMatchObject({
      ok: true,
      publicKey: KEY,
      siteName: 'cornmeister',
    });
  });

  it('takes the key and name from an add-contact link', () => {
    expect(
      parseContactPaste(`http://192.0.2.1:8000/#add-contact?pubkey=${KEY}&name=Hill%20Top`, sites)
    ).toEqual({ ok: true, publicKey: KEY, name: 'Hill Top', siteName: null });
  });

  it('reports an empty paste as empty', () => {
    expect(parseContactPaste('   ', sites)).toEqual({ ok: false, reason: 'empty' });
  });

  it('rejects a bad key', () => {
    expect(parseContactPaste('abc123', sites)).toEqual({ ok: false, reason: 'invalid' });
    expect(parseContactPaste('g'.repeat(64), sites)).toEqual({ ok: false, reason: 'invalid' });
    expect(parseContactPaste(KEY.slice(0, 62), sites)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects an add-contact link without a valid key', () => {
    expect(parseContactPaste('https://x.example/#add-contact?pubkey=abc', sites)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('reports a link of an unknown site, even when it holds a key, without guessing', () => {
    expect(parseContactPaste(`https://other-analyzer.example/node/${KEY}`, sites)).toEqual({
      ok: false,
      reason: 'unknown-link',
    });
    expect(parseContactPaste(`https://mc-radar.woodwar.com/node/${KEY}`, [])).toEqual({
      ok: false,
      reason: 'unknown-link',
    });
  });
});
