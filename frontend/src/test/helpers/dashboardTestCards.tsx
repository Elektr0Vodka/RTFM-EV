/** Test-only card definitions for the generic dashboard card capabilities. */
import { defineCard, type CardDefinition } from '../../components/dashboards/cardTypes';
import { useDashboardContext } from '../../components/dashboards/data/dashboardContext';

type HideConfig = { hidden?: boolean };

function RadioCard({ timeRange }: { timeRange: { window: string } }) {
  const { radioFilter } = useDashboardContext();
  return (
    <div>
      <span data-testid="radio-filter">{JSON.stringify(radioFilter)}</span>
      <span data-testid="card-range">{JSON.stringify(timeRange)}</span>
    </div>
  );
}

export const TEST_CARDS: CardDefinition[] = [
  defineCard<HideConfig>({
    type: 'test.hideable',
    family: 'core',
    titleKey: 'Hideable',
    descriptionKey: 'Hideable',
    defaultSize: { w: 4, h: 2 },
    minSize: { w: 1, h: 1 },
    defaultConfig: () => ({}),
    useHidden: ({ card }) => card.config.hidden === true,
    Render: () => <p>hideable body</p>,
  }),
  defineCard<Record<string, never>>({
    type: 'test.own',
    family: 'core',
    titleKey: 'Own chrome',
    descriptionKey: 'Own chrome',
    defaultSize: { w: 4, h: 2 },
    minSize: { w: 1, h: 1 },
    defaultConfig: () => ({}),
    chrome: 'own',
    Render: () => <p>own body</p>,
  }),
  defineCard<Record<string, never>>({
    type: 'test.radio',
    family: 'core',
    titleKey: 'Radio card',
    descriptionKey: 'Radio card',
    defaultSize: { w: 4, h: 2 },
    minSize: { w: 1, h: 1 },
    defaultConfig: () => ({}),
    usesRadioFilter: true,
    Render: RadioCard,
  }),
  defineCard<{ follow?: boolean }>({
    type: 'test.radio-maybe',
    family: 'core',
    titleKey: 'Maybe radio card',
    descriptionKey: 'Maybe radio card',
    defaultSize: { w: 4, h: 2 },
    minSize: { w: 1, h: 1 },
    defaultConfig: () => ({}),
    usesRadioFilter: (config) => config.follow === true,
    Render: RadioCard,
  }),
];
