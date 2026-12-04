// MCOimg palettes for the picture encoder, generated from app/mcoimg_palettes.py
// (copied from HDDen/meshcore-open, MIT). Colours are 0xAARRGGBB. Do not edit by hand.

export interface McoPaletteProfile {
  id: number;
  name: string;
  colors: readonly number[];
}

export const MCO_PALETTE_PROFILES: readonly McoPaletteProfile[] = [
  {
    id: 0,
    name: 'mono',
    colors: [0xffffffff, 0xff000000],
  },
  {
    id: 2,
    name: 'master8',
    colors: [
      0xffffffff, 0xff8d8d8d, 0xff000000, 0xfffe2400, 0xfff1d100, 0xff47c000, 0xff3d69ff,
      0xff7900ff,
    ],
  },
  {
    id: 3,
    name: 'master16',
    colors: [
      0xffffffff, 0xffa4a4a4, 0xff000000, 0xffd11e01, 0xff620e01, 0xffff8400, 0xff7b4000,
      0xfff1d100, 0xff907c02, 0xff41b000, 0xff286e00, 0xff7fdcff, 0xff003aff, 0xff002296,
      0xff6a00e3, 0xff2f0064,
    ],
  },
  {
    id: 6,
    name: 'grayscale16',
    colors: [
      0xffffffff, 0xffeeeeee, 0xffdddddd, 0xffcccccc, 0xffbbbbbb, 0xffaaaaaa, 0xff999999,
      0xff888888, 0xff777777, 0xff666666, 0xff555555, 0xff444444, 0xff333333, 0xff222222,
      0xff111111, 0xff000000,
    ],
  },
];
