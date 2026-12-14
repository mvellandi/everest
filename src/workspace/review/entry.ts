// Mounts the review board in the browser, with the queue of the development server.
import { Layer } from 'effect';
import { BrowserHost } from 'effect/ui/html';
import { applicationRoot, launchApplication } from '../../ui/mount';
import { ReviewBoard } from './board';
import { readBoard } from './board-state';
import { loadChanges } from './change-set';
import { queueCommands } from './queue/board-command';
import { readReviewCommit, ReviewQueue } from './queue/client';
import { queueChangedEvent } from './queue/protocol';
import './board.css';

const url = new URL(window.location.href);
void launchApplication(BrowserHost.mount(ReviewBoard, {
  base: url.origin + '/', initial: readBoard(url), changes: loadChanges(), openedCommit: readReviewCommit(document),
}, applicationRoot()).pipe(
  Layer.provide(queueCommands),
  Layer.provide(ReviewQueue.layer(url.origin)),
), import.meta.hot);

if (import.meta.hot) {
  import.meta.hot.accept();
  // The dev server sends this event after each queue change. The board subscribes to the document event.
  import.meta.hot.on(queueChangedEvent, () => document.dispatchEvent(new CustomEvent(queueChangedEvent)));
}
