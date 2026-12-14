// The map layout and camera, as pure functions. World units are CSS pixels at camera zoom 1.
// The layout comes from the launcher manifests: one frame per app, one row per variant, one tile per named preview.
import type { AppId } from '../../apps';
import type { ExperienceManifest } from '../../manifest';
import { previewName } from '../../manifest';

export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface Size { readonly width: number; readonly height: number }
/** The screen position of the world origin, and the zoom. */
export interface Camera { readonly x: number; readonly y: number; readonly zoom: number }
export type Direction = 'left' | 'right' | 'up' | 'down';

const padding = 48;
const frameGap = 160;
const frameHeader = 120;
const rowHeader = 72;
const tileLabel = 64;
const tileGap = 40;
const rowGap = 48;

export interface Tile extends Box {
  readonly key: string;
  /** The app ID, and the name that people see. */
  readonly app: AppId;
  readonly appName: string;
  /** The variant's name and ID. The ID is null for a page that the board cannot edit. */
  readonly variant: string;
  readonly id: string | null;
  readonly label: string;
  readonly href: string;
  readonly path: string;
  readonly scenario: string;
}

/** `scale` is the size of a page in the world. Wide pages use less than 1, so that the whole map stays readable. */
export function layoutOf(experiences: readonly ExperienceManifest[], page: Size, scale: number) {
  const tile = { width: page.width * scale, height: page.height * scale };
  let x = 0;
  const frames = experiences.map(app => {
    const columns = Math.max(1, ...app.previews.map(group => group.links.length));
    const left = x + padding;
    let y = frameHeader;
    const rows = app.previews.map(group => {
      const top = y + rowHeader;
      y = top + tile.height + tileLabel + rowGap;
      return {
        name: group.name, x: left, y: top - rowHeader,
        tiles: group.links.map((link, index): Tile => {
          const url = new URL(link.href, 'http://origin/');
          return {
            ...tile, x: left + index * (tile.width + tileGap), y: top,
            key: previewName(app.name, group.name, link.label),
            app: app.id, appName: app.name, variant: group.name, id: group.id && group.entry ? group.id : null, label: link.label, href: link.href,
            path: url.hash.slice(1) || '/', scenario: url.searchParams.get('scenario') ?? '',
          };
        }),
      };
    });
    const frame = { id: app.id, name: app.name, x, y: 0, width: columns * (tile.width + tileGap) - tileGap + 2 * padding, height: y, rows };
    x += frame.width + frameGap;
    return frame;
  });
  return {
    frames,
    tiles: frames.flatMap(frame => frame.rows.flatMap(row => row.tiles)),
    bounds: { x: 0, y: 0, width: Math.max(0, x - frameGap), height: Math.max(0, ...frames.map(frame => frame.height)) },
  };
}

export const clampZoom = (zoom: number) => Math.min(4, Math.max(0.05, zoom));

/** Changes the zoom and keeps the world point under the screen point in place. */
export function zoomAt(camera: Camera, point: { x: number; y: number }, next: number): Camera {
  const zoom = clampZoom(next);
  const ratio = zoom / camera.zoom;
  return { x: point.x - (point.x - camera.x) * ratio, y: point.y - (point.y - camera.y) * ratio, zoom };
}

/** Centers the box in the view at the largest zoom that shows all of it, up to `limit`. */
export function fit(box: Box, view: Size, limit = 1, margin = 32): Camera {
  const zoom = clampZoom(Math.min(limit, (view.width - 2 * margin) / box.width, (view.height - 2 * margin) / box.height));
  return {
    x: (view.width - box.width * zoom) / 2 - box.x * zoom,
    y: (view.height - box.height * zoom) / 2 - box.y * zoom,
    zoom,
  };
}

/** Moves the camera by the smallest distance that shows the box. An axis that the box already fills does not move. */
export function reveal(camera: Camera, box: Box, view: Size, margin = 32): Camera {
  const move = (start: number, size: number, available: number) => {
    const end = start + size;
    if (start >= margin && end <= available - margin) return 0;
    if (size > available - 2 * margin) return start < available - margin && end > margin ? 0 : margin - start;
    return start < margin ? margin - start : available - margin - end;
  };
  return {
    x: camera.x + move(camera.x + box.x * camera.zoom, box.width * camera.zoom, view.width),
    y: camera.y + move(camera.y + box.y * camera.zoom, box.height * camera.zoom, view.height),
    zoom: camera.zoom,
  };
}

/** The closest tile in the direction. Distance across the direction counts double, so a move stays in its row or column. */
export function neighbor(tiles: readonly Tile[], from: Tile, direction: Direction): Tile | null {
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'right' || direction === 'down' ? 1 : -1;
  let best: { tile: Tile; distance: number } | null = null;
  for (const tile of tiles) {
    const along = (horizontal ? tile.x - from.x : tile.y - from.y) * sign;
    if (along <= 0) continue;
    const across = Math.abs(horizontal ? tile.y - from.y : tile.x - from.x);
    const distance = along + 2 * across;
    if (!best || distance < best.distance) best = { tile, distance };
  }
  return best?.tile ?? null;
}
