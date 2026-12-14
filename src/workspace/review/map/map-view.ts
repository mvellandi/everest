// The board's Map view: every named preview, live, in its manifest order. One page at a time is open for use.
import { Mount } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Message } from '../board-message';
import { appFor, frameUrl, type Board } from '../board-state';
import { selectorFor } from '../selection';
import { changesCss, textDrafts } from '../change-set';
import { variantConfig } from '../compare-view';
import { PreviewFrame, viewConfig } from '../preview-frame';
import { gestures, measure } from './gestures';
import type { Tile } from './layout';
import { frameKey, heightOf, layouts, scaleOf } from './map-state';
import { openTile } from './pages';
import { mapPins, pinsView, type MapPin } from './pins';

export const tileButton = Html.ref('MapTile', 'button');

/** A closed page shows the drafts that were made on its own route. After Save, every page shows the real result. */
function closedConfig(model: Board, tile: Tile, pins: readonly MapPin[] = []) {
  // Pins do not depend on "Show changes in previews".
  const base = { ...viewConfig, pins: pins.map(pin => ({ key: pin.key, selector: pin.selector, steps: pin.steps })) };
  if (tile.id === null || !model.showChanges) return base;
  const routeAt = appFor(tile.app).groups.find(group => group.id === tile.id)?.routeAt;
  const drafts = model.changes.filter(change => change.app === tile.app && change.variant === tile.id
    && (!routeAt || routeAt(change.path) === routeAt(tile.path)));
  return { ...base, css: changesCss(drafts), texts: textDrafts(drafts, tile.app, tile.id) };
}

export function mapView(h: Html.H<Message>, model: Board, base: string) {
  const { map, width } = model;
  const { frames, bounds } = layouts[width];
  const height = heightOf(width);
  const open = openTile(model);
  const place = (box: { x: number; y: number }) => ({ left: `${box.x}px`, top: `${box.y}px` });
  const pins = mapPins(model);

  const tileView = (tile: Tile) => {
    const { id } = tile;
    const active = tile.key === open?.key;
    const proposal = active && model.compare?.path ? model.compare : null;
    const group = proposal && appFor(tile.app).groups.find(group => group.id === id);
    const target = model.selected;
    const tilePins = active ? [] : pins.get(tile.key) ?? [];
    const frame = frameKey(tile.key, width, map.reloads);
    return h.div.key(tile.key).class('tile').attrs({
      'data-open': active ? '' : undefined, 'data-current': tile.key === map.current ? '' : undefined,
    }).style({ ...place(tile), width: `${tile.width}px`, height: `${tile.height}px` }).children(
      // The key does not depend on `active`, so a page does not load again when it opens.
      h.div.key('page').class('tile-page').children(PreviewFrame(h, {
        key: frame,
        props: {
          title: `${tile.variant}, ${tile.label} at ${width} px`, src: new URL(tile.href, base).href, width, height, scale: scaleOf(width), inert: !active || !!proposal,
          config: !active ? closedConfig(model, tile, tilePins) : id === null ? viewConfig : variantConfig(model, id, { path: model.path, focused: true, picking: !map.play }),
        },
        // A closed tile sends only its pin places. The open page sends everything else.
        onEmit: event => event._tag === 'PinsPlaced' ? (active ? undefined : Message.PinsPlaced({ tile: tile.key, frame, pins: event.pins }))
          : active && id !== null ? Message.Frame({ tile: tile.key, variant: id, event }) : undefined,
      })),
      proposal?.path && group && h.div.key('proposal').class('tile-page proposal').children(PreviewFrame(h, {
        key: `${tile.key}:${width}:${proposal.candidate}`,
        props: {
          title: `${tile.variant}, ${tile.label} proposed at ${width} px`, width, height, scale: scaleOf(width), inert: false,
          src: frameUrl(new URL(proposal.path, base).href, group.entry, model.scenario, model.path),
          config: { ...closedConfig(model, tile), path: model.path, request: target && {
            selector: selectorFor(target.identity, 'one'), token: model.requestToken, scroll: true, action: target.action, more: [],
          } },
        },
        onEmit: () => undefined,
      })),
      !active && h.button.key('open').ref(tileButton.at(tile.key)).attrs({ type: 'button', 'aria-label': `${tile.appName}, ${tile.variant}: ${tile.label}` })
        .on('focus', Message.TileFocused({ key: tile.key })).on('click', Message.TileOpened({ key: tile.key })),
      !active && pinsView(h, model, tile, tilePins),
      h.span.key('label').class('tile-label').children(tile.label),
    );
  };

  return h.div.key('map').class('map').onMount(measure().pipe(Mount.map(size => Message.MapResized({ size })))).children(
    h.div.class('map-view').onMount(gestures({ camera: map.camera }).pipe(Mount.map(camera => Message.CameraRested({ camera })))).children(
      h.div.class('world').style({ width: `${bounds.width}px`, height: `${bounds.height}px` }).children(
        frames.map(frame => h.div.key(frame.name).class('map-frame')
          .style({ ...place(frame), width: `${frame.width}px`, height: `${frame.height}px` })),
        frames.flatMap(frame => [
          h.h2.key(`${frame.name}:title`).class('frame-title').style({ ...place({ x: frame.x + 48, y: 24 }), width: `${frame.width - 96}px` }).children(
            h.button.attrs({ type: 'button', title: `Zoom to ${frame.name}` }).on('click', Message.FrameChosen({ app: frame.id })).children(frame.name),
          ),
          ...frame.rows.flatMap(row => [
            h.h3.key(`${frame.name}:${row.name}`).class('row-title').style({ ...place(row), width: `${frame.width - 96}px` }).children(row.name),
            ...row.tiles.map(tileView),
          ]),
        ]),
      ),
    ),
  );
}
