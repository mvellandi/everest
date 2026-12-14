// The Map's state: the camera, and the one open page. An open page of a variant is the board with that one variant, so
// selection, changes, Save, and the queue work as in Compare. The tile key identifies the page: two tiles can show the
// same variant.
import { Schema } from 'effect';
import { experiences } from '../../experiences.dev';
import { PinPlace } from '../preview-frame';
import { CameraSchema } from './gestures';
import { fit, layoutOf, type Box } from './layout';

/** The page heights of the preview widths, and the size of a page on the map. */
const pages = { 390: { height: 844, scale: 1 }, 768: { height: 1024, scale: 0.75 }, 1280: { height: 800, scale: 0.5 } };
type PageWidth = keyof typeof pages;
/** The device name of each preview width. */
export const widthNames: Record<PageWidth, string> = { 390: 'Phone', 768: 'Tablet', 1280: 'Desktop' };
export const heightOf = (width: PageWidth) => pages[width].height;
export const scaleOf = (width: PageWidth) => pages[width].scale;

const layout = (width: PageWidth) => layoutOf(experiences, { width, height: heightOf(width) }, scaleOf(width));
export const layouts = { 390: layout(390), 768: layout(768), 1280: layout(1280) };
export const tileOf = (width: PageWidth, key: string | null) => layouts[width].tiles.find(tile => tile.key === key) ?? null;

export const SizeSchema = Schema.Struct({ width: Schema.Finite, height: Schema.Finite });
export const MapState = Schema.Struct({
  /** Null until the first measurement, when the camera fits the open page or the whole map. */
  camera: Schema.NullOr(CameraSchema),
  size: Schema.NullOr(SizeSchema),
  /** The tile that has or last had focus. */
  current: Schema.NullOr(Schema.String),
  /** The open page. */
  open: Schema.NullOr(Schema.String),
  /** The camera before a page opened. */
  returnTo: Schema.NullOr(CameraSchema),
  /** Play: the reviewer uses the open page. Otherwise a click selects an element. */
  play: Schema.Boolean,
  /** The open page may no longer show its named state. It loads again when it closes. */
  used: Schema.Boolean,
  /** How often each tile's page was loaded again. */
  reloads: Schema.Record(Schema.String, Schema.Int),
  /**
   * The note pin places that each closed tile's frame reported, with the key of that frame (`frameKey`). A place
   * counts only while its frame is the tile's current frame, so a report from another width or load never moves a pin.
   */
  pins: Schema.Record(Schema.String, Schema.Struct({ frame: Schema.String, places: Schema.Array(PinPlace) })),
});
export type MapState = typeof MapState.Type;

export const closedMap: MapState = {
  camera: null, size: null, current: null, open: null, returnTo: null, play: false, used: false, reloads: {}, pins: {},
};

/** The camera that fits the box, up to a page zoom of 100 %. Null before the first measurement. */
export const fitted = ({ size }: MapState, width: PageWidth, box: Box) => size && fit(box, size, 1 / scaleOf(width));
export const fittedAll = ({ size }: MapState, width: PageWidth) => size && fit(layouts[width].bounds, size);

/** The key of a tile's frame: a new width or a reload makes a new frame. */
export const frameKey = (key: string, width: PageWidth, reloads: Readonly<Record<string, number>>) => `${key}:${width}:${reloads[key] ?? 0}`;
