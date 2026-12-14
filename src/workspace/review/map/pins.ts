// Agent notes as pins on the closed tiles of the Map (private plans: product/note-pins.md). A pin belongs to an agent
// row and one recorded element on one tile. The tile's frame reports where the element is (`PinsPlaced`); the map
// draws the pin there. The open page, its candidate, and Compare have no pins.
import type { Html } from 'effect/ui/html';
import { apps } from '../../apps';
import { agentRows, changeSummary, rowStatus, type AgentRow, type RowState } from '../agent-rows';
import { Message } from '../board-message';
import { Width, currentAction, type Board } from '../board-state';
import type { LocalDraft } from '../change-set';
import { tip } from '../controls/controls';
import type { PinPlace } from '../preview-frame';
import { selectorFor } from '../selection';
import type { Tile } from './layout';
import { frameKey, scaleOf, widthNames } from './map-state';
import { tileFor } from './pages';

export type MapPin = {
  /** Unique on the map: tile, row, and element. */
  key: string;
  tile: string;
  selector: string;
  /** The recorded component state, by its current declaration. */
  action: LocalDraft['action'];
  /** The change was made at another width: the frame does not look for its element. */
  otherWidth: string | null;
  row: AgentRow;
  change: LocalDraft;
  state: RowState;
  status: string;
  app: string;
};

/**
 * The pins of the Map's closed tiles, by tile key: one per agent row and recorded element on the change's own tile.
 * Only the rows of the review apps have pins. Unsent texts that need an agent have none: their handling is known
 * only for the board's app.
 */
export function mapPins(model: Board): ReadonlyMap<string, readonly MapPin[]> {
  const byTile = new Map<string, MapPin[]>();
  if (model.view !== 'map') return byTile;
  for (const app of apps.filter(entry => entry.support === 'review')) {
    for (const row of agentRows(model, app.id)) {
      const { state, label } = rowStatus(model, row);
      for (const change of row.changes) {
        const tile = tileFor(model, change);
        if (!tile || tile.key === model.map.open) continue;
        const selector = selectorFor(change.element, 'one');
        const key = `${tile.key} ${row.key} ${selector}`;
        const pins = byTile.get(tile.key) ?? [];
        if (pins.some(pin => pin.key === key)) continue;
        const recorded = Width.literals.find(width => width === change.viewport.width);
        const otherWidth = recorded && recorded !== model.width ? widthNames[recorded] : null;
        const action = currentAction(change.app, change.variant, change.action);
        byTile.set(tile.key, [...pins, { key, tile: tile.key, selector, action, otherWidth, row, change, state, status: label, app: app.name }]);
      }
    }
  }
  return byTile;
}

/** The pins that the tile's frame places: those of the map's width. */
export const framePins = (pins: readonly MapPin[]) =>
  pins.filter(pin => !pin.otherWidth).map(pin => ({ key: pin.key, selector: pin.selector, steps: pin.action?.steps ?? null }));

/** The pin places that the tile's current frame reported. */
export function placesOf(model: Board, tile: string) {
  const report = model.map.pins[tile];
  return report?.frame === frameKey(tile, model.width, model.map.reloads) ? report.places : [];
}

/**
 * Where a pin shows. `element`: at the top right corner of its element. `above` and `below`: at the tile's edge,
 * when the element is outside the visible part of the page. `corner`: in a stack at the tile's top right corner,
 * with the reason, when the element does not show.
 */
type Spot =
  | { kind: 'element' | 'above' | 'below'; left: number; top: number }
  | { kind: 'corner'; reason: string };

function spotOf(pin: MapPin, place: PinPlace | undefined, tile: Tile, scale: number): Spot | null {
  if (pin.otherWidth) return { kind: 'corner', reason: `made at ${pin.otherWidth.toLowerCase()} width` };
  // Before the first report, no pin: it would jump from a wrong place.
  if (!place) return null;
  if ('hidden' in place) {
    return { kind: 'corner', reason: place.hidden === 'missing' ? 'not on the page' : pin.action ? `in ${pin.action.label}` : 'not visible' };
  }
  const left = Math.min(Math.max(place.x * scale, 0), tile.width);
  const top = place.y * scale;
  return top < 0 ? { kind: 'above', left, top: 0 }
    : top > tile.height ? { kind: 'below', left, top: tile.height }
    : { kind: 'element', left, top };
}

const reasonOf = (spot: Spot) => spot.kind === 'corner' ? spot.reason
  : spot.kind === 'above' ? 'above the visible part' : spot.kind === 'below' ? 'below the visible part' : null;

/** The pins of a closed tile, above its button. A pin is a Tab stop only while its tile is the current one. */
export function pinsView(h: Html.H<Message>, model: Board, tile: Tile, pins: readonly MapPin[]) {
  if (!pins.length) return null;
  const places = new Map(placesOf(model, tile.key).map(place => [place.key, place]));
  const scale = scaleOf(model.width);
  // Pins at one place move apart, so each stays reachable.
  const stacked = new Map<string, number>();
  const focusable = tile.key === model.map.current;
  return h.div.key('pins').class('tile-pins').children(pins.flatMap(pin => {
    const spot = spotOf(pin, places.get(pin.key), tile, scale);
    if (!spot) return [];
    const at = spot.kind === 'corner' ? 'corner' : `${spot.kind}:${Math.round(spot.left)},${Math.round(spot.top)}`;
    const stack = stacked.get(at) ?? 0;
    stacked.set(at, stack + 1);
    const { row } = pin;
    const reason = reasonOf(spot);
    const summary = changeSummary(pin.change);
    const name = `Note ${row.number}, ${pin.app}, ${tile.label}: ${row.label}, ${pin.status}${reason ? `, ${reason}` : ''}`;
    const text = `${row.number} · ${row.label} · ${pin.status}${reason ? ` · ${reason}` : ''}`
      + (summary ? ` — ${summary.length > 120 ? `${summary.slice(0, 119)}…` : summary}` : '');
    const position = spot.kind === 'corner' ? {} : { left: `${spot.left}px`, top: `${spot.top}px` };
    return [tip({ h, model }, `pin:${pin.key}`, text, tooltip => tooltip.trigger(h.button.class('pin').attrs({
      type: 'button', 'aria-label': name, 'data-state': pin.state, 'data-place': spot.kind, tabindex: focusable ? undefined : '-1',
    }).style({ ...position, '--stack': String(stack) })
      .on('click', Message.PinOpened({ row: row.key, change: pin.change }))).children(String(row.number)))];
  }));
}
