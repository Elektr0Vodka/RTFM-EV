import type { SpriteData } from '../../buddy/buddyFigure';

const CUSTOM = import.meta.glob<SpriteData>('../../buddy/custom/*/agent.json', {
  import: 'default',
});

/** The animation data of a buddy, without its sprite sheet. */
export async function buddyAgentData(id: string): Promise<SpriteData> {
  const custom = CUSTOM[`../../buddy/custom/${id}/agent.json`];
  if (custom) return custom();
  const { default: loaders } = await import(
    `../../../node_modules/clippyjs/dist/agents/${id}/index.mjs`
  );
  return (await loaders.agent()).default;
}
