import {
  BufferGeometry,
  CatmullRomCurve3,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Path,
  Shape,
  TubeGeometry,
  Vector3,
} from 'three';

/**
 * Shapes the cockpit is built from. Everything is made here in code: no model
 * files are loaded.
 */

export type V3 = [number, number, number];

export const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/**
 * A surface through a row of cross-sections that all have the same number of
 * points. It is smooth along the row and creased at every corner of the cross-
 * section, which is what a pressed panel looks like. `flip` turns the faces
 * (and normals) to the other side.
 */
export function loft(sections: Vector3[][], flip = false): BufferGeometry {
  const rows = sections.length;
  const cols = sections[0].length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const along = new Vector3();
  const across = new Vector3();
  const normal = new Vector3();

  // Length along each cross-section, for the texture.
  const profileLength = (row: Vector3[]) => {
    const out = [0];
    for (let j = 1; j < row.length; j++) out.push(out[j - 1] + row[j].distanceTo(row[j - 1]));
    return out;
  };

  for (let j = 0; j < cols - 1; j++) {
    const base = positions.length / 3;
    for (let i = 0; i < rows; i++) {
      const row = sections[i];
      const prev = sections[Math.max(0, i - 1)];
      const next = sections[Math.min(rows - 1, i + 1)];
      const lengths = profileLength(row);
      const total = lengths[lengths.length - 1] || 1;
      // Direction along the row, at the middle of this strip.
      along
        .copy(next[j])
        .add(next[j + 1])
        .sub(prev[j])
        .sub(prev[j + 1]);
      across.copy(row[j + 1]).sub(row[j]);
      normal.crossVectors(along, across).normalize();
      if (flip) normal.negate();
      for (const k of [j, j + 1]) {
        positions.push(row[k].x, row[k].y, row[k].z);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(i / (rows - 1), lengths[k] / total);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (flip) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** A round bar through these points. */
export function bar(points: V3[], radius: number, segments = 28, sides = 10): BufferGeometry {
  const curve = new CatmullRomCurve3(
    points.map((p) => v3(p[0], p[1], p[2])),
    false,
    'catmullrom',
    0.5
  );
  return new TubeGeometry(curve, segments, radius, sides, false);
}

export function roundedRect(target: Shape | Path, w: number, h: number, r: number): void {
  const x = -w / 2;
  const y = -h / 2;
  const k = Math.min(r, w / 2, h / 2);
  target.moveTo(x + k, y);
  target.lineTo(x + w - k, y);
  target.quadraticCurveTo(x + w, y, x + w, y + k);
  target.lineTo(x + w, y + h - k);
  target.quadraticCurveTo(x + w, y + h, x + w - k, y + h);
  target.lineTo(x + k, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - k);
  target.lineTo(x, y + k);
  target.quadraticCurveTo(x, y, x + k, y);
}

/** A flat slab with rounded corners and softened edges, facing +z, centred. */
export function slab(
  w: number,
  h: number,
  depth: number,
  radius: number,
  bevel = 0.02
): BufferGeometry {
  const shape = new Shape();
  roundedRect(shape, w - bevel * 2, h - bevel * 2, Math.max(0.001, radius - bevel));
  const geometry = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -depth / 2 + bevel);
  return geometry;
}

/** A frame: a rounded slab with a rounded window cut out of it. */
export function frame(
  w: number,
  h: number,
  border: number,
  depth: number,
  radius: number,
  bevel = 0.015
): BufferGeometry {
  const shape = new Shape();
  roundedRect(shape, w, h, radius);
  const hole = new Path();
  roundedRect(hole, w - border * 2, h - border * 2, Math.max(0.01, radius - border * 0.6));
  shape.holes.push(hole);
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}
