import { describe, expect, it } from 'vitest';
import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';
import de from '../i18n/locales/de.json';
import { cardsByFamily } from '../components/dashboards/cardRegistry';

const APP_TYPES = [
  'app.mesh_packet_types',
  'app.mesh_requests',
  'app.mesh_filter_trend',
  'app.snmp_latest',
  'app.channel_feed',
  'app.map',
  'app.node_watch',
  'app.recent_events',
];

describe('app card registry', () => {
  const app = cardsByFamily().app;

  it('has the eight app cards', () => {
    expect(app.map((d) => d.type).sort()).toEqual([...APP_TYPES].sort());
  });

  it('has titles and descriptions in EN, NL and DE', () => {
    for (const def of app) {
      for (const locale of [en, nl, de] as Record<string, unknown>[]) {
        expect(typeof locale[def.titleKey], def.titleKey).toBe('string');
        expect(typeof locale[def.descriptionKey], def.descriptionKey).toBe('string');
      }
    }
  });

  it('has sane sizes and an exportable default config', () => {
    for (const def of app) {
      expect(def.defaultSize.w).toBeGreaterThanOrEqual(def.minSize.w);
      expect(def.defaultSize.h).toBeGreaterThanOrEqual(def.minSize.h);
      const config = def.defaultConfig();
      const exported = def.exportConfig ? def.exportConfig(config) : config;
      expect(JSON.parse(JSON.stringify(exported))).toEqual(exported);
    }
  });
});
