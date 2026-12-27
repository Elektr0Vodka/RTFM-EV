import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { I18nProvider } from '../../i18n/I18nProvider';
import { MapLayerLegend, MapLegend } from '../../map/controls/legend/MapLegend';
import { PacketLegend } from '../../map/controls/legend/PacketLegend';
import { NODE_RECENCY_COLORS } from '../../map/layers/nodesLayer';
import { DEFAULT_NODE_ROLE_COLORS, MCEU_ROLE_COLORS } from '../../map/layers/nodeRoleColors';

const packetColors = {
  AD: '#000001',
  GT: '#000002',
  DM: '#000003',
  ACK: '#000004',
  RQ: '#000005',
  RS: '#000006',
  '?': '#000007',
};

function swatchFor(label: RegExp): HTMLElement {
  const row = screen.getByText(label).parentElement!;
  return row.querySelector('span[aria-hidden]') as HTMLElement;
}

describe('MapLegend', () => {
  it('labels each recency swatch and shows today’s colours by default', () => {
    render(
      <I18nProvider>
        <MapLegend />
      </I18nProvider>
    );
    expect(swatchFor(/1 ?h/i).style.backgroundColor).toBe('rgb(6, 182, 212)');
  });

  it('shows the recency colours it is given', () => {
    const recency = { recent: '#010203', today: '#040506', stale: '#070809', old: '#0a0b0c' };
    render(
      <I18nProvider>
        <MapLegend recencyColors={recency} />
      </I18nProvider>
    );
    expect(swatchFor(/1 ?h/i).style.backgroundColor).toBe('rgb(1, 2, 3)');
  });
});

describe('PacketLegend SNR gradient', () => {
  function gradient(): string {
    const group = screen.getByRole('group', { name: /snr/i });
    return (group.querySelector('[aria-hidden]') as HTMLElement).style.background;
  }

  it('keeps today’s ramp by default', () => {
    render(
      <I18nProvider>
        <PacketLegend typeColors={packetColors} />
      </I18nProvider>
    );
    expect(gradient()).toContain('rgb(245, 158, 11)');
  });

  it('shows the packet colours it is given', () => {
    render(
      <I18nProvider>
        <PacketLegend typeColors={packetColors} />
      </I18nProvider>
    );
    expect(swatchFor(/^Advert/).style.backgroundColor).toBe('rgb(0, 0, 1)');
    expect(swatchFor(/^Acknowledgment/).style.backgroundColor).toBe('rgb(0, 0, 4)');
  });

  it('draws the ramp from the signal stops it is given', () => {
    render(
      <I18nProvider>
        <PacketLegend
          typeColors={packetColors}
          signalColors={{ bad: '#010203', mid: '#040506', good: '#0a0b0c' }}
        />
      </I18nProvider>
    );
    expect(gradient()).toContain('rgb(1, 2, 3)');
    expect(gradient()).toContain('rgb(10, 11, 12)');
  });
});

describe('MapLegend layer rows', () => {
  it('explains only the layers that are on', () => {
    const { rerender } = render(
      <I18nProvider>
        <MapLegend layers={{}} />
      </I18nProvider>
    );
    expect(screen.queryByRole('group', { name: 'Layers on the map' })).not.toBeInTheDocument();
    rerender(
      <I18nProvider>
        <MapLegend
          layers={{
            links: true,
            telemetry: true,
            antennas: '433',
            relaySignal: true,
            signalGood: '#00ff00',
          }}
        />
      </I18nProvider>
    );
    const group = screen.getByRole('group', { name: 'Layers on the map' });
    expect(group).toHaveTextContent('Link between nodes');
    expect(group).toHaveTextContent('Battery low');
    expect(group).toHaveTextContent('Antenna mast (433 MHz)');
    expect(group).toHaveTextContent('Radio amateur mast');
    expect(group).toHaveTextContent('Relay ring (colour: average SNR)');
    expect(group).not.toHaveTextContent('TEAM beacon');
  });
});

describe('MapLegend unknown nodes', () => {
  it('has no row for them where the colour set has no colour of their own', () => {
    render(
      <I18nProvider>
        <MapLegend roleColors={DEFAULT_NODE_ROLE_COLORS} />
      </I18nProvider>
    );
    expect(screen.queryByText('Unknown')).not.toBeInTheDocument();
  });

  it('shows their ring where it has one', () => {
    render(
      <I18nProvider>
        <MapLegend roleColors={MCEU_ROLE_COLORS.light} />
      </I18nProvider>
    );
    expect(swatchFor(/^Unknown$/).style.boxShadow).toMatch(/#6b7080|107, 112, 128/);
  });

  it('shows it in the Nodes card too', () => {
    render(
      <I18nProvider>
        <MapLayerLegend
          layers={['nodes']}
          roleColors={MCEU_ROLE_COLORS.dark}
          recencyColors={NODE_RECENCY_COLORS}
          packetColors={packetColors}
          signalColors={{ bad: '#010203', mid: '#040506', good: '#0a0b0c' }}
          antennaBand="868"
        />
      </I18nProvider>
    );
    expect(swatchFor(/^Unknown$/).style.boxShadow).toMatch(/#8e93a0|142, 147, 160/);
  });
});
