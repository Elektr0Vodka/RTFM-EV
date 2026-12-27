import type { MeshHealthTab } from '../../navigation/pageTabs';
import { useT } from '../../i18n';
import type { Contact, RadioConfig } from '../../types';
import { useViewpoint } from '../../stores/viewpointStore';
import { BASE_TIME_RANGES } from '../../utils/timeRanges';
import { HOUR } from '../../utils/viewpointTraffic';
import { PageBody } from '../ui/page';
import { SegmentedControl } from '../ui/segmented';
import { OwnRadioOnly } from './OwnRadioOnly';
import { ViewpointAdverts } from './ViewpointAdverts';
import { ViewpointClocks } from './ViewpointClocks';
import { ViewpointLinkWalk } from './ViewpointLinkWalk';
import { ViewpointPacketTypes } from './ViewpointPacketTypes';
import { ViewpointPrefixes } from './ViewpointPrefixes';
import { ViewpointRelays } from './ViewpointRelays';
import { ViewpointSnmpView } from './ViewpointNodeStatus';
import { ViewpointTrends } from './ViewpointTrends';

// Observers are counted per hour: a shorter window would have too few points.
const RANGES = BASE_TIME_RANGES.filter((range) => (range.seconds ?? 0) >= 6 * HOUR);
const DAY = 24 * HOUR;
/** The tabs over a time window that is chosen here. */
const WINDOWED: MeshHealthTab[] = ['packet-types', 'adverts', 'relay-reception'];

/** The body of Mesh Health while the viewpoint is not our own radio. */
export function ViewpointMeshHealth({
  tab,
  windowId,
  onWindow,
  refreshKey,
  onLoadingChange,
  walkNode,
  contacts,
  config,
}: {
  tab: MeshHealthTab;
  windowId: string;
  onWindow: (id: string) => void;
  refreshKey: number;
  onLoadingChange: (loading: boolean) => void;
  walkNode: string | null;
  contacts: Contact[];
  config: RadioConfig | null;
}) {
  const t = useT();
  const { historyDays, view } = useViewpoint();
  if (view.kind === 'snmp') {
    return tab === 'trends' ? (
      <PageBody>
        <ViewpointSnmpView publicKey={view.key} />
      </PageBody>
    ) : (
      <PageBody className="flex flex-col">
        <OwnRadioOnly>{null}</OwnRadioOnly>
      </PageBody>
    );
  }
  if (tab === 'trends') {
    return (
      <PageBody padded={false} scroll={false}>
        <ViewpointTrends />
      </PageBody>
    );
  }
  if (tab === 'link-walk') {
    return (
      <PageBody>
        <ViewpointLinkWalk
          node={walkNode}
          refreshKey={refreshKey}
          contacts={contacts}
          config={config}
        />
      </PageBody>
    );
  }
  if (tab === 'clocks' || tab === 'prefix-collisions') {
    const Panel = tab === 'clocks' ? ViewpointClocks : ViewpointPrefixes;
    return (
      <PageBody className="space-y-4">
        <Panel refreshKey={refreshKey} contacts={contacts} config={config} />
      </PageBody>
    );
  }
  if (!WINDOWED.includes(tab)) {
    return (
      <PageBody className="flex flex-col">
        <OwnRadioOnly>{null}</OwnRadioOnly>
      </PageBody>
    );
  }
  // Never longer than observers' counts are kept: our own radio's go back further, and a
  // graph with only those in its first part would compare unequal periods.
  const ranges = RANGES.filter(({ seconds }) => (seconds ?? 0) <= historyDays * DAY);
  const tooLong = RANGES.some(({ id }) => id === windowId);
  const range = ranges.find(({ id }) => id === windowId) ?? ranges[tooLong ? ranges.length - 1 : 0];
  const hours = (range.seconds ?? 0) / HOUR;
  const panel = { hours, refreshKey, contacts, config };
  return (
    <PageBody className="space-y-4">
      <SegmentedControl
        size="xs"
        className="flex-wrap"
        aria-label={t('viewpoint_window')}
        value={range.id}
        onValueChange={onWindow}
        options={ranges.map(({ id, labelKey }) => ({ value: id, label: t(labelKey) }))}
      />
      {tab === 'packet-types' && (
        <ViewpointPacketTypes
          hours={hours}
          refreshKey={refreshKey}
          onLoadingChange={onLoadingChange}
        />
      )}
      {tab === 'adverts' && <ViewpointAdverts {...panel} />}
      {tab === 'relay-reception' && <ViewpointRelays {...panel} />}
    </PageBody>
  );
}
