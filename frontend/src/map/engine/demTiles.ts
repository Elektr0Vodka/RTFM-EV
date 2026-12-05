// The elevation (DEM) tile source shared by Wardrive's 3D view and the Line of
// sight tool: key-free AWS Open Data terrarium tiles. The browser fetches them
// directly, so the tile host sees which area is looked at.

export const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const DEM_ENCODING = 'terrarium';
export const DEM_ATTRIBUTION = 'DEM: Mapzen / AWS Open Data';
export const DEM_TILE_SIZE = 256;

export function demTileUrl(z: number, x: number, y: number): string {
  return DEM_TILES.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}
