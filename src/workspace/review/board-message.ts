import { UiSchema } from 'effect/ui';
import { Schema } from 'effect';
import { AppId } from '../apps';
import { Space, ViewId, Width } from './board-state';
import { LocalDraft, Scope } from './change-set';
import { FrameEvent, PinPlace } from './preview-frame';
import { CameraSchema } from './map/gestures';
import { SizeSchema } from './map/map-state';
import { QueueView, Reference, RequestRecord, TextOption } from './queue/protocol';

/** The panel section that shows the result of a queue operation. */
const QueuePlace = Schema.Literals(['changes', 'save', 'sync']);

export const Message = UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite },
  /** Compare keeps the open page of the Map: its route, scenario, and selected element, in every variant with the route. */
  ViewChosen: { view: ViewId },
  MapResized: { size: SizeSchema },
  /** A pan or zoom gesture ended. */
  CameraRested: { camera: CameraSchema },
  Zoomed: { factor: Schema.Finite },
  ZoomReset: {},
  FitAll: {},
  /** Zooms to an app's frame. The panel then shows the changes of that app. */
  FrameChosen: { app: AppId },
  Arrow: { direction: Schema.Literals(['left', 'right', 'up', 'down']) },
  TileFocused: { key: Schema.String },
  TileOpened: { key: Schema.String },
  /** Escape on the Map: clears the selection, or closes the open page when nothing is selected. */
  PageEscaped: {},
  TileClosed: {},
  PlayChosen: { play: Schema.Boolean },
  AppChanged: { app: AppId },
  VariantToggled: { id: Schema.String, enabled: Schema.Boolean },
  WidthChanged: { width: Width },
  StartedPreview: { url: Schema.String },
  WentTo: { path: Schema.String },
  PickingToggled: {},
  PickingEnded: {},
  /** `tile` is the page's tile on the Map, or null in Compare. */
  Frame: { tile: Schema.NullOr(Schema.String), variant: Schema.String, event: FrameEvent },
  ChoseAncestor: { selector: Schema.String },
  ClearedSelection: {},
  ScopeChanged: { scope: Scope },
  PropertyChanged: { property: Schema.String, value: Schema.String },
  /** Returns each selected variant to its own source value. */
  StylesReset: { properties: Schema.Array(Schema.String) },
  /** Each style applies to every selected variant, or with `variant`, to that variant only. */
  StylesChanged: { styles: Schema.Array(Schema.Struct({ property: Schema.String, value: Schema.String, variant: Schema.optional(Schema.String) })) },
  /** Shows or hides the four sides of a space in the inspector. */
  SidesToggled: { space: Space },
  HintOpened: { id: Schema.String },
  HintClosed: { id: Schema.String },
  NoteEdited: { note: Schema.String },
  NoteSaved: {},
  /** One change per selected variant. `request` submits the selected elements' changes after they are saved. */
  ChangesCommitted: { changes: Schema.Array(LocalDraft), request: Schema.Boolean },
  /** Saves the note, then submits every change to the selected element as one request. */
  RequestChange: {},
  /** The element's own text, edited in the Text field. One draft per selected variant. */
  TextEdited: { text: Schema.String },
  /** This variant: the selection keeps only the first variant. All variants: every focused variant adds its matching element. */
  VariantsChosen: { all: Schema.Boolean },
  /** The queue's answer to planText for one text group. */
  TextPlanned: { key: Schema.String, options: Schema.Array(TextOption), error: Schema.NullOr(Schema.String) },
  /** Chooses another handling for a text group in Changes. */
  TextHandlingChosen: { key: Schema.String, handling: Schema.String },
  /** Save on the Edits row: the queue writes the style and text edits and commits them. */
  SaveEdits: {},
  /** Send: the drafts go to the agent as requests, one per variant and kind. */
  SendDrafts: { ids: Schema.Array(Schema.String) },
  /** Removes drafts by ID. */
  RemoveMany: { ids: Schema.Array(Schema.String) },
  ShowChanges: { show: Schema.Boolean },
  Reveal: { change: LocalDraft },
  /** A closed tile's frame placed its note pins. `frame` is the frame's key (`frameKey`). */
  PinsPlaced: { tile: Schema.String, frame: Schema.String, pins: Schema.Array(PinPlace) },
  /** A pin on the Map: opens the change's page, selects its element, and marks its row in Changes. */
  PinOpened: { row: Schema.String, change: LocalDraft },
  Remove: { id: Schema.String },
  AuthorizeProposal: { request: RequestRecord },
  QueueChanged: {},
  /** The done state of a row was shown long enough: the row goes. */
  RowFinished: { key: Schema.String },
  WithdrawRequest: { ref: Reference },
  EditRequest: { request: RequestRecord },
  RequestReopened: { changes: Schema.Array(LocalDraft) },
  /** For a blocked agent batch: requests the shared change that it needs, as a note in the shared scope. */
  RequestSharedChange: { ref: Reference },
  BatchAction: { action: Schema.Literals(['verify', 'reject', 'withdraw', 'resubmit']), ref: Reference, candidate: Schema.NullOr(Schema.String) },
  /** Shows the batch's candidate next to the accepted base. A null candidate shows the agent's worktree while it works. */
  CompareBatch: { ref: Reference, candidate: Schema.NullOr(Schema.String), variant: Schema.String },
  PreviewBatch: { ref: Reference },
  CompareOpened: { ref: Reference, candidate: Schema.NullOr(Schema.String), path: Schema.String },
  CompareFailed: { ref: Reference, error: Schema.String },
  /** An event of a compare pane. The board follows its navigation only. */
  CompareFrame: { variant: Schema.String, event: FrameEvent },
  CompareVariantChosen: { variant: Schema.String },
  CompareClosed: {},
  QueueUpdated: {
    queue: QueueView, status: Schema.String, place: QueuePlace, tone: Schema.Literals(['success', 'error', 'info']), cleanupFailed: Schema.Boolean,
  },
  DraftsSaved: { status: Schema.String },
  DraftsFailed: {},
  QueueFailed: { status: Schema.String, place: QueuePlace },
  Status: { status: Schema.String },
});
export type Message = typeof Message.Type;
