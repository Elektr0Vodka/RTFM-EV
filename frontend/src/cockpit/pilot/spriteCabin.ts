import type { SpriteBuddyAssets } from '../../buddy/agents';
import { SpriteFigure, type BuddyPicture, type SpriteMouth } from '../../buddy/buddyFigure';
import type { CabinPicture } from '../data/cockpitState';

/**
 * A buddy that is a flat picture, for the cabin screen. It plays the
 * character's own idle animations with the same player code the buddy on the
 * page uses, but paints nothing itself: the cabin screen asks for the current
 * picture a few times a second.
 */
export class SpriteCabin {
  private readonly figure: SpriteFigure;
  private layers: BuddyPicture['layers'] = [];
  private mouth: SpriteMouth | null = null;
  private idleTimer = 0;
  private talkTimer = 0;
  private stopped = false;
  private readonly idles: string[];

  constructor(
    private readonly assets: SpriteBuddyAssets,
    private readonly calm: boolean
  ) {
    const { data, sheet, mouthSheet } = assets;
    this.figure = new SpriteFigure(
      data,
      sheet,
      (layers, _cut, mouth) => {
        this.layers = layers;
        this.mouth = mouth;
      },
      undefined,
      mouthSheet ? data.mouths : undefined
    );
    this.idles = this.figure.names().filter((name) => name.startsWith('Idle'));
    this.figure.stand();
    if (!calm) this.scheduleIdle();
  }

  private scheduleIdle(): void {
    if (this.stopped) return;
    this.idleTimer = window.setTimeout(
      () => {
        if (this.stopped || this.idles.length === 0) return;
        const name = this.idles[Math.floor(Math.random() * this.idles.length)];
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          this.figure.stand();
          this.scheduleIdle();
        };
        this.figure.play(name, {
          // A pose that holds is let go at once: it is an idle moment, not a state.
          onHold: () => this.figure.exit(),
          onEnd: finish,
        });
      },
      5000 + Math.random() * 9000
    );
  }

  /** Something for him came in: he waves if he can, and talks for a moment. */
  attention(): void {
    if (this.stopped || this.calm) return;
    const wave = ['GetAttention', 'Wave', 'Greet'].find((name) => this.figure.has(name));
    if (wave) {
      window.clearTimeout(this.idleTimer);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.figure.stand();
        this.scheduleIdle();
      };
      this.figure.play(wave, { onHold: () => this.figure.exit(), onEnd: finish });
    }
    if (this.figure.talk) {
      this.figure.talk(true);
      window.clearTimeout(this.talkTimer);
      this.talkTimer = window.setTimeout(() => this.figure.talk?.(false), 2600);
    }
  }

  /** The picture to show now. */
  picture(): CabinPicture | null {
    if (this.layers.length === 0) return null;
    const { data, sheet, mouthSheet } = this.assets;
    const [width = 124, height = 93] = data.framesize;
    const mouth =
      this.mouth && mouthSheet && data.mouths
        ? {
            image: mouthSheet,
            patchHeight: data.mouths.size[1],
            patch: this.mouth.patch,
            box: this.mouth.box,
          }
        : null;
    return { image: sheet, width, height, layers: this.layers, mouth };
  }

  dispose(): void {
    this.stopped = true;
    window.clearTimeout(this.idleTimer);
    window.clearTimeout(this.talkTimer);
    this.figure.talk?.(false);
    this.figure.stop();
  }
}
