// Agent notes as pins on the closed tiles of the Map (private plans: product/note-pins.md). A pin belongs to an agent
// row and one recorded element on one tile. The tile's frame reports where the element is (`PinsPlaced`); the map
// draws the pin there. The open page, its candidate, and Compare have no pins.
import type { Html } from 'effect/ui/html';
import { apps } from '../../apps';
import { agentRows, changeSummary, rowStatus, type AgentRow, type RowState } from '../agent-rows';
import { Message } from '../board-message';
import { currentAction, type Board } from '../board-state';
import type { LocalDraft } from '../change-set';
import { tip } from '../controls/controls';
import type { PinPlace } from '../preview-frame';
import { selectorFor } from '../selection';
import type { Tile } from './layout';
import { frameKey, scaleOf } from './map-state';
import { tileFor } from './pages';

export type MapPin = {
  /** Unique on the map: tile, row, and element. */
  key: string;
  tile: string;
  selector: string;
  steps: NonNullable<LocalDraft['action']>['steps'] | null;
  row: AgentRow;
  change: LocalDraft;
  state: RowState;
  status: string;
  app: string;
};

/**
 * The pins of the Map's closed tiles, by tile key: one per agent row and recorded element on the change's own tile.
 * Only the rows of the review apps have pins. Unsent texts that need an agent have none: their handling is known
 * only for the board's app. A change made at another width has no pin yet.
 */
export function mapPins(model: Board): ReadonlyMap<string, readonly MapPin[]> {
  const byTile = new Map<string, MapPin[]>();
  if (model.view !== 'map') return byTile;
  for (const app of apps.filter(entry => entry.support === 'review')) {
    for (const row of agentRows(model, app.id)) {
      const { state, label } = rowStatus(model, row);
      for (const change of row.changes) {
        if (change.viewport.width !== model.width) continue;
        const tile = tileFor(model, change);
        if (!tile || tile.key === model.map.open) continue;
        const selector = selectorFor(change.element, 'one');
        const key = `${tile.key} ${row.key} ${selector}`;
        const pins = byTile.get(tile.key) ?? [];
        if (pins.some(pin => pin.key === key)) continue;
        const steps = currentAction(change.app, change.variant, change.action)?.steps ?? null;
        byTile.set(tile.key, [...pins, { key, tile: tile.key, selector, steps, row, change, state, status: label, app: app.name }]);
      }
    }
  }
  return byTile;
}

/** The pin places that the tile's current frame reported. */
export function placesOf(model: Board, tile: string) {
  const report = model.map.pins[tile];
  return report?.frame === frameKey(tile, model.width, model.map.reloads) ? report.places : [];
}

const shown = (place: PinPlace | undefined): place is Extract<PinPlace, { x: number }> => place !== undefined && 'x' in place;

/** The pins of a closed tile, above its button. A pin is a Tab stop only while its tile is the current one. */
export function pinsView(h: Html.H<Message>, model: Board, tile: Tile, pins: readonly MapPin[]) {
  if (!pins.length) return null;
  const places = new Map(placesOf(model, tile.key).map(place => [place.key, place]));
  const scale = scaleOf(model.width);
  const stacked = new Map<string, number>();
  const focusable = tile.key === model.map.current;
  return h.div.key('pins').class('tile-pins').children(pins.flatMap(pin => {
    const place = places.get(pin.key);
    // Step 3 of the plan places the other pins at the tile's edges and corner.
    if (!shown(place)) return [];
    const left = place.x * scale;
    const top = place.y * scale;
    if (left < 0 || top < 0 || left > tile.width || top > tile.height) return [];
    // Pins of several rows on one element move apart, so each stays reachable.
    const spot = `${place.x},${place.y}`;
    const stack = stacked.get(spot) ?? 0;
    stacked.set(spot, stack + 1);
    const { row } = pin;
    const summary = changeSummary(pin.change);
    const name = `Note ${row.number}, ${pin.app}, ${tile.label}: ${row.label}, ${pin.status}`;
    const text = `${row.number} · ${row.label} · ${pin.status}${summary ? ` — ${summary.length > 120 ? `${summary.slice(0, 119)}…` : summary}` : ''}`;
    return [tip({ h, model }, `pin:${pin.key}`, text, tooltip => tooltip.trigger(h.button.class('pin').attrs({
      type: 'button', 'aria-label': name, 'data-state': pin.state, tabindex: focusable ? undefined : '-1',
    }).style({ left: `${left}px`, top: `${top}px`, '--stack': String(stack) })
      .on('click', Message.PinOpened({ row: row.key, change: pin.change }))).children(String(row.number)))];
  }));
}
